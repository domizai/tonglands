"""The world as it runs inside a page. What a browser does otherwise is left to the page's own tests."""

import asyncio
import base64
import inspect
import io
import json
import os
import time

import numpy as np
import pytest

from tonglands import browser, saves
from tonglands.agents import mind, models
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.host import fresh_world
from tonglands.systems import SYSTEMS


@pytest.fixture
def config(tmp_path):
    """A small world of the real settings, and nobody to think."""
    from tonglands import tuning

    path = tmp_path / "small.toml"
    path.write_text(tuning.to_toml(load(overrides={"world.width": 24, "world.height": 24, "climate.settle_days": 0.0, "agents.llm_url": "http://127.0.0.1:9/none"})))
    return str(path)


def play(talk, config, kept=None, **more):
    async def run():
        texts, frames = [], []
        it = await browser.begin(lambda t: texts.append(json.loads(t)), frames.append, kept, config, **more)
        last = lambda kind: next((t for t in reversed(texts) if t["type"] == kind), None)

        async def until(true):
            for _ in range(500):
                if got := true():
                    return got
                await asyncio.sleep(0.01)
            raise AssertionError("it never came")

        try:
            await talk(it, last, frames, until)
        finally:
            it.task.cancel()
            await it.host.stop()

    asyncio.run(run())


def test_it_answers_the_page_and_keeps_nothing_itself(config, monkeypatch, tmp_path):
    monkeypatch.setattr(saves, "SAVES", tmp_path / "saves")

    async def talk(it, last, frames, until):
        assert last("saves")["keep_in"] == "browser" and last("autosave")["minutes"] == load()["autosave"]["minutes"]
        await until(lambda: frames)
        it.ask(json.dumps({"type": "control", "action": "step", "count": 3}))
        it.ask("no JSON")  # and what is wrong stops nothing
        it.ask(json.dumps({"type": "inspect"}))
        it.ask(json.dumps({"type": "download", "ref": 1, "auto": True}))
        file = await until(lambda: last("world_file"))
        assert file["name"].startswith("autosave") and file["info"]["tick"] == it.host.engine.world.tick
        assert it.host.engine.errors == 2 and not (tmp_path / "saves").exists()

    play(talk, config)


def test_it_goes_on_with_a_kept_world_if_that_can_be_read(config):
    cfg = load(config)
    e = Engine(fresh_world(cfg), SYSTEMS)
    for _ in range(30):
        e.step()
    file = saves.packed(*saves.snapshot(e, "x"))

    async def goes_on(it, last, frames, until):
        assert it.host.engine.world.tick == e.world.tick and not it.host.engine.running

    async def begins(it, last, frames, until):
        assert it.host.engine.world.tick < e.world.tick and it.host.engine.world.agents

    play(goes_on, config, file)
    play(begins, config, b"nonsense")


def test_on_a_public_page_nobody_looks_for_a_local_model_and_nothing_is_written_down(config, monkeypatch):
    assert any(not models.paid(m) for m in models.listed(browser.settings(config)))
    cfg = browser.settings(config, local=False)
    assert all(models.paid(m) for m in models.listed(cfg)) and not cfg["agents"]["attempts_file"] and not cfg["agents"]["failures_file"]

    def never():
        raise AssertionError("a browser has no folder for logs")

    monkeypatch.setattr(mind, "IN_BROWSER", True)
    monkeypatch.setattr(mind, "run_dir", never)
    mind.record("calls.jsonl", "x")


def test_as_fast_as_it_can_it_still_stops_for_a_moment(monkeypatch):
    """Pauses of up to 2 ms are none in a browser, and without any nothing else has its turn there."""
    slept, real = [], asyncio.sleep

    async def sleep(s, *a):
        slept.append(s)
        await real(0)

    async def run(breath):
        e = Engine(fresh_world(load(overrides={"world.width": 24, "world.height": 24, "climate.settle_days": 0.0})), SYSTEMS)
        e.running, e.speed, e.breath = True, 0, breath
        slept.clear()
        task = asyncio.create_task(e.run())
        until = time.perf_counter() + 0.4
        while time.perf_counter() < until:
            await real(0)
        task.cancel()
        return sum(s > 0.002 for s in slept), len(slept)

    monkeypatch.setattr(asyncio, "sleep", sleep)
    pauses, ticks = asyncio.run(run(0.03))
    assert 4 <= pauses <= 15 and ticks > pauses
    assert asyncio.run(run(None))[0] == 0  # a program of its own needs none


# ---------- keys ----------

GOOD = "sk-ant-made-up-key-1234"


@pytest.fixture
def no_keys(monkeypatch):
    for names in models.KEYS.values():
        for name in names:
            monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(models, "ready", lambda m, real=models.ready: real(m) if not models.paid(m) else bool(os.environ.get(models.KEYS.get(m["provider"], ("",))[0])))
    yield monkeypatch
    for provider in browser.PROVIDERS:
        browser.take(provider, "")
    models.SIGNED_OUT.clear()


def knows(monkeypatch, says):
    """The providers, without asking them."""
    asked = []

    async def check(wire, provider, key, timeout=15.0):
        asked.append((provider, key))
        return says

    monkeypatch.setattr(models, "check", check)
    return asked


def test_a_key_makes_them_think_and_is_forgotten_again(config, no_keys):
    asked = knows(no_keys, ("works", ""))

    async def talk(it, last, frames, until):
        world = it.host.engine.world
        who = lambda: {a.model for a in world.agents.values()}
        assert who() == {""} and models.of(world.cfg, "") is models.NOBODY and world.cfg["minds"]["spend_limit"] == load()["minds"]["spend_limit"]
        assert all(it.host.engine.runtime._why_not(world, a) for a in world.agents.values())  # nobody waits for them either
        it.ask(json.dumps({"type": "connect", "provider": "anthropic", "key": GOOD}))
        assert (await until(lambda: last("connected")))["state"] == "works" and asked == [("anthropic", GOOD)]
        assert who() == {"Haiku 5.5"} and not any(it.host.engine.runtime._why_not(world, a) for a in world.agents.values())
        # The world can be handed out, and nobody finds it there.
        it.ask(json.dumps({"type": "download", "ref": 1, "auto": True}))
        file = base64.b64decode((await until(lambda: last("world_file")))["file"])
        with np.load(io.BytesIO(file)) as d:
            assert GOOD.encode() not in b"".join(d[k].tobytes() for k in d.files)
        assert GOOD not in json.dumps(it.host.engine.world.cfg, default=str) and GOOD not in json.dumps(it.host.engine.runtime.status, default=str)
        it.ask(json.dumps({"type": "connect", "provider": "anthropic", "key": ""}))
        await until(lambda: last("connected")["state"] == "gone")
        assert who() == {""} and "ANTHROPIC_API_KEY" not in os.environ

    play(talk, config, local=False)


@pytest.mark.parametrize("key, says", [("sk-wrong-key-123", ("refused", "OpenAI doesn't accept this key")), ("abc", None), ("sk with spaces in it", None), ("sk-ünïcode-1234", None)])
def test_a_wrong_key_isnt_taken(config, no_keys, key, says):
    asked = knows(no_keys, says)

    async def talk(it, last, frames, until):
        it.ask(json.dumps({"type": "connect", "provider": "openai", "key": key}))
        assert (await until(lambda: last("connected")))["state"] == "refused" and bool(asked) == bool(says)
        assert "OPENAI_API_KEY" not in os.environ and {a.model for a in it.host.engine.world.agents.values()} == {""}
        it.ask(json.dumps({"type": "connect", "provider": "PATH", "key": GOOD}))  # nothing else can be set that way
        await asyncio.sleep(0.05)
        assert GOOD not in os.environ.values()

    play(talk, config, local=False)


def test_kept_keys_are_there_from_the_beginning_with_their_limit(config, no_keys):
    async def talk(it, last, frames, until):
        world, runtime = it.host.engine.world, it.host.engine.runtime
        assert {a.model for a in world.agents.values()} == {"Haiku 5.5", "GPT-6 Luna"}
        assert runtime.spent == 0 and world.cfg["minds"]["spend_limit"] == 0.5
        assert not any(runtime._why_not(world, a) for a in world.agents.values())
        world.minds["Haiku 5.5"] = {"calls": 9, "usd": 0.5}
        assert {runtime._why_not(world, a) for a in world.agents.values()} == {"spent"}
        it.ask(json.dumps({"type": "set_param", "section": "minds", "key": "spend_limit", "value": 60}))  # all it takes is to raise it
        await until(lambda: world.cfg["minds"]["spend_limit"] == 60)
        assert runtime.spent == 0.5 and not any(runtime._why_not(world, a) for a in world.agents.values())

    play(talk, config, local=False, keys={"anthropic": GOOD, "openai": GOOD, "other": GOOD}, limit=0.5)


def test_without_a_key_a_local_model_is_looked_for_again(config, no_keys):
    knocks = []

    async def knock(self, world):
        knocks.append(1)

    no_keys.setattr(mind.AgentRuntime, "knock", knock)

    async def talk(it, last, frames, until):
        await until(lambda: knocks)
        many = len(knocks)
        it.ask(json.dumps({"type": "connect", "provider": "openai", "key": ""}))
        await until(lambda: len(knocks) > many)
        assert last("connected")["state"] == "gone"

    play(talk, config, keys={"openai": GOOD})


def test_the_world_in_a_page_has_the_settings_of_every_other():
    """All there is to tell them apart. Whatever else differs is a mistake: there is one Tonglands, started in different ways."""
    usual, here = load(), browser.settings(local=True)
    assert here["saves"].pop("keep_in") == "browser" and usual["saves"].pop("keep_in") == "folder"
    assert here["minds"].pop("local") is True
    for key in ("attempts_file", "failures_file"):  # there is nobody to read them
        assert here["agents"].pop(key) == ""
        usual["agents"].pop(key)
    assert here == usual
    public = browser.settings(local=False)  # on a public page nobody looks for a model on a visitor's computer
    assert [m["name"] for m in public["minds"]["models"]] == [m["name"] for m in usual["minds"]["models"] if models.paid(m)]

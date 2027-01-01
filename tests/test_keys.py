"""Keys that somebody enters in a page, for a world that runs in a program of its own."""

import asyncio
import json
import os

import pytest
from aiohttp import WSServerHandshakeError
from aiohttp.test_utils import TestClient, TestServer

from tonglands import host as hosts
from tonglands import keys, saves
from tonglands.agents import models
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.server import fresh_world, make_app
from tonglands.systems import SYSTEMS

GOOD, OTHER = "sk-ant-made-up-key-1234", "sk-made-up-too-9876"
LOCAL = {"name": "Local", "provider": "local", "share": 1}
HAIKU = {"name": "Haiku", "provider": "anthropic", "model": "claude-haiku-5-5", "price": [0.1, 0.5, 0.01], "share": 1}
LUNA = {"name": "Luna", "provider": "openai", "model": "gpt-6-luna", "price": [0.1, 0.5, 0.01], "share": 1}


@pytest.fixture
def providers(monkeypatch):
    """They know the two keys above, and aren't asked anything else."""
    async def check(wire, provider, key, timeout=15.0):
        return ("works", "") if key in (GOOD, OTHER) else ("refused", "no")

    monkeypatch.setattr(models, "check", check)
    keys.start_with()
    yield
    keys._given.clear()
    for p in keys.PROVIDERS:
        keys.take(p, "")
    models.SIGNED_OUT.clear()


def settings():
    cfg = load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "agents.count": 4})
    cfg["minds"]["models"] = [dict(m) for m in (LOCAL, HAIKU, LUNA)]
    return cfg


class Page:
    closed = False

    def __init__(self):
        self.heard = []

    async def send_str(self, text):
        self.heard.append(json.loads(text))

    async def send_bytes(self, data):
        pass

    def last(self, kind):
        return next((m for m in reversed(self.heard) if m["type"] == kind), None)


def play(talk, loaded=None):
    async def run():
        host = hosts.Host(Engine(loaded.world if loaded else fresh_world(settings()), SYSTEMS), settings(), loaded)
        await host.start()
        page = Page()
        await hosts.welcome(host, page)

        async def enter(provider, key):
            page.heard.clear()
            await hosts.handle(host, page, {"type": "connect", "provider": provider, "key": key})
            for _ in range(200):
                if page.last("connected"):
                    return page.last("connected")["state"]
                await asyncio.sleep(0.005)

        try:
            await talk(host, page, enter)
        finally:
            hosts.farewell(host, page)
            await host.stop()

    asyncio.run(run())


who = lambda host: sorted({a.model for a in host.engine.world.agents.values()})


def test_in_a_new_world_all_begin_with_the_models_there_are_then(providers):
    async def talk(host, page, enter):
        assert page.last("connections") == {"type": "connections", "there": {}, "greets": True} and who(host) == ["Local"]
        assert await enter("anthropic", GOOD) == "works"
        assert page.last("connections") == {"type": "connections", "there": {"anthropic": {"ends": "1234"}}}
        assert who(host) == ["Haiku", "Local"]
        assert await enter("openai", OTHER) == "works" and who(host) == ["Haiku", "Local", "Luna"]
        # Nobody but the provider gets to see it: no page, no world, no record of how it goes.
        everything = json.dumps([page.heard, host.engine.world.cfg, host.engine.runtime.status], default=str)
        assert GOOD not in everything and OTHER not in everything
        assert await enter("anthropic", "") == "gone" and "ANTHROPIC_API_KEY" not in os.environ and "Haiku" not in who(host)

    play(talk)


def test_later_on_nobody_loses_their_model_and_it_is_said_how_to_use_the_new_one(providers):
    async def talk(host, page, enter):
        models.tally(host.engine.world, "Local")["calls"] = 7
        assert await enter("openai", OTHER) == "works" and who(host) == ["Local"]
        assert host.engine.runtime.dealt["said"].startswith("Luna can be used now.")

    play(talk)


def test_a_wrong_key_or_another_provider_changes_nothing(providers):
    async def talk(host, page, enter):
        for key in ("sk-wrong-key-1", "abc", "with spaces in it", "sk-ünïcode-1234"):
            assert await enter("openai", key) == "refused"
        await hosts.handle(host, page, {"type": "connect", "provider": "PATH", "key": GOOD})
        await asyncio.sleep(0.02)
        assert GOOD not in os.environ.values() and "OPENAI_API_KEY" not in os.environ and who(host) == ["Local"] and page.last("connections") is None

    play(talk)


def test_one_from_the_file_is_told_of_and_can_be_deleted_like_any_other(providers, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-from-the-file-5555")
    keys.start_with()

    async def talk(host, page, enter):
        there = lambda: page.last("connections")["there"]
        assert there() == {"anthropic": {"ends": "5555", "given": True}}
        await enter("anthropic", GOOD)
        assert there() == {"anthropic": {"ends": "1234"}}
        await enter("anthropic", "")
        assert there() == {} and "ANTHROPIC_API_KEY" not in os.environ and not models.ready(HAIKU)

    play(talk)


def test_a_sign_in_on_this_computer_counts_until_it_is_disconnected(providers, monkeypatch, tmp_path):
    (tmp_path / "credentials").mkdir()
    (tmp_path / "credentials" / "default").write_text("{}")
    monkeypatch.setenv("ANTHROPIC_CONFIG_DIR", str(tmp_path))

    async def talk(host, page, enter):
        assert page.last("connections")["there"] == {"anthropic": {"ends": "", "given": True}} and models.ready(HAIKU)
        await enter("anthropic", "")
        assert page.last("connections")["there"] == {} and not models.ready(HAIKU)
        await enter("anthropic", GOOD)
        assert page.last("connections")["there"] == {"anthropic": {"ends": "1234"}}

    play(talk)


def test_a_loaded_world_waits_until_it_runs_for_a_key_that_a_page_still_hands_in(providers, tmp_path):
    w = fresh_world(settings())
    for a in w.agents.values():
        a.model = "Haiku"
    models.tally(w, "Haiku")["calls"] = 9
    saves.write(tmp_path / "x.npz", *saves.snapshot(Engine(w, SYSTEMS), "x"))

    async def with_key(host, page, enter):
        assert who(host) == ["Haiku"]
        await enter("anthropic", GOOD)
        host.engine.running = True
        await asyncio.sleep(0.15)
        host.engine.running = False
        assert who(host) == ["Haiku"]

    async def without(host, page, enter):
        host.engine.runtime._start_thoughts()
        assert who(host) == ["Haiku"]
        host.engine.running = True
        host.engine.runtime._is_settled(host.engine.world)
        host.engine.running = False
        assert who(host) == ["Local"]

    play(with_key, saves.read(tmp_path / "x.npz", settings()))
    keys.take("anthropic", "")
    play(without, saves.read(tmp_path / "x.npz", settings()))


def test_claude_is_asked_with_the_key_there_is_now(monkeypatch):
    claude = models.Claude()
    monkeypatch.setenv("ANTHROPIC_API_KEY", GOOD)
    first = claude.client()
    assert first.api_key == GOOD and claude.client() is first
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-another-one-1")
    assert claude.client().api_key == "sk-another-one-1"
    own = object()
    assert models.Claude(own).client() is own


def test_pages_of_other_sites_cant_connect():
    async def run():
        client = TestClient(TestServer(make_app(Engine(fresh_world(settings()), SYSTEMS), settings())))
        await client.start_server()
        try:
            for origin in (None, "http://localhost:5173", "http://127.0.0.1:8770", f"http://{client.host}:{client.port}"):
                ws = await client.ws_connect("/ws", **({"origin": origin} if origin else {}))
                await ws.close()
            for origin in ("https://example.com", "http://localhost.example.com", "https://domizai.github.io", "null"):
                with pytest.raises(WSServerHandshakeError) as e:
                    await client.ws_connect("/ws", origin=origin)
                assert e.value.status == 403
        finally:
            await client.close()

    asyncio.run(run())

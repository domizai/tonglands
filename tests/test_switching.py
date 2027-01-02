"""Another model for somebody who is there already: when the one it had is gone, when a person wants it, or for everybody at once."""

import asyncio
import json
import random
from collections import Counter

import aiohttp
import pytest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from tonglands import saves
from tonglands.agents import mind, models
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.wire import Rejected, Unreachable
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.server import fresh_world, make_app
from tonglands.systems import SYSTEMS

KNOCK = AgentRuntime.knock  # the real one: the tests replace it (conftest.py)
QWEN = {"name": "Qwen", "provider": "local", "share": 0}
HAIKU = {"name": "Haiku", "provider": "anthropic", "model": "claude-haiku-5-5", "price": [0.1, 0.5, 0.01], "share": 1}
LUNA = {"name": "Luna", "provider": "openai", "model": "gpt-6-luna", "price": [0.1, 0.5, 0.01], "share": 1}


@pytest.fixture
def keys(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-a")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-o")


def settings(*listed):
    cfg = load(overrides={"world.width": 64, "world.height": 64, "climate.settle_days": 0.0, "agents.count": 4})
    cfg["minds"]["models"] = [dict(m) for m in listed]
    return cfg


def world(*listed, of="Haiku"):
    w = fresh_world(settings(*listed))
    assert len(w.agents) == 4
    for a in w.agents.values():
        a.model, a.fills = of, 0.5
    return w


who = lambda w: Counter(a.model for a in w.agents.values())
dice = lambda: random.Random(3)


def test_they_are_dealt_as_close_to_the_shares_as_it_gets(keys):
    deal = lambda n, *listed: Counter(models.deal(settings(*listed), n, dice()))
    assert deal(4, QWEN, HAIKU, LUNA) == {"Haiku": 2, "Luna": 2} and sorted(deal(3, HAIKU, LUNA).values()) == [1, 2]
    assert deal(8, {**HAIKU, "share": 3}, LUNA) == {"Haiku": 6, "Luna": 2}
    assert deal(3, QWEN) == {} and deal(0, HAIKU) == {}


def test_whoever_still_has_its_model_keeps_it(keys):
    w = world(QWEN, HAIKU, LUNA)
    assert models.replace_missing(w, dice()) == "" and who(w) == {"Haiku": 4}
    # Also with a share of 0: that is only for those to come.
    w.cfg["minds"]["models"][1]["share"] = 0
    assert models.replace_missing(w, dice()) == "" and who(w) == {"Haiku": 4}


def test_whoever_has_lost_it_gets_another_one_and_one_is_told(keys, monkeypatch):
    w = world(QWEN, LUNA)
    next(iter(w.agents.values())).model = "Luna"
    assert models.replace_missing(w, dice()) == "3 Tonglings had Haiku, which isn't available. Now 3 have Luna."
    assert who(w) == {"Luna": 4} and [a.fills for a in w.agents.values()].count(None) == 3
    monkeypatch.delenv("OPENAI_API_KEY")  # a key that is gone counts as well
    w.cfg["minds"]["models"].append(dict(HAIKU))
    assert models.replace_missing(w, dice()) == "4 Tonglings had Luna, which isn't available. Now 4 have Haiku."


def test_the_dead_and_people_need_none_and_several_are_listed(keys):
    w = world(HAIKU, LUNA, of="Gemma")
    a, b, c, d = w.agents.values()
    a.alive, b.human, c.model = False, True, "Old one"
    said = models.replace_missing(w, dice())
    assert said.startswith("1 Tongling had Old one and 1 had Gemma, which aren't available. Now 1 has ") and a.model == b.model == "Gemma" and {c.model, d.model} == {"Haiku", "Luna"}


def test_without_a_share_nobody_is_changed(keys):
    w = world({**QWEN}, {**LUNA, "share": 0})
    said = models.replace_missing(w, dice())
    assert "no other model has a share" in said and who(w) == {"Haiku": 4}


def test_one_can_give_somebody_another_one_and_its_children_take_after_it(keys, monkeypatch):
    w = world(QWEN, HAIKU, LUNA)
    a, b, *_ = w.agents.values()
    assert models.switch(w, a.id, "Luna") and a.model == "Luna" and a.fills is None and b.model == "Haiku"
    assert models.switch(w, a.id, "Qwen") and models.inherit(w.cfg, [a], "Kid") == "Qwen"  # also with a share of 0
    assert not models.switch(w, a.id, "Nonsense") and not models.switch(w, "Nobody", "Luna") and not models.switch(w, a.id, "")
    monkeypatch.delenv("OPENAI_API_KEY")
    b.alive = False
    assert not models.switch(w, a.id, "Luna") and not models.switch(w, b.id, "Qwen") and a.model == "Qwen"


def test_a_thought_counts_for_the_model_it_was_begun_with(keys):
    w = world(QWEN, HAIKU, LUNA)
    e = Engine(w, SYSTEMS)
    a = next(iter(w.agents.values()))

    async def slow(messages, ac):
        assert ac["model"] == "Haiku"
        models.switch(w, a.id, "Luna")  # while it is thinking
        return '{"thought": "", "goal": "", "action": "wait"}', {"prompt_tokens": 100, "completion_tokens": 5}

    async def run():
        rt = AgentRuntime(e, llm=slow)
        rt._slots, rt._write_log = asyncio.Semaphore(1), lambda entry: None
        await rt.think(w, a)
        await rt.close()
        return rt

    rt = asyncio.run(run())
    assert (rt.line("Haiku").calls, rt.line("Luna").calls) == (1, 0) and a.model == "Luna" and w.intents


def test_a_loaded_world_finds_new_models_and_a_viewer_can_change_them(keys, tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    saves.write(tmp_path / "old.npz", *saves.snapshot(Engine(world(HAIKU), SYSTEMS), "old"))
    now = settings(QWEN, LUNA)

    async def run():
        engine = Engine(fresh_world(settings(QWEN, LUNA)), SYSTEMS)
        app = make_app(engine, now)
        client = TestClient(TestServer(app))
        await client.start_server()

        async def told(kind):
            while True:
                msg = await asyncio.wait_for(ws.receive(), 10)
                if msg.type == aiohttp.WSMsgType.TEXT and (m := json.loads(msg.data))["type"] == kind:
                    return m

        try:
            ws = await client.ws_connect("/ws")
            await ws.send_json({"type": "load", "name": "old"})
            assert (await told("save_state"))["dealt"] == "4 Tonglings had Haiku, which isn't available. Now 4 have Luna."
            w = engine.world
            assert who(w) == {"Luna": 4} and not engine.running
            await asyncio.sleep(0.2)
            assert engine.runtime.status["dealt"]["said"].startswith("4 Tonglings had Haiku") and engine.runtime.status["switch"]
            a = next(iter(w.agents))
            await ws.send_json({"type": "model", "id": a, "name": "Qwen"})
            assert (await told("agent"))["model"] == "Qwen" and who(w) == {"Luna": 3, "Qwen": 1}
            await ws.send_json({"type": "deal_models"})
            await ws.send_json({"type": "agent", "id": a})
            assert (await told("agent"))["model"] == "Luna"
            # As it was saved, the file still has it.
            assert who(saves.read(tmp_path / "old.npz", now).world) == {"Haiku": 4}
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_local_servers_are_asked_beforehand_whether_they_are_there(keys):
    async def go():
        async def listing(request):
            return web.json_response({"object": "list", "data": [{"id": "/models/gemma-4-26B.gguf"}]})

        app = web.Application()
        app.router.add_get("/v1/models", listing)
        server = TestServer(app)
        await server.start_server()
        up = {**QWEN, "url": str(server.make_url("/v1/chat/completions"))}
        w = world(up, {"name": "Down", "provider": "local", "url": "http://127.0.0.1:9/v1/chat/completions"}, HAIKU, {"name": "Unused", "share": 0, "provider": "local", "url": "http://127.0.0.1:9/v1/x"}, of="Qwen")
        next(iter(w.agents.values())).model = "Down"
        rt = AgentRuntime(Engine(w, SYSTEMS))
        await KNOCK(rt, w)
        assert rt.status["model"] == "online"  # by this the page knows whether one still has to connect something
        out = {m["name"]: m for m in rt.report(w)}
        await rt.close()
        await server.close()
        return out

    out = asyncio.run(go())
    assert out["Qwen"]["state"] == "online" and out["Qwen"]["runs"] == "gemma-4-26B.gguf" and out["Down"]["state"] == "unreachable"
    assert out["Haiku"]["state"] == out["Unused"]["state"] == "not yet asked" and out["Haiku"]["ready"]  # nobody asks what costs, or isn't needed



LOCAL = {"name": "Local", "provider": "local", "share": 1}
OK = '{"thought": "", "goal": "", "action": "wait"}', {"prompt_tokens": 100, "completion_tokens": 5}


class Stage:
    """A world that runs with made-up models. `down`: what those answer that don't work, by name; "Local" is a server that can be stopped."""

    def __init__(self, w, monkeypatch, local=True):
        monkeypatch.setattr(mind, "LOOKS_AGAIN", 0.02)
        monkeypatch.setattr(mind, "TRIES_AGAIN", 0.1)
        self.w, self.down, self.asked, self.local = w, {}, [], local
        self.engine = Engine(w, SYSTEMS)
        self.rt = AgentRuntime(self.engine, llm=self.think)
        self.rt._write_log = lambda entry: None
        self.rt.wire.ask = self.server

    async def server(self, url, body=None, headers=None, timeout=5.0):
        if self.local is not True:
            raise self.local or Unreachable("refused")
        return {"data": [{"id": "gemma.gguf"}]}

    async def think(self, messages, ac):
        name = ac["model"]
        self.asked.append(name)
        if name == "Local" and self.local is not True:
            raise self.local or Unreachable("refused")
        if name in self.down:
            raise self.down[name]
        return OK

    async def go(self, seconds=0.15):
        """Everybody wants to think, again and again."""
        self.engine.running = True
        self.asked.clear()
        for _ in range(int(seconds / 0.005)):
            for a in self.w.agents.values():
                a.wake = True
            self.rt._turns.clear()
            for line in self.rt.lines.values():
                line.until = 0.0  # a moment has passed
            self.rt._start_thoughts()
            await asyncio.sleep(0.005)
        return who(self.w)

    def told(self):
        return {m["name"]: (m.get("swaps", False), m.get("away", 0)) for m in self.rt.report(self.w)}


@pytest.fixture
def stage(keys, monkeypatch):
    monkeypatch.setattr(AgentRuntime, "knock", KNOCK)
    return lambda *listed, local=True: Stage(mixed(*listed), monkeypatch, local)


def mixed(*listed):
    w = world(*listed, of="Local")
    next(iter(w.agents.values())).model = "Luna"
    return w


HALF, ALL = {"Local": 3, "Luna": 1}, {"Luna": 4}


def run(play):
    asyncio.run(play)


def test_if_the_local_model_doesnt_run_at_first_another_one_stands_in_before_the_first_thought(stage):
    async def play():
        s = stage(LOCAL, LUNA, local=False)
        await s.rt.knock(s.w)
        s.rt._start_thoughts()
        assert s.told()["Local"] == (True, 0) and who(s.w) == HALF  # paused: a server can still be started
        assert await s.go() == ALL and set(s.asked) == {"Luna"} and s.told()["Local"] == (False, 3)
        s.local = True
        assert await s.go() == HALF and s.told()["Local"] == (False, 0) and "Local" in s.asked
        await s.rt.close()

    run(play())


def test_if_the_local_model_stops_meanwhile_a_paid_one_stands_in_until_it_is_back(stage):
    async def play():
        s = stage(LOCAL, LUNA)
        assert await s.go() == HALF and set(s.asked) == {"Local", "Luna"}
        s.local = False
        assert await s.go() == ALL and s.asked.count("Local") <= 3  # each of them has noticed it once at most
        s.local = True
        assert await s.go() == HALF
        await s.rt.close()

    run(play())


def test_if_a_paid_one_fails_the_local_model_stands_in(stage):
    async def play():
        s = stage(LOCAL, LUNA)
        s.down["Luna"] = models.Refused("refused", 300.0, "OpenAI doesn't accept the key")
        assert await s.go(0.05) == {"Local": 4}
        assert s.told()["Luna"] == (False, 1)
        await s.go(0.6)
        assert 1 < s.asked.count("Luna") < 6 and s.rt.line("Luna").pause > 0.1  # tried again now and then, and more and more rarely
        s.down.clear()
        await asyncio.sleep(s.rt.line("Luna").pause)
        assert await s.go() == HALF and s.rt.line("Luna").pause == 0
        await s.rt.close()

    run(play())


def test_when_the_spending_limit_is_reached_the_local_model_stands_in_until_it_is_raised(stage):
    async def play():
        s = stage(LOCAL, LUNA)
        s.w.cfg["minds"]["spend_limit"] = 1.0
        s.w.minds["Luna"] = {"calls": 9, "usd": 1.5}
        assert await s.go() == {"Local": 4} and set(s.asked) == {"Local"}
        s.w.cfg["minds"]["spend_limit"] = 5.0
        assert await s.go() == HALF
        await s.rt.close()

    run(play())


def test_a_single_failure_is_no_reason_yet_nor_a_server_that_still_loads(stage):
    async def play():
        s = stage(LOCAL, LUNA)
        s.w.agents = {k: a for k, a in s.w.agents.items() if a.model == "Luna"}
        s.down["Luna"] = models.Refused("unreachable", 5.0, "OpenAI can't be reached")
        s.engine.running = True
        s.rt._settled = s.w
        next(iter(s.w.agents.values())).wake = True
        s.rt._start_thoughts()
        await asyncio.sleep(0.02)
        assert s.rt.line("Luna").fails == 1 and not s.rt.line("Luna").out
        assert await s.go(0.05) == {"Local": 1}  # a second one is
        s = stage(LOCAL, LUNA, local=Rejected(503, "Loading model"))
        await s.rt.knock(s.w)
        assert not s.told()["Local"][0]
        await s.rt.close()

    run(play())


def test_if_all_are_out_everybody_waits_for_their_own(stage):
    async def play():
        s = stage(LOCAL, LUNA)
        await s.go()
        s.local, s.down["Luna"] = False, models.Refused("refused", 300.0, "no")
        now = await s.go()
        assert sum(now.values()) == 4
        s.local = True
        s.down.clear()
        await asyncio.sleep(s.rt.line("Luna").pause)
        assert await s.go(0.3) == HALF
        await s.rt.close()

    run(play())


def test_what_somebody_really_has_is_saved_and_passed_on_and_can_be_changed(stage, tmp_path):
    async def play():
        s = stage(LOCAL, LUNA, local=False)
        await s.go()
        a, b, *_ = [a for a in s.w.agents.values() if a.own_model == "Local"]
        assert a.model == "Luna" and models.inherit(s.w.cfg, [a], "Kid") == "Local"
        saves.write(tmp_path / "x.npz", *saves.snapshot(s.engine, "x"))
        again = saves.read(tmp_path / "x.npz", s.w.cfg).world
        assert Counter(x.own_model for x in again.agents.values()) == {"Local": 3, None: 1}
        models.own_again(again)
        assert who(again) == HALF
        assert models.switch(s.w, b.id, "Luna") and b.own_model is None  # chosen by hand: that stays
        s.local = True
        assert await s.go() == {"Local": 2, "Luna": 2}
        await s.rt.close()

    run(play())


def test_without_another_one_everybody_keeps_the_local_model(stage, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    monkeypatch.delenv("OPENAI_API_KEY")

    async def play():
        s = stage(LOCAL, HAIKU, local=False)
        next(iter(s.w.agents.values())).model = "Local"
        assert await s.go() == {"Local": 4} and not s.told()["Local"][0]
        await s.rt.close()

    run(play())


def test_everybody_dealt_anew_gets_none_that_doesnt_run(keys):
    w = world(LOCAL, HAIKU, LUNA)
    models.deal_anew(w, dice(), {"Local"})
    assert who(w) == {"Haiku": 2, "Luna": 2}
    w = world(LOCAL, of="Local")
    models.deal_anew(w, dice(), {"Local"})
    assert who(w) == {"Local": 4}  # better than nothing

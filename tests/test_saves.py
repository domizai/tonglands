"""Saves: a loaded world goes on exactly as the original, old saves still load, and the server does it live."""

import asyncio
import dataclasses
import json
import zlib
from collections import deque

import aiohttp
import numpy as np
import pytest
from aiohttp.test_utils import TestClient, TestServer

from tonglands import saves
from tonglands.agents.body import populate
from tonglands.agents.chronicle import Chronicler
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.server import make_app
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    """Never the real saves."""
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    return tmp_path


def small(**over):
    w = generate(load(overrides={"world.width": 64, "world.height": 64, "agents.attempts_file": "/dev/null", "agents.names": False, **over}))
    populate(w)
    return Engine(w, SYSTEMS)


DO = [
    {"action": "take", "target": "f1"}, {"action": "take", "target": "t1"}, {"action": "eat", "target": ""}, {"action": "plant", "target": "seeds"},
    {"action": "build", "what": "campfire"}, {"action": "build", "what": "spear"}, {"action": "build", "what": "shelter"}, {"action": "attack", "target": "deer"},
    {"action": "say", "text": "Hello A2, come with me."}, {"action": "write", "text": "Berries grow here."}, {"action": "name", "text": "the meadow"},
    {"action": "move_to", "target": "E"}, {"action": "move_to", "target": "h1"}, {"action": "dig", "target": "N"}, {"action": "sleep"}, {"action": "fish", "target": "w1"},
    {"action": "give", "target": "A2", "text": "food"}, {"action": "trade", "target": "A3", "give": "wood", "want": "berries"}, {"action": "attack", "target": "A4"},
]


def live(engine, ticks):
    """Minds that decide by a checksum of what they perceive: a bit of everything, and the same every time."""
    w = engine.world
    for _ in range(ticks):
        for a in w.agents.values():
            if a.alive and a.wake and not a.is_sleeping(w.tick):
                p, a.targets = perceive(w, a)
                a.remember_heard(w.tick)
                a.wake, a.last_prompt = False, json.dumps(p)
                a.wake_reasons.clear()
                w.intents.append((a.id, {"thought": "", **DO[zlib.crc32(a.last_prompt.encode()) % len(DO)]}))
        engine.step()


def same(a, b):
    for f in dataclasses.fields(a):
        x, y = getattr(a, f.name), getattr(b, f.name)
        if isinstance(x, np.ndarray):
            assert x.dtype == y.dtype and np.array_equal(x, y), f.name
        elif isinstance(x, np.random.Generator):
            assert x.bit_generator.state == y.bit_generator.state, f.name
        else:
            assert x == y, f.name


def round_trip(engine, name="test"):
    path = saves.path_for(name)
    saves.write(path, *saves.snapshot(engine, name))
    other = Engine(engine.world, SYSTEMS)
    other.chronicler = Chronicler(other)
    saves.put(other, saves.read(path, engine.world.cfg))
    return other


@pytest.mark.parametrize("seed", [42, 7])
def test_a_loaded_world_goes_on_exactly_like_the_original(seed):
    e = small(**{"world.seed": seed})
    live(e, 500)
    done = {x["kind"] for x in e.events}
    assert {"said", "took"} <= done and len(done) >= 8  # enough has happened for this to mean something
    other = round_trip(e)
    assert other.world is not e.world and not other.running
    same(e.world, other.world)
    live(e, 500)
    live(other, 500)
    same(e.world, other.world)
    assert list(e.events) == list(other.events)
    a = next(iter(other.world.agents.values()))
    assert isinstance(a.results, deque) and a.results.maxlen == int(a.genome["memory"])


def test_saving_changes_nothing_and_shares_nothing():
    e, twin = small(), small()
    live(e, 200)
    live(twin, 200)
    info, state, arrays = saves.snapshot(e, "x")
    before = json.dumps(state)
    live(e, 200)
    live(twin, 200)
    same(e.world, twin.world)
    assert json.dumps(state) == before and info["tick"] == 200
    assert not np.array_equal(arrays[state["world"]["growth"]["v"]], e.world.growth)


def test_an_unfinished_thought_is_thought_again():
    e = small()
    a, b = list(e.world.agents.values())[:2]
    a.thinking, a.wake = True, False
    b.thinking, b.wake, b.sleeping_until = True, False, 500
    w = round_trip(e).world
    assert not w.agents[a.id].thinking and w.agents[a.id].wake
    assert not w.agents[b.id].thinking and not w.agents[b.id].wake and w.agents[b.id].writing_at_sleep
    assert a.thinking  # the running world is left alone


def test_saves_from_older_and_changed_versions_still_load():
    e = small(**{"deer.food": 5.0, "agents.llm_url": "http://elsewhere/"})
    info, state, arrays = saves.snapshot(e, "old")
    first = state["world"]["agents"]["A1"]["v"]
    del first["spears"], state["world"]["wolves"], state["world"]["campfire"], state["world"]["cfg"]["wolves"], state["world"]["cfg"]["deer"]["run"]
    first["a_field_of_the_past"] = 1
    saves.write(saves.path_for("old"), info, state, arrays)
    w = saves.read(saves.path_for("old"), load()).world
    assert w.agents["A1"].spears == 0 and w.wolves == {} and w.campfire.shape == w.elev.shape
    assert w.cfg["wolves"] == load()["wolves"] and w.cfg["deer"]["run"] == load()["deer"]["run"]
    assert w.cfg["deer"]["food"] == 5.0 and w.cfg["agents"]["llm_url"] == load()["agents"]["llm_url"]
    engine = Engine(w, SYSTEMS)
    live(engine, 20)


def test_soil_water_of_older_worlds_creeps_too_and_no_more_sinks_than_now():
    for drain, then in ((0.0003, load()["climate"]["soil_drain"]), (0.002, 0.002)):  # what somebody has chosen stays
        info, state, arrays = saves.snapshot(small(**{"climate.soil_drain": drain}), "dry")
        del state["world"]["cfg"]["ground"]["creep"], state["world"]["cfg"]["ground"]["creep_slope"]
        saves.write(saves.path_for("dry"), info, state, arrays)
        cfg = saves.read(saves.path_for("dry"), load()).world.cfg
        assert cfg["climate"]["soil_drain"] == then and cfg["ground"]["creep"] == load()["ground"]["creep"]


def test_soil_of_older_worlds_recovers_as_fast_as_now():
    for before, then in ((0.00005, load()["plants"]["fertility_recovery"]), (0.0001, 0.0001)):  # what somebody has chosen stays
        info, state, arrays = saves.snapshot(small(**{"plants.fertility_recovery": before}), "tired")
        cfg = state["world"]["cfg"]
        cfg = cfg if "time" in cfg else cfg["v"]
        del cfg["rates"], cfg["lengths"]  # there weren't any then
        saves.write(saves.path_for("tired"), info, state, arrays)
        assert saves.read(saves.path_for("tired"), load()).world.cfg["plants"]["fertility_recovery"] == then


def test_names_and_broken_files(folder):
    for bad in ("", "../x", "a/b", ".hidden", "x" * 61, "a\\b", "ends."):
        with pytest.raises(saves.SaveError):
            saves.path_for(bad)
    assert saves.path_for("  My  world, day 3.4 ").name == "My world, day 3.4.npz" and saves.path_for("Grüne Insel").parent == folder
    (folder / "broken.npz").write_bytes(b"not a save")
    with pytest.raises(saves.SaveError, match="can't be read"):
        saves.read(saves.path_for("broken"), load())
    with pytest.raises(saves.SaveError, match="no save called"):
        saves.read(saves.path_for("nothing"), load())
    e = small()
    saves.write(saves.path_for("good"), *saves.snapshot(e, "good"))
    assert [s["name"] for s in saves.listing()] == ["good"] and saves.listing()[0]["alive"] == 6
    assert not list(folder.glob(".*"))


def test_what_cannot_be_saved_is_an_error_not_a_gap():
    e = small()
    e.world.agents["A1"].plan = {"kind": object()}
    with pytest.raises(TypeError):
        saves.snapshot(e, "x")


async def answer(ws, *kinds):
    """The next message of one of these kinds."""
    while True:
        msg = await asyncio.wait_for(ws.receive(), timeout=10)
        if msg.type == aiohttp.WSMsgType.TEXT and (data := json.loads(msg.data))["type"] in kinds:
            return data


def serve(engine, talk, **kw):
    async def run():
        client = TestClient(TestServer(make_app(engine, **kw)))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            await talk(ws)
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_the_server_saves_and_loads(folder):
    e = small(**{"agents.enabled": True, "agents.llm_url": "http://127.0.0.1:9/none"})
    live(e, 100)
    e.emit("said", agent="A1", x=1, y=1, text="before the save", to=[], heard_by=[])
    tick = e.world.tick

    async def talk(ws):
        assert (await answer(ws, "saves"))["saves"] == []
        e.chronicler.reports.append({"text": "a report", "from_tick": 0, "to_tick": 1, "day": 0, "seconds": 1})
        await ws.send_json({"type": "save", "name": "first"})
        assert [s["name"] for s in (await answer(ws, "saves"))["saves"]] == ["first"]
        assert (await answer(ws, "save_state"))["saved"] == "first"
        await ws.send_json({"type": "save", "name": "first"})
        assert (await answer(ws, "save_state"))["exists"] == "first"
        await ws.send_json({"type": "save", "name": "../first"})
        assert "a name has" in (await answer(ws, "save_state"))["problem"]
        live(e, 50)
        e.world.cfg["deer"]["food"] = 1.0
        e.chronicler.reports.clear()
        old = e.world
        e.running = True
        await ws.send_json({"type": "load", "name": "first"})
        assert (await answer(ws, "meta"))["seed"] == 42
        params = await answer(ws, "params")
        assert next(p["value"] for p in params["params"] if (p["section"], p["key"]) == ("deer", "food")) == 8.0
        assert (await answer(ws, "chat"))["lines"][-1]["text"] == "before the save"
        assert (await answer(ws, "chronicle"))["reports"][0]["text"] == "a report"
        assert (await answer(ws, "save_state"))["loaded"] == "first"
        assert e.world is not old and e.world.tick == tick and not e.running
        (folder / "broken.npz").write_bytes(b"?")
        now = e.world
        await ws.send_json({"type": "load", "name": "broken"})
        assert "can't be read" in (await answer(ws, "save_state"))["problem"] and e.world is now
        await ws.send_json({"type": "save", "name": ""})
        assert (await answer(ws, "save_state"))["saved"] == "seed 42, day 0.4"
        e.world.agents["A1"].plan = {"kind": object()}
        await ws.send_json({"type": "save", "name": "bad"})
        assert "can't save a object" in (await answer(ws, "save_state"))["problem"] and not e.hold
        assert "bad" not in [s["name"] for s in saves.listing()]

    serve(e, talk)


def test_a_save_can_be_deleted_and_nothing_else(folder):
    e = small()

    async def talk(ws):
        assert (await answer(ws, "saves"))["deletes"] is True
        for name in ("one", "two"):
            await ws.send_json({"type": "save", "name": name})
            await answer(ws, "save_state")
        (folder / "notes.txt").write_text("mine")
        tick = e.world.tick
        await ws.send_json({"type": "delete_save", "name": "one"})
        assert [s["name"] for s in (await answer(ws, "saves"))["saves"]] == ["two"]  # everybody is told
        assert (await answer(ws, "save_state"))["deleted"] == "one"
        await ws.send_json({"type": "delete_save", "name": "one"})
        assert "there is no save called “one”" in (await answer(ws, "save_state"))["problem"]
        for wrong in ("../two", "", "notes.txt"):
            await ws.send_json({"type": "delete_save", "name": wrong})
            assert (await answer(ws, "save_state"))["problem"]
        assert sorted(p.name for p in folder.iterdir()) == ["notes.txt", "two.npz"] and e.world.tick == tick

    serve(e, talk)


def test_a_save_waits_for_thoughts_and_starts_no_new_ones():
    e = small()

    async def talk(ws):
        asked, go = [], asyncio.Event()

        async def llm(messages, options):
            asked.append(e.world.tick)
            await go.wait()
            return json.dumps({"thought": "I wait", "action": "wait"}), {"prompt_tokens": 100, "completion_tokens": 10}

        e.runtime.llm = llm
        e.runtime._write_log = lambda entry: None
        e.running = True
        while len(asked) < 6:
            await asyncio.sleep(0.01)
        await ws.send_json({"type": "save", "name": "thinking"})
        await asyncio.sleep(0.2)
        assert e.hold and not saves.listing()
        go.set()
        assert (await answer(ws, "save_state"))["saved"] == "thinking"
        w = saves.read(saves.path_for("thinking"), load()).world
        assert w.tick == 0 and len(w.intents) == 6 and not any(a.thinking or a.wake for a in w.agents.values())
        assert all(a.last_thought == "" and a.calls == 1 for a in w.agents.values())
        while e.world.tick < 5:  # and then it goes on
            await asyncio.sleep(0.01)

    e.speed = 0
    serve(e, talk)


def test_starting_from_a_save():
    e = small(**{"agents.enabled": False})
    live(e, 30)
    e.emit("said", agent="A1", x=1, y=1, text="still here", to=[], heard_by=[])
    saves.write(saves.path_for("start"), *saves.snapshot(e, "start"))
    loaded = saves.read(saves.path_for("start"), load())
    engine = Engine(loaded.world, SYSTEMS)

    async def talk(ws):
        assert (await answer(ws, "chat"))["lines"][0]["text"] == "still here"
        assert engine.world.tick == 30

    serve(engine, talk, base_cfg=load(), loaded=loaded)


def test_agents_from_before_there_were_looks_get_some_and_children_take_after_their_parents(folder):
    from tonglands.agents.genome import LOOKS
    e = small()
    a, b, child = (e.world.agents[k] for k in ("A1", "A2", "A3"))
    child.parents, child.born = ["A1", "A2"], 0
    kept = dict(b.genome)
    for agent in e.world.agents.values():
        if agent is not b:
            agent.genome = {k: v for k, v in agent.genome.items() if k not in LOOKS}
    saves.write(saves.path_for("old"), *saves.snapshot(e, "old"))
    first, again = (saves.read(saves.path_for("old"), e.world.cfg).world for _ in range(2))
    assert all(set(LOOKS) <= set(x.genome) for x in first.agents.values())
    assert first.agents["A2"].genome == kept
    assert {k: x.genome for k, x in first.agents.items()} == {k: x.genome for k, x in again.agents.items()}  # the same every time
    assert first.agents["A1"].genome["shape_top"] != first.agents["A4"].genome["shape_top"]
    assert {k: v for k, v in first.agents["A1"].genome.items() if k not in LOOKS} == a.genome
    assert first.rng.bit_generator.state == e.world.rng.bit_generator.state


def test_autosave_stays_off_until_switched_on_and_then_writes_one_file_over_and_over(folder):
    async def run():
        saves.autosaves(False)
        e = small(**{"autosave.minutes": 0.0})
        e.running = False
        async with TestClient(TestServer(make_app(e))) as client:
            ws = await client.ws_connect("/ws")
            assert (await answer(ws, "autosave"))["on"] is False
            e.step()
            await asyncio.sleep(1.3)
            assert saves.listing() == []
            await ws.send_json({"type": "autosave", "on": True})
            while "at" not in (state := await answer(ws, "autosave")):
                pass
            assert state["on"] and state["tick"] == e.world.tick
            name = saves.listing()[0]["name"]
            assert name == f"autosave, seed {e.world.cfg['world']['seed']}, 64 x 64"
            written = (folder / f"{name}.npz").stat().st_mtime_ns
            await asyncio.sleep(1.3)
            assert (folder / f"{name}.npz").stat().st_mtime_ns == written  # nothing has happened since
            e.step()
            while (state := await answer(ws, "autosave")).get("tick") != e.world.tick:
                pass
            assert len(saves.listing()) == 1 and saves.listing()[0]["tick"] == e.world.tick
            await ws.send_json({"type": "autosave", "on": False})
            assert (await answer(ws, "autosave"))["on"] is False
            last = e.world.tick
            e.step()
            await asyncio.sleep(1.3)
        assert saves.listing()[0]["tick"] == last  # nor when it stops
    asyncio.run(run())


def test_autosave_stays_on_and_saves_when_tonglands_stops(folder):
    async def run():
        saves.autosaves(True)
        e = small()
        e.running = False
        async with TestClient(TestServer(make_app(e))) as client:
            ws = await client.ws_connect("/ws")
            assert (await answer(ws, "autosave"))["on"] is True
            await asyncio.sleep(0.1)
            e.step()
        assert [s["tick"] for s in saves.listing()] == [e.world.tick]
        again = small()  # looked at only: that isn't worth writing over the old one
        again.running = False
        async with TestClient(TestServer(make_app(again))) as client:
            await client.ws_connect("/ws")
            await asyncio.sleep(0.1)
        assert [s["tick"] for s in saves.listing()] == [e.world.tick]
    asyncio.run(run())


def test_autosave_that_fails_is_told_and_nothing_stops(monkeypatch):
    def full(*_):
        raise OSError(28, "No space left on device")

    async def run():
        monkeypatch.setattr(saves, "write", full)
        e = small()
        e.running = False
        async with TestClient(TestServer(make_app(e))) as client:
            ws = await client.ws_connect("/ws")
            await ws.send_json({"type": "autosave", "on": True})
            while "problem" not in (state := await answer(ws, "autosave")):
                pass
            assert state["problem"] == "No space left on device"
    asyncio.run(run())

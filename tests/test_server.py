import asyncio
import copy
import json

import aiohttp
from aiohttp.test_utils import TestClient, TestServer

from tonglands import saves
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.host import Host, fresh_world, load_world, world_meta
from tonglands.server import make_app
from tonglands.systems import SYSTEMS
from tonglands.systems.climate import settle
from tonglands.terrain import generate


async def _next_meta(ws):
    while True:
        msg = await asyncio.wait_for(ws.receive(), timeout=10)  # fail, don't hang
        if msg.type == aiohttp.WSMsgType.TEXT:
            data = json.loads(msg.data)
            if data["type"] == "meta":
                return data


def test_reset_regenerates_the_world_and_informs_viewers():
    async def run():
        world = generate(load(overrides={"world.width": 64, "world.height": 64, "climate.settle_days": 0.0}))
        engine = Engine(world, SYSTEMS)
        client = TestClient(TestServer(make_app(engine)))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            assert (await _next_meta(ws))["seed"] == 42
            for _ in range(5):
                engine.step()
            await ws.send_str(json.dumps({"type": "control", "action": "reset", "seed": 7}))
            meta = await _next_meta(ws)
            assert meta["seed"] == 7
            assert engine.world is not world
            assert engine.world.tick == 60 and not engine.running  # 6:00
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_a_new_viewer_gets_what_was_said_before():
    async def run():
        world = generate(load(overrides={"world.width": 64, "world.height": 64}))
        engine = Engine(world, SYSTEMS)
        engine.emit("said", agent="A1", x=1, y=1, text="hello", to=[], heard_by=["A2"])
        engine.emit("ate", agent="A1", x=1, y=1, what="fruit", amount=0.5)
        client = TestClient(TestServer(make_app(engine)))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            while True:
                msg = await asyncio.wait_for(ws.receive(), timeout=10)
                if msg.type == aiohttp.WSMsgType.TEXT and json.loads(msg.data)["type"] == "chat":
                    lines, events = json.loads(msg.data)["lines"], json.loads(msg.data)["events"]
                    break
            assert [(x["kind"], x["agent"]) for x in events] == [("ate", "A1")]  # speech is in the chat already
            assert [(x["agent"], x["text"], x["heard_by"]) for x in lines] == [("A1", "hello", ["A2"])]
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_the_look_is_read_anew_from_the_config_and_never_comes_from_a_save(tmp_path):
    from tonglands.config import DEFAULT_CONFIG, load
    from tonglands.saves import merged

    path = tmp_path / "mine.toml"
    path.write_text(DEFAULT_CONFIG.read_text())
    cfg = load(path)
    usual = cfg["view"]["grass"]
    assert usual != 12 and 0 < cfg["view"]["grass_height"] < 1
    engine = Engine(generate({**cfg, "world": {**cfg["world"], "width": 32, "height": 32}}), SYSTEMS)
    host = Host(engine, cfg, config=path)
    assert world_meta(host)["look"]["grass"] == usual
    path.write_text(path.read_text().replace(f"\ngrass = {usual}", "\ngrass = 12"))
    assert world_meta(host)["look"]["grass"] == 12
    path.write_text("[view\ngrass = ")  # being edited
    assert world_meta(host)["look"]["grass"] == usual
    assert merged(cfg, {"view": {"grass": 3}, "world": {"seed": 5}})["view"]["grass"] == usual


def test_a_new_world_can_have_another_size_and_a_seed_with_land():
    async def run():
        engine = Engine(generate(load(overrides={"world.width": 64, "world.height": 64, "climate.settle_days": 0.0})), SYSTEMS)
        app = make_app(engine)
        client = TestClient(TestServer(app))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            await _next_meta(ws)
            for size, real in ((96, 96), (51, 51), (4, 16), (9999, 256)):
                await ws.send_str(json.dumps({"type": "control", "action": "reset", "seed": 42, "size": size}))
                meta = await _next_meta(ws)
                assert (meta["width"], meta["height"], meta["seed"]) == (real, real, 42) and engine.world.w == real
            # Small worlds usually have land; here chance rules, as if there were much more sea.
            app["host"].base_cfg["terrain"].update({"small_land": -0.1, "small_chance": 0.4})
            await ws.send_str(json.dumps({"type": "control", "action": "reset", "size": 32}))
            await _next_meta(ws)
            ocean = next(s for s in range(100, 200) if not len(fresh_world({**engine.world.cfg, "world": {**engine.world.cfg["world"], "seed": s}}).agents))
            await ws.send_str(json.dumps({"type": "control", "action": "reset", "seed": ocean}))
            assert (await _next_meta(ws))["seed"] == ocean and not engine.world.agents  # that very one was wanted
            await ws.send_str(json.dumps({"type": "control", "action": "reset", "seed": ocean, "any": True}))
            assert (await _next_meta(ws))["seed"] != ocean and len(engine.world.agents) == 6
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_a_new_world_begins_in_the_morning_or_when_one_wants():
    async def run():
        engine = Engine(generate(load(overrides={"world.width": 64, "world.height": 64, "climate.settle_days": 0.0})), SYSTEMS)
        client = TestClient(TestServer(make_app(engine)))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            assert (await _next_meta(ws))["starts"] == 6
            for hour, tick in ((None, 60), (18.5, 185), (None, 185), (8.25, 83), (0, 0), (24, 0), (23.999, 0)):  # without one, as this world began
                await ws.send_str(json.dumps({"type": "control", "action": "reset", "seed": 42, **({} if hour is None else {"hour": hour})}))
                meta = await _next_meta(ws)
                w = engine.world
                assert w.tick == tick and w.time_of_day == tick / 240 and meta["starts"] == 6
                assert meta["began"] == tick and engine.chronicler.last_tick == tick
                assert w.agents and all(a.born < tick and a.idle_since == tick for a in w.agents.values())
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_the_hour_shows_in_the_world_it_begins_with():
    cfg = load(overrides={"world.width": 64, "world.height": 64})
    night, noon = generate(cfg, 3), generate(cfg, 14)
    assert noon.temperature.mean() > night.temperature.mean() + 3
    assert (noon.elev == night.elev).all() and (noon.veg == night.veg).all()  # the land is the same
    e = Engine(noon, SYSTEMS)
    e.step()
    assert abs(noon.time_of_day - 14 / 24) < 0.005


def test_a_new_world_begins_under_a_sky_that_has_had_time():

    cfg = load(overrides={"world.width": 32, "world.height": 32, "time.start": 6.0})
    clouds = []
    for seed in range(8):
        w = fresh_world({**cfg, "world": {**cfg["world"], "seed": seed}})
        assert w.tick == 60 and w.time_of_day == 0.25 and len(w.agents) == 6
        clouds.append(float((w.cloud > 0.3 * cfg["climate"]["rain_threshold"]).mean()))
    assert sum(c > 0.05 for c in clouds) >= 3 and sum(c < 0.9 for c in clouds) >= 4  # some of them are dry landscapes, and one may be overcast
    bare = generate(cfg, 6)
    before = float((bare.water + bare.soil + bare.vapour + bare.cloud).sum(dtype="float64"))
    settle(bare, 0.5)
    assert abs(float((bare.water + bare.soil + bare.vapour + bare.cloud).sum(dtype="float64")) - before) < before * 1e-3


def test_the_guide_gets_its_numbers_from_this_world():
    import re
    from pathlib import Path

    from tonglands.host import guide_facts

    cfg = load()
    facts = guide_facts(cfg)
    assert facts["shelter"] == cfg["shelter"]["wood_needed"] and facts["year"] == cfg["year"]["days"]
    assert guide_facts(load(overrides={"wolves.enabled": False}))["snarls"] is False
    page = (Path(__file__).parents[1] / "frontend/src/ui/chapters.ts").read_text()
    asked = re.search(r"interface GuideFacts \{(.*?)\n\}", page, re.S)[1]
    assert set(re.findall(r"^  (\w+): ", asked, re.M)) == set(facts)


def test_a_new_world_begins_with_as_many_beings_as_one_wants_but_never_too_many():
    async def run():
        engine = Engine(generate(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "agents.count": 5, "life.max_population": 30})), SYSTEMS)
        client = TestClient(TestServer(make_app(engine)))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            assert (await _next_meta(ws))["founders"] == 5
            # Without a number as many as before. At most half the cells along a side, and never more than the sky puts up with.
            for size, count, lived in ((48, None, 5), (48, 12, 12), (None, None, 12), (48, 99, 24), (32, 24, 16), (16, 0, 1), (64, 99, 30)):
                await ws.send_str(json.dumps({"type": "control", "action": "reset", "seed": 42, "any": True, **({} if size is None else {"size": size}), **({} if count is None else {"count": count})}))
                meta = await _next_meta(ws)
                assert len(engine.world.agents) == lived, (size, count)
                assert meta["founders"] == 5  # what the config says, not this world
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_a_new_world_has_the_settings_of_the_config_and_not_those_of_an_old_save(tmp_path, monkeypatch):
    """Once somebody had the limits of sight the wrong way round, corrected them, and still every new world had them as they were."""
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    small = {"world.width": 64, "world.height": 64, "climate.settle_days": 0.0, "agents.count": 6}
    wrong = load(overrides=small)
    wrong["genes"]["sight"].update(mean=18, spread=0.3, min=22, max=14)
    saves.write(tmp_path / "old.npz", *saves.snapshot(Engine(fresh_world(wrong), SYSTEMS), "old"))
    right = load(overrides=small)
    right["genes"]["sight"].update(mean=18, spread=0.3, min=14, max=22)

    async def run():
        engine = Engine(fresh_world(copy.deepcopy(right)), SYSTEMS)
        app = make_app(engine, right)
        client = TestClient(TestServer(app))
        await client.start_server()

        async def anew():
            await ws.send_str(json.dumps({"type": "control", "action": "reset", "seed": 5}))
            assert (await _next_meta(ws))["seed"] == 5
            return engine.world

        try:
            ws = await client.ws_connect("/ws")
            await _next_meta(ws)
            await ws.send_str(json.dumps({"type": "set_param", "section": "climate", "key": "base_temp", "value": 3}))
            while engine.world.cfg["climate"]["base_temp"] != 3:  # until it has arrived
                await asyncio.sleep(0.01)
            await load_world(app["host"], "old")
            assert {a.genome["sight"] for a in engine.world.agents.values()} == {14}  # what it was made with, it keeps
            await _next_meta(ws)
            w = await anew()
            assert w.cfg["genes"]["sight"]["min"] == 14 and len({a.genome["sight"] for a in w.agents.values()}) > 1
            assert w.cfg["climate"]["base_temp"] == right["climate"]["base_temp"] != 3  # that was for the world before the save
            # What is tuned from now on goes along, until one goes back to the defaults.
            await ws.send_str(json.dumps({"type": "set_param", "section": "climate", "key": "base_temp", "value": 4}))
            await ws.send_str(json.dumps({"type": "set_param", "section": "time", "key": "ticks_per_hour", "value": 5}))
            w = await anew()
            assert w.cfg["climate"]["base_temp"] == 4 and w.cfg["time"]["day_ticks"] == 120
            await ws.send_str(json.dumps({"type": "default_params"}))
            w = await anew()
            assert w.cfg["climate"]["base_temp"] == right["climate"]["base_temp"] and w.cfg["time"]["day_ticks"] == 240
            assert app["host"].base_cfg["climate"]["base_temp"] == right["climate"]["base_temp"]
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())

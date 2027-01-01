"""How hard life is: one slider between easy and hard, with the usual settings exactly in the middle."""

import asyncio
import copy
import json

import aiohttp
import pytest
from aiohttp.test_utils import TestClient, TestServer

from tonglands import difficulty, saves, tuning
from tonglands.config import ROOT, load
from tonglands.engine import Engine
from tonglands.server import fresh_world, make_app
from tonglands.systems import SYSTEMS

SMALL = {"world.width": 32, "world.height": 32, "climate.settle_days": 0.0}


def at(level, base=None):
    base = base or load()
    cfg = copy.deepcopy(base)
    difficulty.put(cfg, base, level)
    return cfg, base


def test_the_middle_is_the_config_and_the_ends_are_what_it_says():
    cfg, base = at(0.5)
    assert cfg == base and difficulty.names(base)
    for level, end in ((0, "easy"), (1, "hard")):
        cfg, _ = at(level)
        for name, value in base["difficulty"][end].items():
            assert tuning.get(cfg, *name.rsplit(".", 1)) == pytest.approx(value), name
    assert difficulty.level(at(7)[0]) == 1 and difficulty.level(at(-7)[0]) == 0


def test_it_goes_in_a_straight_line_and_in_the_program_as_well():
    cfg, base = at(0.75)
    base["difficulty"]["hard"]["agents.metabolism"] = 3 * tuning.get(base, "agents", "metabolism")
    difficulty.put(cfg, base, 0.75)
    assert cfg["rates"]["agents"]["metabolism"] == pytest.approx(2 * base["rates"]["agents"]["metabolism"]) and cfg["agents"]["metabolism"] == pytest.approx(2 * base["agents"]["metabolism"])


def test_the_real_config_gets_harder_step_by_step_and_makes_sense():
    base = load(ROOT / "config" / "default.toml")
    assert difficulty.wrong(base) == [] and set(base["difficulty"]["easy"]) == set(base["difficulty"]["hard"])
    for name in difficulty.names(base):
        steps = [difficulty.value(base, name, level / 10) for level in range(11)]
        assert steps in (sorted(steps), sorted(steps, reverse=True)) and steps[0] != steps[5] != steps[10], name
        _, low, high, _ = tuning.SPEC[tuple(name.rsplit(".", 1))]
        assert low <= min(steps) and max(steps) <= high, name


def test_what_stands_at_one_end_only_stays_usual_towards_the_other_and_nonsense_is_told():
    base = load()
    base["difficulty"] = {"level": 0.5, "easy": {"wolves.bite": 100}, "hard": {}}
    usual = base["wolves"]["bite"]
    assert difficulty.value(base, "wolves.bite", 1) == usual and difficulty.value(base, "wolves.bite", 0) == 100
    base["difficulty"]["hard"] = {"wolves.teeth": 3, "wolves.bite": "much"}
    assert difficulty.wrong(base) == ["[difficulty] wolves.teeth is nothing that can be tuned", "[difficulty] wolves.bite must be a number"]
    del base["difficulty"]  # an older config
    assert difficulty.names(base) == [] and "difficulty" not in tuning.describe(base, base)


def test_only_what_was_changed_by_hand_counts_as_changed():
    cfg, base = at(0.8)
    told = tuning.describe(cfg, base)
    off = lambda t: [p["key"] for p in t["params"] if abs(p["value"] - p["default"]) > 1e-6 * abs(p["default"])]
    assert off(told) == [] and told["difficulty"]["level"] == 0.8 and told["difficulty"]["by_hand"] == 0 and len(told["difficulty"]["sets"]) == len(difficulty.names(base))
    tuning.apply(cfg, "wolves", "bite", 111)
    told = tuning.describe(cfg, base)
    assert off(told) == ["bite"] and told["difficulty"]["by_hand"] == 1
    tuning.apply(cfg, "climate", "base_temp", 9)  # has nothing to do with it, and stays
    difficulty.put(cfg, base, 0.2)
    assert difficulty.by_hand(cfg, base) == [] and cfg["climate"]["base_temp"] == 9
    tuning.defaults(cfg, base)
    assert cfg == base


def test_written_down_it_is_not_made_harder_twice(tmp_path):
    file = tmp_path / "tuned.toml"
    cfg, base = at(0.9)
    file.write_text(tuning.to_toml(cfg, base))
    again = load(file)
    assert difficulty.level(again) == 0.9 and tuning.get(again, "wolves", "bite") == base["wolves"]["bite"]
    assert at(0.9, again)[0]["wolves"]["bite"] == cfg["wolves"]["bite"]
    # With something changed by hand, what there is now is the middle from now on.
    tuning.apply(cfg, "wolves", "bite", 111)
    file.write_text(tuning.to_toml(cfg, base))
    again = load(file)
    assert difficulty.level(again) == 0.5 and again["wolves"]["bite"] == 111 and again["agents"]["food_energy"] == cfg["agents"]["food_energy"]


def test_a_world_keeps_how_hard_it_is_and_the_next_one_begins_like_it(tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    base = load(overrides=SMALL)

    async def run():
        engine = Engine(fresh_world(copy.deepcopy(base)), SYSTEMS)
        app = make_app(engine, base)
        client = TestClient(TestServer(app))
        await client.start_server()

        async def told(kind):
            while True:
                msg = await asyncio.wait_for(ws.receive(), 10)
                if msg.type == aiohttp.WSMsgType.TEXT and (m := json.loads(msg.data))["type"] == kind:
                    return m

        try:
            ws = await client.ws_connect("/ws")
            assert (await told("params"))["difficulty"]["level"] == 0.5
            await ws.send_json({"type": "set_param", "section": "wolves", "key": "bite", "value": 111})
            assert (await told("params"))["difficulty"]["by_hand"] == 1
            await ws.send_json({"type": "set_param", "section": "climate", "key": "base_temp", "value": 9})
            await told("params")
            await ws.send_json({"type": "set_param", "section": "difficulty", "key": "level", "value": 1})
            assert (await told("params"))["difficulty"] | {"sets": 0} == {"level": 1, "default": 0.5, "sets": 0, "by_hand": 0}
            hard = base["difficulty"]["hard"]["wolves.bite"]
            assert engine.world.cfg["wolves"]["bite"] == hard and app["host"].base_cfg["wolves"]["bite"] != hard
            await ws.send_json({"type": "control", "action": "reset", "seed": 5})
            await told("meta")
            cfg = engine.world.cfg
            assert cfg["world"]["seed"] == 5 and difficulty.level(cfg) == 1 and cfg["wolves"]["bite"] == hard and cfg["climate"]["base_temp"] == 9
            saves.write(tmp_path / "a.npz", *saves.snapshot(engine, "a"))
            # The ends are those of the present config, how hard it is that of the world.
            other = copy.deepcopy(base)
            other["difficulty"]["hard"]["wolves.bite"] = 777
            back = saves.read(tmp_path / "a.npz", other).world.cfg
            assert difficulty.level(back) == 1 and back["wolves"]["bite"] == hard and back["difficulty"]["hard"]["wolves.bite"] == 777
            await ws.send_json({"type": "default_params"})
            await asyncio.sleep(0.2)
            assert difficulty.level(cfg) == 0.5 and cfg["wolves"]["bite"] == base["wolves"]["bite"]
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_a_save_from_before_is_in_the_middle(tmp_path):
    e = Engine(fresh_world(load(overrides=SMALL)), SYSTEMS)
    info, state, arrays = saves.snapshot(e, "old")
    cfg = state["world"]["cfg"]
    del (cfg if "time" in cfg else cfg["v"])["difficulty"]
    saves.write(tmp_path / "old.npz", info, state, arrays)
    assert difficulty.level(saves.read(tmp_path / "old.npz", load()).world.cfg) == 0.5

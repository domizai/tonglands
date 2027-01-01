"""How long a tick is, and that the calendar goes on when somebody changes it."""

import asyncio
import json

import pytest
from aiohttp.test_utils import TestClient, TestServer

from tonglands import saves, tuning
from tonglands.agents.knowledge import CHAPTERS
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.leap import leap
from tonglands.server import fresh_world, make_app
from tonglands.systems import SYSTEMS
from tonglands.systems.clock import days, keeping_time


def world(**over):
    return fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "agents.attempts_file": "", "agents.failures_file": "", **over}))


def test_a_tick_is_six_minutes_and_a_night_six_hours():
    cfg = load()
    assert cfg["time"]["day_ticks"] == 240 and cfg["agents"]["sleep_ticks"] == 60
    hour = load(overrides={"time.ticks_per_hour": 1})
    assert hour["time"]["day_ticks"] == 24 and hour["agents"]["sleep_ticks"] == 6
    assert (cfg["campfire"]["wet_after"], cfg["campfire"]["dry_after"]) == (25, 60)  # showers get shorter with the day
    assert "burns for about 20 hours" in CHAPTERS["fire"][0](cfg) and "burns for about 20 hours" in CHAPTERS["fire"][0](hour)  # however many ticks that is


@pytest.mark.parametrize("minutes", [1, 1.2, 7, 60])
def test_the_clock_goes_on_from_where_it_is_when_a_tick_gets_longer_or_shorter(minutes):
    w = world()
    e = Engine(w, [s for s in SYSTEMS if s.__name__ == "advance_clock"])
    for _ in range(500):
        e.step()
    before, tick = days(w), w.tick
    keeping_time(w, lambda: w.cfg["time"].update(ticks_per_hour=60 / minutes))
    assert days(w) == pytest.approx(before) and w.tick == tick  # nobody has got older
    e.step()
    assert days(w) == pytest.approx(before + 1 / w.cfg["time"]["day_ticks"]) and w.time_of_day == pytest.approx(days(w, w.tick - 1) % 1)  # as it was during that tick
    leap(w, 15)
    assert w.time_of_day * 24 == pytest.approx(15, abs=minutes / 60 + 0.01) and days(w) - before < 1.1
    for m in (3, 20, 6):  # as when somebody drags the slider about
        now = days(w)
        keeping_time(w, lambda: w.cfg["time"].update(ticks_per_hour=60 / m))
        assert days(w) == pytest.approx(now)


def test_lightning_does_not_depend_on_how_long_a_day_is(monkeypatch):
    from tonglands.systems import weather

    asked = []
    for minutes in (1.2, 6, 60):
        w = world(**{"time.ticks_per_hour": 60 / minutes})
        w.rng = type("Dice", (), {"poisson": lambda self, n: asked.append(n) or 0})()
        weather.lightning(w, None)
    assert asked[0] == asked[1] == asked[2] > 0


def test_a_viewer_changes_it_and_is_told():
    async def run():
        e = Engine(world(), SYSTEMS)
        e.running = False
        async with TestClient(TestServer(make_app(e))) as client:
            ws = await client.ws_connect("/ws")
            await ws.send_json({"type": "set_param", "section": "time", "key": "ticks_per_hour", "value": 5})
            for _ in range(60):
                msg = await asyncio.wait_for(ws.receive(), 5)
                if isinstance(msg.data, str) and (m := json.loads(msg.data))["type"] == "params":
                    p = next(p for p in m["params"] if p["key"] == "ticks_per_hour")
                    if p["value"] == 5:
                        break
            assert p["min"] == 1 and p["max"] == 60 and p["default"] == 10
            s = e.status()
            assert s["day_ticks"] == 120 and (s["tick"] + s["clock_shift"]) / 120 == 0.25
            await ws.send_json({"type": "default_params"})
            await asyncio.sleep(0.3)
            assert e.status()["day_ticks"] == 240 and e.status()["clock_shift"] == 0
    asyncio.run(run())


def test_an_older_save_keeps_its_time_and_settings_written_down_come_back(tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    w = world(**{"time.day_ticks": 1200})
    w.tick = 1500
    e = Engine(w, SYSTEMS)
    info, state, arrays = saves.snapshot(e, "old")
    del state["world"]["clock_shift"], state["world"]["cfg"]["time"]["ticks_per_hour"], state["world"]["cfg"]["lengths"], state["world"]["cfg"]["agents"]["sleep_hours"]
    saves.write(saves.path_for("old"), info, state, arrays)
    old = saves.read(saves.path_for("old"), load()).world
    assert old.cfg["time"]["day_ticks"] == 1200 and old.cfg["time"]["ticks_per_hour"] == 50 and old.cfg["agents"]["sleep_ticks"] == 300 and days(old) == 1.25
    keeping_time(old, lambda: tuning.apply(old.cfg, "time", "ticks_per_hour", 10))
    assert old.cfg["time"]["day_ticks"] == 240 and days(old) == 1.25
    file = tmp_path / "tuned.toml"
    file.write_text(tuning.to_toml(old.cfg))
    again = load(file)
    assert again["time"]["day_ticks"] == 240 and again["agents"]["sleep_ticks"] == 60

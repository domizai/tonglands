"""Winter takes energy, and Mellows give less meat: whoever has put nothing aside gets into trouble."""

import pytest

from tonglands.agents.body import Agent, cold_costs, cold_drain
from tonglands.agents.knowledge import _winter, winter_day
from tonglands.agents.perception import perceive
from tonglands.config import ROOT, load
from tonglands.systems import seasons
from tonglands.systems.deer import Deer, die, meat
from tonglands.terrain import generate


def scene(**over):
    w = generate(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "wolves.enabled": False, **over}))
    a = Agent(id="Ann", x=20, y=20, energy=8000, wake=False)
    w.agents = {"Ann": a}
    w.elev[:], w.water[:], w.rain[:], w.veg[:] = 1.0, 0.0, 0.0, 0
    w.deer = {}
    return w, a


def test_frost_costs_far_more_than_a_cool_night():
    ac = load()["agents"]
    assert cold_costs(ac, 12.0) == cold_costs(ac, 25.0) == 0
    cool, frost = cold_costs(ac, 9.0), cold_costs(ac, -3.0)
    assert frost > 10 * cool  # five times the degrees
    w, a = scene()
    w.time_of_day, w.temperature[:] = 0.5, -3.0
    assert cold_drain(w, a) == pytest.approx(frost)
    w.shelter[20, 20] = 1.0
    assert cold_drain(w, a) < 0.1 * frost


def test_a_day_outdoors_in_winter_takes_about_what_was_measured_and_the_text_says_so():
    cfg = load(ROOT / "config" / "default.toml")  # the numbers as they really are
    out, inside = winter_day(cfg, 0.0), winter_day(cfg, cfg["shelter"]["warmth"])
    assert 1300 < out < 1900 and inside < 0.1 * out  # twelve worlds: about 1500 to 1700
    assert f"about {round(out, -2):.0f} energy a day outdoors, and hardly any in a solid shelter" in _winter(cfg)
    assert "Mellows get thin too" in _winter(cfg) and "Mellows" not in _winter(load(overrides={"deer.enabled": False}))


def test_mellows_are_thinnest_when_winter_ends_and_fat_again_in_summer():
    w, a = scene()
    d = Deer(number=1, x=24, y=20, herd=0, born=-9000, lifespan=99999)
    w.deer = {d.number: d}
    full = w.cfg["deer"]["food"]
    by = {}
    for tenth in range(80):
        w.year_shift = tenth / 10
        by[round(seasons.phase(w), 3)] = meat(w, d)
    assert max(by.values()) == full and min(by.values()) == pytest.approx(full * (1 - w.cfg["deer"]["thin_in_winter"]), rel=0.02)
    assert abs(min(by, key=by.get) - 0.125) < 0.02
    assert all(m == full for at, m in by.items() if 0.4 < at < 0.85)
    w2 = scene(**{"year.days": 0})[0]
    assert meat(w2, d) == full


def test_one_sees_that_they_are_thin_and_gets_what_one_was_told():
    w, a = scene()
    d = Deer(number=1, x=23, y=20, herd=0, born=-9000, lifespan=99999)
    w.deer = {d.number: d}
    looks = lambda: next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "mellow1").get("looks")
    seasons.turn_to(w, 5)
    assert looks() is None
    w.year_shift += (0.125 - seasons.phase(w)) % 1.0 * seasons.year_days(w)  # the end of winter
    assert looks() == "thin" and "meat for up to 4 meals" in " ".join(perceive(w, a)[0]["self"]["situation"])
    die(w, None, d, "hunted")
    assert d.food == pytest.approx(4, abs=0.6)

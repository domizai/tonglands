"""The year: it gets colder and warmer again, and snow, ice, leaves and fruit follow from that."""

import numpy as np
import pytest

from tonglands import saves
from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent, walkable, water_at
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.systems import SYSTEMS, seasons
from tonglands.systems.climate import climate, temperature
from tonglands.systems.fish import density
from tonglands.systems.ground import scoop
from tonglands.systems.plants import grow_plants
from tonglands.terrain import generate
from tonglands.things import nature

NATURE = [s for s in SYSTEMS if s.__name__ != "agents_tick"]


def turn_to(w, at: float) -> None:
    """To any moment of the year, not only to a day: 0 midwinter, 0.5 midsummer."""
    w.year_shift += ((at - seasons.phase(w) + 0.5) % 1.0 - 0.5) * seasons.year_days(w)


def scene(at: float, *beings, **over):
    """Flat grass with a lake in the west, at a time of the year."""
    w = generate(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "weather.lightning_per_day": 0.0, "deer.enabled": False, "wolves.enabled": False, "time.start": 12.0, **over}))
    w.elev[:], w.water[:], w.top[:], w.structure[:] = 5.0, 0.0, 0, 0
    w.under[0], w.veg[:], w.food[:] = Mat.SOIL, Veg.GRASS, 0
    w.water[:, :8], w.veg[:, :8], w.fish[:, :8] = 1.5, Veg.NONE, 1.0
    w.belts = 0.0
    w.agents = {a.id: a for a in beings}
    turn_to(w, at)
    w.temperature = temperature(w)
    return w


def being(x=8, **kw):
    return Agent(id="Ann", x=x, y=24, energy=9000, wake=False, **kw)


def test_the_year_is_coldest_in_midwinter_and_in_midsummer_as_warm_as_without_one():
    w = scene(0.0)
    assert seasons.season(w) == "winter" and seasons.chill(w) == pytest.approx(w.cfg["year"]["colder"])
    cold = temperature(w).mean()
    turn_to(w, 0.5)
    assert seasons.season(w) == "summer" and seasons.chill(w) == pytest.approx(0, abs=1e-6)
    assert temperature(w).mean() - cold == pytest.approx(w.cfg["year"]["colder"], abs=1e-3)
    names = []
    for k in range(8):
        turn_to(w, k / 8 + 0.01)
        names.append(seasons.season(w))
    assert names == ["winter", "spring", "spring", "summer", "summer", "autumn", "autumn", "winter"]
    w.cfg["year"]["days"] = 0
    assert seasons.season(w) == "" and seasons.chill(w) == 0 and seasons.leaves(w).min() == 1


def test_a_year_lasts_as_many_days_as_it_says():
    w = scene(0.3)
    w.tick += int(2 * w.cfg["time"]["day_ticks"])
    assert seasons.phase(w) == pytest.approx(0.3 + 2 / w.cfg["year"]["days"])


def test_in_the_cold_it_snows_and_the_snow_melts_into_the_ground():
    w = scene(0.0)
    w.cloud[:] = 0.04
    total = w.total_water()
    for _ in range(100):
        climate(w, None)
    land = w.water < 0.01
    assert w.temperature.max() < 5 and w.snow[land & (w.temperature < 0)].min() > 0
    assert w.snow[:, 2:6][~seasons.closed(w)[:, 2:6]].sum() == 0  # open water swallows it
    turn_to(w, 0.5)
    lay = float(w.snow.sum())
    soil = float(w.soil.sum())
    for _ in range(300):
        climate(w, None)
    assert lay > 0 and w.snow.sum() < 1e-3 * lay and w.soil.sum() + w.water.sum() > soil
    assert w.total_water() == pytest.approx(total, rel=1e-4)


def test_still_water_freezes_first_and_ice_carries():
    ann = being()
    w = scene(0.0, ann)
    w.elev[24:, :8] -= np.linspace(0, 6, 24, dtype=np.float32)[:, None]  # a stream that falls
    cold, wet = np.full(w.elev.shape, -4.0, np.float32), w.water > 0.05
    assert not walkable(w, 4, 10) and water_at(w, 4, 10) > 1
    for _ in range(250):
        seasons.freeze(w, cold, wet)
    assert seasons.closed(w)[4:20, 2:6].all() and w.ice[28:44, 2:6].mean() < 0.6 * w.ice[4:20, 2:6].mean()
    assert walkable(w, 4, 10) and water_at(w, 4, 10) == 0 and w.ice[:, 10:].sum() == 0
    assert scoop(w, 4, 10, 0.1) > 0 and density(w, 4, 10) > 0  # as long as it is thin one gets through
    for _ in range(1500):
        seasons.freeze(w, cold, wet)
    assert scoop(w, 4, 10, 0.5) == 0 and density(w, 4, 10) == 0  # then neither to water nor to fish
    assert w.ice.max() <= seasons.ICE_MOST and seasons.too_thick(w, 4, 10)
    for _ in range(900):
        seasons.freeze(w, -cold, wet)
    assert w.ice.sum() == 0 and not walkable(w, 4, 10)


def test_they_are_told_of_season_snow_and_ice():
    ann = being()
    w = scene(0.0, ann)
    w.ice[:, :8], w.snow[:] = 1.5, w.cfg["year"]["deep_snow"]
    sees, ann.targets = perceive(w, ann)
    assert sees["world"]["season"].startswith("winter") and sees["world"]["ground"] == "deep snow lies here"
    assert next(s for s in sees["seen"] if s["id"] == "w1")["ice"].endswith("too thick to fish through it or to take water")
    apply_decision(w, Engine(w, SYSTEMS), ann, {"thought": "", "action": "fish", "target": "w1"})
    assert ann.results[-1].endswith("the ice is too thick for a hole") and ann.plan is None
    apply_decision(w, Engine(w, SYSTEMS), ann, {"thought": "", "action": "take", "target": "w1"})
    assert ann.results[-1].endswith("take w1: the water is frozen, and the ice is too thick for a hole")
    ann.x = 5
    assert "you stand on the ice of frozen water" in perceive(w, ann)[0]["self"]["situation"]
    w.temperature[:], w.rain[:] = -3.0, 0.001
    assert perceive(w, ann)[0]["world"]["weather"].startswith("snowing")
    turn_to(w, 0.5)
    w.ice[:], w.snow[:] = 0, 0
    ann.x = 8
    sees = perceive(w, ann)[0]
    assert "ground" not in sees["world"] and next(s for s in sees["seen"] if s["id"] == "w1")["kind"] == "deep water"


def test_in_winter_fruit_falls_roots_keep_and_no_plant_dies_of_it():
    w = scene(0.0)
    w.veg[:, 10:20], w.veg[:, 20:30], w.veg[:, 30:40] = Veg.BERRY, Veg.ROOTS, Veg.TREE
    w.growth[:, 10:], w.food[:, 10:30], w.vigor[:], w.moisture[:] = 1.0, 0.5, 0.5, 0.8
    before = w.veg.copy()
    assert seasons.leaves(w).max() == 0
    for _ in range(60):
        grow_plants(w, None)
        w.tick += w.cfg["plants"]["every"]
        w.year_shift -= w.cfg["plants"]["every"] / w.cfg["time"]["day_ticks"]  # it stays midwinter
        w.temperature = temperature(w)
    assert w.food[:, 10:20].max() == 0 and w.food[:, 20:30].min() == pytest.approx(0.5)
    woody = np.isin(before, (Veg.BERRY, Veg.TREE))
    assert (w.veg[woody] == before[woody]).all() and w.vigor[woody].min() >= 0.5


def test_nothing_burns_under_snow():
    w = scene(0.0)
    e = Engine(w, SYSTEMS)
    from tonglands.systems.fire import fire
    for snow in (0.0, w.cfg["year"]["deep_snow"]):
        w.snow[:], w.moisture[:], w.fuel[:] = snow, 0.1, 0.5
        w.burning[:], w.heat[:] = False, 0
        w.burning[24, 24] = True
        fire(w, e)
        assert w.burning.any() == (snow == 0)


def test_a_little_snow_is_enough_and_neither_lightning_nor_a_spark_lights_what_is_under_it():
    from tonglands.systems.campfires import campfires
    from tonglands.systems.fire import fire
    from tonglands.systems.weather import strike

    w = scene(0.0, **{"campfire.spark": 1.0})
    e = Engine(w, SYSTEMS)
    w.moisture[:], w.fuel[:], w.rain[:] = 0.05, 0.5, 0
    for snow, burns in ((0.05, True), (0.12, False)):  # of deep snow: hardly any, and what one sees lying there
        w.snow[:] = snow * w.cfg["year"]["deep_snow"]
        w.burning[:], w.heat[:], w.campfire[:] = False, 0, 0
        strike(w, e, 30, 24, cause="lightning")
        lit = False
        for _ in range(20):
            fire(w, e)
            lit |= bool(w.burning.any())
        assert lit == burns
        w.burning[:], w.heat[:], w.moisture[:], w.fuel[:] = False, 0, 0.05, 0.5
        w.campfire[24, 30] = 100
        before = sum(x["kind"] == "spark" for x in e.events)
        campfires(w, e)
        assert (sum(x["kind"] == "spark" for x in e.events) > before) == burns


def test_the_wind_evens_out_dry_snow_and_loses_none():
    w = scene(0.0)
    holds = w.water < 0.05
    w.snow[24, 24], w.wind_strength = 0.1, 1.0
    for _ in range(100):
        seasons.drift(w, np.full(w.elev.shape, -2.0), holds)
    assert w.snow.sum() == pytest.approx(0.1, rel=1e-4) and w.snow[24, 24] < 0.02 and w.snow.min() >= 0 and w.snow[~holds].sum() == 0
    still = w.snow.copy()
    seasons.drift(w, np.full(w.elev.shape, 2.0), holds)  # wet snow stays where it is
    assert np.array_equal(w.snow, still)


def test_saves_keep_the_year_and_older_ones_begin_theirs(tmp_path):
    w = scene(0.0)
    w.snow[:, 10:] = 0.01
    w.ice[:, :8] = 0.7
    saves.write(tmp_path / "s.npz", *saves.snapshot(Engine(w, SYSTEMS), "s"))
    back = saves.read(tmp_path / "s.npz", load()).world
    assert seasons.phase(back) == pytest.approx(seasons.phase(w)) and np.array_equal(back.snow, w.snow) and np.array_equal(back.ice, w.ice)
    w.tick += 5000
    del w.cfg["year"]
    saves.write(tmp_path / "old.npz", *saves.snapshot(Engine(w, SYSTEMS), "old"))
    old = saves.read(tmp_path / "old.npz", load()).world
    assert seasons.year_day(old) == load()["year"]["first_day"]


def test_a_whole_year_loses_no_water():
    w = scene(0.6)
    e = Engine(w, NATURE)
    before = w.total_water()
    lay = 0.0
    for t in range(int(8 * w.cfg["time"]["day_ticks"])):
        e.step()
        lay = max(lay, float(w.snow.sum()))
    assert not e.errors and lay > 0 and w.total_water() == pytest.approx(before, rel=2e-3)


def test_one_can_go_to_any_day_of_the_year_and_it_begins_at_midnight():
    w = scene(0.3)
    hour, age = w.time_of_day, w.tick
    names = []
    for day in range(1, 9):
        seasons.turn_to(w, day)
        assert seasons.year_day(w) == day and w.tick == age and w.time_of_day == hour
        names.append(seasons.season(w))
    assert names == ["winter", "spring", "spring", "summer", "summer", "autumn", "autumn", "winter"]
    seasons.turn_to(w, 8)
    day_ticks = int(w.cfg["time"]["day_ticks"])
    w.tick += day_ticks - w.tick % day_ticks - 1
    assert seasons.year_day(w) == 8
    w.tick += 1
    assert seasons.year_day(w) == 1  # the new year
    seasons.turn_to(w, 99)
    assert seasons.year_day(w) == 8
    w.cfg["year"]["days"] = 0
    seasons.turn_to(w, 3)
    assert seasons.year_day(w) == 0


def test_a_shelter_keeps_the_snow_off():
    ann = being(20)
    w = scene(0.0, ann)
    w.snow[:] = w.cfg["year"]["deep_snow"]
    assert perceive(w, ann)[0]["world"]["ground"] == "deep snow lies here"
    w.shelter[24, 20] = 1.0
    assert "ground" not in perceive(w, ann)[0]["world"]


def test_through_thin_ice_one_can_fish_as_always():
    ann = being()
    w = scene(0.0, ann, **{"skills.fish_chance": 1.0})
    e = Engine(w, SYSTEMS)
    w.ice[:, :8] = 0.8  # closed, but thin
    sees, ann.targets = perceive(w, ann)
    w1 = next(s for s in sees["seen"] if s["id"] == "w1")
    assert w1["kind"] == "frozen water" and "thin enough to fish through it" in w1["ice"] and w1["fish"] != "no" and walkable(w, 7, 24)
    apply_decision(w, e, ann, {"thought": "", "action": "take", "target": "w1"})
    assert ann.water > 0.1
    apply_decision(w, e, ann, {"thought": "", "action": "fish", "target": "w1"})
    assert ann.plan["kind"] == "fish" and ann.results[-1].endswith("you make a hole in the ice and start fishing")
    from tonglands.agents.actions import _pull_in
    for _ in range(6):  # some tries bring nothing
        _pull_in(w, e, ann, ann.plan)
    assert any(i["kind"] == "fish" for i in ann.carrying)
    w.ice[:, :8] = 1.6  # meanwhile it has frozen on
    _pull_in(w, e, ann, ann.plan)
    assert ann.results[-1].endswith("the ice has become too thick")


def test_with_thick_ice_at_hand_they_fish_where_it_is_thin():
    ann = being()
    w = scene(0.0, ann)
    w.ice[:, :8] = 1.8
    w.ice[27, 7] = 0.7
    _, ann.targets = perceive(w, ann)
    apply_decision(w, Engine(w, SYSTEMS), ann, {"thought": "", "action": "fish", "target": "w1"})
    assert ann.plan is not None and (ann.plan["x"], ann.plan["y"]) == (7, 27)


def test_thick_ice_grows_more_slowly():
    w = scene(0.0)
    cold, wet = np.full(w.elev.shape, -3.0), w.water > 0.05
    def gain(start):
        w.ice[:] = np.where(wet, start, 0)
        seasons.freeze(w, cold, wet)
        return float(w.ice[24, 4]) - start
    assert gain(0.3) == pytest.approx(gain(0.55), rel=0.01) and gain(1.0) < 0.7 * gain(0.5) and gain(1.8) < 0.5 * gain(1.0) + 1e-4


def test_it_hardly_ever_rains_on_snow_and_where_it_does_the_snow_goes():
    from tonglands.systems.seasons import melt, snow_until, snows

    w = generate(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0}))
    assert snow_until(w) == (1.0, 4.0)
    t, deep = np.full((32, 32), 2.5, np.float32), w.cfg["year"]["deep_snow"]
    w.snow[:] = 0.0
    w.snow[:, 16:] = deep
    falls = snows(w, t)
    assert not falls[:, :16].any() and falls[:, 16:].all()  # over snow it is snow
    assert not snows(w, t + 2.0).any() and snows(w, t - 2.0).all()
    # Rain washes away as much as falls, and all of it is water then.
    wet, rain = np.zeros((32, 32), bool), np.zeros((32, 32), np.float32)
    rain[:, 24:] = deep / 4
    before = float(w.snow.sum())
    gone = melt(w, np.full((32, 32), 6.0, np.float32), wet, rain)
    assert gone[0, 28] == pytest.approx(gone[0, 20] + deep / 4, rel=1e-3)
    assert before - float(w.snow.sum()) == pytest.approx(float(gone.sum()), rel=1e-4)


@pytest.mark.parametrize(("water", "ice", "degrees", "says"), [
    (1.0, 0.0, -5, "too deep to walk through"),
    (1.0, 0.3, -5, "freezing over: the ice is still too thin to walk on"),
    (1.0, 0.7, -5, "frozen over: one can walk on the ice and fish through it"),
    (1.0, 1.8, -5, "frozen over: one can walk on the ice, which is too thick to fish through"),
    (1.0, 1.8, 5, "frozen over: one can walk on the ice, which is too thick to fish through"),  # it takes a while
    (1.0, 0.7, 5, "frozen over, but the ice is melting and will soon give way"),
    (1.0, 0.3, 5, "the last ice is melting: too thin to walk on"),
    (0.2, 0.0, 5, "shallow enough to walk through"),
    (0.2, 0.3, -5, "freezing over, shallow enough to walk through"),
    (0.2, 0.7, -5, "frozen over: one can walk on the ice"),
    (0.2, 0.3, 5, "the last ice is melting, shallow enough to walk through"),
])
def test_a_viewer_reads_whether_the_ice_carries(water, ice, degrees, says):
    w = scene(0.0)
    w.water[:, :8], w.ice[:, :8], w.temperature[:] = water, ice, degrees
    assert nature(w, 4, 24)[0]["facts"][0] == f"{water:.1f} layers deep here, {says}"
    assert walkable(w, 4, 24) == ("too" not in says.replace("too thick", ""))  # it is as it says

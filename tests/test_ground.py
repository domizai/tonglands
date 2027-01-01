"""Digging, water seeping into the soil beside it, and creeping downhill in the soil."""

from collections import deque

import numpy as np
import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.agents.skills import dig_length
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.systems import SYSTEMS
from tonglands.systems.climate import init_climate
from tonglands.systems.fire import fire
from tonglands.systems.ground import creep, dig_cell, seep
from tonglands.systems.water import flow_water
from tonglands.terrain import generate


def scene(*agents, **over):
    """A flat, dry plain of soil."""
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:], w.elev[:], w.top[:], w.moisture[:] = 0, 10.0, 0, 0
    w.under[:4] = Mat.SOIL
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    init_climate(w)
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=50, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def dig(w, e, a, target):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": "dig", "target": target})


def test_a_ditch_goes_the_way_named_and_deeper_the_second_time():
    a = being()
    w, e = scene(a)
    dig(w, e, a, "E")
    assert (w.elev[50, 51:54] == 9).all() and w.elev[50, 50] == w.elev[50, 54] == 10 and not w.veg[50, 51:54].any()
    assert "you dig a ditch 3 steps to the E, 1 deep; it is dry" in a.results[-1] and a.energy == 5000 - 45
    assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "d1")["state"] == "dry"
    dig(w, e, a, "E")
    assert "2 deep" in a.results[-1] and w.elev[50, 51] == 8
    dig(w, e, a, "E")
    dig(w, e, a, "E")
    assert "as deep as you can dig" in a.results[-1]


def test_digging_towards_water_leads_it_into_the_ditch():
    a = being()
    w, e = scene(a)
    w.elev[51, 54:60], w.water[51, 54:60] = 8.0, 1.8  # a pool to the east, one row further south
    dig(w, e, a, "w1")
    assert "you dig a ditch 3 steps to the E" in a.results[-1] and "water flows into it" in a.results[-1]
    before = w.total_water()
    for _ in range(60):
        flow_water(w, e)
    assert int((w.top > 0).sum()) == 3 and (w.water[w.top > 0] > 0.1).all() and w.total_water() == pytest.approx(before, rel=1e-4)


@pytest.mark.parametrize("what, words", [("tree", "a tree"), ("field", "a planted field"), ("rock", "hard rock"), ("being", "B"), ("lake", "deep water")])
def test_what_stops_a_digger(what, words):
    a, b = being(), being("B", 51 if what == "being" else 90)
    w, e = scene(a, b)
    if what == "tree":
        w.veg[50, 51] = Veg.TREE
    elif what == "field":
        w.veg[50, 51], w.tended[50, 51] = Veg.GRAIN, 0.5
    elif what == "rock":
        w.under[0, 50, 51] = Mat.STONE
    elif what == "lake":
        w.water[50, 51] = 2.0
    dig(w, e, a, "E")
    assert f"{words} is in the way" in a.results[-1] and w.top.sum() == 0 and a.energy == 5000


def test_practice_makes_longer_ditches():
    a = being(skills={"dig": 1.0})
    w, e = scene(a)
    assert dig_length(w, a) == 6
    dig(w, e, a, "N")
    assert int((w.top > 0).sum()) == 6


def test_water_wets_the_soil_beside_it_but_not_far_away_and_none_is_lost():
    w, e = scene()
    w.elev[:, 60], w.water[:, 60] = 8.0, 1.5
    w.soil[:] = 0
    before = w.total_water()
    for _ in range(1500):
        w.tick += 1
        seep(w, e)
    share = w.soil[50] / np.maximum(w.soil_capacity[50], 1e-6)
    assert share[61] > 0.7 and share[61] > share[63] > 0.1 and share[70] == 0
    assert w.total_water() == pytest.approx(before, rel=1e-4) and w.water[50, 60] > 0


def test_a_ring_of_ditch_keeps_a_wildfire_out():
    def burnt(ring):
        w, e = scene(**{"fire.pace": 1.0, "fire.spread": 0.2})
        w.fuel[:], w.growth[:] = 0.3, 1.0
        if ring:
            for i in range(-3, 4):
                for j in range(-3, 4):
                    if max(abs(i), abs(j)) == 3:
                        dig_cell(w, 60 + i, 60 + j)
        w.burning[56:65, 50:54] = True
        inside = np.zeros_like(w.burning)
        inside[58:63, 58:63] = True
        hit = np.zeros_like(w.burning)
        for _ in range(250):
            fire(w, e)
            hit |= w.burning
        return int((hit & inside).sum())

    assert burnt(ring=False) == 25 and burnt(ring=True) == 0


def test_planters_see_how_wet_their_soil_is():
    a = being()
    w, _ = scene(a)
    w.veg[50, 52], w.tended[50, 52], w.growth[50, 52] = Veg.GRAIN, 0.5, 0.5
    w.fertility[:] = 0.7
    for moisture, word in ((0.05, "dry"), (0.4, "moist"), (0.9, "wet")):
        w.moisture[50, 52] = moisture
        assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "p1")["soil"] == word


def test_planters_see_when_their_soil_is_poor_or_rich():
    a = being(seeds={"grain": {"amount": 3.0, "genome": {"yield": 1.0, "drought": 0.3, "speed": 1.0}}})
    w, _ = scene(a)
    w.veg[50, 52], w.tended[50, 52], w.growth[50, 52] = Veg.GRAIN, 0.5, 0.5
    w.moisture[:] = 0.4
    for fertility, words, here in ((0.1, "moist, poor", "moist and poor"), (0.7, "moist", "moist"), (1.0, "moist, rich", "moist and rich")):
        w.fertility[:] = fertility
        p = perceive(w, a)[0]
        assert next(s for s in p["seen"] if s["id"] == "p1")["soil"] == words
        assert next(s for s in p["self"]["situation"] if s.startswith("the soil here")).split(", ")[0] == f"the soil here is {here}"


def test_what_is_told_of_poor_soil_is_so():
    """A field gets poor if it is harvested every day, but not every other day; and it recovers within days."""
    from tonglands.agents.knowledge import CHAPTERS
    from tonglands.agents.perception import soil_at
    from tonglands.systems.plants import grow_plants, harvest

    assert "Soil harvested every day gets poor and bears up to 25% less; left alone, it recovers within days" in CHAPTERS["farming"][0](load())
    w, e = scene(being())
    w.cfg["plants"], day, every = load()["plants"], load()["time"]["day_ticks"], int(load()["plants"]["every"])
    w.tick = 0

    def farm(days, harvested):
        for _ in range(days * day // every):
            w.tick += every
            w.veg[:], w.growth[:], w.tended[:], w.vigor[:], w.age[:], w.g_yield[:] = Veg.GRAIN, 1.0, 0.6, 1.0, 0.0, 1.0
            w.moisture[:], w.temperature[:] = 0.5, 20.0
            grow_plants(w, e)
            if harvested and w.tick % (day * harvested) < every:
                harvest(w, 50, 50)
        return soil_at(w, 50, 50)

    w.fertility[:] = w.fertility_base[:] = 0.71
    assert farm(14, 2) == "moist"
    assert farm(14, 1) == "moist, poor"
    less = 1 - (1 + float(w.fertility[50, 50])) / (1 + 0.71)  # as in systems/plants.py
    assert 0.18 < less < 0.29
    assert farm(3, 0) == "moist"


def act(w, e, a, action, target=""):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target})


def test_water_can_be_carried_to_the_crops():
    a = being()
    w, e = scene(a)
    w.cfg["agents"]["night_sight"] = 1.0
    w.elev[47:54, 56:60], w.water[47:54, 56:60] = 8.0, 1.5
    w.soil[:] = 0
    w.veg[50, 46], w.tended[50, 46], w.growth[50, 46] = Veg.GRAIN, 0.5, 0.5
    everything = w.total_water()
    act(w, e, a, "take", "w1")
    for _ in range(40):
        e.step()
        if a.water:
            break
    assert a.water == pytest.approx(1.0) and {"kind": "water", "amount": 1.0} in perceive(w, a)[0]["self"]["carrying"]
    assert w.total_water() + a.water == pytest.approx(everything, rel=1e-4)
    act(w, e, a, "take", "water")
    assert "can't carry more water" in a.results[-1]
    act(w, e, a, "pour", "p1")
    for _ in range(60):
        e.step()
        if not a.water:
            break
    assert "the soil of 1 planted plant is wet now" in " ".join(a.results) and w.moisture[50, 46] > 0.3
    assert w.total_water() == pytest.approx(everything, rel=1e-4)


def test_pouring_without_water_fetches_some_first():
    a = being()
    w, e = scene(a)
    act(w, e, a, "pour", "")
    assert "you carry no water and see none" in a.results[-1]
    w.elev[47:54, 56:60], w.water[47:54, 56:60] = 8.0, 1.5
    w.soil[:] = 0
    w.veg[50, 46], w.tended[50, 46], w.growth[50, 46] = Veg.GRAIN, 0.5, 0.5
    a.wake = False
    act(w, e, a, "pour", "w1")  # names the water, means the crop
    for _ in range(120):
        e.step()
        if a.wake:
            break
    assert "the soil of 1 planted plant is wet now" in a.results[-1] and any("you take water" in r for r in a.results)


def test_water_puts_out_a_fire_nearby():
    a = being(water=1.0)
    w, e = scene(a)
    w.burning[49:52, 51:54] = True
    act(w, e, a, "pour", "x1")
    assert "the fire there goes out" in a.results[-1] and int(w.burning.sum()) < 9 and a.water == 0


def test_a_dying_agent_spills_its_water():
    from tonglands.agents.system import die

    a = being(water=0.8)
    w, e = scene(a)
    die(w, e, a, "starved")
    assert w.water[50, 50] == pytest.approx(0.8)


# ---------- soil water creeping downhill ----------

def hillside(steep=1.0, **over):
    """A slope down to a flat valley in the middle, and up again; everywhere half as moist as the soil can be."""
    w, e = scene(**over)
    away = np.abs(np.arange(w.w) - w.w // 2)
    w.elev[:] = 10.0 + steep * np.maximum(0, away - 5)[None, :]
    w.soil[:] = 0.5 * w.soil_capacity
    return w, e


def creeps(w, e, ticks):
    for _ in range(ticks):
        w.tick += 1
        creep(w, e)


def test_soil_water_gathers_in_the_valley_and_none_is_lost():
    w, e = hillside()
    before, middle = w.total_water(), w.w // 2
    creeps(w, e, 1500)
    full = w.soil / w.soil_capacity
    assert full[5, 1] < 0.4 < 0.5 < full[5, middle - 5]  # the ridge dries, the foot of the slope gets wet
    assert w.total_water() == pytest.approx(before, rel=1e-5)
    assert (w.soil <= w.soil_capacity + 1e-6).all() and (w.soil >= 0).all()


def test_where_the_soil_is_full_the_water_comes_to_the_surface():
    w, e = hillside()
    w.soil[:] = w.soil_capacity
    creeps(w, e, 400)
    assert w.water[5, w.w // 2 - 5] > 0 and w.water[5, 5] == 0


def test_it_never_goes_uphill_and_less_where_it_is_flatter():
    w, e = scene()
    soil = w.soil.copy()
    creeps(w, e, 200)
    assert (w.soil == soil).all()  # all of it lies equally high
    left = {}
    for steep in (0.2, 1.0):
        w, e = hillside(steep)
        creeps(w, e, 200)
        left[steep] = float(w.soil[5, 1])
    assert left[1.0] < left[0.2] < float(hillside()[0].soil[5, 1])
    w, e = hillside(**{"ground.creep": 0.0})
    soil = w.soil.copy()
    creeps(w, e, 200)
    assert (w.soil == soil).all()


def test_a_ditch_draws_water_from_the_slope_above_it_and_a_lake_from_its_shore():
    ditched, plain = hillside(0.3), hillside(0.3)
    x = ditched[0].w // 2 - 20
    for y in range(ditched[0].h):
        dig_cell(ditched[0], x, y)
    for w, e in (ditched, plain):
        creeps(w, e, 600)
    held = lambda w, at: float(w.soil[5, at] + w.water[5, at])
    assert held(ditched[0], x) > held(plain[0], x)
    assert ditched[0].soil[5, x - 1] < plain[0].soil[5, x - 1]  # uphill of it
    w, e = hillside()
    w.elev[:, w.w // 2 - 3 : w.w // 2 + 4] = 7.0
    w.water[:, w.w // 2 - 3 : w.w // 2 + 4] = 2.0
    lake = float(w.water.sum())
    creeps(w, e, 600)
    assert w.water.sum() > lake


def test_who_wants_to_sow_sees_how_the_land_lies():
    a = Agent(id="A", x=40, y=20, energy=5000, wake=False, results=deque(maxlen=20), seeds={"grain": {"amount": 3.0, "genome": {"yield": 1.0, "drought": 0.3, "speed": 1.0}}})
    w, e = scene(a)
    w.time_of_day = 0.5
    w.elev[17:24, 43:50] -= 2.0
    w.moisture[:] = 0.1
    w.moisture[17:24, 43:50] = 0.5
    look = lambda: perceive(w, a)
    p, targets = look()
    hollow = next(s for s in p["seen"] if s["id"] == "l1")
    assert hollow["kind"] == "hollow in the land" and hollow["soil"] == "moist" and 3 <= hollow["dist"] <= 9
    x, y = targets["l1"][1:]
    assert 43 <= x < 50 and 17 <= y < 24
    assert any(s.startswith("the soil here is dry") for s in p["self"]["situation"])
    a.targets = targets
    apply_decision(w, e, a, {"thought": "", "action": "move_to", "target": "l1"})
    for _ in range(80):
        if a.plan is None:
            break
        e.step()
    assert max(abs(a.x - x), abs(a.y - y)) <= 1
    a.x, a.y = x, y
    p, targets = look()
    assert "l1" not in targets and any("you stand in a hollow" in s for s in p["self"]["situation"])
    a.x, a.y, a.seeds = 40, 20, {}
    p, targets = look()
    assert "l1" not in targets and not any("the soil here" in s for s in p["self"]["situation"])  # only when it matters

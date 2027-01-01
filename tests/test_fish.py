"""Fish as a stock, and fishing: it takes time, luck and practice."""

from collections import deque

import numpy as np
import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.agents.skills import fish_chance
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agents_summary, inspect
from tonglands.systems import SYSTEMS
from tonglands.systems.fish import density, fish_stock, land_fish
from tonglands.terrain import generate


def scene(*agents, full=1.0, **over):
    """A plain with a lake from x = 55 to 75."""
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:], w.elev[:], w.top[:], w.fish[:] = 0, 10.0, 0, 0
    w.under[:4] = Mat.SOIL
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.elev[40:60, 55:76], w.water[40:60, 55:76], w.fish[40:60, 55:76] = 7.0, 2.0, full
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=54, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def wait_for(w, e, a, ticks=200):
    for _ in range(ticks):
        e.step()
        if not a.plan:
            return


SURE, NEVER = {"skills.fish_chance": 1.0}, {"skills.fish_chance": 0.0, "skills.fish_bonus": 0.0}


def test_fishing_walks_to_the_water_takes_time_and_brings_a_fish():
    a = being(x=48)
    w, e = scene(a, **SURE)
    before = float(w.fish.sum())
    do(w, e, a, "fish", "w1")
    while a.plan["kind"] == "move":
        e.step()
    started = w.tick
    assert agents_summary(w)[0]["state"] == "fishing" and not a.carrying
    wait_for(w, e, a)
    assert w.tick - started >= w.cfg["agents"]["fish_ticks"] - 1
    assert a.carrying[0]["kind"] == "fish" and 0.4 <= a.carrying[0]["food"] <= 1.0
    assert "you catch" in a.results[-1] and float(w.fish.sum()) < before
    energy = a.energy
    do(w, e, a, "eat", "fish")
    assert a.energy > energy + 700


def test_sometimes_nothing_bites_and_empty_water_has_nothing():
    a = being()
    w, e = scene(a, **NEVER)
    do(w, e, a, "fish")
    wait_for(w, e, a)
    assert "catch nothing" in a.results[-1] and not a.carrying
    b = being()
    w, e = scene(b, full=0.0, **SURE)
    do(w, e, b, "fish")
    wait_for(w, e, b)
    assert "hardly any fish here" in b.results[-1]


def test_one_can_talk_while_fishing_but_walking_off_ends_it():
    a = being()
    w, e = scene(a, **SURE)
    do(w, e, a, "fish")
    e.step()
    do(w, e, a, "say", text="It is quiet here.")
    assert a.plan["kind"] == "fish"
    do(w, e, a, "wait")
    assert a.plan["kind"] == "fish" and a.plan["started"] == 0
    do(w, e, a, "move_to", "W")
    assert a.plan["kind"] == "move" and any("you stop fishing" in r for r in a.results)


def test_no_water_and_full_hands():
    a = being(x=10)
    w, e = scene(a)
    do(w, e, a, "fish")
    assert "no water deep enough" in a.results[-1]
    b = being(carrying=[{"kind": "grain", "food": 2.9}])
    w, e = scene(b)
    do(w, e, b, "fish")
    assert "hands are full" in b.results[-1]


def test_agents_see_how_many_fish_there_are():
    a = being()
    w, _ = scene(a)
    for full, word in ((1.0, "many"), (0.5, "some"), (0.2, "few"), (0.0, "none")):
        w.fish[w.water > 1] = full
        assert next(s for s in perceive(w, a)[0]["seen"] if "fish" in s)["fish"] == word
    w.fish[w.water > 1] = 1.0
    assert "there are many fish in w1, close enough to fish" in perceive(w, a)[0]["self"]["situation"]
    a.x = 45
    assert not any("fish" in s for s in perceive(w, a)[0]["self"]["situation"])
    w.water[48:53, 53] = 0.1  # a shallow brook in between: the lake is named on its own
    a.x = 52
    seen = {s["id"]: s for s in perceive(w, a)[0]["seen"]}
    assert "fish" not in seen["w1"] and "fish" in seen["w2"]


def test_a_stock_grows_back_from_what_is_left_but_not_from_nothing():
    w, e = scene(full=0.3)
    start = float(w.fish.sum())
    for w.tick in range(0, 2400, 20):
        fish_stock(w, e)
    assert float(w.fish.sum()) > 1.8 * start and w.fish.max() <= 1.0
    w.fish[:] = 0
    for w.tick in range(0, 2400, 20):
        fish_stock(w, e)
    assert w.fish.sum() == 0


def test_fishing_one_spot_empties_it_and_fish_swim_in_again():
    w, e = scene()
    for _ in range(12):
        land_fish(w, 60, 50, 1.0)
    empty = density(w, 60, 50)
    assert empty < 0.1 and density(w, 70, 50) == 1.0
    w.cfg["fish"]["growth"] = 0.0
    total = float(w.fish.sum())
    for w.tick in range(0, 2400, 20):
        fish_stock(w, e)
    assert density(w, 60, 50) > empty + 0.3 and float(w.fish.sum()) == pytest.approx(total, rel=1e-3)


def test_practice_and_fuller_water_help():
    a, m = being(), being("M", skills={"fish": 1.0})
    w, _ = scene(a)
    assert fish_chance(w, m, 1.0) > fish_chance(w, a, 1.0) > fish_chance(w, a, 0.3) > fish_chance(w, a, 0.0) == 0


def test_generated_lakes_have_fish_and_dry_land_has_none():
    w = generate(load(overrides={"world.width": 128, "world.height": 128}))
    open_water = w.fish[w.water > 2]
    assert open_water.mean() > 0.4 and w.fish.max() > 0.9 and not w.fish[w.water < 0.3].any()
    y, x = map(int, np.argwhere(w.fish > 0.5)[0])
    assert inspect(w, x, y)["values"]["fish"] > 0.5


def test_a_viewer_is_told_where_somebody_fishes():
    from tonglands.protocol import agents_summary

    a = being()
    w, e = scene(a)
    a.plan = {"kind": "fish", "x": np.int64(51), "y": 50, "started": 0}
    assert agents_summary(w)[0]["fishes"] == [51, 50] and agents_summary(w)[0]["state"] == "fishing"
    a.plan = None
    assert "fishes" not in agents_summary(w)[0]

"""Beyond sight: large things on the horizon, and long walks that stop for anything new."""

from collections import deque

import numpy as np

from tonglands.agents.actions import apply_decision, step_plan
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def plain(hour=0.5, **over):
    """One agent on flat grassland, at noon."""
    w = generate(load(overrides={"deer.enabled": False, "world.width": 160, "world.height": 160, "weather.lightning_per_day": 0.0, **over}))
    w.water[:], w.food[:], w.veg[:] = 0, 0, Veg.GRASS
    w.elev[:] = 10.0
    w.landmarks = None
    a = Agent(id="A1", x=80, y=80, energy=5000, wake=False, results=deque(maxlen=50), genome={"speed": 1.0, "sight": 20})
    w.agents = {"A1": a}
    w.time_of_day = hour
    return w, Engine(w, SYSTEMS), a


def go(w, e, a, target, ticks=200):
    p, a.targets = perceive(w, a)
    a.labels = {s["id"]: s["kind"] for s in p.get("far_away", [])}
    apply_decision(w, e, a, {"thought": "", "action": "move_to", "target": target})
    for _ in range(ticks):
        w.tick += 1
        step_plan(w, e, a)


def test_large_things_beyond_sight_are_named_with_direction_and_rough_distance():
    w, _, a = plain()
    assert "far_away" not in perceive(w, a)[0]
    w.water[72:88, 120:136] = 0.3
    w.veg[24:40, 72:88] = Veg.TREE
    w.landmarks = None
    far = perceive(w, a)[0]["far_away"]
    assert [(f["id"], f["kind"], f["dir"], f["dist"]) for f in far] == [("h1", "lake", "E", "about 40"), ("h2", "forest", "N", "about 40")]


def test_without_food_in_sight_the_horizon_is_pointed_out():
    w, _, a = plain()
    assert "there is no food in sight" in perceive(w, a)[0]["self"]["situation"]
    w.water[72:88, 120:136] = 0.3
    w.landmarks = None
    assert "there is no food in sight; further away you can make out lake in the E (h1)" in perceive(w, a)[0]["self"]["situation"]
    w.veg[80, 90], w.food[80, 90] = Veg.BERRY, 0.5
    assert not any("no food" in s for s in perceive(w, a)[0]["self"]["situation"])


def test_what_reaches_into_sight_or_lies_too_far_is_not_on_the_horizon():
    w, _, a = plain(**{"agents.horizon": 50})
    w.water[72:88, 96:136] = 0.3  # begins 16 steps away
    w.veg[0:16, 72:88] = Veg.TREE  # more than 60 away
    w.landmarks = None
    assert "far_away" not in perceive(w, a)[0]


def test_by_night_only_fires_show():
    w, _, a = plain(hour=0.0)
    w.water[72:88, 120:136] = 0.3
    w.landmarks = None
    assert "far_away" not in perceive(w, a)[0]
    w.burning[80, 130] = True
    assert [f["kind"] for f in perceive(w, a)[0]["far_away"]] == ["the glow of a fire"]


def test_one_thought_is_enough_to_walk_to_a_lake():
    w, e, a = plain()
    w.water[72:88, 120:136] = 0.3
    w.landmarks = None
    go(w, e, a, "h1")
    assert "on your way to the lake you stop" in a.results[-1] and "you see water" in a.results[-1]
    assert 95 < a.x < 105
    assert "h1" not in " ".join(a.results)  # that id means something else in the next thought


def test_a_direction_leads_far_unless_something_new_turns_up():
    w, e, a = plain()
    go(w, e, a, "E")
    assert (a.x, a.y) == (100, 80) and "you arrive at E" in a.results[-1]
    w.agents["A2"] = Agent(id="A2", x=64, y=80, energy=500, wake=False)
    go(w, e, a, "W")
    assert "on your way to W you stop after" in a.results[-1] and "you see A2" in a.results[-1] and 81 <= a.x <= 84
    go(w, e, a, "W")  # it knows A2 is there now
    assert a.x <= 66


def test_walks_to_things_in_sight_are_not_interrupted():
    w, e, a = plain()
    w.veg[80, 98], w.food[80, 98] = Veg.BERRY, 0.5
    w.agents["A2"] = Agent(id="A2", x=110, y=80, energy=500, wake=False)
    go(w, e, a, "f1")
    assert a.x == 97 and "you arrive at f1" in a.results[-1]


def test_looking_at_the_horizon_is_quick():
    import time
    w = generate(load(overrides={"deer.enabled": False, "world.width": 256, "world.height": 256}))
    a = Agent(id="A1", x=80, y=80, energy=5000, wake=False)
    perceive(w, a)
    t0 = time.perf_counter()
    for i in range(50):
        a.x = (a.x + 5) % 256
        perceive(w, a)
    assert time.perf_counter() - t0 < 1.0 and np.isfinite(w.elev).all()

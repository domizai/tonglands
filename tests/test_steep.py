"""Shelters, walls and campfires need fairly flat ground."""

from collections import deque

import numpy as np

from tonglands.agents import avatar, search
from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.systems import SYSTEMS
from tonglands.systems.shelters import can_build, drop, is_free
from tonglands.systems.structures import WALL
from tonglands.terrain import generate


def scene(*agents, slope=2.0, flat_from=54):
    """A slope that falls to the east, and flat land from there on."""
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0}))
    w.water[:], w.top[:], w.food[:], w.snow[:], w.damp[:] = 0, 0, 0, 0, 0
    w.veg[:], w.under[:4] = Veg.GRASS, Mat.SOIL
    w.elev[:] = 10.0 + slope * np.clip(flat_from - np.arange(128), 0, 20)[None, :]
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(x=50, **kw):
    return Agent(id="A", x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def build(w, e, a, what, target=""):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": "build", "target": target, "what": what})
    return a.results[-1]


def test_how_far_the_ground_falls_across_a_cell():
    w, _ = scene(slope=2.0)
    assert drop(w, 50, 50) == 2.0 and drop(w, 60, 50) == 0.0 and drop(w, 54, 50) == 1.0  # the last one is half on the slope
    assert is_free(w, 50, 50) and not can_build(w, 50, 50) and can_build(w, 60, 50)
    w.cfg["structures"]["steepest"] = 2.5
    assert can_build(w, 50, 50)


def test_nothing_is_built_on_a_steep_slope_and_one_hears_why_and_where_it_would_go():
    a = being(wood=4)
    w, e = scene(a)
    for what in ("shelter", "campfire"):
        said = build(w, e, a, what)
        assert "the ground around you is too steep to build on; the nearest that is free and flat enough is 4 steps to the E" in said
    assert a.wood == 4 and not w.shelter.any() and not w.fireplace.any()
    a.x = 60
    build(w, e, a, "shelter")
    assert w.shelter.any()


def test_a_wall_ends_where_it_gets_steep():
    a = being(wood=5)
    w, e = scene(a)
    assert "a steep slope is in the way to the W" in build(w, e, a, "wall", "W") and a.wood == 5
    a.x = 56
    assert "2 steps long to the W with 2 wood. A steep slope stops you there" in build(w, e, a, "wall", "W")
    assert [int(x) for x in np.argwhere(w.structure == WALL)[:, 1]] == [54, 55]


def test_what_stands_there_already_can_still_be_repaired_and_fed():
    a = being(wood=4)
    w, e = scene(a)
    w.shelter[50, 50] = 0.5
    build(w, e, a, "shelter")
    assert w.shelter[50, 50] > 0.5
    w.campfire[50, 51], a.wood = 100, 1
    build(w, e, a, "campfire")
    assert w.campfire[50, 51] > 100


def test_a_steep_place_beside_no_room_at_all_is_told_apart():
    a = being(wood=4)
    w, e = scene(a)
    w.veg[49:52, 49:52] = Veg.TREE
    assert "there is no free ground around you" in build(w, e, a, "shelter")


def test_one_can_look_for_flat_ground():
    a = being(wood=4)
    w, _ = scene(a)
    a.targets = perceive(w, a)[1]
    assert search._found(w, a, "flat land to build a shelter") == "free, flat ground, 4 steps to the E"
    assert search._found(w, a, "free ground for my seeds") == "free ground, right here"


def test_a_person_sees_why_it_does_not_go():
    me = being(wood=4)
    me.human = True
    w, _ = scene(me)
    ways = lambda x: {o["label"]: o.get("why") for o in avatar.options(w, {"x": x, "y": 50})["options"]}
    assert ways(51)["Build a shelter here"] == ways(51)["Light a campfire here"] == "it is too steep here"
    assert ways(58)["Build a shelter here"] is None and "Build a shelter here" in ways(58)

"""Walls, and what happens when agents want to build something else."""

import json
from collections import deque

import pytest

from tonglands.agents.actions import apply_decision, schema
from tonglands.agents.body import Agent, walkable
from tonglands.agents.knowledge import all_of, rename
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.systems import SYSTEMS
from tonglands.systems.structures import BRIDGE, WALL, put_up, structures
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"agents.cold_bites": 0.0, "world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:], w.elev[:], w.top[:] = 0, 10.0, 0
    w.under[:4] = Mat.SOIL
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=50, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def walk(w, e, a, ticks=200):
    for _ in range(ticks):
        e.step()
        if not a.plan:
            return


def test_a_wall_goes_as_far_as_the_wood_and_nobody_walks_through():
    a = being(wood=3)
    w, e = scene(a)
    do(w, e, a, "build", "E", what="a wooden fence")
    assert "you build a wall 3 steps long to the E with 3 wood" in a.results[-1] and a.wood == 0
    assert (w.structure[50, 51:54] == WALL).all() and not walkable(w, 51, 50)
    w.structure[:, 54], w.structure_state[:, 54] = WALL, 1.0  # closed all the way round
    a.x = 53
    a.y = 49
    do(w, e, a, "move_to", "E")
    walk(w, e, a)
    assert a.x < 54 and "blocked by a wall" in a.results[-1]
    assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "b1")["kind"] == "wall"


def test_a_wall_goes_on_where_it_ended_and_stops_at_what_is_in_the_way():
    a, b = being(wood=2), being("B", 55)
    w, e = scene(a, b)
    do(w, e, a, "build", "E", what="wall")
    a.wood = 4
    do(w, e, a, "build", "E", what="wall")
    assert "2 steps long to the E with 2 wood. B stops you there" in a.results[-1] and a.wood == 2
    w.tended[49, 50] = 0.5
    do(w, e, a, "build", "N", what="wall")
    assert "a planted field is in the way" in a.results[-1]


def test_nobody_can_build_a_bridge_but_those_in_older_saves_still_carry():
    a = being(wood=4)
    w, e = scene(a)
    w.elev[:, 53:56], w.water[:, 53:56] = 7.0, 2.5
    do(w, e, a, "build", "E", what="a bridge")
    assert "you don't know how to build a bridge" in a.results[-1] and a.wood == 4 and not w.structure.any()
    for x in (53, 54, 55):
        put_up(w, x, 50, BRIDGE)
    a.targets = {"goal": ("cell", 60, 50)}
    apply_decision(w, e, a, {"action": "move_to", "target": "goal"})
    energy = a.energy
    walk(w, e, a)
    assert (a.x, a.y) == (60, 50) and energy - a.energy < 60  # it didn't drown on the way
    a.x = 52
    do(w, e, a, "take", "b1")
    assert "you take a piece of the bridge apart" in a.results[-1] and w.structure[50, 53] == 0


def test_nobody_reads_of_bridges():
    cfg = load()
    assert "walls" in all_of(cfg) and "bridge" not in (system_prompt(cfg, frozenset(), all_of(cfg)) + json.dumps(schema(cfg))).lower()


def test_whoever_knew_of_walls_and_bridges_knows_of_walls():
    a, b, c = being(knows=["fire", "walls and bridges"], watched={"walls and bridges": 2}), being("B", 51, knows=[], lessons={"walls and bridges": 40, "fire": 3}), being("C", 52)
    a.plan = {"kind": "teach", "agent": "B", "chapter": "walls and bridges", "started": 0, "away": 0}
    rename([a, b, c])
    assert a.knows == ["fire", "walls"] and a.watched == {"walls": 2} and a.plan["chapter"] == "walls"
    assert b.lessons == {"walls": 40, "fire": 3} and b.knows == [] and c.knows is None


def test_anyone_can_take_a_wall_apart():
    a, b = being(wood=2), being("B", 53)
    w, e = scene(a, b)
    do(w, e, a, "build", "E", what="wall")
    do(w, e, b, "take", "b1")
    assert b.wood == 1 and w.structure[50, 52] == 0 and "a piece of the wall apart" in b.results[-1]


@pytest.mark.parametrize("what, kind", [("a hut", "shelter"), ("", "shelter"), ("home", "shelter")])
def test_words_for_a_shelter(what, kind):
    a = being(wood=2)
    w, e = scene(a)
    do(w, e, a, "build", what=what)
    assert "you start a shelter" in a.results[-1] and w.shelter[50, 50] > 0


def test_what_cannot_be_built_is_kept_as_a_wish():
    a = being(wood=4)
    w, e = scene(a)
    kept = []
    e.attempts = type("Log", (), {"record": lambda self, world, agent, text, **more: kept.append(text)})()
    do(w, e, a, "build", what="a cart")
    assert "you don't know how to build a cart; you know how to build a shelter, a house, a campfire, a wall, a spear, a bow, a rowboat, an axe, a pickaxe or a pot" in a.results[-1]
    assert kept == ["build a cart"] and any(ev["kind"] == "attempt" for ev in e.events) and a.wood == 4


def test_missing_wood_or_direction():
    a = being()
    w, e = scene(a)
    do(w, e, a, "build", "E", what="wall")
    assert "you have no wood" in a.results[-1]
    a.wood = 2
    do(w, e, a, "build", what="wall")
    assert "name the direction" in a.results[-1]
    w.elev[50, 51:53], w.water[50, 51:53] = 7.0, 2.5
    do(w, e, a, "build", "E", what="wall")
    assert "water is in the way" in a.results[-1] and a.wood == 2


def test_they_wear_out_and_burn():
    w, e = scene()
    w.structure[10, 10:12], w.structure_state[10, 10:12] = WALL, 1.0
    w.heat[10, 11] = 1.0
    for _ in range(60):
        structures(w, e)
    assert w.structure[10, 10] == WALL and w.structure[10, 11] == 0
    for _ in range(10_000):
        structures(w, e)
    assert not w.structure.any()


def test_build_always_says_what():
    shape = next(s for s in schema(load())["anyOf"] if s["properties"]["action"]["enum"] == ["build"])
    assert "what" in shape["required"] and BRIDGE == 2


def test_trying_to_build_something_known_builds_it():
    a = being(wood=2)
    w, e = scene(a)
    do(w, e, a, "try", text="build a campfire")
    assert "you light a campfire" in a.results[-1] and (w.campfire > 0).any()
    do(w, e, a, "try", text="hug A2")
    assert "Nothing happens" in a.results[-1]

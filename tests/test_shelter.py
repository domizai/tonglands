"""Wood, shelters, cold, and the small things built with them: the planting fact and shared meals."""

from collections import deque

import numpy as np
import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent, cold_drain, felt_temperature
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agent_detail, decode_frame, encode_frame
from tonglands.systems import SYSTEMS
from tonglands.systems.plants import can_sow
from tonglands.systems.shelters import add_to_shelter, protection, shelters
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.top[:] = 0
    w.under[0] = Mat.SOIL
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=50, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def situation(w, a):
    return perceive(w, a)[0]["self"]["situation"]


def test_wood_comes_from_trees_which_are_used_up():
    a = being()
    w, e = scene(a)
    w.veg[50, 51], w.growth[50, 51] = Veg.TREE, 1.0
    assert any(s["id"] == "t1" and "wood" in s["kind"] for s in perceive(w, a)[0]["seen"])
    for n in range(1, 5):  # by hand, piece by piece, but never the last one
        do(w, e, a, "take", "t1")
        assert a.wood == n and "by hand" in a.results[-1]
    assert w.growth[50, 51] == pytest.approx(0.2)
    do(w, e, a, "take", "t1")
    assert a.wood == 4 and w.veg[50, 51] == Veg.TREE and not any(s["id"] == "t1" for s in perceive(w, a)[0]["seen"])
    a.axe = 2
    assert {"kind": "wood", "amount": 4} in perceive(w, a)[0]["self"]["carrying"]
    a.wood = 8
    do(w, e, a, "take", "wood")
    assert "can't carry more wood" in a.results[-1]
    a.wood = 0
    do(w, e, a, "take", "t1")
    assert "you fell the tree with your axe" in a.results[-1] and a.axe == 1 and a.wood == 1 and w.veg[50, 51] == Veg.NONE


def test_several_agents_finish_a_shelter_together():
    a, b = being("A", wood=4), being("B", 53, wood=4)
    w, e = scene(a, b)
    do(w, e, a, "build")
    assert a.wood == 0 and w.shelter[50, 50] == pytest.approx(0.5) and "you start a shelter" in a.results[-1]
    do(w, e, b, "build", "s1")  # sees it and walks there first
    for _ in range(40):
        e.step()
    assert w.shelter[50, 50] > 0.95 and "it is solid" in " ".join(b.results)
    assert int((w.shelter > 0).sum()) == 1
    a.wood = 4
    w.shelter[50, 50] = 1.0
    do(w, e, a, "build")
    assert "needs no more wood" in a.results[-1] and a.wood == 4


def test_building_needs_wood_and_free_ground():
    a = being()
    w, e = scene(a)
    do(w, e, a, "build")
    assert "you have no wood, in your hands or within a step; take some from a tree first" in a.results[-1]
    a.wood = 2
    w.veg[49:52, 49:52] = Veg.TREE
    do(w, e, a, "build")
    assert "there is no free ground around you; the nearest is 2 steps to the" in a.results[-1] and a.wood == 2


def test_a_master_needs_less_wood_and_builds_to_last():
    a, m = being("A", wood=4), being("M", 80, wood=4, skills={"build": 1.0})
    w, e = scene(a, m)
    do(w, e, a, "build")
    do(w, e, m, "build")
    assert w.shelter[50, 80] == pytest.approx(1.0) and w.shelter[50, 50] == pytest.approx(0.5)
    w.shelter[50, 50] = 1.0
    for _ in range(1000):
        shelters(w, e)
    assert 1 - w.shelter[50, 80] < 0.5 * (1 - w.shelter[50, 50])


def test_cold_night_and_rain_cost_energy_and_a_shelter_helps_everyone_close():
    a, near, far = being("A"), being("N", 51), being("F", 54)
    w, _ = scene(a, near, far)
    w.temperature[:], w.rain[:] = 10.0, 0.0
    w.tick = w.cfg["time"]["day_ticks"] // 2
    noon = felt_temperature(w, a)
    w.time_of_day = 0.0
    midnight = felt_temperature(w, a)
    w.rain[:] = 0.001
    wet = cold_drain(w, a)
    assert midnight <= noon and wet > 0 and any(s.startswith("the cold costs you ") and s.endswith(" energy per 100 ticks") for s in situation(w, a)) and "it is raining on you" in situation(w, a)
    add_to_shelter(w, 50, 50, 1.0, 0.0)
    assert cold_drain(w, a) == cold_drain(w, near) == 0 and cold_drain(w, far) == pytest.approx(wet)
    assert "you are in a shelter: solid" in situation(w, near) and "it is raining on you" not in situation(w, near)


def test_shelters_fall_apart_and_burn_and_nothing_grows_in_them():
    w, e = scene()
    add_to_shelter(w, 20, 20, 0.5, 0.0)
    add_to_shelter(w, 60, 60, 0.5, 0.0)
    assert not can_sow(w, 20, 20, clear_grass=True)
    w.heat[60, 61] = w.heat[60, 60] = 1.0
    for _ in range(30):
        shelters(w, e)
    assert w.shelter[60, 60] == 0 and w.shelter[20, 20] > 0.45
    for _ in range(4000):
        shelters(w, e)
    assert not w.shelter.any() and protection(w, 20, 20) == 0


def test_wood_can_be_given_and_taken_from_the_dead():
    a, b = being("A", wood=3), being("B", 51)
    w, e = scene(a, b)
    do(w, e, a, "give", "B", text="wood")
    assert b.wood == 3 and a.wood == 0 and "A gives you 3 wood" in b.results[-1]
    b.alive, b.died, b.cause = False, w.tick, "starved"
    do(w, e, a, "take", "B")
    assert a.wood == 3 and b.wood == 0


def test_seeds_and_free_ground_are_stated_as_a_fact_only_when_true():
    a = being()
    w, _ = scene(a)
    fact = "you carry 3 seeds and there is free ground around you"
    assert not any("free ground" in s for s in situation(w, a))
    a.add_seeds("grain", 3, None)
    assert fact in situation(w, a)
    w.cfg["agents"]["planting_fact"] = False
    assert fact not in situation(w, a)
    w.cfg["agents"]["planting_fact"] = True
    w.veg[49:52, 49:52] = Veg.TREE
    assert fact not in situation(w, a)


def test_eating_with_another_uses_your_own_food_or_what_the_dead_left():
    food = {"kind": "berries", "food": 0.5}
    a, b = being("A", carrying=[dict(food)]), being("B", 51, carrying=[dict(food)])
    w, e = scene(a, b)
    before = a.energy
    do(w, e, a, "eat", "B")
    assert not a.carrying and a.energy == before + 0.5 * w.cfg["agents"]["food_energy"]
    do(w, e, a, "eat", "B")
    assert "belongs to B" in a.results[-1] and b.carrying
    b.alive, b.died, b.cause = False, w.tick, "starved"
    do(w, e, a, "eat", "B")
    assert not b.carrying and "you eat 0.50 berries" in a.results[-1]


def test_reproducing_walks_to_the_partner_first():
    a, b = being("A"), being("B", 58)
    w, e = scene(a, b)
    a.born = b.born = -4000
    do(w, e, a, "reproduce", "B")
    assert a.plan
    for _ in range(60):
        e.step()
    assert "A wants to have a child with you" in " ".join(b.results)


def test_the_viewer_gets_shelters_and_wood():
    a = being(wood=2)
    w, e = scene(a)
    add_to_shelter(w, 10, 12, 0.5, 0.0)
    header, _ = decode_frame(encode_frame(e, {"x": 0, "y": 0, "w": 128, "h": 128, "max_dim": 128, "layers": []}))
    assert header["shelters"] == [[10, 12, 0.5]] and agent_detail(w, "A")["wood"] == 2
    assert np.isclose(w.shelter.sum(), 0.5)

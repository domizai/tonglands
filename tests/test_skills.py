"""Planting, and getting better at things by doing them."""

from collections import deque

import numpy as np
import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.genome import founder, inherit
from tonglands.agents.perception import perceive
from tonglands.agents.skills import attack_chance, portion, practise, seeds_at_once, skill, sprout_chance
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.systems import SYSTEMS
from tonglands.systems.plants import grow_plants, plant_seed
from tonglands.terrain import generate

GENOME = {"yield": 1.0, "drought": 0.3, "speed": 1.0}
SURE = {"skills.sprout": 1.0}  # every seed comes up


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.top[:] = 0
    w.under[0] = Mat.SOIL
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=50, seeds=0, **kw):
    a = Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)
    a.add_seeds("grain", seeds, GENOME)
    return a


PLANT = {"thought": "", "action": "plant", "target": "grain seeds"}


def test_seeds_are_kept_when_food_is_taken_or_eaten_on_the_spot():
    for action in ("take", "eat"):
        a = being()
        w, e = scene(a)
        w.veg[50, 51], w.food[50, 51] = Veg.GRAIN, 0.5
        _, a.targets = perceive(w, a)
        apply_decision(w, e, a, {"action": action, "target": "f1"})
        assert a.seed_count("grain") == 2 and "you keep 2 grain seeds" in a.results[-1]
        assert {"kind": "grain seeds", "amount": 2} in perceive(w, a)[0]["self"]["carrying"]


def test_planting_uses_seeds_and_the_planter_sees_them_grow():
    a = being(seeds=5)
    w, e = scene(a, **SURE)
    apply_decision(w, e, a, PLANT)
    assert a.seed_count("grain") == 2 and int((w.veg == Veg.GRAIN).sum()) == 3
    assert "you put 3 grain seeds into the ground" in a.results[-1]
    seen = [s for s in perceive(w, a)[0]["seen"] if s["id"].startswith("p")]
    assert len(seen) == 2 and seen[0]["kind"] == "planted grain" and seen[0]["growth"] == "sprouting"
    w.growth[w.veg == Veg.GRAIN], w.food[w.veg == Veg.GRAIN] = 1.0, 0.8
    ripe = [s for s in perceive(w, a)[0]["seen"] if s["id"].startswith("f")]
    assert len(ripe) == 3 and all(s["planted"] for s in ripe)


def test_planting_needs_seeds_and_free_ground():
    a = being()
    w, e = scene(a)
    apply_decision(w, e, a, PLANT)
    assert "you carry no seeds" in a.results[-1]
    a.add_seeds("grain", 3, GENOME)
    w.veg[49:52, 49:52] = Veg.TREE
    apply_decision(w, e, a, PLANT)
    assert "no free ground" in a.results[-1] and a.seed_count("grain") == 3


def test_grain_and_roots_can_be_planted_instead_of_eaten():
    food = lambda x: {i["kind"]: round(i["food"], 2) for i in x.carrying}
    a = being(carrying=[{"kind": "meat", "food": 1.0}, {"kind": "roots", "food": 0.7}, {"kind": "roots", "food": 0.5}, {"kind": "grain", "food": 1.0}])
    w, e = scene(a)
    plant = lambda target: (apply_decision(w, e, a, {**PLANT, "target": target}), a.results[-1])[1]
    # As many as one harvests with it: 2 for each food of roots, 5 of grain. Three at once for a beginner.
    assert "you put 1.00 roots, as much as 2 seeds, into the ground around you" in plant("roots")
    assert food(a) == {"meat": 1.0, "roots": 0.2, "grain": 1.0} and set(np.unique(w.veg[49:52, 49:52])) <= {Veg.NONE, Veg.GRASS, Veg.ROOTS}
    assert e.events[-1]["food"] == "roots" and e.events[-1]["amount"] == 1.0 and e.events[-1]["what"] == "roots"
    assert "you put 0.60 grain, as much as 3 seeds," in plant("seeds") and food(a) == {"meat": 1.0, "roots": 0.2, "grain": 0.4}  # too few roots for a single one
    # Seeds go first, as they cost no meal, unless something else is named that it has.
    a.add_seeds("berry", 4, GENOME)
    assert "you put 3 berry seeds into" in plant("seeds")
    assert "you put 0.40 grain, as much as 2 seeds," in plant("grain") and food(a) == {"meat": 1.0, "roots": 0.2}
    assert "you put 1 berry seeds into" in plant("roots")
    assert "you carry no seeds" in plant("meat") and food(a) == {"meat": 1.0, "roots": 0.2}


def test_a_plant_in_sight_says_what_is_meant():
    a = being(carrying=[{"kind": "grain", "food": 1.0}, {"kind": "berries", "food": 1.0}])
    w, e = scene(a)
    w.veg[50, 53], w.growth[50, 53], w.food[50, 53] = Veg.BERRY, 1.0, 0.5
    _, a.targets = perceive(w, a)
    bush = next(i for i, t in a.targets.items() if t[0] == "plant" and t[1:] == (53, 50))
    apply_decision(w, e, a, {**PLANT, "target": bush})
    assert "you put 1.00 berries, as much as 3 seeds," in a.results[-1]


def test_seeds_can_be_given_and_taken_from_the_dead():
    a, b = being("A", seeds=4), being("B", 51)
    w, e = scene(a, b)
    apply_decision(w, e, a, {"action": "give", "target": "B", "text": "grain seeds"})
    assert b.seed_count("grain") == 4 and not a.seeds and "A gives you 4 grain seeds" in b.results[-1]
    b.alive, b.died, b.cause = False, w.tick, "starved"
    assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "B")["carries"] == ["grain seeds"]
    apply_decision(w, e, a, {"action": "take", "target": "B"})
    assert a.seed_count("grain") == 4 and not b.seeds


def test_sown_plants_grow_faster_bear_more_and_are_not_overtaken():
    w, e = scene(**{"climate.base_temp": 20.0, "climate.belt_amplitude": 0.0, "climate.lapse_rate": 0.0, "climate.day_amplitude": 0.0})
    w.veg[:] = Veg.NONE
    w.temperature[:], w.fertility[:] = 20.0, 1.0
    assert plant_seed(w, 20, 20, "grain", GENOME) and plant_seed(w, 60, 60, "grain", GENOME, tended=1.0)

    def grow(ticks):
        for _ in range(0, ticks, 20):
            w.tick += 20
            w.moisture[:] = 1.0
            w.veg[np.isin(w.veg, [Veg.GRASS])] = Veg.NONE
            grow_plants(w, e)

    grow(200)
    assert w.growth[60, 60] > 3.5 * w.growth[20, 20] > 0
    grow(3000)
    assert w.food[60, 60] > w.food[20, 20]
    w.veg[:] = Veg.GRASS
    w.growth[:] = 1.0
    plant_seed(w, 60, 60, "grain", GENOME, tended=0.4, clear_grass=True)
    w.cfg["plants"]["spread_speed"] = 200.0
    grow_plants(w, e)
    assert w.veg[60, 60] == Veg.GRAIN


def test_practice_makes_better_and_idleness_undoes_it():
    a = being(seeds=100)
    w, e = scene(a, **{"wolves.enabled": False, "agents.cold_bites": 0.0})  # it stands there alone for twelve nights
    first = seeds_at_once(w, a), sprout_chance(w, a), portion(w, a), attack_chance(w, a)
    for _ in range(40):
        for name in ("plant", "take", "attack"):
            practise(w, a, name)
    best = seeds_at_once(w, a), sprout_chance(w, a), portion(w, a), attack_chance(w, a)
    assert all(b > f for b, f in zip(best, first)) and skill(a, "plant") <= 1.0
    for _ in range(3000):
        e.step()
    assert skill(a, "plant") < 0.5
    told = [r for r in a.results if "of 10 come up now; before:" in r]
    assert "you put 6 seeds" in told[0] and "put 6 seeds" in told[1].split("before:")[1]  # better, then worse
    assert len(told) < 15


def test_talent_speeds_up_learning_and_is_inherited():
    slow, fast = being("S", genome={"talent_plant": 0.5}), being("F", 100, genome={"talent_plant": 2.0})
    w, _ = scene(slow, fast)
    practise(w, slow, "plant")
    practise(w, fast, "plant")
    assert skill(fast, "plant") == pytest.approx(4 * skill(slow, "plant"))
    parent = founder(w.cfg, w.rng) | {"talent_plant": 3.0}
    children = [inherit(w.cfg, w.rng, parent, parent)["talent_plant"] for _ in range(20)]
    assert 2.6 < np.mean(children) < 3.4


def test_those_who_watch_from_close_by_learn_a_little():
    a, near, far, asleep = being("A"), being("N", 53), being("F", 70), being("S", 51, sleeping_until=99)
    w, _ = scene(a, near, far, asleep)
    practise(w, a, "plant")
    assert 0 < skill(near, "plant") < skill(a, "plant")
    assert skill(far, "plant") == skill(asleep, "plant") == 0

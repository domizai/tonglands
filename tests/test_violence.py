"""Attacking: what it costs, who notices, how it can end, and what happens to a dead being's things."""

import pytest

from tonglands.agents.actions import apply_decision, schema
from tonglands.agents.body import Agent
from tonglands.agents.chronicle import Chronicler, facts
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "agents.attack_chance": 1.0, "deer.enabled": False, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id, x, energy=2000, **kw):
    return Agent(id=id, x=x, y=50, energy=energy, wake=False, **kw)


ATTACK = {"thought": "", "action": "attack", "target": "V"}


def test_an_attack_costs_both_and_nobody_gains():
    a, v = being("A", 50), being("V", 51)
    w, e = scene(a, v)
    apply_decision(w, e, a, ATTACK)
    ac = w.cfg["agents"]
    assert a.energy == 2000 - ac["attack_cost"] and v.energy == 2000 - ac["attack_damage"]
    assert "you attack V" in a.results[-1] and "A attacks you" in v.results[-1] and v.wake


def test_a_miss_does_no_harm_and_leaves_a_sleeper_asleep():
    a, v, s = being("A", 50), being("V", 51), being("S", 49, sleeping_until=99)
    w, e = scene(a, v, s, **{"agents.attack_chance": 0.0})
    apply_decision(w, e, a, ATTACK)
    apply_decision(w, e, a, {**ATTACK, "target": "S"})
    assert v.energy == s.energy == 2000 and a.energy < 2000
    assert "A attacks you and misses" in v.results[0]
    assert s.is_sleeping(w.tick) and not s.results and not s.wake


def test_an_attack_wakes_a_sleeper():
    a, v = being("A", 50), being("V", 51, sleeping_until=99)
    w, e = scene(a, v)
    apply_decision(w, e, a, ATTACK)
    assert not v.is_sleeping(w.tick) and v.wake


def test_only_those_who_see_it_remember_it():
    a, v = being("A", 50), being("V", 51)
    near, far, asleep = being("N", 58), being("F", 110), being("S", 53, sleeping_until=99)
    w, e = scene(a, v, near, far, asleep)
    apply_decision(w, e, a, ATTACK)
    assert "you see A attack V" in near.results[-1] and near.wake
    assert not far.results and not asleep.results


@pytest.mark.parametrize("distance", [1, 6])
def test_the_last_blow_kills_and_the_cause_is_known(distance):
    a, v = being("A", 50), being("V", 50 + distance, energy=100)
    w, e = scene(a, v)
    w.intents.append(("A", ATTACK))
    for _ in range(80):
        e.step()
    assert not v.alive and v.cause == "killed by A" and a.alive
    assert "Died: V (killed by A)" in facts(list(e.events))
    before = a.energy
    apply_decision(w, e, a, ATTACK)
    assert "V is dead" in a.results[-1] and a.energy == before  # no blow against the dead


def test_a_survivor_who_starves_later_was_not_killed():
    a, v = being("A", 50), being("V", 51, energy=2000)
    w, e = scene(a, v)
    w.intents.append(("A", ATTACK))
    e.step()
    v.energy = 0.01
    e.step()
    assert v.cause == "starved"


def test_things_of_the_dead_can_be_taken_but_not_those_of_the_living():
    berries = {"kind": "berries", "food": 0.4, "seeds": 0, "genome": None}
    a, v = being("A", 50), being("V", 51, carrying=[berries])
    w, e = scene(a, v)
    take = {"thought": "", "action": "take", "target": "V"}
    apply_decision(w, e, a, take)
    assert "holds on" in a.results[-1] and v.carrying and not a.carrying
    carried = lambda: next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "V")["carries"]
    assert carried() == ["berries"]  # visible, but not free to take
    v.alive, v.died, v.cause = False, w.tick, "starved"  # as in older saves: now it would lie around them
    assert carried() == ["berries"]
    apply_decision(w, e, a, take)
    assert a.carrying == [berries] and not v.carrying
    apply_decision(w, e, a, take)
    assert "carries nothing" in a.results[-1]


def test_attacking_can_be_switched_off():
    a, v = being("A", 50), being("V", 51)
    w, e = scene(a, v, **{"agents.attack": False, "deer.enabled": False})
    apply_decision(w, e, a, ATTACK)
    assert v.energy == 2000
    assert "attack" not in system_prompt(w.cfg) and "attack" not in schema(w.cfg)["anyOf"][0]["properties"]["action"]["enum"]
    assert "- attack:" in system_prompt(load())


def test_the_chronicler_reads_about_violence():
    a, v = being("A", 50), being("V", 51)
    w, e = scene(a, v)
    for _ in range(3):
        apply_decision(w, e, a, ATTACK)
    assert "A attacked V: landed 3 times, missed 0 times" in Chronicler(e).material(w)[0]


def test_strength_is_inherited_and_decides_how_hard_a_blow_is():
    from tonglands.agents.genome import body_cost, founder, inherit

    weak, strong, v = being("A", 50, genome={"strength": 0.5}), being("B", 52, genome={"strength": 2.0}), being("V", 51, energy=9000)
    w, e = scene(weak, strong, v)
    damage = w.cfg["agents"]["attack_damage"]
    apply_decision(w, e, weak, ATTACK)
    assert v.energy == 9000 - 0.5 * damage and f"you lose {round(0.5 * damage)} energy" in v.results[-1]
    apply_decision(w, e, strong, ATTACK)
    assert v.energy == 9000 - 2.5 * damage
    assert 2000 - strong.energy == 4 * (2000 - weak.energy)  # hitting harder costs more, too
    parent = founder(w.cfg, w.rng) | {"strength": 2.0}
    assert all(1.4 < inherit(w.cfg, w.rng, parent, parent)["strength"] < 2.7 for _ in range(20))
    assert body_cost(w.cfg, parent) > body_cost(w.cfg, parent | {"strength": 1.0})

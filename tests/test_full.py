"""Nobody can hold more energy than there is room for: whoever is full can't eat, and the rest stays where it is."""

import pytest
from test_deer import being, do, scene

from tonglands.agents.body import appetite
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.materials import Veg


def test_one_eats_only_until_one_is_full():
    a = being("A", 50, energy=9000)
    a.carrying = [{"kind": "berries", "food": 1.0}]
    w, e = scene(a)
    assert appetite(w, a) == pytest.approx(0.5)
    do(w, e, a, "eat", "berries")
    assert a.energy == pytest.approx(10000, abs=1) and a.carrying[0]["food"] == pytest.approx(0.5) and "you eat 0.50 berries" in a.results[-1]
    do(w, e, a, "eat", "berries")
    assert a.results[-1].endswith("eat berries: you are full and can't eat anything more now") and a.carrying[0]["food"] == pytest.approx(0.5)


def test_what_is_left_over_stays_on_the_bush():
    a = being("A", 50, energy=9400)
    w, e = scene(a)
    w.veg[50, 51], w.food[50, 51] = Veg.BERRY, 0.8
    do(w, e, a, "eat", "f1")
    assert a.energy == pytest.approx(10000, abs=1) and w.food[50, 51] == pytest.approx(0.5, abs=0.01)


def test_whoever_has_more_from_before_keeps_it():
    a = being("A", 50, energy=40000)
    a.carrying = [{"kind": "berries", "food": 1.0}]
    w, e = scene(a)
    do(w, e, a, "eat", "berries")
    assert a.energy > 39900 and a.carrying


def test_the_full_know_it_and_the_rules_say_how_much_one_holds():
    a = being("A", 50, energy=9900)
    w, _ = scene(a)
    a.last_tokens = 2000
    assert any(s.startswith("you are full: you can't eat anything now") for s in perceive(w, a)[0]["self"]["situation"])
    a.energy = 8000
    assert any(s.startswith("you are well fed") for s in perceive(w, a)[0]["self"]["situation"])
    assert "you hold 10000 at most" in system_prompt(load()) and "at most: when you are full" not in system_prompt(load(overrides={"agents.max_energy": 0}))


def test_the_limit_can_be_switched_off():
    a = being("A", 50, energy=50000)
    a.carrying = [{"kind": "berries", "food": 1.0}]
    w, e = scene(a, **{"agents.max_energy": 0})
    do(w, e, a, "eat", "berries")
    assert a.energy > 51900

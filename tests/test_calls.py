"""Calling for help: how far it carries, whom it wakes and how often, who sees it, and what is remembered of help."""

import pytest
from test_mushrooms import being, do, scene

from tonglands.agents import calls
from tonglands.agents.actions import apply_decision, schema
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.protocol import agents_summary
from tonglands.saves import _pack, _unpack

help_ = lambda w, e, a, need: do(w, e, a, action="call_for_help", text=need)
seen = lambda w, a, b: next((s for s in perceive(w, a)[0]["seen"] if s["id"] == b.id), None)


def awake_again(*beings):
    for b in beings:
        b.wake, b.wake_reasons = False, []
        b.heard.clear()


def test_a_call_carries_further_than_talking_and_wakes_those_who_sleep():
    a, near, far = being("Ann", 2), being("Bob", 14, sleeping_until=10**6), being("Cid", 24, y=30)
    w, e = scene(a, near, far, **{"agents.call_reach": 13, "world.width": 64, "world.height": 64})
    do(w, e, a, action="say", text="hello there")
    assert not near.heard and near.is_sleeping(w.tick)
    assert 'you call for help: "food" (1 could hear it)' in help_(w, e, a, "food")
    assert near.wake and not near.is_sleeping(w.tick) and "Ann calls for help" in near.wake_reasons
    assert near.heard == [{"from": "Ann", "calls": "for help", "dir": "W", "dist": 12, "text": "food"}] and not far.heard
    near.remember_heard(w.tick)
    assert near.results[-1] == f't{w.tick}: Ann calls for help: "food"'


def test_the_same_need_wakes_nobody_twice_but_another_one_does():
    a, b = being("Ann"), being("Bob", 20)
    w, e = scene(a, b)
    help_(w, e, a, "food")
    awake_again(b)
    for words in ("I am starving, please help!", "please give me some berries", "help"):
        assert "all who can hear it know already" in help_(w, e, a, words)
    assert not b.wake and not b.heard and sum(ev["kind"] == "called" for ev in e.events) == 1
    help_(w, e, a, "a Snarl is after me")
    assert b.wake and b.heard[0]["text"] == "a Snarl is after me"
    awake_again(b)
    a.call["need"], a.call["heard"] = "food", {"Bob": w.tick}
    c = being("Cid", 12)
    w.agents["Cid"] = c  # somebody who has not heard it yet
    help_(w, e, a, "food")
    assert c.wake and not b.wake
    w.tick += w.cfg["agents"]["call_ticks"]
    help_(w, e, a, "food")
    assert b.wake


def test_after_only_help_what_is_needed_is_news():
    assert not calls.same_need("help", "food") and calls.same_need("food", "help me please") and calls.same_need("help", "please help")
    assert calls.same_need("wood for a fire", "I need more wood") and not calls.same_need("wood", "water")


def test_everybody_who_sees_the_caller_sees_it_for_a_while():
    a, b = being("Ann"), being("Bob", 19)
    w, e = scene(a, b)
    assert "calls_for_help" not in seen(w, b, a)
    help_(w, e, a, "food")
    late = w.agents["Cid"] = being("Cid", 14)  # didn't hear it
    assert seen(w, b, a)["calls_for_help"] == seen(w, late, a)["calls_for_help"] == "food"
    assert any('you have called for help: "food"' in s for s in perceive(w, a)[0]["self"]["situation"])
    assert next(s for s in agents_summary(w) if s["id"] == "Ann")["calls"] == "food"
    assert w.cfg["agents"]["call_ticks"] == 40  # four hours of six minutes a tick
    w.tick += 40
    assert "calls_for_help" not in seen(w, b, a) and "calls" not in next(s for s in agents_summary(w) if s["id"] == "Ann")


@pytest.mark.parametrize("words", ["fine", "I'm fine now", "no more help needed", "thank you!", "nothing", "all good"])
def test_it_can_take_its_call_back(words):
    a, b = being("Ann"), being("Bob", 19)
    w, e = scene(a, b)
    help_(w, e, a, "food")
    awake_again(b)
    assert "you call no longer for help" in help_(w, e, a, words)
    assert "calls_for_help" not in seen(w, b, a) and not b.wake


def test_nothing_that_is_needed_counts_as_taking_it_back():
    assert not any(calls.OVER.fullmatch(t) for t in ("food", "no food left", "I have nothing to eat", "a good spear", "not fine", "help", "water, thanks"))


def test_who_doesnt_see_the_caller_knows_where_the_call_came_from():
    a, b, c = being("Ann", 4), being("Bob", 22, genome={"sight": 8}), being("Cid", 22, y=17)
    w, e = scene(a, b, c, **{"world.width": 64, "world.height": 64})
    help_(w, e, a, "food")
    assert seen(w, b, a) is None
    assert perceive(w, b)[0]["calls_from_afar"] == [{"id": "Ann", "calls_for_help": "food", "came_from": "W", "dist": 18}]
    a.x = 18
    assert "calls_from_afar" not in perceive(w, b)[0]  # now it sees Ann
    a.x, a.alive = 4, False
    assert "calls_from_afar" not in perceive(w, b)[0]


def test_help_is_remembered_as_help():
    a, b, c = being("Ann"), being("Bob", 17, carrying=[{"kind": "berries", "food": 0.5}, {"kind": "berries", "food": 0.4}]), being("Cid", 18)
    w, e = scene(a, b, c)
    do(w, e, b, action="give", target="Ann", text="berries")
    assert a.bonds["Bob"] == {"gave": 1}
    help_(w, e, a, "food")
    do(w, e, b, action="give", target="Ann", text="berries")
    assert a.bonds["Bob"] == {"gave": 1, "helped": 1}
    assert seen(w, a, b)["history"].startswith("gave you something when you called for help")


def test_who_starves_is_told_who_in_sight_carries_food():
    food = lambda *kinds: [{"kind": k, "food": 0.5} for k in kinds]
    a, b, c, d = being("Ann", energy=100), being("Bob", 19, carrying=food("berries", "fish")), being("Cid", 14, carrying=food("white mushrooms")), being("Dot", 15, wood=3)
    w, e = scene(a, b, c, d)
    facts = lambda: [s for s in perceive(w, a)[0]["self"]["situation"] if "away, carries" in s]
    assert facts() == ["Cid, 2 steps away, carries white mushrooms", "Bob, 3 steps away, carries berries and fish"]
    a.knows = ["mushrooms"]
    assert facts() == ["Bob, 3 steps away, carries berries and fish"]
    a.energy = 9000
    assert facts() == []


def test_the_smallest_can_call_and_the_rules_say_how():
    cfg = load()
    a, b = being("Ann", born=0), being("Bob", 17)
    w, e = scene(a, b)
    assert "you call for help" in help_(w, e, a, "food")
    rules = system_prompt(cfg)
    assert "- call_for_help: text is what you need, in a few words. It carries 20 steps" in rules and "for 4 hours" in rules
    words = next(s for s in schema(cfg)["anyOf"] if "say" in s["properties"]["action"]["enum"])
    assert "call_for_help" in words["properties"]["action"]["enum"] and "text" in words["required"]


def test_one_can_call_with_a_line_in_the_water_and_a_call_outlives_a_save():
    a, b = being("Ann", plan={"kind": "fish", "x": 16, "y": 15, "until": 10**6}), being("Bob", 17)
    w, e = scene(a, b)
    apply_decision(w, e, a, {"thought": "", "action": "call_for_help", "text": "food"})
    assert a.plan and a.plan["kind"] == "fish"
    arrays = {}
    assert _unpack(_pack(a, arrays), arrays).call == a.call

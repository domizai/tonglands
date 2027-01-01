"""Saying the same thing over and over: merged in memory, and no reason for others to wake up."""

from collections import deque

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.condense import condense, said_before
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(n=3):
    w = generate(load(overrides={"world.width": 96, "world.height": 96, "weather.lightning_per_day": 0.0}))
    w.water[:] = 0
    w.agents = {f"A{i}": Agent(id=f"A{i}", x=50 + i, y=50, energy=5000, wake=False, results=deque(maxlen=50)) for i in range(1, n + 1)}
    return w, Engine(w, SYSTEMS), list(w.agents.values())


def say(w, e, a, text):
    for b in w.agents.values():
        b.wake = False
        b.remember_heard(w.tick)
    apply_decision(w, e, a, {"thought": "", "action": "say", "text": text})
    w.tick += 1
    return [b.id for b in w.agents.values() if b.wake and b is not a]


def test_repetitions_become_one_line_with_a_count():
    lines = ['t1: you wake up', 't5: A10 says "Yes, we are still a match."', 't5: you say "Yes, we are still a match." (3 could hear it)',
             't6: A7 says "yes, we are still a match, A4"', "t7: you eat 0.50 fruit; you feel stronger", "t8: plant: you carry no seeds", "t9: plant: you carry no seeds"]
    assert condense(lines) == [
        "t1: you wake up",
        't6: A10, you and A7 said "yes, we are still a match, A4" 3 times already',
        "t7: you eat 0.50 fruit; you feel stronger",
        "t9: plant: you carry no seeds (2 times by now)",
    ]
    assert condense(['t1: A3 says "Hello"', 't2: A3 says "Goodbye"']) == ['t1: A3 says "Hello"', 't2: A3 says "Goodbye"']


def test_an_echo_does_not_wake_anyone_again():
    w, e, (a, b, c) = scene()
    assert say(w, e, a, "Yes, we are still a match.") == ["A2", "A3"]
    assert say(w, e, b, "Yes, we are still a match, A1!") == ["A1"]  # it's news to the one named
    assert say(w, e, c, "Yes we are still a match") == []
    assert "said 2 times before; nobody takes notice" in c.results[-1]
    assert say(w, e, c, "There is fire in the north.") == ["A1", "A2"]
    assert len([r for r in perceive(w, a)[0]["recent"] if "match" in r]) == 1


def test_a_sleeper_is_left_alone_and_after_a_while_words_are_news_again():
    w, e, (a, b, c) = scene()
    say(w, e, a, "Shall we build a shelter?")
    b.sleeping_until = 10**6
    say(w, e, c, "Shall we build a shelter?")
    assert b.is_sleeping(w.tick)
    w.tick += 400
    assert "A2" in say(w, e, c, "Shall we build a shelter?") and not b.is_sleeping(w.tick)


def test_calling_someone_else_by_name_is_news_to_them():
    w, e, (a, b, c) = scene()
    say(w, e, a, "A2, wake up please.")
    assert "A3" in say(w, e, a, "A3, wake up please.")
    assert say(w, e, a, "A3, wake up please.") == []


def test_a_person_is_always_heard():
    w, e, (a, b, c) = scene()
    a.human = True
    say(w, e, a, "Can you hear me?")
    assert say(w, e, a, "Can you hear me?") == ["A2", "A3"]
    assert "nobody takes notice" not in a.results[-1]


def test_almost_the_same_words_count_but_different_ones_do_not():
    lines = ['t1: A2 says "Let us build the shelter together and have a child."']
    assert said_before(lines, "Let us build a shelter together and have a child.") == 1
    assert said_before(lines, "Let us go fishing at the lake.") == 0

"""Growing old, and what others can tell from a death."""

import json
from collections import deque

import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent, ability, looks
from tonglands.agents.perception import perceive
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.protocol import agent_detail
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate

GENOME = {"speed": 0.5, "sight": 20, "capacity": 3.0, "lifespan": 1000, "temperature": 0.8, "memory": 50, "patience": 200}


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id, x=50, age=100, energy=5000, **kw):
    return Agent(id=id, x=x, y=50, energy=energy, born=-age, genome=dict(GENOME), wake=False, results=deque(maxlen=50), **kw)


def seen(w, a, id):
    return next(s for s in perceive(w, a)[0]["seen"] if s["id"] == id)


def test_sight_and_speed_hold_in_the_first_half_of_life_and_then_fall():
    a = being("A")
    w, _ = scene(a, **{"life.decline": 0.6})
    for age, share in ((100, 1.0), (500, 1.0), (750, 0.8), (1000, 0.6)):
        a.born = -age
        assert ability(w, a, "sight") == pytest.approx(20 * share)
        assert ability(w, a, "speed") == pytest.approx(0.5 * share)


def test_the_old_see_less_and_walk_slower():
    young, old, far = being("Y"), being("O", age=980), being("F", x=68)
    w, e = scene(young, old, far)
    w.time_of_day = 0.5
    assert any(s["id"] == "F" for s in perceive(w, young)[0]["seen"])
    assert not any(s["id"] == "F" for s in perceive(w, old)[0]["seen"])
    walked = {}
    for a in (being("Y"), being("O", age=900)):
        w, e = scene(a)
        apply_decision(w, e, a, {"action": "move_to", "target": "E"})
        while a.plan:
            e.step()
        walked[a.id] = w.tick / (a.x - 50)  # it may stop early, if something comes into sight
    assert walked["O"] > walked["Y"]


@pytest.mark.parametrize("explain", [False, True])
def test_an_agent_notices_the_loss_once_per_step_and_the_reason_only_if_told(explain):
    a = being("A", age=499)
    w, e = scene(a, **{"life.explain_ageing": explain})
    for _ in range(300):
        e.step()
    lines = [r for r in a.results if "used to" in r]
    assert any("you see 19 steps far now; it used to be 20" in r for r in lines)
    assert any("walking 10 steps takes you" in r for r in lines)
    assert len(lines) == len(set(lines)) < 12
    assert all(("because of your age" in r) == explain for r in lines)


def test_nobody_notices_anything_in_the_first_half_of_life():
    a = being("A", age=100)
    w, e = scene(a)
    for _ in range(300):
        e.step()
    assert not any("used to" in r for r in a.results)


def test_others_look_young_grown_or_old():
    me, child, adult, old = being("M"), being("C", 51, age=10), being("G", 52, age=400), being("O", 53, age=800)
    w, _ = scene(me, child, adult, old)
    assert [seen(w, me, i)["looks"] for i in "CGO"] == ["young", "grown", "old"]


@pytest.mark.parametrize("cause, sign", [("old age", "old age"), ("starved", "starvation"), ("killed by A9", "wounds")])
def test_a_death_shows_its_cause_and_how_long_they_lived(cause, sign):
    near, asleep, far, v = being("N", 55), being("S", 52, sleeping_until=99), being("F", 100), being("V", age=600)
    w, e = scene(near, asleep, far, v, **{"time.day_ticks": 100})
    die(w, e, v, cause)
    assert near.results[-1].endswith(f"you see V die ({sign}); V lived 6.0 days") and near.wake
    assert not asleep.results and not far.results
    for _ in range(50):
        e.step()
    assert seen(w, near, "V")["doing"] == f"dead ({sign}), lived 6.0 days"  # the dead don't grow older
    assert "looks" not in seen(w, near, "V") and "A9" not in json.dumps(perceive(w, near)[0]["seen"])


def test_dying_of_old_age_is_seen():
    old, other = being("O", age=998), being("N", 53)
    w, e = scene(old, other)
    for _ in range(4):
        e.step()
    assert not old.alive and old.cause == "old age"
    assert any("die (old age)" in r for r in other.results)


def test_the_dead_are_no_partners():
    a, v = being("A", age=300), being("V", 51, age=300)
    w, e = scene(a, v)
    die(w, e, v, "starved")
    apply_decision(w, e, a, {"action": "reproduce", "target": "V"})
    assert "V is dead" in a.results[-1]


def test_the_viewer_gets_what_is_left_of_sight_and_speed():
    a = being("A", age=1000)
    w, _ = scene(a)
    w.time_of_day = 0.5
    d = agent_detail(w, "A")
    assert d["looks"] == "old" and d["now"] == {"sight": 12.0, "hearing": 8, "calling": 20, "speed": 0.3}


def test_the_viewer_can_look_at_someone_who_walks_into_the_unknown():
    a = being("A")
    w, e = scene(a)
    a.targets = perceive(w, a)[1]
    apply_decision(w, e, a, {"thought": "", "action": "move_to", "target": "N"})
    assert "known" in a.plan  # what it has seen so far, to notice what is new
    d = json.loads(json.dumps(agent_detail(w, "A")))
    assert d["plan"]["kind"] == "move" and d["thoughts_left"] > 0


def test_once_grown_up_one_is_told_how_long_beings_live_and_later_that_one_has_no_children():
    a = being("A")
    w, _ = scene(a)
    day = w.cfg["time"]["day_ticks"]
    w.cfg["genes"]["lifespan"]["mean"] = a.genome["lifespan"] = 3 * day
    w.cfg["life"].update(lifespan_fact=True, childless_fact=0.5, adult_share=0.15)

    def told(days):
        a.born = w.tick - int(days * day)
        return [s for s in perceive(w, a)[0]["self"]["situation"] if "beings live" in s or "no children" in s]

    old = lambda days: f"you are {days} days old; beings live for about 3 days"
    assert told(0.2) == told(0.4) == []  # still a child
    assert told(0.5) == [old(0.5)] and told(1.4) == [old(1.4)]
    assert told(1.6) == [old(1.6), "you have no children"]
    a.genome["lifespan"] = 2 * day  # it isn't told how long it has itself
    assert told(1.8)[0] == old(1.8)
    a.children = ["B"]
    assert told(1.6) == [old(1.6)]
    w.cfg["life"]["lifespan_fact"], a.children = False, []
    assert told(1.6) == ["you have no children"] and told(1) == []
    w.cfg["life"]["childless_fact"] = 0
    assert told(1.6) == []

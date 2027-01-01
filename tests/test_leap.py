"""Another time of day, at once: the clock jumps, and nobody notices anything but the light."""

import dataclasses

import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.goods import open_offer
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.leap import AGENT, DEER, WOLF, leap
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS
from tonglands.systems.deer import Deer
from tonglands.systems.wolves import Wolf


def world(**over):
    return fresh_world(load(overrides={"world.width": 48, "world.height": 48, "world.seed": 9, "climate.settle_days": 0.0, "time.day_ticks": 1200, **over}))


def test_it_is_that_late_today_or_tomorrow():
    w = world()
    assert w.tick == 300
    for hour, tick in ((18, 900), (18, 900), (6, 1500), (5.9, 2695), (24, 3600)):
        leap(w, hour)
        assert w.tick == tick and w.time_of_day == pytest.approx(tick % 1200 / 1200)
    w.cfg["year"]["days"] = 0  # or it could be autumn by now
    leap(w, 6)
    cold = w.temperature.mean()
    leap(w, 15)
    assert w.temperature.mean() > cold + 3


def test_nobody_gets_older_or_wakes_or_misses_anything():
    w = world()
    e = Engine(w, SYSTEMS)
    a, b, c, *_ = w.agents.values()
    for x in w.agents.values():
        x.wake = False
    c.x, c.y = a.x, (a.y + 1) % w.h
    b.x, b.y = (a.x + 1) % w.w, a.y
    c.sleeping_until, c.plan = w.tick + 200, {"kind": "sleep", "started": w.tick}
    a.wood = 2
    a.trades[b.id] = {"give": "wood", "want": "berries", "tick": w.tick}
    a.offers[b.id] = w.tick - 10
    a.notebook = [{"tick": w.tick - 100, "text": "x"}]
    ages = [x.age(w) for x in w.agents.values()] + [w.tick - d.born for d in w.deer.values()] + [w.tick - o.born for o in w.wolves.values()]
    offer = open_offer(w, a, b)
    by = leap(w, 2)
    assert by == 1000
    assert ages == [x.age(w) for x in w.agents.values()] + [w.tick - d.born for d in w.deer.values()] + [w.tick - o.born for o in w.wolves.values()]
    assert c.is_sleeping(w.tick + 199) and not c.is_sleeping(w.tick + 200) and c.plan["started"] == w.tick
    assert offer and open_offer(w, a, b) and w.tick - a.offers[b.id] == 10 and w.tick - a.notebook[0]["tick"] == 100
    for _ in range(20):
        e.step()
    assert not e.errors and all(x.alive for x in w.agents.values())


def test_every_field_that_holds_a_tick_goes_along():
    """A new one must be added to leap.py, or a jump would disturb it."""
    counted = {"tick", "until", "since", "born", "died", "birth", "bite", "used"}
    for cls, names in ((Agent, AGENT), (Deer, DEER), (Wolf, WOLF)):
        ticks = {f.name for f in dataclasses.fields(cls) if counted & set(f.name.split("_")) and "int" in str(f.type)} - {"tokens_used"}
        assert ticks == set(names), cls.__name__


def test_the_one_who_walks_arrives():
    w = world()
    e = Engine(w, SYSTEMS)
    a = next(iter(w.agents.values()))
    a.wake = False
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"action": "move_to", "target": "N"})
    leap(w, 12)
    for _ in range(5):
        a.wake = False
        e.step()
    assert not e.errors and w.tick == 605

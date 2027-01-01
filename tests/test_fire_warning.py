"""A fire that comes close wakes agents and tells them where it is."""

from collections import deque

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.system import agents_tick
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(**over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:] = 0
    a = Agent(id="A", x=2, y=50, energy=5000, wake=False, results=deque(maxlen=50))
    w.agents = {"A": a}
    return w, Engine(w, SYSTEMS), a


def tick(w, e, *burning):
    """One tick of the agents only, with exactly these cells on fire."""
    w.burning[:] = False
    for x, y in burning:
        w.burning[y, x] = True
    agents_tick(w, e)
    w.tick += 1


def warnings(a):
    return [r.split(": ", 1)[1] for r in a.results if "wildfire" in r]


def test_a_close_fire_wakes_a_sleeper_and_says_where_it_is():
    w, e, a = scene()
    apply_decision(w, e, a, {"action": "sleep"})
    tick(w, e, (12, 50))
    assert a.is_sleeping(w.tick) and not a.wake
    tick(w, e, (126, 50))  # four steps west, across the edge of the map
    assert not a.is_sleeping(w.tick) and a.wake and "a wildfire is close" in a.wake_reasons
    assert warnings(a) == ["a wildfire is spreading 4 steps to the W of you; E leads away from it"]


def test_warned_once_again_when_almost_there_and_anew_after_the_danger():
    w, e, a = scene()
    for x in (7, 6, 5, 6, 4, 3, 4):  # five steps away, then ever closer
        tick(w, e, (x, 50))
    assert warnings(a) == ["a wildfire is spreading 5 steps to the E of you; W leads away from it", "a wildfire is spreading 2 steps to the E of you; W leads away from it"]
    tick(w, e, (30, 50))
    tick(w, e, (7, 50))
    assert len(warnings(a)) == 3


def test_a_fire_at_the_edge_of_the_range_does_not_nag():
    w, e, a = scene()
    for _ in range(10):
        tick(w, e, (7, 50))
        tick(w, e, (8, 50))
    assert len(warnings(a)) == 1


def test_the_warning_can_be_switched_off():
    w, e, a = scene(**{"agents.fire_warning": 0})
    tick(w, e, (3, 50))
    assert not warnings(a) and not a.wake

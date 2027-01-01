"""Beings feel the temperature, and notice when it is another one where they have gone."""

import pytest

from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.agents.system import _notice_warmth
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(**kw):
    w = generate(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "deer.enabled": False, "wolves.enabled": False}))
    a = Agent(**{"id": "Ann", "x": 20, "y": 20, "energy": 8000, "wake": False, **kw})
    w.agents = {"Ann": a}
    w.elev[:], w.water[:], w.rain[:], w.veg[:], w.temperature[:] = 5.0, 0.0, 0.0, 0, 10.0
    _notice_warmth(w, a)
    return w, a


def told(a):
    return [r.split(": ", 1)[1] for r in a.results if "degrees" in r]


def goes(w, a, x, y):
    a.x, a.y = x, y
    _notice_warmth(w, a)


def test_it_feels_how_warm_it_is_in_degrees():
    w, a = scene()
    w.time_of_day = 0.5
    assert perceive(w, a)[0]["world"]["temperature"] == "mild, it feels like 10 degrees"
    w.temperature[:] = -0.3
    assert perceive(w, a)[0]["world"]["temperature"] == "freezing, it feels like 0 degrees"
    w.temperature[:], w.shelter[20, 20] = -5.0, 1.0
    assert perceive(w, a)[0]["world"]["temperature"] == "mild, it feels like 10 degrees"  # in a shelter


def test_higher_up_it_is_colder_and_down_again_warmer():
    w, a = scene()
    rate = w.cfg["climate"]["lapse_rate"]
    w.elev[:, 30:], w.temperature[:, 30:] = 15.0, 10.0 - 10 * rate
    goes(w, a, 32, 20)
    assert told(a) == ["it is about 3 degrees colder up here than where you came from"]
    goes(w, a, 33, 20)
    assert len(told(a)) == 1  # once is enough
    goes(w, a, 20, 20)
    assert told(a)[1] == "it is about 3 degrees warmer down here than where you came from"


def test_where_height_isnt_the_reason_it_isnt_named():
    w, a = scene()
    w.temperature[30:] = 6.0
    goes(w, a, 20, 32)
    assert told(a) == ["it is about 4 degrees colder here, further to the S, than where you came from"]
    # Higher up, and yet warmer.
    w.elev[:, 30:], w.temperature[:, 30:] = 9.0, 10.0
    goes(w, a, 32, 32)
    assert told(a)[1] == "it is about 4 degrees warmer here, further to the E, than where you came from"


def test_not_on_the_way_not_for_little_and_not_because_of_the_hour():
    w, a = scene()
    w.temperature[:, 30:] = 6.0
    a.plan = {"kind": "move"}
    goes(w, a, 32, 20)
    assert told(a) == []
    a.plan = None
    w.temperature[:] -= 6.0  # night falls, everywhere
    goes(w, a, 32, 20)
    assert told(a) == ["it is about 4 degrees colder here, further to the E, than where you came from"]
    w.temperature[:, 40:] = float(w.temperature[20, 32]) - 1.0
    goes(w, a, 42, 20)
    assert len(told(a)) == 1


def test_on_a_warm_day_it_doesnt_matter_but_at_night_it_does():
    w, a = scene()
    w.time_of_day, w.temperature[:], w.temperature[:, 30:] = 0.5, 20.0, 15.0
    goes(w, a, 32, 20)
    assert told(a) == []
    w.time_of_day = 0.0  # it feels up to six degrees colder
    goes(w, a, 32, 20)
    assert told(a) == ["it is about 5 degrees colder here, further to the E, than where you came from"]


def test_many_short_ways_add_up():
    w, a = scene()
    for x in range(20, 40):
        w.temperature[:, x] = 10.0 - (x - 20) * 0.5
    for x in range(21, 32):
        goes(w, a, x, 20)
    assert len(told(a)) == 3 and all("2 degrees colder" in t for t in told(a))


def test_in_the_running_world_it_is_told_right_after_it_has_arrived():
    w, a = scene(energy=9000)
    w.veg[:] = 1
    w.temperature[:, 26:] = 3.0
    a.plan = {"kind": "move", "x": 30, "y": 20, "near": 0, "label": "the hill", "started": w.tick}
    e = Engine(w, [s for s in SYSTEMS if s.__name__ == "agents_tick"])
    for _ in range(120):
        w.tick += 1
        e.step()
        if a.plan is None:
            break
    lines = list(a.results)
    assert (a.x, a.y) == (30, 20) and "you arrive at the hill" in lines[-2] and lines[-1].endswith("7 degrees colder here, further to the E, than where you came from")

"""The world must not stop: not for a birth in the middle of a tick, and not for an error in a system."""

import asyncio
import time
from collections import deque

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents, systems=SYSTEMS):
    w = generate(load(overrides={"world.width": 96, "world.height": 96, "weather.lightning_per_day": 0.0}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, systems)


def being(id, x):
    return Agent(id=id, x=x, y=50, energy=9000, born=-4000, wake=False, results=deque(maxlen=50))


def test_a_child_born_on_arrival_does_not_crash_the_tick():
    a, b, c = being("A1", 50), being("A2", 60), being("A3", 80)
    w, e = scene(a, b, c)
    w.next_agent_number = 4
    b.offers["A1"] = 0  # A2 has already offered; A1 walks over and accepts
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"action": "reproduce", "target": "A2", "child": "Luna"})
    assert a.plan
    for _ in range(80):
        e.step()
    assert "Luna" in w.agents and w.tick == 80  # the name it chose came along


def test_an_error_in_one_system_is_reported_and_the_world_goes_on(capsys):
    def broken(world, engine):
        if world.tick == 3:
            raise ValueError("oops")

    w, e = scene(systems=[broken])

    async def run():
        e.running, e.speed = True, 0
        task = asyncio.create_task(e.run())
        await asyncio.sleep(0.2)
        e.running = False
        task.cancel()

    asyncio.run(run())
    assert w.tick > 10 and e.errors == 1
    assert "ValueError in broken at tick 3: oops" in e.status()["error"] and "oops" in capsys.readouterr().out


def test_minds_go_on_after_an_error():
    w, e = scene(being("A1", 50))
    rt = AgentRuntime(e, llm=None)
    calls = []

    def stumble():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("once")

    rt._start_thoughts = stumble

    async def run():
        task = asyncio.create_task(rt.run())
        await asyncio.sleep(0.2)
        task.cancel()

    asyncio.run(run())
    assert len(calls) > 2 and e.errors == 1


def test_an_error_with_one_agent_leaves_the_others_their_tick():
    a, b = being("A1", 50), being("A2", 60)
    w, e = scene(a, b)
    e.guarded = True
    a.genome = {"speed": "not a number", "lifespan": 15000, "sight": 20, "capacity": 3.0}
    w.intents.append(("A1", None))  # a decision nobody can apply
    before = b.energy
    for _ in range(5):
        e.step()
    assert w.tick == 5 and b.energy < before and e.errors >= 2 and "agent A1" in e.error
    assert not w.intents


def test_a_world_runs_as_fast_as_it_can_unless_one_slows_it_down():
    assert Engine(fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0})), []).status()["speed"] == 0


def test_how_long_a_tick_takes_is_told_on_average_with_the_waiting_but_without_a_pause():
    world = generate(load(overrides={"world.width": 16, "world.height": 16, "agents.count": 0}))
    e = Engine(world, [lambda w, e: None])
    assert e.status()["takes"] is None and e.status()["works_ms"] is None
    thinks = {"until": 0.0}
    e.minds_busy = lambda: time.perf_counter() < thinks["until"]

    async def go():
        e.speed, e.running = 20, True  # a tick every 50 ms
        task = asyncio.create_task(e.run())
        await asyncio.sleep(0.4)
        e.running = False
        await asyncio.sleep(0.4)
        e.running = True
        await asyncio.sleep(0.2)
        quick = e.status()
        thinks["until"] = time.perf_counter() + 0.5
        await asyncio.sleep(0.65)
        task.cancel()
        return quick, e.status()

    quick, slow = asyncio.run(go())
    assert 0.045 <= quick["takes"] <= 0.09  # the pause doesn't count
    assert slow["takes"] > quick["takes"] + 0.015  # but thinking does
    assert 0 <= slow["works_ms"] < 5
    assert 0 < quick["takes_of"] < slow["takes_of"] <= 20  # and it says of how many ticks
    e.last_tick_ms = 0
    e.worked.extend([1.0] * 50 + [3.0] * 50)
    assert e.status()["works_ms"] == 2.0 and e.status()["works_of"] == 100
    e.reset(world)
    assert e.status()["takes"] is None and e.status()["works_ms"] is None and e.status()["takes_of"] == e.status()["works_of"] == 0

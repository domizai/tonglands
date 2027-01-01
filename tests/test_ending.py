"""Once everybody is dead the world stops, and tells who was the last."""

import asyncio
from collections import deque

from tonglands.agents.body import Agent
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*names):
    w = generate(load(overrides={"world.width": 32, "world.height": 32, "agents.count": 0}))
    w.agents = {n: Agent(id=n, x=10 + i, y=10, energy=5000, wake=False, results=deque(maxlen=9)) for i, n in enumerate(names)}
    w.next_agent_number = len(names) + 1
    return w, Engine(w, SYSTEMS)


def let_run(e, seconds=0.25):
    async def go():
        task = asyncio.create_task(e.run())
        await asyncio.sleep(seconds)
        task.cancel()

    asyncio.run(go())


def test_the_world_stops_with_the_last_one_and_not_before():
    w, e = scene("A", "B")
    deadly = {5: "A", 9: "B"}
    e.systems = [lambda w, e: w.tick in deadly and die(w, e, w.agents[deadly[w.tick]], "starved")]
    e.running = True
    let_run(e)
    assert not e.running and w.tick == 10
    assert e.status()["ended"] == {"lived": 2, "last": {"agent": "B", "cause": "starved", "tick": 9}}
    e.running = True  # one can still watch it without them
    let_run(e)
    assert e.running and w.tick > 20


def test_a_person_keeps_it_going_until_they_are_gone_too():
    w, e = scene("A", "Me")
    w.agents["Me"].human = True
    w.cfg["agents"]["person_pace"] = 0  # a person slows it down
    e.systems = [lambda w, e: w.tick == 3 and die(w, e, w.agents["A"], "starved")]
    e.running = True
    let_run(e)
    assert e.running and w.tick > 3 and e.ended() is None
    del w.agents["Me"]  # they leave
    let_run(e)
    assert not e.running and e.ended()["last"]["agent"] == "A"


def test_a_world_in_which_nobody_has_ever_lived_just_runs():
    w, e = scene()
    e.running = True
    let_run(e, 0.1)
    assert e.running and e.ended() is None


def test_another_world_begins_anew():
    w, e = scene("A")
    e.systems = [lambda w, e: w.tick == 2 and "A" in w.agents and die(w, e, w.agents["A"], "starved")]
    e.running = True
    let_run(e, 0.1)
    assert not e.running and e.ended()
    other, _ = scene()
    e.reset(other)
    assert e.ended() is None
    e.running = True
    let_run(e, 0.1)
    assert e.running

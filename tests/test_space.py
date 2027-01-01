"""One living agent per cell: walking around others, being blocked, room for births."""

import random

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import DIRS, Agent, populate
from tonglands.agents.system import agents_tick, die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def flat_world(**over):
    """Dry, empty grassland, so only bodies are in the way."""
    cfg = load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over})
    w = generate(cfg)
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {}
    return w, Engine(w, SYSTEMS)


def add(w, name, x, y, **kw):
    w.agents[name] = Agent(id=name, x=x, y=y, energy=kw.pop("energy", 5000), wake=False, **kw)
    return w.agents[name]


def run(w, e, ticks):
    """Only the agents' tick, so water and weather don't interfere."""
    for _ in range(ticks):
        agents_tick(w, e)
        w.tick += 1
        cells = [(a.x, a.y) for a in w.agents.values() if a.alive]
        assert len(cells) == len(set(cells)), "two living agents share a cell"


def walk_to(w, e, agent, x, y):
    agent.targets = {"w1": ("cell", x, y)}
    apply_decision(w, e, agent, {"thought": "", "action": "move_to", "target": "w1"})


def test_an_agent_walks_around_a_wall_of_others():
    w, e = flat_world()
    a = add(w, "A1", 20, 20)
    for i, y in enumerate(range(17, 24)):  # a wall across the way
        add(w, f"B{i}", 22, y)
    walk_to(w, e, a, 26, 20)
    run(w, e, 200)
    assert (a.x, a.y) == (26, 20)


def test_an_agent_finds_its_way_around_water():
    w, e = flat_world()
    a = add(w, "A1", 20, 20)
    w.water[16:25, 23] = 2.0  # a bay, open towards the agent
    w.water[16, 20:23] = 2.0
    w.water[24, 20:23] = 2.0
    walk_to(w, e, a, 27, 20)
    run(w, e, 300)
    assert (a.x, a.y) == (27, 20)


def test_surrounded_agents_are_told_who_blocks_them():
    w, e = flat_world()
    a = add(w, "A1", 30, 30)
    for i, (dx, dy) in enumerate(DIRS.values()):
        add(w, f"B{i}", 30 + dx, 30 + dy)
    walk_to(w, e, a, 40, 30)
    run(w, e, 10)
    assert (a.x, a.y) == (30, 30) and a.plan is None
    assert "the way is blocked by B" in a.results[-1]


def test_the_dead_do_not_block():
    w, e = flat_world()
    a = add(w, "A1", 30, 30)
    for i, (dx, dy) in enumerate(DIRS.values()):
        die(w, e, add(w, f"B{i}", 30 + dx, 30 + dy), "starved")
    walk_to(w, e, a, 34, 30)
    run(w, e, 60)
    assert (a.x, a.y) == (34, 30)


def test_a_birth_needs_a_free_cell():
    w, e = flat_world(**{"life.alone": True})
    a = add(w, "A1", 50, 50, born=-3000)
    for i, (dx, dy) in enumerate(DIRS.values()):
        add(w, f"B{i}", 50 + dx, 50 + dy)
    apply_decision(w, e, a, {"thought": "", "action": "reproduce"})
    assert "no room for a child" in a.results[-1]
    assert a.energy == 5000 and not a.children  # nothing is paid
    die(w, e, w.agents["B3"], "starved")
    free = (w.agents["B3"].x, w.agents["B3"].y)
    apply_decision(w, e, a, {"thought": "", "action": "reproduce"})
    child = w.agents[a.children[0]]
    assert (child.x, child.y) == free


def test_a_crowd_never_shares_cells():
    w, e = flat_world()
    rng = random.Random(1)
    cells = rng.sample([(x, y) for x in range(40, 47) for y in range(40, 47)], 30)
    crowd = [add(w, f"A{i}", x, y) for i, (x, y) in enumerate(cells)]
    for _ in range(60):
        for a in crowd:
            if a.plan is None:
                walk_to(w, e, a, rng.randrange(38, 50), rng.randrange(38, 50))
        run(w, e, 5)  # asserts that no two share a cell


def test_founders_start_on_different_cells():
    w, _ = flat_world(**{"agents.count": 12})
    populate(w)
    assert len({(a.x, a.y) for a in w.agents.values()}) == len(w.agents) == 12

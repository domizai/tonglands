"""Growing up: what a child can do and carry, and when it learns that it can do more."""

import json
from collections import deque

import pytest

from tonglands import saves
from tonglands.agents.actions import ACTIONS, _birth, apply_decision, schema
from tonglands.agents.body import Agent, food_room, most_wood, not_yet, strength
from tonglands.agents.genome import founder
from tonglands.agents.mind import AgentRuntime, system_prompt
from tonglands.agents.perception import perceive
from tonglands.agents.steady import read
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.protocol import agent_detail
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate

GENOME = {"speed": 0.5, "sight": 20, "capacity": 3.0, "strength": 1.0, "lifespan": 10000, "temperature": 0.8, "memory": 50, "patience": 5000}
GROWN = 1500  # 15 % of that
EARLY, LATE = {"plant", "pour", "build", "dig", "fish", "trade", "name"}, {"steal", "attack", "reproduce"}


def being(id, x=50, age=0, energy=9000, **kw):
    return Agent(id=id, x=x, y=50, energy=energy, born=-age, genome=dict(GENOME), wake=False, results=deque(maxlen=50), **kw)


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 96, "world.height": 96, "weather.lightning_per_day": 0.0, "deer.enabled": False, "wolves.enabled": False, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def answers(cfg, young):
    return {a for s in schema(cfg, young)["anyOf"] for a in s["properties"]["action"]["enum"]}


@pytest.mark.parametrize("age, missing", [(0, EARLY | LATE), (374, EARLY | LATE), (375, LATE), (1499, LATE), (GROWN, set())])
def test_the_rules_and_the_answers_hold_only_what_it_is_old_enough_for(age, missing):
    a = being("A1", age=age)
    w, _ = scene(a)
    assert not_yet(w, a) == missing and set(agent_detail(w, "A1")["too_young_for"]) == missing
    assert answers(w.cfg, missing) == set(ACTIONS) - missing
    rules = system_prompt(w.cfg, missing)
    listed = {line[2:].split(":")[0] for line in rules.split("\n") if line.startswith("- ")}
    assert listed == set(ACTIONS) - missing - {"swim", "row"}  # those are told only beside deep water, or beside a boat
    last = rules.split("target: for ")[1]
    assert not any(f"{m}," in last or f" {m}." in last for m in missing)


def test_the_model_gets_the_rules_for_that_age():
    import asyncio
    child, old = being("A1"), being("A2", x=52, age=3000)
    w, e = scene(child, old)
    asked = {}

    async def llm(messages, options):
        me = read(messages)["self"]["you_are"]
        asked[me] = ("- attack" in messages[0]["content"], "attack" in str(options["schema"]))
        return json.dumps({"thought": "", "action": "wait"}), {"prompt_tokens": 100, "completion_tokens": 5}

    async def both():
        r = AgentRuntime(e, llm)
        r._slots = asyncio.Semaphore(2)
        r._write_log = lambda entry: None
        await asyncio.gather(r.think(w, child), r.think(w, old))

    asyncio.run(both())
    assert asked == {"A1": (False, False), "A2": (True, True)}


def test_what_it_tries_all_the_same_does_not_work():
    child, other = being("A1", wood=1), being("A2", x=51, age=3000)
    w, e = scene(child, other)
    for decision in ({"action": "attack", "target": "A2"}, {"action": "build", "what": "campfire"}, {"action": "try", "text": "build a campfire"}):
        child.targets = perceive(w, child)[1]
        apply_decision(w, e, child, {"thought": "", **decision})
        assert "still too small for that" in child.results[-1]
    assert other.energy == 9000 and child.wood == 1 and not w.campfire.any()
    child.born = -400
    apply_decision(w, e, child, {"thought": "", "action": "build", "what": "campfire"})
    assert w.campfire.any()


def test_it_is_told_once_when_it_can_do_more():
    a = being("A1")
    w, e = scene(a, **{"agents.metabolism": 0.0})
    told = lambda: [r.split(": ", 1)[1] for r in a.results if "from now on" in r]
    e.step()
    assert told() == []
    w.tick = 374
    e.step(); e.step()
    assert len(told()) == 1 and told()[0].startswith("you have grown") and "build" in told()[0] and "attack" not in told()[0]
    assert a.wake and "you have grown" in a.wake_reasons
    w.tick = 1499
    e.step(); e.step(); e.step()
    assert len(told()) == 2 and told()[1].startswith("you are grown up") and "attack" in told()[1]


def test_the_grown_are_told_nothing_and_neither_are_those_from_older_saves(tmp_path):
    a, b = being("A1", age=3000), being("A2", x=52, age=600)
    w, e = scene(a, b)
    info, state, arrays = saves.snapshot(e, "old")
    for agent in state["world"]["agents"].values():
        del agent["v"]["stage"]
    del state["world"]["cfg"]["growing"]
    saves.write(tmp_path / "old.npz", info, state, arrays)
    w = saves.read(tmp_path / "old.npz", load()).world
    e = Engine(w, SYSTEMS)
    e.step(); e.step()
    assert not any("from now on" in r for x in w.agents.values() for r in x.results)
    assert not_yet(w, w.agents["A2"]) == LATE


def test_strength_and_what_it_can_carry_grow_evenly():
    a = being("A1")
    w, _ = scene(a)
    seen = []
    for age in (0, GROWN // 2, GROWN, 5000):
        a.born = -age
        seen.append((round(strength(w, a), 2), round(food_room(w, a), 2), most_wood(w, a)))
    assert seen == [(0.3, 0.9, 2), (0.65, 1.95, 5), (1.0, 3.0, 8), (1.0, 3.0, 8)]


def test_no_hints_at_what_it_is_too_young_for():
    a, b = being("A1", age=3000), being("A2", x=51, age=3000)
    a.seeds = {"grain": {"amount": 4.0, "genome": {"yield": 1.0, "drought": 0.3, "speed": 1.0}}}
    b.trades = {"A1": {"give": "wood", "want": "seeds", "tick": 0}}
    w, _ = scene(a, b)
    facts = lambda: " | ".join(perceive(w, a)[0]["self"]["situation"])
    assert "free ground around you" in facts() and "A2 offers you" in facts()
    a.born = 0
    assert "free ground around you" not in facts() and "A2 offers you" not in facts()


def test_a_newborn_starts_small_and_the_whole_can_be_switched_off():
    a, b = being("A1", age=3000), being("A2", x=51, age=3000)
    w, e = scene(a, b)
    a.genome, b.genome = founder(w.cfg, w.rng), founder(w.cfg, w.rng)
    child, _ = _birth(w, e, [a, b], (50, 51))
    assert not_yet(w, child) == EARLY | LATE
    w.cfg["growing"]["enabled"] = False
    assert not_yet(w, child) == set() and strength(w, child) == child.genome["strength"]


def test_the_latest_thoughts_are_kept_for_whoever_watches():
    a = being("A1", age=5000)
    w, e = scene(a)
    for i in range(20):
        w.tick = i
        apply_decision(w, e, a, {"thought": f"thought {i}", "action": "wait"})
    apply_decision(w, e, a, {"action": "wait"})  # without one
    told = json.loads(json.dumps(agent_detail(w, "A1")))["thoughts"]
    assert told == [{"tick": i, "text": f"thought {i}"} for i in range(3, 20)]
    # Walking there first and doing it then is one thought, not two.
    w.food[50, 55], w.veg[50, 55] = 1, Veg.BERRY
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "berries", "action": "take", "target": "f1"})
    assert a.plan and a.plan["then"]
    for _ in range(60):
        a.wake = False
        e.step()
    assert a.last_action["action"] == "take" and not a.plan
    assert [t["text"] for t in a.thoughts][-2:] == ["thought 19", "berries"]


def test_nobody_asks_a_child_for_a_child():
    a, child = being("A", age=6000), being("B", x=51, age=100)
    w, e = scene(a, child)
    child.wake = False
    said = len(child.results)
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": "reproduce", "target": "B", "child": "Pip"})
    assert a.results[-1].endswith("reproduce B: B is still too young to have a child") and not a.offers
    assert len(child.results) == said and not child.wake  # it hears nothing of it
    child.born = w.tick - 6000  # once it has grown up, it is asked
    apply_decision(w, e, a, {"thought": "", "action": "reproduce", "target": "B", "child": "Pip"})
    assert "B" in a.offers and "A wants to have a child with you" in child.results[-1] and child.wake

import asyncio

import json

import numpy as np
import pytest

from tonglands.agents.wire import Unreachable
from tonglands.agents.actions import addressed, apply_decision, schema
from tonglands.agents.body import Agent, populate, wrap_delta
from tonglands.agents.mind import AgentRuntime, system_prompt
from tonglands.agents.perception import perceive
from tonglands.agents.steady import read
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def world_with_agents(**over):
    cfg = load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "agents.names": False, **over})
    w = generate(cfg)
    populate(w)
    return w, Engine(w, SYSTEMS)


def test_agents_start_on_dry_land_near_each_other():
    w, _ = world_with_agents()
    assert len(w.agents) == w.cfg["agents"]["count"]
    first = w.agents["A1"]
    for a in w.agents.values():
        assert w.water[a.y, a.x] <= w.cfg["water"]["wet_depth"]
        dx, dy = wrap_delta(w, first.x, first.y, a.x, a.y)
        assert max(abs(dx), abs(dy)) <= 16


def test_perception_names_food_with_ids_and_directions():
    w, _ = world_with_agents()
    a = Agent(id="T", x=10, y=10, energy=100)
    w.agents = {"T": a}
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.veg[7, 13] = Veg.BERRY  # 3 east, 3 north
    w.food[7, 13] = 0.5
    p, targets = perceive(w, a)
    food = [s for s in p["seen"] if s["id"] == "f1"][0]
    assert food["kind"] == "berry bush" and food["dir"] == "NE" and food["dist"] == 3
    assert targets["f1"] == ("plant", 13, 7)
    assert p["self"]["energy"] == 100


def test_walk_to_food_take_it_and_eat_it():
    w, e = world_with_agents()
    a = Agent(id="T", x=20, y=20, energy=500)
    w.agents = {"T": a}
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.veg[20, 26] = Veg.BERRY
    w.food[20, 26] = 0.5
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"action": "move_to", "target": "f1"})
    for _ in range(40):
        e.step()
    assert a.plan is None and abs(a.x - 26) <= 1  # arrived next to the bush
    apply_decision(w, e, a, {"action": "take", "target": "f1"})
    assert a.carrying and a.carrying[0]["kind"] == "berries"
    before = a.energy
    apply_decision(w, e, a, {"action": "eat", "target": "berries"})
    assert a.energy > before and not a.carrying


def test_speech_reaches_those_near_enough():
    w, e = world_with_agents()
    speaker = Agent(id="S", x=50, y=50, energy=100)
    near = Agent(id="N", x=53, y=50, energy=100, wake=False)
    far = Agent(id="F", x=90, y=50, energy=100, wake=False)
    w.agents = {a.id: a for a in (speaker, near, far)}
    apply_decision(w, e, speaker, {"action": "say", "text": "hello"})
    assert near.heard and near.heard[0]["text"] == "hello" and near.wake
    assert not far.heard and not far.wake


def test_an_agent_that_never_eats_starves():
    w, e = world_with_agents(**{"agents.metabolism": 5.0})
    a = w.agents["A1"]
    a.energy = 20
    for _ in range(10):
        e.step()
    assert not a.alive and a.cause == "starved"
    assert any(ev["kind"] == "died" for ev in e.events)


def test_unknown_attempts_are_logged_and_do_nothing():
    w, e = world_with_agents()
    a = w.agents["A1"]
    apply_decision(w, e, a, {"action": "try", "text": "fly over the lake"})
    assert "Nothing happens" in a.results[-1]
    assert any(ev["kind"] == "attempt" and ev["text"] == "fly over the lake" for ev in e.events)


def test_minds_think_with_a_model_and_pay_for_it():
    w, e = world_with_agents(**{"agents.count": 2, "agents.energy_per_token": 1.0})
    asked = []

    async def fake_llm(messages, ac):
        perception = read(messages)
        asked.append(perception)
        return json.dumps({"thought": "hungry", "action": "say", "text": "hi"}), {"prompt_tokens": 90, "completion_tokens": 10}

    async def run():
        runtime = AgentRuntime(e, llm=fake_llm)
        runtime._write_log = lambda entry: None  # keep the test from writing run files
        e.runtime = runtime
        e.running = True
        task = asyncio.create_task(runtime.run())
        await asyncio.sleep(0.3)
        task.cancel()
        e.running = False

    start = {a.id: a.energy for a in w.agents.values()}
    asyncio.run(run())
    assert asked and "self" in asked[0] and "seen" in asked[0]
    assert len(w.intents) >= 2  # both agents decided
    for a in w.agents.values():
        assert a.energy <= start[a.id] - 100  # 100 tokens at 1 energy each
    e.step()
    assert any(ev["kind"] == "said" for ev in e.events)


def test_heard_speech_is_new_once_and_then_remembered():
    w, e = world_with_agents()
    speaker = Agent(id="S", x=50, y=50, energy=100, wake=False)
    listener = Agent(id="L", x=53, y=50, energy=1000, wake=False)
    w.agents = {a.id: a for a in (speaker, listener)}
    asked = []

    async def fake_llm(messages, ac):
        asked.append(read(messages))
        return json.dumps({"thought": "", "action": "sleep"}), {}

    async def think_twice():
        runtime = AgentRuntime(e, llm=fake_llm)
        runtime._write_log = lambda entry: None
        runtime._slots = asyncio.Semaphore(1)
        await runtime.think(w, listener)
        await runtime.think(w, listener)

    apply_decision(w, e, speaker, {"action": "say", "text": "berries in the north"})
    asyncio.run(think_twice())
    line = f't{w.tick}: S says "berries in the north"'
    assert asked[0]["heard"][0]["text"] == "berries in the north" and line not in asked[0]["recent"]
    assert not asked[1]["heard"] and asked[1]["recent"].count(line) == 1


def test_schema_lists_every_instinct_and_speaking_needs_words():
    shapes = schema(load())["anyOf"]
    actions = [a for s in shapes for a in s["properties"]["action"]["enum"]]
    assert sorted(actions) == sorted(["move_to", "swim", "row", "search", "take", "eat", "put", "plant", "pour", "build", "dig", "fish", "give", "trade", "steal", "attack", "say", "call_for_help", "name", "write", "read", "wait", "sleep", "reproduce", "teach", "try"])
    say = next(s for s in shapes if "say" in s["properties"]["action"]["enum"])
    assert {"say", "call_for_help", "name", "write"} == set(say["properties"]["action"]["enum"])  # all four are nothing without words
    assert "text" in say["required"] and say["properties"]["text"]["minLength"] == 1 and "target" not in say["properties"]


def test_eat_by_name_walks_there_first_then_eats():
    w, e = world_with_agents()
    a = Agent(id="T", x=20, y=20, energy=500)
    w.agents = {"T": a}
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.veg[20, 25] = Veg.GRAIN
    w.food[20, 25] = 0.4
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "hungry", "action": "eat", "target": "grain"})
    assert a.plan and a.plan["then"]["action"] == "eat"
    before = a.energy
    for _ in range(40):
        e.step()
    assert a.food_eaten > 0.3 and a.energy > before - 40
    assert any("you eat" in r for r in a.results)


def test_narration_in_text_becomes_the_thought():
    w, e = world_with_agents()
    a = w.agents["A1"]
    apply_decision(w, e, a, {"action": "sleep", "text": "I am tired and it is dark"})
    assert a.last_thought.startswith("I am tired")


def test_the_world_waits_for_thinking_minds():
    w, e = world_with_agents(**{"agents.count": 2})

    async def slow_llm(messages, ac):
        await asyncio.sleep(0.3)
        return json.dumps({"thought": "", "action": "sleep"}), {"prompt_tokens": 10, "completion_tokens": 5}

    async def run():
        runtime = AgentRuntime(e, llm=slow_llm)
        runtime._write_log = lambda entry: None
        e.runtime = runtime
        e.running, e.speed = True, 0  # as fast as possible
        tasks = [asyncio.create_task(e.run()), asyncio.create_task(runtime.run())]
        await asyncio.sleep(0.2)
        during = w.tick  # both still thinking: the world must not move
        await asyncio.sleep(0.6)
        after = w.tick  # both decided to sleep: the world runs freely
        e.running = False
        for t in tasks:
            t.cancel()
        return during, after

    during, after = asyncio.run(run())
    assert during == 0
    assert after > 20


def test_the_world_does_not_freeze_when_the_model_is_down():
    w, e = world_with_agents(**{"agents.count": 2})

    async def broken_llm(messages, ac):
        raise Unreachable("no server")

    async def run():
        runtime = AgentRuntime(e, llm=broken_llm)
        e.runtime = runtime
        e.running, e.speed = True, 0
        tasks = [asyncio.create_task(e.run()), asyncio.create_task(runtime.run())]
        await asyncio.sleep(0.5)
        e.running = False
        for t in tasks:
            t.cancel()

    asyncio.run(run())
    assert w.tick > 20


def test_give_hands_food_to_a_being_nearby():
    w, e = world_with_agents()
    giver = Agent(id="G", x=30, y=30, energy=500, carrying=[{"kind": "berries", "food": 0.4, "seeds": 0, "genome": None}])
    child = Agent(id="C", x=31, y=30, energy=100, wake=False)
    far = Agent(id="F", x=40, y=30, energy=100)
    w.agents = {a.id: a for a in (giver, child, far)}
    w.water[:] = 0
    apply_decision(w, e, giver, {"thought": "", "action": "give", "target": "C", "text": "berries"})
    assert not giver.carrying and child.carrying[0]["kind"] == "berries"
    assert child.wake and "G gives you 0.4 berries" in child.results[-1]
    assert any(ev["kind"] == "gave" for ev in e.events)
    # Out of reach: walk there first.
    giver.carrying = [{"kind": "fruit", "food": 0.3, "seeds": 0, "genome": None}]
    apply_decision(w, e, giver, {"thought": "", "action": "give", "target": "F"})
    assert giver.plan and giver.plan["then"]["action"] == "give"
    for _ in range(60):
        e.step()
    assert far.carrying and far.carrying[0]["kind"] == "fruit"


def test_chronicler_reports_on_what_happened():
    from tonglands.agents.chronicle import Chronicler

    w, e = world_with_agents()
    chron = Chronicler(e)
    chron._save = lambda report: None
    seen = {}

    async def fake_llm(messages, cc, url, schema):
        seen["material"], seen["schema"] = messages[1]["content"], schema
        return json.dumps({"points": ["A1 is cold.", "A1 is cold."], "tried": "A1 wanted to fly over the lake."})

    chron.llm = fake_llm
    a = w.agents["A1"]
    chron.note(1, "A1", {"thought": "cold", "action": "try", "text": "fly over the lake"})
    apply_decision(w, e, a, {"thought": "cold", "action": "try", "text": "fly over the lake"})
    apply_decision(w, e, a, {"thought": "", "action": "say", "text": "Anyone cold?"})
    e.emit("died", agent="A2", cause="starved")
    e.emit("died", agent="A3", cause="starved")
    report = asyncio.run(chron.write(w))
    assert report["text"] == "Died: A2, A3 (starved)\n- A1 is cold.\n- Tried: A1 wanted to fly over the lake."  # repetition dropped
    assert seen["schema"]["properties"]["points"]["maxItems"] == 8 and report["length"] == "short"
    assert "fly over the lake" in seen["material"] and "Anyone cold?" in seen["material"]
    assert chron.reports and chron.last_tick == w.tick


def test_attempts_are_kept_across_worlds(tmp_path):
    from tonglands.agents.attempts import AttemptLog

    path = tmp_path / "data" / "attempts.jsonl"
    for seed in (42, 7):  # two worlds, as after a reset
        w, e = world_with_agents(**{"world.seed": seed})
        e.attempts = AttemptLog(path, model=lambda name="": "test-model")
        a = w.agents["A1"]
        perception, a.targets = perceive(w, a)
        a.last_prompt = json.dumps(perception)
        apply_decision(w, e, a, {"thought": "cold and wet", "action": "try", "text": "bau eine Hütte"})
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    assert [r["seed"] for r in rows] == [42, 7]
    assert rows[0]["text"] == "bau eine Hütte" and rows[0]["thought"] == "cold and wet"
    assert rows[0]["perception"]["self"]["energy"] > 0 and rows[0]["model"] == "test-model"


def test_agents_are_told_how_many_thoughts_their_energy_is_worth():
    w, _ = world_with_agents(**{"agents.energy_per_token": 0.1})
    a = Agent(id="T", x=10, y=10, energy=850, last_tokens=1000)  # a thought costs 100
    w.agents = {"T": a}

    def told():
        return perceive(w, a)[0]["self"].get("energy_lasts_for")

    assert told() == "about 7 more thoughts"
    a.energy = 250
    assert told() == "about 1 more thought"
    a.energy = 84
    assert told() == "no more thoughts after this one"
    w.cfg["agents"]["energy_per_token"] = 0.0
    assert told() is None  # thinking is free, so there is nothing to say


def test_the_size_of_a_thought_is_measured():
    from tonglands.agents.knowledge import known

    w, e = world_with_agents(**{"agents.count": 1})
    a = w.agents["A1"]

    async def fake_llm(messages, ac):
        return json.dumps({"thought": "", "action": "sleep"}), {"prompt_tokens": 3900, "completion_tokens": 100}

    async def think():
        runtime = AgentRuntime(e, llm=fake_llm)
        runtime._write_log = lambda entry: None
        runtime._slots = asyncio.Semaphore(1)
        await runtime.think(w, a)

    before = a.energy
    asyncio.run(think())
    rules = len(system_prompt(w.cfg, {"read"}, known(w.cfg, a))) // 4
    assert a.last_tokens == 4000 - rules  # the rules are free, the rest is paid for
    assert a.energy == pytest.approx(before - (4000 - rules) * w.cfg["agents"]["energy_per_token"])
    assert a.tokens_used == 4000


def test_a_spoken_line_records_who_it_addresses_and_who_heard_it():
    w, e = world_with_agents()
    beings = [Agent(id=i, x=x, y=50, energy=100) for i, x in (("A1", 50), ("A2", 52), ("A3", 54), ("A4", 90))]
    w.agents = {a.id: a for a in beings}
    apply_decision(w, e, beings[0], {"action": "say", "text": "A2, where are the berries?"})
    apply_decision(w, e, beings[0], {"action": "say", "text": "A4, can you hear me?"})
    first, second = [ev for ev in e.events if ev["kind"] == "said"]
    assert first["to"] == ["A2"] and first["heard_by"] == ["A2", "A3"]
    assert second["to"] == ["A4"] and "A4" not in second["heard_by"]


def test_those_who_are_meant_are_told_so_and_the_others_hear_it_too():
    w, e = world_with_agents()
    w.agents = {i: Agent(id=i, x=x, y=50, energy=100, wake=False) for i, x in (("A1", 50), ("A2", 52), ("A3", 54))}
    a1, a2, a3 = w.agents.values()
    a2.wake_reasons.clear(), a3.wake_reasons.clear()
    apply_decision(w, e, a1, {"action": "say", "text": "@A2: come and eat"})
    assert a2.heard[0]["to"] == "you" and a2.wake_reasons == ["A1 speaks to you"]
    assert a3.heard[0]["to"] == "A2" and not a3.wake_reasons and not a3.wake
    assert e.events[-1]["to"] == ["A2"] and e.events[-1]["text"] == "@A2: come and eat"
    apply_decision(w, e, a1, {"action": "say", "text": "@A2 @A3 there is a wildfire in the west"})
    assert a2.heard[1]["to"] == "you and A3" and a3.heard[1]["to"] == "you and A2"
    apply_decision(w, e, a1, {"action": "say", "text": "the nights are getting cold"})
    assert "to" not in a2.heard[2] and a3.wake_reasons == ["A1 speaks to you", "someone speaks"]


def test_a_sleeper_sleeps_on_while_others_talk_to_each_other():
    w, e = world_with_agents()
    w.agents = {i: Agent(id=i, x=x, y=50, energy=100, wake=False) for i, x in (("A1", 50), ("A2", 52), ("A3", 54))}
    a1, a2, a3 = w.agents.values()
    a3.sleeping_until = 300
    a3.wake_reasons.clear()
    words = "berries wood rain fish walls grain seeds night river stones".split()
    for word in words:
        apply_decision(w, e, a1, {"action": "say", "text": f"@A2: let us talk about {word}"})
    assert a3.is_sleeping(w.tick) and not a3.wake_reasons and len(a3.heard) == 6
    assert len([r for r in a3.results if "let us talk" in r]) == len(words) - 6  # nothing is lost
    apply_decision(w, e, a1, {"action": "say", "text": "@A3: wake up"})
    assert not a3.is_sleeping(w.tick) and a3.wake_reasons == ["A1 speaks to you"] and a3.heard[-1]["to"] == "you"
    a3.sleeping_until = 300
    w.cfg["agents"]["overheard_wakes"] = True
    apply_decision(w, e, a1, {"action": "say", "text": "@A2: do you see the moon?"})
    assert not a3.is_sleeping(w.tick)


def test_mentioning_a_being_is_not_addressing_it():
    assert addressed("@A7: are you hungry?") == addressed("are you hungry @a7") == ["A7"]
    assert addressed("Hello A1, I am listening.") == ["A1"]
    assert addressed("Hello A1, Hello A3.") == ["A1", "A3"]
    assert addressed("Let's rest, A3.") == ["A3"]
    assert addressed("A1 and A2, come here") == ["A1", "A2"]
    assert addressed("How is baby A7 doing tonight?") == []
    assert addressed("Everything is fine with us, baby A7 is doing great.") == []
    assert addressed("A7 is hungry") == []


def waiting_agent(patience):
    w, e = world_with_agents()
    w.water[:] = 0
    a = Agent(id="A1", x=50, y=50, energy=1000, genome={**w.agents["A1"].genome, "patience": patience}, wake=False)
    w.agents = {"A1": a}
    w.intents.append(("A1", {"thought": "calm", "action": "wait"}))
    return w, e, a


def test_waiting_lasts_as_long_as_the_agents_patience():
    for patience in (20, 60):
        w, e, a = waiting_agent(patience)
        for _ in range(patience):
            e.step()
        assert not a.wake and not a.results and (a.x, a.y) == (50, 50)
        for _ in range(3):
            e.step()
        assert a.wake and "time passes" in a.wake_reasons
        assert "you waited" in a.results[-1] and "nothing happened" in a.results[-1]


def test_waiting_ends_when_something_happens():
    w, e, a = waiting_agent(200)
    for _ in range(5):
        e.step()
    speaker = Agent(id="A2", x=52, y=50, energy=1000, wake=False)
    w.agents["A2"] = speaker
    apply_decision(w, e, speaker, {"action": "say", "text": "hello"})
    assert a.wake and a.wake_reasons[-1] == "someone speaks"


def test_the_prompt_says_what_sleeping_does():
    assert "- sleep: about 120 ticks" in system_prompt(load(overrides={"agents.sleep_ticks": 120}))

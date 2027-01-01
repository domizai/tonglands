"""The notebook: written by choice, in mind when it fits, tidied at sleep. And two fixes made with it: no favoured direction
in what agents see, and no walking through fire."""

import asyncio
import collections
import json
from collections import deque

import numpy as np

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.notes import pages, sleep_messages, tidy_at_sleep
from tonglands.agents.perception import perceive
from tonglands.agents.steady import read
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.protocol import agent_detail
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=50, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, text=""):
    apply_decision(w, e, a, {"thought": "", "action": action, "text": text})


def test_what_is_written_stays_but_has_to_be_read():
    a = being()
    a.results = deque(maxlen=2)
    w, e = scene(a, **{"notes.in_mind": 0})
    do(w, e, a, "write", "A3 shares food.")
    do(w, e, a, "write", "Trees give wood.")
    for i in range(5):
        a.remember(i, "something else")
    p = perceive(w, a)[0]
    assert p["self"]["notebook_entries"] == 2 and "A3 shares" not in json.dumps(p)
    do(w, e, a, "read")
    assert perceive(w, a)[0]["you_read"] == ["day 0.0: A3 shares food.", "day 0.0: Trees give wood."]
    assert "you read 2 of the 2 entries" in a.results[-1]
    assert [ev["kind"] for ev in e.events if ev["kind"] in ("wrote", "read")] == ["wrote", "wrote", "read"]


def test_reading_about_something_finds_the_entries_that_fit():
    a = being()
    w, e = scene(a, **{"notes.shown": 2})
    for text in ("A3 shares food.", "A30 attacked me.", "Berry seeds sprout well.", "Nights are cold.", "I like the river."):
        do(w, e, a, "write", text)

    def about(topic):
        do(w, e, a, "read", topic)
        return [x.split(": ", 1)[1] for x in a.reading]

    assert about("what do I know about A3?") == ["A3 shares food."]
    assert about("berries and seeds") == ["Berry seeds sprout well."]
    assert about("the night") == ["Nights are cold."]
    assert about("dragons") == ["Nights are cold.", "I like the river."] and "nothing about" in a.results[-1]
    assert about("") == ["Nights are cold.", "I like the river."]


def test_entries_are_shown_for_one_thought_only():
    a = being()
    w, e = scene(a)
    do(w, e, a, "write", "Trees give wood.")
    do(w, e, a, "read")
    asked = []

    async def fake_llm(messages, ac):
        asked.append(read(messages))
        return json.dumps({"thought": "", "action": "wait"}), {}

    async def think_twice():
        rt = AgentRuntime(e, llm=fake_llm)
        rt._write_log = lambda entry: None
        rt._slots = asyncio.Semaphore(1)
        await rt.think(w, a)
        await rt.think(w, a)

    asyncio.run(think_twice())
    assert "you_read" in asked[0] and "you_read" not in asked[1]


def test_passing_labels_are_written_out():
    a = being()
    w, e = scene(a)
    a.labels = {"f1": "berry bush", "t1": "tree"}
    do(w, e, a, "write", "F1 is good, t1 gives wood, w1 is far, A3 is kind.")
    assert a.notebook[0]["text"] == "the berry bush is good, the tree gives wood, the place is far, A3 is kind."


def test_nothing_twice_nothing_empty_and_not_without_end():
    a = being()
    w, e = scene(a, **{"notes.entries": 2})
    do(w, e, a, "read")
    assert "notebook is empty" in a.results[-1]
    for text, outcome in (("", "wrote nothing"), ("one", "(1 entry)"), ("One", "already in your notebook"), ("two", "(2 entries)"), ("three", "is full")):
        do(w, e, a, "write", text)
        assert outcome in a.results[-1]
    assert [n["text"] for n in agent_detail(w, "A")["notebook"]] == ["one", "two"]


def test_facts_about_forgetting_and_an_unread_notebook_only_when_true():
    a = being()
    a.results = deque(maxlen=3)
    w, e = scene(a, **{"notes.unread_after": 100, "notes.in_mind": 0})
    do(w, e, a, "write", "Trees give wood.")

    def told():
        return [x for x in perceive(w, a)[0]["self"]["situation"] if "memory is full" in x or "notebook has" in x]

    assert told() == []
    w.tick = 150
    assert told() == ["your notebook has 1 entry you have not looked at for 150 ticks"]
    for i in range(3):
        a.remember(i, "something")
    assert len(told()) == 2 and "memory is full" in told()[0]
    do(w, e, a, "read")
    assert told() == []
    w.tick, w.cfg["notes"]["facts"] = 900, False
    assert told() == []


def test_falling_asleep_an_agent_can_add_to_its_notebook():
    a = being()
    w, e = scene(a)
    a.notebook = [{"tick": 0, "text": "Trees give wood."}]
    for i in range(12):
        a.remember(i, f"event {i}")
    asked = []

    async def fake_llm(messages, ac):
        asked.append((read(messages), ac))
        return json.dumps({"entries": ["A3 shares food.", "trees give wood.", "f1 is a good spot."]}), {"prompt_tokens": 900, "completion_tokens": 100}

    async def sleep_on_it():
        rt = AgentRuntime(e, llm=fake_llm)
        e.runtime, e.running = rt, True
        task = asyncio.create_task(rt.run())
        await asyncio.sleep(0.3)
        task.cancel()
        e.running = False

    do(w, e, a, "sleep")
    asyncio.run(sleep_on_it())
    assert len(asked) == 1 and "entries" in asked[0][1]["schema"]["properties"] and len(asked[0][0]["you_remember"]) == 12
    assert [n["text"] for n in a.notebook] == ["Trees give wood.", "A3 shares food."]  # nothing twice, no passing labels
    assert a.is_sleeping(w.tick) and 5000 - 1000 * w.cfg["agents"]["energy_per_token"] < a.energy < 5000  # the rules are free
    do(w, e, a, "sleep")
    assert not a.writing_at_sleep  # nothing new has happened


def test_a_short_notebook_is_all_in_mind():
    a = being()
    w, e = scene(a)
    assert "notebook" not in perceive(w, a)[0]
    do(w, e, a, "write", "A3 shares food.")
    do(w, e, a, "write", "Trees give wood.")
    w.tick = 5000
    p = perceive(w, a)[0]
    assert p["notebook"] == ["day 0.0: A3 shares food.", "day 0.0: Trees give wood."]
    assert "notebook_entries" not in p["self"] and not any("notebook has" in s for s in p["self"]["situation"])
    do(w, e, a, "read")
    p = perceive(w, a)[0]
    assert len(p["you_read"]) == 2 and "notebook" not in p  # nothing twice


def test_of_a_long_notebook_what_fits_the_moment_comes_to_mind():
    a, b = being(), being("A3", 52)
    w, e = scene(a, b, **{"notes.in_mind": 4, "notes.in_mind_latest": 2})
    w.veg[50, 48], w.food[50, 48] = Veg.BERRY, 0.5
    for text in ("A3 stole my wood.", "A30 is kind.", "Berries by the river come back fast.", "Nights are cold.", "I like the river.", "Walls hold.", "Fish bite at dawn."):
        do(w, e, a, "write", text)
    p = perceive(w, a)[0]
    assert [x.split(": ", 1)[1] for x in p["notebook"]] == ["A3 stole my wood.", "Berries by the river come back fast.", "Walls hold.", "Fish bite at dawn."]
    assert p["self"]["notebook_entries"] == 7
    b.x, w.food[50, 48] = 90, 0  # A3 has left and the berries are gone
    assert [x.split(": ", 1)[1] for x in perceive(w, a)[0]["notebook"]] == ["Walls hold.", "Fish bite at dawn."]


def tidy(a, w, cross_out=(), entries=()):
    numbers = [{"number": n, "why": "no longer true"} for n in cross_out]
    return tidy_at_sleep(w, a, json.dumps({"cross_out": numbers, "entries": list(entries)}), pages(w, a))


def test_a_newer_entry_takes_the_place_of_one_much_like_it():
    a = being()
    w, e = scene(a)
    for text in ("Planting 4 seeds at once yields about 6 sprouts.", "A3 gave me fruit when I was starving.", "A4 gave me fruit when I was starving.", "Planting 4 seeds at once yields about 7 sprouts."):
        do(w, e, a, "write", text)
    assert [n["text"] for n in a.notebook] == ["A3 gave me fruit when I was starving.", "A4 gave me fruit when I was starving.", "Planting 4 seeds at once yields about 7 sprouts."]
    assert "in place of an older entry like it; 3 entries" in a.results[-1] and [ev["kind"] for ev in e.events].count("wrote") == 4
    added, crossed = tidy(a, w, entries=["Planting 5 seeds at once yields about 7 sprouts."])
    assert len(added) == 1 and crossed == ["Planting 4 seeds at once yields about 7 sprouts."] and len(a.notebook) == 3


def test_one_night_cannot_wipe_the_notebook():
    a = being()
    w, _ = scene(a)
    a.notebook = [{"tick": 0, "text": t} for t in ("Nights are cold.", "Walls hold.", "Fish bite at dawn.", "I like the river.")]
    tidy(a, w, cross_out=[1, 2, 3, 4, 99])
    assert [n["text"] for n in a.notebook] == ["Fish bite at dawn.", "I like the river."]


def test_falling_asleep_entries_are_crossed_out_and_merged():
    a = being()
    w, _ = scene(a, **{"notes.sleep_pages": 3, "notes.sleep_cross_out": 3})
    texts = ["Very old.", "A3 gave me fruit.", "A3 gave me wood.", "It rains."]
    a.notebook = [{"tick": 0, "text": t} for t in texts]
    assert "1. day 0.0: A3 gave me fruit." in sleep_messages(w, a)[1]["content"] and "Very old" not in sleep_messages(w, a)[1]["content"]
    added, crossed = tidy(a, w, cross_out=[1, 2, 3], entries=["A3 shares what it has."])
    assert [n["text"] for n in a.notebook] == ["Very old.", "A3 shares what it has."]
    assert added == ["A3 shares what it has."] and crossed == texts[1:]
    assert "you wrote 1 new entry and crossed out 3 in your notebook" in a.results[-1]


def test_a_bad_replacement_does_not_cost_the_old_entries():
    a = being()
    w, _ = scene(a)
    a.notebook = [{"tick": 0, "text": "Grain by the river grows well."}]
    assert tidy(a, w, cross_out=[1], entries=["f1 grows well."]) == ([], [])
    assert tidy(a, w, cross_out=[1], entries=["Grain by the river grows well."]) == ([], [])  # nothing changed
    assert [n["text"] for n in a.notebook] == ["Grain by the river grows well."] and not a.results


def test_equally_distant_food_has_no_favoured_direction():
    a = being()
    w, _ = scene(a)
    w.veg[:], w.food[:] = Veg.GRAIN, 0.5
    first = collections.Counter()
    for y in range(4, 124, 5):
        for x in range(4, 124, 5):
            a.x, a.y = x, y
            seen = [s for s in perceive(w, a)[0]["seen"] if s["id"].startswith("f") and s["dist"] == 1]
            first[seen[0]["dir"]] += 1
    total = sum(first.values())
    assert len(first) == 8 and max(first.values()) < 0.25 * total and min(first.values()) > 0.04 * total


def test_agents_walk_around_a_fire_or_stop_before_it():
    a = being()
    w, e = scene(a)
    w.cfg["fire"]["spread"] = w.cfg["fire"]["burn_rate"] = 0.0
    w.burning[48:53, 53] = True
    a.targets = {"goal": ("cell", 58, 50)}
    apply_decision(w, e, a, {"action": "move_to", "target": "goal"})
    path = []
    from tonglands.agents.actions import step_plan
    for _ in range(120):
        step_plan(w, e, a)
        path.append((a.x, a.y))
    assert (a.x, a.y) == (58, 50) and not any(w.burning[y, x] for x, y in path)

    a.x = 50
    w.burning[:, 53] = True
    apply_decision(w, e, a, {"action": "move_to", "target": "goal"})
    for _ in range(60):
        step_plan(w, e, a)
    assert a.x < 53 and "blocked by fire" in a.results[-1]
    assert np.count_nonzero(w.burning) == 128

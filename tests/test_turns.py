"""In a conversation the beings think one after another, while the world stands still."""

import asyncio
import json

import pytest
from test_deer import being, scene

from tonglands.agents.actions import apply_decision, words_of
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.steady import read


def talk(w, e, answers, seconds=0.6, ticks=1, takes=0.02):
    """Lets the world run until so many ticks have passed. `answers(who, told, tick)`: a decision. Returns who thought when:
    (tick, who, what it had heard, how many were thinking at that moment)."""
    seen, now = [], [0]

    async def llm(messages, options):
        told = read(messages)
        now[0] += 1
        seen.append((w.tick, told["self"]["you_are"], [h["text"] for h in told["heard"]], now[0]))
        await asyncio.sleep(takes)
        now[0] -= 1
        return json.dumps({"thought": "", **answers(told["self"]["you_are"], told, w.tick)}), {}

    async def go():
        rt = AgentRuntime(e, llm=llm)
        e.runtime = rt
        e.running = True
        first, tasks = w.tick, [asyncio.create_task(e.run()), asyncio.create_task(rt.run())]
        for _ in range(int(seconds / 0.005)):
            await asyncio.sleep(0.005)
            if w.tick >= first + ticks:
                break
        e.running = False
        for t in tasks:
            t.cancel()
        await rt.close()

    asyncio.run(go())
    return seen


@pytest.fixture(autouse=True)
def no_log(monkeypatch):
    monkeypatch.setattr(AgentRuntime, "_write_log", lambda self, entry: None)


def said(w, e, who, text):
    apply_decision(w, e, who, {"thought": "", "action": "say", "text": text})


WAIT = {"action": "wait"}
say = lambda text: {"action": "say", "text": text}


def test_each_hears_what_the_one_before_has_said_in_the_same_tick():
    beings = [being(i, x=50 + n) for n, i in enumerate("ABCD")]
    w, e = scene(*beings)
    said(w, e, beings[0], "Where is water?")
    for b in beings:
        b.wake = True
    words = {"A": "Thank you all.", "B": "In the north, behind the hill.", "C": "I saw a lake far to the east.", "D": "Nobody knows, ask someone old."}
    seen = [s for s in talk(w, e, lambda who, told, tick: say(words[who])) if s[0] == 600]
    order = [s[1] for s in seen]
    assert sorted(order) == list("ABCD") and order[0] != "A"  # each once, and who spoke last waits until somebody has answered
    assert all(s[3] == 1 for s in seen)  # never two at the same time
    for n, (_, who, heard, _) in enumerate(seen):
        assert [words[i] for i in order[:n]] == [h for h in heard if h != "Where is water?"]


def test_the_order_is_by_chance():
    first = set()
    for _ in range(25):
        beings = [being(i, x=50 + n) for n, i in enumerate("ABC")]
        w, e = scene(*beings)
        said(w, e, beings[0], "Hello!")
        beings[1].wake = beings[2].wake = True
        first.add(talk(w, e, lambda *a: WAIT, takes=0)[0][1])
        if len(first) == 2:
            break
    assert first == {"B", "C"}


def test_whoever_has_heard_nothing_thinks_at_the_same_time_and_so_do_two_groups_far_apart():
    beings = [being("A", x=20), being("B", x=21), being("C", x=90), being("D", x=91), being("E", x=50), being("F", x=51)]
    w, e = scene(*beings)
    said(w, e, beings[0], "Hello!")
    said(w, e, beings[2], "Good morning!")
    beings[0].wake = beings[2].wake = False
    for b in (beings[1], beings[3], beings[4], beings[5]):
        b.wake = True
    seen = [s for s in talk(w, e, lambda *a: WAIT) if s[0] == 600]
    assert {s[1] for s in seen} == set("BDEF") and max(s[3] for s in seen) == 4


def test_nobody_thinks_twice_in_a_tick_and_the_world_goes_on():
    beings = [being(i, x=50 + n) for n, i in enumerate("AB")]
    w, e = scene(*beings)
    said(w, e, beings[0], "Let us talk.")
    n = [0]

    def chatter(who, told, tick):
        n[0] += 1
        return say(f"And another thing, number {'abcdefghijklmnopqrstuvwxyz'[n[0] % 26] * 5} {who}")

    seen = talk(w, e, chatter, seconds=2, ticks=4, takes=0.001)
    assert w.tick >= 604
    assert len({(tick, who) for tick, who, *_ in seen}) == len(seen)


def test_a_word_wakes_somebody_who_then_answers_within_the_tick():
    a, b, c = being("A", x=50), being("B", x=51), being("C", x=52)
    w, e = scene(a, b, c)
    said(w, e, a, "@B where is water?")
    a.wake = c.wake = False
    assert b.wake and not c.wake
    seen = talk(w, e, lambda who, told, tick: say("@C you know the lake, tell us") if who == "B" else WAIT)
    assert [s[1] for s in seen if s[0] == 600][:2] == ["B", "C"] and "@C you know the lake, tell us" in seen[1][2]


def test_what_is_done_while_the_world_stands_still_counts_to_the_next_tick():
    a, b = being("A", x=50, wood=3), being("B", x=51)
    w, e = scene(a, b)
    said(w, e, b, "@A please give me wood")
    b.wake = False
    talk(w, e, lambda who, told, tick: {"action": "give", "target": "B", "text": "wood"} if who == "A" else WAIT, ticks=2)
    assert b.wood > 0 and e.early is None and sum(x["kind"] == "gave" for x in e.events) == 1


def test_it_can_be_switched_off():
    beings = [being(i, x=50 + n) for n, i in enumerate("ABC")]
    w, e = scene(*beings, **{"agents.take_turns": False})
    said(w, e, beings[0], "Hello!")
    for b in beings:
        b.wake = True
    seen = [s for s in talk(w, e, lambda *a: say("Well, well.")) if s[0] == 600]
    assert max(s[3] for s in seen) == 3 and all("Well, well." not in s[2] for s in seen)


def watched(w, e, answers, takes):
    """What whoever watches hears, in order: ("soon" or "event", who, words), and the tick it is told in."""
    out, emit, will_say = [], e.emit, e.will_say
    e.emit = lambda kind, **d: (out.append((kind, d["agent"], d["text"], w.tick)) if kind in ("said", "called") else None, emit(kind, **d))
    e.will_say = lambda who, kind, text, to: (out.append((f"soon {kind}", who, text, w.tick)), will_say(who, kind, text, to))

    async def llm(messages, options):
        who = read(messages)["self"]["you_are"]
        await asyncio.sleep(takes.get(who, 0.01))
        return json.dumps({"thought": "", **answers[who]}), {}

    async def go():
        rt = AgentRuntime(e, llm=llm)
        e.runtime, e.running = rt, True
        tasks = [asyncio.create_task(e.run()), asyncio.create_task(rt.run())]
        first = w.tick
        for _ in range(200):
            await asyncio.sleep(0.005)
            if w.tick > first:
                break
        e.running = False
        for t in tasks:
            t.cancel()
        await rt.close()

    asyncio.run(go())
    return out


def test_whoever_watches_hears_each_as_soon_as_it_has_decided_but_the_others_only_at_the_tick():
    beings = [being(i, x=50 + n) for n, i in enumerate("ABCD")]
    w, e = scene(*beings)
    for b in beings:
        b.wake = True
    answers = {"A": say("Where is water?"), "B": say("I found berries in the west."), "C": {"action": "call_for_help", "text": "food"}, "D": WAIT}
    heard = watched(w, e, answers, {"A": 0.12, "B": 0.01, "C": 0.05, "D": 0.2})
    first = [h for h in heard if h[3] == 600]
    assert [h[:3] for h in first[:3]] == [("soon said", "B", "I found berries in the west."), ("soon called", "C", "food"), ("soon said", "A", "Where is water?")]
    # Then all of it really happens, in the same words and the same tick, once.
    assert sorted(h[1:] for h in first[3:]) == sorted(h[1:] for h in first[:3])
    assert not [ev for ev in e.events if ev["kind"].startswith("soon")]


def test_only_what_can_be_heard_is_told_early():
    a, b = being("A", x=50), being("B", x=51)
    w, e = scene(a, b)
    assert words_of(w, a, say("  Hello B. ")) == ("said", "Hello B.")
    assert words_of(w, a, say("  ")) is None and words_of(w, a, {"action": "wait", "text": "I wait."}) is None
    help_ = {"action": "call_for_help", "text": "food"}
    assert words_of(w, a, help_) == ("called", "food")
    apply_decision(w, e, a, {"thought": "", **help_})
    assert words_of(w, a, help_) is None  # the same call still stands, and nothing new is heard
    assert words_of(w, a, {"action": "call_for_help", "text": "a wolf"}) == ("called", "a wolf")
    a.ablaze = 5
    assert words_of(w, a, say("Hello")) is None


def test_whoever_watches_is_told_early_whom_it_is_meant_for():
    a, b = being("A", x=50), being("B", x=51)
    w, e = scene(a, b)
    for i in (a, b):
        i.wake = True
    watched(w, e, {"A": say("@B come here"), "B": WAIT}, {"B": 0.05})
    word = next(x for x in e.words if x["agent"] == "A")
    event = next(x for x in e.events if x["kind"] == "said")
    assert word["to"] == event["to"] == ["B"] and (word["tick"], word["text"]) == (event["tick"], event["text"])

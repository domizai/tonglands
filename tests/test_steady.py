"""What a being is told changes as little as possible from one thought to the next."""

import json
from collections import deque

from tonglands.agents.body import Agent
from tonglands.agents.condense import condense
from tonglands.agents.steady import BLOCK, memories, messages, read


def being(most=60, lines=()):
    return Agent(id="A", x=1, y=1, energy=5000, results=deque(lines, maxlen=most))


def flat(a):
    return [line for piece in memories(a, ["Momo"]) for line in piece]


def perceived(a, energy=5000, **more):
    return {
        "self": {"you_are": "A", "you_are_like": ["you are calm"], "energy": energy, "you_look": "round", "situation": ["you stand"]},
        "world": {"time": "noon"}, "seen": [{"id": "t1"}], "heard": [], "your_places": [{"id": "h1"}], "notebook": ["day 1: fire is warm"],
        "recent": condense(a.results), "why_now": ["time passes"], **more,
    }


def test_memories_only_grow_at_the_end_until_they_are_gone_through():
    a, before, begun = being(), None, 0
    for t in range(120):
        a.remember(t, f"you see thing {'abcdefghijklmnopqrstuvwxyz'[t % 26]}{'xyz'[t % 3]}{t // 26 * 'q'}")
        now = [list(p) for p in memories(a)]
        if before is not None and now[: len(before)] != before:
            begun += 1
            assert len(now) == 1
        before = now
        assert flat(a)[-1].startswith(f"t{t}: ") and len(flat(a)) <= 60 + BLOCK // 2
    assert 120 // (BLOCK + 1) - 1 <= begun <= 120 // BLOCK
    assert memories(a) is a.told  # nothing new: not a word is different


def test_as_much_is_remembered_as_before_on_average():
    a, sizes = being(40), []
    for t in range(400):
        a.remember(t, f"you see number {'abcdefghij'[t % 10]}{'klmnopqrst'[t // 10 % 10]}{'uvwxyz'[t // 100]}")
        sizes.append(len(flat(a)))
    assert abs(sum(sizes[60:]) / len(sizes[60:]) - 40) <= 1.5


def test_what_repeats_has_its_count_at_once_and_is_merged_later():
    a = being()
    for t in range(5):
        a.remember(t, f"you see tree {'abcde'[t]}")
    memories(a)
    for t in (6, 7, 8):
        a.remember(t, 'Momo says "Come here"')
        memories(a)
    assert flat(a)[-3:] == ['t6: Momo says "Come here"', 't7: Momo said "Come here" 2 times already', 't8: Momo said "Come here" 3 times already']
    for t in range(10, 10 + BLOCK):
        a.remember(t, f"you see bush {'abcdefghijklmnopqrstuvwxyz'[t]}")
        memories(a)
    assert sum("Come here" in line for line in flat(a)) == 1


def test_the_next_thought_begins_like_the_last_one_and_nothing_is_left_out():
    a = being()
    for t in range(8):
        a.remember(t, f"you see tree {'abcdefgh'[t]}")
    p = perceived(a)
    one = messages(a, p)
    assert read(one) == p and len(one) == 2
    a.remember(9, "you eat 0.5 fish; you feel stronger")
    a.remember(9, "Momo gives you wood")
    q = perceived(a, energy=4000, far_away=["a lake"], heard=[{"from": "Momo"}])
    two = messages(a, q)
    assert two[0] == one[0] and len(two) == 3 and read(two) == q
    assert json.loads(two[1]["content"]) == {"recent": ["t9: you eat 0.5 fish; you feel stronger", "t9: Momo gives you wood"]}
    last = json.loads(two[-1]["content"])
    assert list(last)[-1] == "why_now" and last["self"] == {"energy": 4000, "situation": ["you stand"]}
    a.remember(10, "you sleep")
    three = messages(a, perceived(a, energy=3000))
    assert three[:2] == two[:2] and len(three) == 4


def test_little_memory_a_loaded_save_and_no_memory_at_all():
    a = being(10)
    for t in range(40):
        a.remember(t, f"you see tree {'abcdefghijklmnopqrstuvwxyz'[t % 26]}{t // 26 * 'q'}")
        assert 1 <= len(flat(a)) <= 12
    a.told_last = "".join(list(a.told_last))  # the same words, but not the same line: as after loading
    a.remember(41, "you wake up")
    assert flat(a)[-1] == "t41: you wake up" and len(a.told) == 1
    assert read(messages(being(), perceived(being())))["recent"] == []

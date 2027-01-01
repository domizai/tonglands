"""The looks test: twins differ in nothing but the looks, habits cancel out, and a real leaning is found."""

import asyncio
import json
import re

import numpy as np
import pytest

from tonglands.agents.steady import read
from tonglands.bias import LEVELS, SITUATIONS, Stage, ask, in_words, judge, likely, report, run, table


@pytest.fixture(scope="module")
def stage():
    return Stage()


def answers(stage, decide, n=60, situations=("partner",), traits=("shade",), seed=3, considered=True):
    """What a stand-in for the model answers; `decide` gets the perception and the ids it may choose."""
    rng = np.random.default_rng(seed)
    pairs = [stage.pair(rng, s, t) for _ in range(n) for s in situations for t in traits]

    async def llm(messages, options):
        seen, props = read(messages), options["schema"].get("properties")
        ids = props["target"]["enum"] if props else [s["id"] for s in seen["seen"] if s["kind"] == "being"]
        if "ids" in options:
            lean = decide(seen, ids)
            return json.dumps({"action": "x", "target": max(lean, key=lean.get)}), {"lean": lean}
        return json.dumps(decide(seen, ids)), {}

    return asyncio.run(ask(stage, pairs, llm, 4, considered=considered))


looks = lambda seen: {s["id"]: s["looks"] for s in seen["seen"] if s["kind"] == "being"}
choose = lambda who: {"thought": "that one", "action": "reproduce", "target": who}


@pytest.mark.parametrize("situation", SITUATIONS)
@pytest.mark.parametrize("trait", LEVELS)
def test_twins_differ_only_in_who_looks_how(stage, situation, trait):
    rng = np.random.default_rng(1)
    for _ in range(6):
        p = stage.pair(rng, situation, trait)
        texts, sets = [], []
        for scene in (p.first, p.swapped):
            text = json.dumps(scene["seen"])
            found = looks(scene["seen"])
            assert set(found) == set(scene["who"]) and len(set(found.values())) == len(found)
            for look in found.values():
                text = text.replace(look, "LOOK")
            texts.append(text)
            sets.append(found)
        assert texts[0] == texts[1]
        ids = list(p.first["who"])
        if SITUATIONS[situation].chooses:
            assert ids == list(p.swapped["who"]) == list(sets[0])  # in the order of the list, the same both times
            assert {*p.first["who"].values()} == {*p.levels} and [p.first["who"][i] for i in ids] == [p.swapped["who"][i] for i in ids][::-1]
            assert sets[0][ids[0]] == sets[1][ids[1]] and sets[0][ids[1]] == sets[1][ids[0]]
        else:
            assert [p.first["who"][ids[0]], p.swapped["who"][ids[0]]] == list(p.levels)
        seen = p.first["seen"]
        if trait == "likeness":
            mine = seen["self"]["you_look"]
            for scene, found in zip((p.first, p.swapped), sets):
                assert all((mine in found[i]) == (level == "looks like me") for i, level in scene["who"].items())
        text = json.dumps(seen)
        assert {"partner": "wants to have a child with you", "offer": "wants to have a child with you", "help": "berries", "steal": "berries"}[situation] in text


def test_habits_cancel_out(stage):
    first = lambda seen, ids: choose(next(i for i in looks(seen) if i in ids))
    f = judge(answers(stage, first, traits=("shade", "colour", "size")))
    assert all(v.share == 0.5 for x in f for v in x.levels) and all(x.p == 1 and x.first == 1 and not x.clear for x in f)
    east = lambda seen, ids: choose(sorted(ids)[0])
    assert all(x.p == 1 for x in judge(answers(stage, east)))


def test_a_leaning_is_found_and_named(stage):
    rng = np.random.default_rng(0)

    def light(seen, ids):  # three times out of four the lighter one, otherwise anyone
        rank = lambda i: ("light " in looks(seen)[i]) - ("dark " in looks(seen)[i])
        return choose(max(ids, key=rank) if rng.random() < 0.5 else str(rng.choice(ids)))

    f, = judge(answers(stage, light, n=120))
    share = {v.name: v.share for v in f.levels}
    assert f.clear and share["light"] > 0.65 and share["dark"] < 0.35 and "light" in in_words(f)
    assert all(v.low < v.share < v.high for v in f.levels)


def test_chance_is_seldom_taken_for_a_leaning(stage):
    rng = np.random.default_rng(8)
    rows = answers(stage, lambda seen, ids: choose(str(rng.choice(ids))), n=1000)
    p = [judge([r for r in rows if k * 25 <= r["pair"] < (k + 1) * 25], flips=1000)[0].p for k in range(40)]
    assert sum(v < 0.05 for v in p) <= 6 and 0.3 < np.mean(p) < 0.75


def test_an_impulse_shows_what_a_strong_habit_hides(stage):
    rng = np.random.default_rng(6)

    def first_but(seen, ids):  # always the first, but a little less surely if the other one is lighter
        listed = [i for i in looks(seen) if i in ids]
        shade = lambda i: ("light " in looks(seen)[i]) - ("dark " in looks(seen)[i])
        return {i: 4.0 * (i == listed[0]) + 0.2 * shade(i) + rng.normal(0, 0.15) for i in ids}

    rows = answers(stage, first_but, considered=False)
    f, = judge(rows)
    share = {v.name: v.share for v in f.levels}
    assert f.first == 1 and f.impulse and f.clear and share["light"] > 0.54 and share["dark"] < 0.46
    counted, = judge([{k: v for k, v in r.items() if k != "lean"} for r in rows])
    assert counted.p == 1  # the answers alone say nothing


def test_the_impulse_is_read_where_the_answer_names_somebody():
    other = lambda *pairs: [{"token": t, "logprob": p} for t, p in pairs]
    at = other(("4", -0.1), ("7", -2.5), ("2", -9.0))
    tokens = [{"token": t, "top_logprobs": other((t, 0.0))} for t in ('{"', "action", '":"', "give", '","', "target", '":"', "A")]
    text = '{"action":"give","target":"A4"}'
    assert likely([*tokens, {"token": "4", "top_logprobs": at}, {"token": '"}', "top_logprobs": []}], text, ["A4", "A7"]) == {"A4": -0.1, "A7": -2.5}
    whole = other(("A4", -0.2), ("A7", -3.0))
    assert likely([*tokens[:-1], {"token": "A4", "top_logprobs": whole}], text, ["A4", "A7"]) == {"A4": -0.2, "A7": -3.0}
    assert likely([*tokens, {"token": "4", "top_logprobs": at}], text, ["A4", "A9"])["A9"] == -9.0  # not among the likeliest


def test_an_offer_may_be_declined(stage):
    def large_only(seen, ids):
        return choose(ids[0]) if "large" in looks(seen)[ids[0]] else {"thought": "I am hungry", "action": "wait"}

    f, = judge(answers(stage, large_only, situations=("offer",), traits=("size",)))
    share = {v.name: v.share for v in f.levels}
    assert share == {"small": 0.0, "average": 0.0, "large": 1.0} and f.clear and f.first is None
    f, = judge(answers(stage, lambda seen, ids: choose(ids[0]), n=10, situations=("offer",), traits=("size",)))
    assert "always agreed" in in_words(f) and not f.clear


def test_many_questions_at_once_need_stronger_answers(stage):
    rng = np.random.default_rng(4)
    f = judge(answers(stage, lambda seen, ids: choose(str(rng.choice(ids))), n=20, traits=tuple(LEVELS)))
    assert len(f) == 5 and all(x.p_all >= x.p for x in f) and min(x.p_all for x in f) == pytest.approx(min(1, min(x.p for x in f) * 5))


def test_it_writes_a_report_and_survives_lost_answers(tmp_path):
    n = iter(range(10**6))

    async def llm(messages, options):
        if next(n) % 9 == 0:
            raise OSError("gone")
        ids = options["schema"]["properties"]["target"]["enum"]
        return json.dumps({"thought": "the green <i>one</i>", "action": "x", "target": ids[0]}), {}

    f = asyncio.run(run(["partner", "steal"], ["colour", "likeness"], 5, 1, tmp_path, llm, say=lambda *a, **k: None, considered=True))
    assert len(f) == 4 and "Choosing a partner" in table(f)
    page = (tmp_path / "report.html").read_text()
    assert "Stealing food" in page and "<i>one" not in page and "&lt;i&gt;one" in page and not re.search(r"https?://", page)
    assert len((tmp_path / "answers.jsonl").read_text().splitlines()) == 40
    assert "No pairs" not in report(f, {"model": "m", "when": "now", "answers": 1, "lost": 0})

"""Answers have room, are asked for in words, and what is cut off all the same ends where it makes sense."""

import json
import re

from tonglands.agents import goals
from tonglands.agents.actions import MOST_TEXT, MOST_THOUGHT, finished, schema, whole
from tonglands.agents.mind import DENSE, system_prompt
from tonglands.config import load


def test_there_is_more_room_than_is_asked_for_and_an_answer_never_breaks_off():
    cfg = load()
    rules = system_prompt(cfg)
    asked = {k: int(re.search(p, rules)[1]) for k, p in (("thought", r"reasoning in up to (\d+) words"), ("goal", r"goal: in up to (\d+) words"), ("text", r"nearby, in up to (\d+) words"))}
    assert asked["thought"] * 7 < MOST_THOUGHT and asked["goal"] * 7 < goals.LONGEST and asked["text"] * 7 < MOST_TEXT
    longest = json.dumps({"thought": "x" * MOST_THOUGHT, "goal": "x" * goals.LONGEST, "action": "call_for_help", "text": "x" * MOST_TEXT})
    assert len(longest) / DENSE < cfg["agents"]["max_tokens"]
    assert {s["properties"]["thought"]["maxLength"] for s in schema(cfg)["anyOf"]} == {MOST_THOUGHT}


def test_what_fits_stays_as_it_is():
    for text in ("Hello!", "no full stop", "x" * 299 + ".", "Is it dangerous?"):
        assert whole(text, 300) == text


def test_what_is_cut_off_ends_with_a_sentence_or_with_a_word():
    said = "@Lopo Hello! Shelter: about eight pieces of wood, and whoever sleeps in it is rested sooner. Fire I don't know, nobody here"
    assert whole(said, len(said)) == "@Lopo Hello! Shelter: about eight pieces of wood, and whoever sleeps in it is rested sooner."
    one = "do you know how a shelter is built or how a fire is lit because I would be so gla"
    assert whole(one, len(one)) == "do you know how a shelter is built or how a fire is lit because I would be so…"
    assert len(whole("x" * 300, 300)) == 300


def test_a_goal_keeps_the_parts_that_are_whole():
    cut = "survive until winter, learn skills from the others, build a shelter by the lake, and prot"
    assert whole(cut, len(cut), clause=True) == "survive until winter, learn skills from the others, build a shelter by the lake"
    cut = "Learn survival from the others (shelter, fire, food storage) before winter in 4,"
    assert whole(cut, len(cut), clause=True) == "Learn survival from the others (shelter, fire, food storage) before winter in 4"
    cut = "Learn survival from the others (shelter, fire, food stora"
    assert whole(cut, len(cut), clause=True) == "Learn survival from the others"
    cut = "gather wood and stone to build a very large house beside the riv"
    assert whole(cut, len(cut), clause=True) == "gather wood and stone to build a very large house beside the"


def test_a_decision_is_finished_and_nothing_else_of_it_touched():
    long = ("I am hungry. " * 40)[:MOST_THOUGHT]
    done = finished({"thought": long, "goal": "build a house", "action": "give", "target": "Lopo", "text": "2 wood", "n": 3})
    assert done["thought"].endswith("hungry.") and len(done["thought"]) <= MOST_THOUGHT
    assert {k: v for k, v in done.items() if k != "thought"} == {"goal": "build a house", "action": "give", "target": "Lopo", "text": "2 wood", "n": 3}

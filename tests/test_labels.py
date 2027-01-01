"""Labels such as f1 mean something only to the one who got them: in what it says they become words."""

import pytest
from test_deer import being, scene

from tonglands.agents.actions import apply_decision
from tonglands.agents.labels import in_words

SEEN = {"f1": ("wild grain", 47, 50), "f2": ("berry bush", 50, 48), "f3": ("roots", 52, 50), "t1": ("tree", 51, 50), "w2": ("deeper water", 55, 50), "p1": ("planted grain", 50, 50), "x1": ("wildfire", 60, 50)}


def speaker(**kw):
    a = being("A", **kw)
    a.labels = {k: v[0] for k, v in SEEN.items()}
    a.targets = {k: ("cell", *v[1:]) for k, v in SEEN.items()}
    return a


@pytest.mark.parametrize("said, told", [
    ("Take f2, it is yours.", "Take the berry bush, it is yours."),
    ("Can I borrow your axe to fell t1?", "Can I borrow your axe to fell the tree?"),
    ("I just watered p1 for you.", "I just watered the planted grain for you."),
    # What is named already is told where it is.
    ("Eat the wild grain at f1.", "Eat the wild grain 3 steps to the W."),
    ("Wild grain is at f1 to the west; eat there.", "Wild grain is 3 steps away to the west; eat there."),
    ("Berries are north at f2.", "Berries are north 2 steps away."),
    ("There is food: berries at f2 or roots at f3.", "There is food: berries 2 steps to the N or roots 2 steps to the E."),
    ("Eat berries f2 first.", "Eat berries first."),
    ("The deeper water to the east (w2) has fish.", "The deeper water to the east has fish."),
    ("Eat nearby roots f3 to keep your strength.", "Eat nearby roots to keep your strength."),
    ("Come near t1.", "Come near the tree."),
    ("Fish there (w2).", "Fish there (the deeper water)."),
    # Even if it mixes them up: it says where it means.
    ("Wild grain at f3 is plenty.", "Wild grain 2 steps to the E is plenty."),
    ("Go to f1 and f2.", "Go to the wild grain and the berry bush."),
    ("F2 is empty.", "The berry bush is empty."),
    ("Run! x1 is close.", "Run! The wildfire is close."),
    # What it doesn't see any more is left out.
    ("There is food at f9.", "There is food."),
    # Names of beings, amounts and words stay as they are.
    ("@A8 I have 2 wood and 14 seeds, meet me at 9.", "@A8 I have 2 wood and 14 seeds, meet me at 9."),
    ("Hello, how are you?", "Hello, how are you?"),
])
def test_in_words(said, told):
    a = speaker()
    w, _ = scene(a)
    assert in_words(w, a, said) == told


def test_others_hear_words_and_the_speaker_remembers_them():
    a, b = speaker(), being("B", 52, 52)
    w, e = scene(a, b)
    apply_decision(w, e, a, {"thought": "berries at f2, tell B", "action": "say", "text": "@B There are berries at f2!"})
    assert b.heard[-1]["text"] == "@B There are berries 2 steps to the N!"
    assert 'you say "@B There are berries 2 steps to the N!"' in a.results[-1]
    assert next(v for v in e.events if v["kind"] == "said")["text"] == "@B There are berries 2 steps to the N!"
    # The panel shows its thought in words; what it goes on working with stays as it was.
    assert a.thoughts[-1]["text"] == "berries 2 steps to the N, tell B" and a.last_thought == "berries at f2, tell B"


def test_a_call_for_help_as_well_but_not_what_a_person_says():
    a, me = speaker(), speaker(human=True)
    me.id = "Me"
    b = being("B", 53, 52)
    w, e = scene(a, me, b)
    apply_decision(w, e, a, {"thought": "", "action": "call_for_help", "text": "x1 is coming"})
    assert b.heard[-1]["text"] == "The wildfire is coming"
    apply_decision(w, e, me, {"thought": "", "action": "say", "text": "Meet me at t1"})
    assert b.heard[-1]["text"] == "Meet me at t1"


def test_labels_still_work_as_targets():
    a = speaker()
    w, e = scene(a)
    apply_decision(w, e, a, {"thought": "go to f1", "action": "move_to", "target": "f1"})
    assert (a.plan["x"], a.plan["y"]) == (47, 50) and a.last_action["target"] == "f1"

"""Names: invented ones at first, and children named by the parent who agrees to have them."""

import json
import re

import numpy as np
import pytest

from tonglands import saves
from tonglands.agents import avatar, names
from tonglands.agents.actions import addressed, apply_decision, resolve, schema
from tonglands.agents.body import populate
from tonglands.agents.condense import condense, said_before
from tonglands.agents.mind import asked_for_child, system_prompt
from tonglands.agents.perception import perceive
from tonglands.agents.places import name_place
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.protocol import inspect
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def setup(**over):
    w = generate(load(overrides={"world.width": 64, "world.height": 64, "weather.lightning_per_day": 0.0, "agents.attempts_file": "/dev/null", **over}))
    populate(w)
    return w, Engine(w, SYSTEMS)


def couple(w):
    """Two who could have a child, side by side."""
    a, b, *_ = w.agents.values()
    for x in (a, b):
        x.energy, x.born = 9000, w.tick - 4000
        x.genome["lifespan"] = 15000
    a.x, a.y = (b.x + 1) % w.w, b.y
    for x in (a, b):
        x.targets = perceive(w, x)[1]
    return a, b


def want(w, e, who, whom, **more):
    apply_decision(w, e, who, {"thought": "", "action": "reproduce", "target": whom.id, **more})


def test_the_invented_names_are_many_short_and_mean_nothing_here():
    assert len(names.NAMES) == len({n.lower() for n in names.NAMES}) >= 200
    assert all(re.fullmatch(r"[A-Z][a-z]{2,7}", n) and n.lower() not in names.RESERVED for n in names.NAMES)


def test_the_first_ones_get_different_names_the_same_for_the_same_world():
    w, _ = setup()
    assert len(w.agents) == 6 and set(w.agents) <= set(names.NAMES) and w.names == list(w.agents)
    assert all(a.id == k == a.lineage for k, a in w.agents.items())
    again, _ = setup()
    assert list(again.agents) == list(w.agents)
    other, _ = setup(**{"world.seed": 7})
    assert set(other.agents) != set(w.agents)
    assert list(setup(**{"agents.names": False})[0].agents) == [f"A{n}" for n in range(1, 7)]


def test_whoever_agrees_names_the_child():
    w, e = setup()
    a, b = couple(w)
    assert not asked_for_child(w, b)
    want(w, e, a, b, child="Mine")  # only a wish: its name counts for nothing
    assert asked_for_child(w, b) and not asked_for_child(w, a) and len(w.agents) == 6
    want(w, e, b, a, child="Luna")
    child = w.agents["Luna"]
    assert child.parents == [b.id, a.id] and child.results[-1].endswith(f"your parents are {b.id} and {a.id}; {b.id} named you Luna")
    assert b.results[-1].endswith("have a child; you name it Luna") and a.results[-1].endswith(f"have a child: Luna, as {b.id} named it")
    assert next(ev for ev in e.events if ev["kind"] == "born")["named_by"] == b.id
    assert not asked_for_child(w, b) and w.names[-1] == "Luna"


@pytest.mark.parametrize("wish, why", [("the little one", "is no name"), ("North", "is no name"), ("Berries", "is no name"), ("", ""), ("f1", "is no name"), ("TAKEN", "is taken")])
def test_a_name_that_will_not_do_is_replaced_and_the_parent_told(wish, why):
    w, e = setup()
    a, b = couple(w)
    want(w, e, a, b)
    want(w, e, b, a, child=a.id.upper() if wish == "TAKEN" else wish)
    child = w.agents[w.names[-1]]
    assert child.id in names.NAMES and child.parents == [b.id, a.id]
    assert why in b.results[-1] and child.id in b.results[-1] and f"you are called {child.id}" in child.results[-1]
    assert "named_by" not in next(ev for ev in e.events if ev["kind"] == "born")


def test_nobody_gets_the_name_of_a_dead_one():
    w, _ = setup()
    dead = next(iter(w.agents))
    del w.agents[dead]
    assert names.usable(w, dead) == (None, "is taken") and names.usable(w, "zoë") == ("Zoe", "") and names.usable(w, " luna. ")[0] == "Luna"
    rng = np.random.default_rng(1)
    w.names = list(names.NAMES)
    made = [names.by_lot(w, rng) for _ in range(30)]  # all used up: new ones are put together
    assert not {m.lower() for m in made} & {n.lower() for n in names.NAMES} and all(re.fullmatch(r"[A-Z][a-z]{1,11}", m) for m in made)


def test_the_answer_has_room_for_a_name_only_when_somebody_has_asked():
    cfg = load()
    shapes = lambda asked, **k: [s for s in schema(cfg, asked=asked, **k)["anyOf"] if "reproduce" in s["properties"]["action"]["enum"]]
    assert len(shapes(False)) == 1 and "child" not in shapes(False)[0]["properties"]
    named, = shapes(True)
    assert named["properties"]["action"]["enum"] == ["reproduce"] and "child" in named["required"]
    assert not shapes(True, too_young_for={"reproduce"})
    assert "child is one word" in system_prompt(cfg) and "w1, or the name of a being)" in system_prompt(cfg) and "A3" not in system_prompt(cfg)
    assert not any(re.search(rf"\b{n}\b", system_prompt(cfg)) for n in names.NAMES)
    cfg["agents"]["names"] = False
    assert "child" not in shapes(True)[0]["properties"] and "child is one word" not in system_prompt(cfg) and "A3" in system_prompt(cfg)


def test_who_is_spoken_to_by_name():
    n = ["Momo", "Pip", "Hope", "Rain"]
    assert addressed("@Momo let's go", n) == addressed("are you hungry @momo?", n) == ["Momo"]
    assert addressed("Hello Pip, come here.", n) == addressed("Let's rest, Pip.", n) == ["Pip"]
    assert addressed("Momo and Pip, come here", n) == ["Momo", "Pip"]
    assert addressed("How is Pip doing tonight?", n) == addressed("Pip is hungry", n) == []
    assert addressed("There is hope, and rain, today.", n) == []  # names can be words
    assert addressed("@A7: hello", n) == ["A7"]


def test_targets_by_name_and_names_of_places():
    w, _ = setup()
    a, b, *_ = w.agents.values()
    assert resolve(w, a, b.id) == resolve(w, a, b.id.lower()) == ("agent", b.id)
    assert "no name for a place" in name_place(w, a, b.id.lower())


def test_the_same_words_to_somebody_else_are_the_same_words():
    n = ["Momo", "Pip"]
    lines = ['t5: Pip says "Good morning Momo, shall we gather berries?"', 't6: Momo says "Good morning Pip, shall we gather berries?"']
    assert len(condense(lines, n)) == 1 and "2 times" in condense(lines, n)[0]
    assert said_before(lines, "Good morning Bobo, shall we gather berries?", beings=[*n, "Bobo"]) == 2
    assert said_before(lines, "Good morning Pip, shall we gather berries?", names=True, beings=n) == 1


def test_a_visitor_can_not_take_a_name_that_is_used():
    w, e = setup()
    taken = next(iter(w.agents))
    assert "nobody has or had" in avatar.enter(w, e, taken.lower(), 5, 5) and avatar.enter(w, e, "Dominique", 5, 5) is None


def test_names_are_saved_and_worlds_from_before_keep_their_numbers(tmp_path):
    w, e = setup()
    path = tmp_path / "s.npz"
    saves.write(path, *saves.snapshot(e, "s"))
    assert saves.read(path, load()).world.names == w.names
    old, e = setup(**{"agents.names": False})
    info, state, arrays = saves.snapshot(e, "s")
    del state["world"]["names"], state["world"]["cfg"]["agents"]["v" if "v" in state["world"]["cfg"]["agents"] else "names"]
    saves.write(path, info, state, arrays)
    w = saves.read(path, load()).world
    assert list(w.agents) == [f"A{n}" for n in range(1, 7)] and w.cfg["agents"]["names"]
    a, b = couple(w)
    want(w, Engine(w, SYSTEMS), a, b)
    want(w, Engine(w, SYSTEMS), b, a, child="Luna")
    assert "Luna" in w.agents and w.agents["Luna"].parents == [b.id, a.id]


def test_the_viewer_learns_whose_names_may_stand_in_a_text():
    w, _ = setup()
    assert inspect(w, 3, 3)["beings"] == list(w.agents) and json.dumps(inspect(w, 3, 3))

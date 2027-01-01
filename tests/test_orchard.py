"""Fruit trees give fruit, and wood to whoever asks for it."""

import pytest
from test_axes import being, do, scene, seen, tree

from tonglands import saves
from tonglands.agents.actions import how_many, wood_meant
from tonglands.agents.choices import at, decide
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.materials import Veg
from tonglands.protocol import inspect
from tonglands.stocks import stocks
from tonglands.systems.plants import cut_wood


def fruit_tree(w, x, y, size=1.0, food=0.8, planted=False):
    tree(w, x, y, size)
    w.veg[y, x], w.food[y, x], w.tended[y, x], w.vigor[y, x] = Veg.FRUIT_TREE, food, planted, 1.0


def test_it_gives_fruit_unless_wood_is_asked_for():
    for axe in (0, 25):
        for text in ("", "fruit", "1 fruit", "fruit, not wood", "to trade for wood and fruit"):
            a = being(axe=axe)
            w, e = scene(a)
            fruit_tree(w, 17, 16)
            do(w, e, a, action="take", target="f1", text=text)
            assert a.wood == 0 and a.carrying[0]["kind"] == "fruit" and w.growth[16, 17] == 1.0 and a.axe == axe


def test_by_hand_one_piece_comes_off_and_the_fruit_is_lost():
    a = being()
    w, e = scene(a)
    fruit_tree(w, 19, 16)
    said = do(w, e, a, action="take", target="f1", text="wood")  # it walks there first
    assert a.wood == 1 and not a.carrying and "bears no fruit until it has grown back" in said
    assert w.veg[16, 19] == Veg.FRUIT_TREE and w.growth[16, 19] == pytest.approx(0.8, abs=0.01) and w.food[16, 19] == 0
    for _ in range(6):
        do(w, e, a, action="take", target="t1", text="wood")
    assert a.wood == 4 and w.veg[16, 19] == Veg.FRUIT_TREE  # never the last piece


def test_with_an_axe_it_is_felled_unless_a_number_is_said():
    a = being(axe=25)
    w, e = scene(a)
    fruit_tree(w, 17, 16)
    do(w, e, a, action="take", target="f1", text="1 wood")
    assert a.wood == 1 and a.axe == 25 and w.veg[16, 17] == Veg.FRUIT_TREE  # broken off by hand
    fruit_tree(w, 17, 16)
    said = do(w, e, a, action="take", target="f1", text="3 wood")
    assert a.wood == 4 and a.axe == 24 and w.veg[16, 17] == Veg.FRUIT_TREE and "as much as you can carry" not in said
    a.wood = 0
    fruit_tree(w, 17, 16)
    assert "you fell the tree" in do(w, e, a, action="take", target="f1", text="wood")
    assert a.wood == 5 and a.axe == 23 and w.veg[16, 17] == Veg.NONE and w.felled[16, 17] == 1.0


def test_what_the_words_mean():
    assert all(wood_meant(*t) for t in (("f1", "wood"), ("f1", "1 wood"), ("wood from the fruit tree",), ("f1", "a branch"), ("f1", "firewood")))
    assert not any(wood_meant(*t) for t in (("f1", ""), ("fruit tree", ""), ("f1", "fruit"), ("f1", "fruit instead of wood"), ("f1", "wooden")))
    assert [how_many(t) for t in ("wood", "1 wood", "two pieces of wood", "a branch", "f1", "wood (3)", "wood for 1 fire")] == [None, 1, 2, 1, None, 3, None]


def test_bare_ones_are_seen_only_where_there_is_no_other_tree():
    a = being()
    w, e = scene(a)
    fruit_tree(w, 18, 16, food=0.0)
    assert seen(w, a)["t1"]["kind"] == "fruit tree, gives wood"
    do(w, e, a, action="take", target="t1")  # it was shown as wood, so that is what is meant
    assert a.wood == 1
    tree(w, 20, 16)
    assert seen(w, a)["t1"]["kind"] == "tree, gives wood"
    w.veg[16, 20], w.food[16, 18] = Veg.NONE, 0.8
    assert "t1" not in seen(w, a) and seen(w, a)["f1"]["kind"] == "fruit tree"
    w.food[16, 18], w.tended[16, 18] = 0.0, 1.0
    assert "t1" not in seen(w, a)  # a planted one is shown as such


def test_who_planted_it_is_angry():
    for text, axe, words in (("wood", 0, "broke wood off a tree you planted"), ("wood", 25, "felled a tree you planted")):
        a, b = being(axe=axe), being("Bob", 18, 17)
        b.places.append({"name": "my orchard", "x": 17, "y": 16, "kind": "field", "from": None, "tick": 0})
        w, e = scene(a, b)
        fruit_tree(w, 17, 16, planted=True)
        do(w, e, a, action="take", target="f1", text=text)
        assert a.wood and b.bonds["Ann"]["cut_tree"] == 1 and words in str(vars(b))
        w, e = scene(b)  # nobody is wronged by cutting its own
        fruit_tree(w, 17, 16, planted=True)
        do(w, e, b, action="take", target="f1", text="wood")
        assert b.wood and b.bonds["Ann"]["cut_tree"] == 1


def test_a_fruit_tree_sprouts_from_its_stump_also_after_a_save(tmp_path):
    w, e = scene()
    w.cfg["plants"].update(stump_sprouts=1.0, sprouts_after=20, spread_speed=0.0, sprout=0.0)
    fruit_tree(w, 5, 5), tree(w, 9, 9)
    assert cut_wood(w, 5, 5, 5) == cut_wood(w, 9, 9, 5) == 5
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    kept = saves.read(tmp_path / "a.npz", load()).world.orchard
    assert w.orchard[5, 5] == kept[5, 5] == 1 and w.orchard.sum() == kept.sum() == 1
    for _ in range(60):
        e.step()
    assert w.veg[5, 5] == Veg.FRUIT_TREE and w.veg[9, 9] == Veg.TREE


def test_the_menu_shows_what_one_can_do():
    a = being()
    w, e = scene(a)
    fruit_tree(w, 17, 16)
    _, a.targets = perceive(w, a)
    labels = lambda: {o["label"]: o for o in at(w, a, 17, 16)["options"]}
    assert {"Pick some", "Break off wood"} <= set(labels()) and "Fell it with the axe" not in labels()
    a.axe = 25
    assert {"Pick some", "Break off wood", "Fell it with the axe"} <= set(labels())
    assert decide(w, a, labels()["Break off wood"]["act"])["text"] == "1 wood"
    w.growth[16, 17], a.axe = 0.2, 0
    assert "takes an axe" in labels()["Break off wood"]["why"]


def test_whoever_watches_sees_its_wood():
    w, _ = scene()
    before = stocks(w)["wood"][1]
    fruit_tree(w, 7, 7)
    assert stocks(w)["wood"][1] == before + 5 and "Gives 5 pieces of wood, but then" in str(inspect(w, 7, 7))

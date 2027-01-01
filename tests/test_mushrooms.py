"""Mushrooms: pink ones to eat, white ones that make sick, and who knows which is which."""

from collections import deque

import numpy as np
import pytest

from tonglands.agents import goods, knowledge
from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.knowledge import CHAPTERS, meant
from tonglands.agents.perception import perceive
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import FUNGI, Mat, Veg
from tonglands.protocol import inspect
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS
from tonglands.systems.plants import grow_plants


def being(id="Ann", x=16, y=16, **kw):
    return Agent(**{"id": id, "x": x, "y": y, "energy": 6000, "wake": False, "knows": [], "results": deque(maxlen=60), **kw})


def scene(*beings, **over):
    w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "time.start": 12.0, "deer.enabled": False, "wolves.enabled": False, "weather.lightning_per_day": 0.0, "terrain.metal_veins": 0, **over}))
    w.agents = {a.id: a for a in beings}
    w.water[:] = w.food[:] = w.shelter[:] = w.top[:] = w.damp[:] = w.rain[:] = w.cloud[:] = 0
    w.veg[:], w.under[0] = Veg.NONE, Mat.SOIL
    w.springs[:], w.brim[:] = False, 0
    return w, Engine(w, SYSTEMS)


def patch(w, x, y, kind, food=0.6):
    w.veg[y, x], w.growth[y, x], w.food[y, x], w.vigor[y, x], w.age[y, x] = kind, 1.0, food, 1.0, 0.0


def do(w, e, a, **decision):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", **decision})
    for _ in range(40):
        if a.plan is None:
            break
        e.step()
    return " | ".join(list(a.results)[-3:])


kinds = lambda w, a: {s["id"]: s["kind"] for s in perceive(w, a)[0]["seen"] if "mushrooms" in s["kind"]}


# ---------- growing ----------

def test_they_come_up_beside_trees_and_most_of_all_on_wet_ground():
    w, e = scene(**{"plants.mushrooms": 0.0005, "plants.sprout": 0.0, "plants.spread_speed": 0.0})
    w.veg[:], w.growth[:], w.vigor[:], w.moisture[:] = Veg.GRASS, 1.0, 1.0, 0.5
    w.veg[::4, ::4] = Veg.TREE
    w.damp[:, 16:] = 1.0
    new = np.zeros(w.veg.shape, int)
    for w.tick in range(0, 1000, 20):
        grow_plants(w, e)
        here = np.isin(w.veg, FUNGI)
        new += here
        w.veg[here], w.vigor[here] = Veg.GRASS, 1.0
    wet, dry = new[:, 16:].sum(), new[:, :16].sum()
    assert dry > 0 and wet > 5 * dry
    ys, xs = np.nonzero(new)
    assert all(min(x % 4, 4 - x % 4) <= 1 and min(y % 4, 4 - y % 4) <= 1 for x, y in zip(xs, ys))


def test_they_need_no_light_and_are_gone_after_a_while():
    w, e = scene(**{"plants.mushrooms": 0.0, "plants.sprout": 0.0, "plants.spread_speed": 0.0})
    w.veg[14:19, 14:19], w.vigor[:], w.moisture[:], w.temperature[:] = Veg.TREE, 1.0, 0.5, 14.0
    for x, kind in ((15, Veg.MUSHROOM), (17, Veg.TOADSTOOL)):
        w.veg[16, x], w.growth[16, x], w.food[16, x] = kind, 0.0, 0.0
    w.age[:] = 0
    for w.tick in range(20, 1000, 20):
        grow_plants(w, e)
    assert w.food[16, 15] > 0.4 and w.food[16, 17] > 0.4
    for w.tick in range(1000, 1300, 20):
        grow_plants(w, e)
    assert w.veg[16, 15] == Veg.NONE and w.veg[16, 17] == Veg.NONE


def test_new_worlds_have_some_of_both_and_nothing_else_changes():
    with_, without = (fresh_world(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "plants.mushrooms_at_start": n})) for n in (0.12, 0.0))
    here = np.isin(with_.veg, FUNGI)
    assert (with_.veg == Veg.MUSHROOM).sum() >= 3 and (with_.veg == Veg.TOADSTOOL).sum() >= 3
    assert np.array_equal(with_.veg[~here], without.veg[~here]) and np.array_equal(with_.elev, without.elev)


# ---------- eating ----------

def test_the_pink_ones_feed_and_the_white_ones_make_sick():
    a = being()
    w, e = scene(a)
    patch(w, 17, 16, Veg.MUSHROOM)
    said = do(w, e, a, action="eat", target="the pink mushrooms")
    assert "you eat 0.60 pink mushrooms; you feel stronger" in said and a.energy > 7100 and w.veg[16, 17] == Veg.NONE
    a.energy = 7000
    patch(w, 17, 16, Veg.TOADSTOOL)
    said = do(w, e, a, action="eat", target="f1")
    assert "get very sick from them: you lose 1800 energy" in said and 5100 < a.energy <= 5200
    assert next(ev for ev in reversed(e.events) if ev["kind"] == "ate")["sick"]


def test_one_can_die_of_them():
    a, b = being(energy=1000, carrying=[{"kind": "white mushrooms", "food": 0.6}]), being("Bob", 18)
    w, e = scene(a, b)
    w.intents.append(("Ann", {"thought": "", "action": "eat", "target": "white mushrooms"}))
    e.step()
    e.step()
    assert not a.alive and a.cause == "poisoned by mushrooms"
    assert any("you see Ann eat white mushrooms and get sick from them" in r for r in b.results) and any("die (poison)" in r for r in b.results)


def test_white_and_pink_are_not_mixed_up():
    a = being()
    w, e = scene(a)
    patch(w, 17, 16, Veg.TOADSTOOL)
    patch(w, 19, 16, Veg.MUSHROOM)
    assert "pink mushrooms from the pink" in do(w, e, a, action="take", target="pink mushrooms")
    a.x = 16
    assert "white mushrooms from the white" in do(w, e, a, action="take", target="the white ones, mushrooms with dots")
    assert [i["kind"] for i in a.carrying] == ["pink mushrooms", "white mushrooms"]
    a.carrying.reverse()
    a.knows = ["mushrooms"]
    assert "pink mushrooms; you feel stronger" in do(w, e, a, action="eat", target="")  # who knows them doesn't pick those by accident


def test_they_can_be_given_also_the_bad_ones_and_lie_about_after_a_death():
    a, b = being(carrying=[{"kind": "white mushrooms", "food": 0.5}, {"kind": "pink mushrooms", "food": 0.4}]), being("Bob", 17, wood=2)
    w, e = scene(a, b)
    assert "you give 0.5 white mushrooms to Bob" in do(w, e, a, action="give", target="Bob", text="the white mushrooms")
    assert goods.kind_named("some mushrooms") == "pink mushrooms" and goods.kind_named("white mushrooms with red dots") == "white mushrooms"
    assert "you offer Bob 0.40 pink mushrooms for 2 wood" in goods.trade(w, e, a, b, "mushrooms", "wood")
    die(w, e, b, "starved")
    assert "white mushrooms" in {t["kind"] for t in w.lying.values()}


# ---------- knowing ----------

def test_only_who_knows_them_sees_which_is_which():
    a = being()
    w, _ = scene(a)
    patch(w, 18, 16, Veg.TOADSTOOL)
    patch(w, 20, 16, Veg.MUSHROOM)
    assert set(kinds(w, a).values()) == {"white mushrooms with red dots", "pink mushrooms"}
    a.knows = ["mushrooms"]
    assert set(kinds(w, a).values()) == {"white mushrooms with red dots, poisonous", "pink mushrooms, good to eat"}


def test_the_chapter_and_how_one_finds_out():
    text = CHAPTERS["mushrooms"][0](load(overrides={"agents.poison": 1234.0}))
    assert "white ones with red dots are poisonous" in text and "1234 energy" in text and "about 5 days" in text
    assert meant("which mushrooms can I eat", list(CHAPTERS)) == "mushrooms"
    assert "mushrooms" not in knowledge.all_of(load(overrides={"plants.mushrooms": 0.0, "plants.mushrooms_at_start": 0.0}))
    a, b = being(carrying=[{"kind": "pink mushrooms", "food": 0.5}, {"kind": "white mushrooms", "food": 0.5}]), being("Bob", 17)
    w, e = scene(a, b)
    for kind, knows in (("pink mushrooms", False), ("white mushrooms", True)):
        w.intents.append(("Ann", {"thought": "", "action": "eat", "target": kind}))
        e.step()
        assert ("mushrooms" in a.knows) == knows
    assert b.watched == {"mushrooms": 1}


def test_few_know_them_at_the_beginning():
    for seed in range(1, 6):
        w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "world.seed": seed, "climate.settle_days": 0.0}))
        assert 1 <= sum("mushrooms" in a.knows for a in w.agents.values()) <= 2


def test_the_info_box():
    w, _ = scene()
    patch(w, 5, 5, Veg.TOADSTOOL)
    patch(w, 7, 5, Veg.MUSHROOM)
    white, pink = inspect(w, 5, 5)["nature"][0], inspect(w, 7, 5)["nature"][0]
    assert white["title"] == "White mushrooms" and white["facts"][0] == "Poisonous: a whole patch costs 1800 energy"
    assert pink["title"] == "Pink mushrooms" and pink["facts"][0] == "Good to eat"


@pytest.mark.parametrize(("meal", "lost"), [(0.5, 1500), (1.0, 3000), (3.0, 3000)])
def test_a_larger_meal_is_not_more_poisonous(meal, lost):
    from tonglands.agents.actions import _eaten
    a = Agent(id="Ann", x=20, y=20, energy=8000.0, born=0)
    cfg = load(overrides={"world.width": 48, "world.height": 48, "agents.count": 0, "agents.poison": 3000.0, "agents.meal": meal})
    w = fresh_world(cfg)
    w.agents["Ann"] = a
    _eaten(w, Engine(w, []), a, meal, "white mushrooms")
    assert a.energy == 8000 - lost and f"you lose {lost} energy" in a.results[-1]
    assert f"loses up to {lost} energy" in CHAPTERS["mushrooms"][0](cfg)

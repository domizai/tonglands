"""Axes, metal, and what the dead leave behind."""

from collections import deque

import numpy as np
import pytest

from tonglands import saves
from tonglands.agents import goods
from tonglands.agents.actions import apply_decision
from tonglands.agents.axes import equip
from tonglands.agents.body import Agent
from tonglands.agents.knowledge import known, manual
from tonglands.agents.perception import perceive
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agent_detail, decode_frame, encode_frame, inspect
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS
from tonglands.systems.ground import dig_cell
from tonglands.systems.plants import cut_wood, plant_seed


def being(id="Ann", x=16, y=16, **kw):
    return Agent(**{"id": id, "x": x, "y": y, "energy": 9000, "wake": False, "knows": [], "results": deque(maxlen=60), **kw})


def scene(*beings, **over):
    w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "time.start": 12.0, "deer.enabled": False, "wolves.enabled": False, "weather.lightning_per_day": 0.0, "terrain.metal_veins": 0, **over}))
    w.agents = {a.id: a for a in beings}
    w.water[:] = w.food[:] = w.shelter[:] = w.top[:] = 0
    w.veg[:], w.under[0] = Veg.NONE, Mat.SOIL
    w.springs[:], w.brim[:] = False, 0
    return w, Engine(w, SYSTEMS)


def do(w, e, a, ticks=40, **decision):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", **decision})
    for _ in range(ticks):
        if a.plan is None:
            break
        e.step()
    return " | ".join(list(a.results)[-3:])


seen = lambda w, a: {s["id"]: s for s in perceive(w, a)[0]["seen"]}


def tree(w, x, y, size=1.0):
    w.veg[y, x], w.growth[y, x] = Veg.TREE, size


# ---------- axes ----------

def test_half_the_founders_have_an_axe_and_know_what_it_is_for():
    for seed in range(1, 6):
        w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "world.seed": seed, "climate.settle_days": 0.0}))
        have = [a for a in w.agents.values() if a.axe]
        assert len(have) == 3 and all(a.axe == 25 and {"trees and wood", "metal and axes"} <= set(a.knows) for a in have)


def test_with_an_axe_one_gets_all_the_wood_and_the_tree_is_gone():
    a = being(axe=25)
    w, e = scene(a)
    tree(w, 18, 16)
    assert seen(w, a)["t1"]["wood"] == 5
    assert "you fell the tree with your axe and take 5 wood" in do(w, e, a, action="take", target="t1")
    assert a.wood == 5 and a.axe == 24 and w.veg[16, 18] == Veg.NONE
    assert next(ev for ev in e.events if ev["kind"] == "took")["felled"] == [18, 16]
    tree(w, 18, 16)
    assert "the rest of it stands" in do(w, e, a, action="take", target="t1")  # it carries 8 at most
    assert a.wood == 8 and w.veg[16, 18] == Veg.TREE


def test_by_hand_the_tree_loses_less_and_never_all():
    a = being()
    w, e = scene(a)
    tree(w, 17, 16)
    assert seen(w, a)["t1"]["wood"] == 4
    do(w, e, a, action="take", target="t1")
    assert a.wood == 1 and w.growth[16, 17] == pytest.approx(0.8)
    a.skills["take"], a.wood = 1.0, 0
    do(w, e, a, action="take", target="t1")
    assert a.wood == 2  # practice helps
    tree(w, 17, 16, 0.25)
    assert "t1" not in seen(w, a)  # nothing to be had by hand


def test_a_felled_tree_leaves_a_stump_until_it_rots_or_something_is_made_there():
    a = being(axe=25)
    w, e = scene(a)
    w.cfg["plants"]["stumps_last"] = 100
    for x in (15, 17):
        tree(w, x, 16)
        do(w, e, a, action="take", target="t1")
        a.wood = 0
    assert w.felled[16, 15] == w.felled[16, 17] == 1.0 and w.felled.sum() == 2
    _, layers = decode_frame(encode_frame(e, {"layers": ["felled"]}))
    assert layers["felled"].reshape(32, 32)[16, 15] > 0
    says = lambda x: next(t["facts"][0] for t in inspect(w, x, 16)["things"] if t["title"] == "Stump")
    assert says(15) == says(17) == f"{a.id} has felled the tree with an axe" and set(w.fellers) == {(15, 16), (17, 16)}
    w.fellers.pop((17, 16))  # from a save of before this was remembered
    assert says(17) == "Somebody has felled the tree with an axe"
    dig_cell(w, 15, 16)
    assert w.felled[16, 15] == 0  # dug up
    w.shelter[20, 20], w.felled[20, 20], w.felled[20, 24] = 0.5, 1.0, 1.0
    for _ in range(40):
        e.step()
    assert w.felled[20, 20] == 0 and 0.4 < w.felled[20, 24] < 0.8
    for _ in range(100):
        e.step()
    assert not w.felled.any()


def felled_everywhere(share, **over):
    """A world where a tree has been felled on every second cell."""
    w, e = scene()
    w.cfg["plants"].update(stump_sprouts=share, sprouts_after=200, spread_speed=0.0, sprout=0.0, **over)
    for y in range(0, w.h, 2):
        for x in range(0, w.w, 2):
            tree(w, x, y)
            assert cut_wood(w, x, y, 5) == 5
    return w, e


def test_two_of_three_felled_trees_sprout_again_from_the_stump():
    w, e = felled_everywhere(0.67)
    all_, alive = int((w.felled > 0).sum()), w.shoots > 0
    assert 0.55 < alive.sum() / all_ < 0.8 and not (w.veg == Veg.TREE).any()
    w.temperature[:], w.moisture[:] = 15.0, 0.5
    for _ in range(80):
        e.step()
    assert not (w.veg == Veg.TREE).any()  # not at once
    for _ in range(260):
        e.step()
    assert ((w.veg == Veg.TREE) == alive).all() and not w.shoots.any()
    assert w.growth[alive].max() < 0.2 and cut_wood(w, *np.argwhere(alive)[0][::-1], 5) == 0  # a shoot, with no wood on it yet
    assert (w.felled[~alive & (w.felled > 0)] < 1).all()  # the others rot


def test_none_or_all_of_them_if_one_likes():
    for share in (0.0, 1.0):
        w, e = felled_everywhere(share)
        for _ in range(340):
            e.step()
        assert int((w.veg == Veg.TREE).sum()) == share * 16 * 16


def test_a_stump_doesnt_sprout_where_something_is_made_and_waits_in_winter():
    w, e = felled_everywhere(1.0)
    w.shelter[2, 2], w.structure[4, 4], w.campfire[6, 6] = 1.0, 1, 5000
    w.structure_state[4, 4] = 1.0
    dig_cell(w, 8, 8)
    assert plant_seed(w, 10, 10, "grain", tended=0.5)
    w.veg[12, 12] = Veg.GRASS  # it grows through grass
    for _ in range(340):
        e.step()
    assert not any(w.veg[c, c] == Veg.TREE for c in (2, 4, 6, 8, 10)) and w.veg[12, 12] == Veg.TREE
    w, e = felled_everywhere(1.0)
    w.cfg["year"]["days"], w.cfg["year"]["first_day"] = 8, 1  # midwinter, and it stays cold for so long
    for _ in range(240):
        e.step()
    assert not (w.veg == Veg.TREE).any() and (w.shoots > 0).sum() == 16 * 16


def test_some_of_the_founders_know_that_stumps_sprout_again():
    for seed in (3, 11, 42, 77):
        cfg = load(overrides={"world.width": 48, "world.height": 48, "world.seed": seed, "agents.knowledge": 1})
        them = list(fresh_world(cfg).agents.values())
        know = [a for a in them if "sprout again, if nothing" in manual(cfg, known(cfg, a))]
        assert 1 <= len(know) < len(them) and all(a in know for a in them if a.axe)
    cfg["plants"]["stump_sprouts"] = 0.0
    assert "gone for good" in manual(cfg, ["trees and wood"]) and "sprout" not in manual(cfg, ["trees and wood"])


def test_by_hand_there_is_never_a_stump():
    a = being()
    w, e = scene(a)
    tree(w, 17, 16)
    for _ in range(8):
        a.wood = 0
        do(w, e, a, action="take", target="t1")
    assert w.veg[16, 17] == Veg.TREE and not w.felled.any()


def test_an_axe_wears_out():
    a = being(axe=1)
    w, e = scene(a)
    tree(w, 17, 16)
    assert "your axe is worn out and breaks" in do(w, e, a, action="take", target="t1") and a.axe == 0 and a.wood == 5


def test_an_axe_is_made_of_metal_and_wood():
    a = being()
    w, e = scene(a)
    assert "you need 1 metal" in do(w, e, a, action="build", what="an axe")
    a.metal = 1
    assert "you need 1 wood" in do(w, e, a, action="build", what="axe")
    a.wood = 2
    assert "you make an axe; it is good for about 25 trees" in do(w, e, a, action="build", what="a new axe")
    assert (a.axe, a.metal, a.wood) == (25, 0, 1)
    a.metal = 1
    assert "can't carry another" in do(w, e, a, action="build", what="axe") and a.metal == 1
    a.axe, a.metal, a.knows = 0, 1, []
    w.intents.append(("Ann", {"thought": "", "action": "build", "what": "axe"}))
    e.step()
    assert a.axe and "metal and axes" in a.knows  # by doing it


def test_axes_and_metal_change_hands_as_worn_as_they_are():
    a, b = being(axe=7, metal=2), being("Bob", 17, wood=2)
    w, e = scene(a, b)
    assert "you give 1 axe to Bob" in do(w, e, a, action="give", target="Bob", text="my axe") and (a.axe, b.axe) == (0, 7)
    assert "you give 2 metal to Bob" in do(w, e, a, action="give", target="Bob", text="metal") and b.metal == 2
    a.wood = 2
    assert "you offer Bob 2 wood for 1 axe" in goods.trade(w, e, a, b, "wood", "your axe")
    assert "you and Ann trade" in goods.trade(w, e, b, a, "axe", "wood") and a.axe == 7 and b.axe == 0
    w.cfg["skills"]["steal_chance"], w.cfg["skills"]["steal_bonus"] = 50.0, 0.0
    b.skills["steal"] = 1.0
    for _ in range(60):
        if b.axe:
            break
        goods.steal(w, e, b, a, "the axe")
    assert b.axe == 7 and a.axe == 0


# ---------- metal ----------

def test_every_world_has_a_few_veins_that_show_and_can_be_dug():
    for size, seed in ((32, 1), (32, 42), (32, 8), (64, 5)):
        w = fresh_world(load(overrides={"world.width": size, "world.height": size, "world.seed": seed, "climate.settle_days": 0.0}))
        shows = (w.surface_material() == Mat.ORE) & (w.water <= 0.05)
        deep = (w.under[:3] == Mat.ORE).sum()
        assert 4 <= shows.sum() <= 0.02 * size * size and deep > 2 * shows.sum() and not w.veg[shows].any()


def test_metal_changes_nothing_else_in_a_world():
    with_, without = (fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "terrain.metal_veins": n, "terrain.rock_outcrops": 0})) for n in (3.0, 0))
    other = with_.surface_material() != Mat.ORE
    assert np.array_equal(with_.elev, without.elev) and np.array_equal(with_.water, without.water)
    assert (with_.veg[other] == without.veg[other]).mean() > 0.97


def test_digging_in_reddish_rock_gives_metal():
    a = being(knows=["metal and axes"])
    w, e = scene(a)
    w.under[:2, 16, 20] = Mat.ORE
    w.under[2, 16, 20] = Mat.STONE
    assert seen(w, a)["m1"]["kind"] == "reddish rock with metal in it"
    a.knows = []
    assert seen(w, a)["m1"]["kind"] == "reddish rock"  # what it is, one has to learn
    assert "get 1 metal; you carry 1 metal; there is more below" in do(w, e, a, action="dig", target="m1")
    assert "there is no more in this place" in do(w, e, a, action="dig", target="m1") and a.metal == 2 and w.top[16, 20] == 2
    assert "metal and axes" in a.knows and "m1" not in seen(w, a)
    assert any("metal enough for an axe" in s for s in perceive(w, a)[0]["self"]["situation"])


def test_what_one_cannot_carry_stays_there():
    a, b = being(metal=3), being("Bob", 18)
    w, e = scene(a, b)
    w.under[:3, 16, 17] = Mat.ORE
    assert "you can't carry more, the rest lies there" in do(w, e, a, action="dig", target="m1") and a.metal == 3
    (i, thing), = w.lying.items()
    assert thing["kind"] == "metal" and "you pick up 1 metal" in do(w, e, b, action="take", target=i) and b.metal == 1 and not w.lying


# ---------- the dead ----------

def test_the_belongings_of_the_dead_lie_around_them_for_anyone_to_take():
    a = being(axe=9, metal=1, wood=3, spears=2, carrying=[{"kind": "berries", "food": 0.4}, {"kind": "berries", "food": 0.3}, {"kind": "fish", "food": 0.5}])
    a.add_seeds("grain", 5, None)
    b = being("Bob", 20)
    w, e = scene(a, b)
    die(w, e, a, "starved")
    kinds = sorted(t["kind"] for t in w.lying.values())
    assert kinds == ["axe", "berries", "fish", "grain seeds", "metal", "wood"] and len(w.spears) == 2
    assert not (a.axe or a.metal or a.wood or a.spears or a.carrying or a.seeds)
    spots = [(t["x"], t["y"]) for t in (*w.lying.values(), *w.spears.values())]
    assert len(set(spots)) == len(spots) and all(max(abs(x - 16), abs(y - 16)) <= 2 for x, y in spots)
    assert "you see Ann die" in b.results[-1] and "axe" not in b.results[-1]  # that lies there for all to see
    axe = next(i for i in w.lying if i.startswith("axe"))
    assert seen(w, b)[axe]["kind"] == "axe on the ground"
    assert "you pick up 1 axe; it is good for about 9 more trees" in do(w, e, b, action="take", target="the axe") and b.axe == 9
    for i in list(w.lying):
        do(w, e, b, action="take", target=i)
    assert not w.lying and b.wood == 3 and b.metal == 1 and b.seed_count("grain") == 5 and b.carried_food() == pytest.approx(1.2, rel=0.05)
    assert do(w, e, b, action="take", target=axe).endswith("it is not there any more") or "not there any more" in b.results[-1]
    assert "trees and wood" not in b.knows  # wood that lies about teaches nothing about trees


def test_things_fall_on_dry_ground_if_there_is_any_near():
    a = being(axe=5, wood=2)
    w, e = scene(a)
    w.water[10:23, 10:23] = 2.0
    w.water[16, 19:21] = 0.0
    die(w, e, a, "drowned")
    assert sorted((t["x"], t["y"]) for t in w.lying.values()) == [(19, 16), (20, 16)]


def test_wood_and_food_go_bad_axes_and_metal_stay():
    a = being(axe=5, metal=1, wood=2, carrying=[{"kind": "fish", "food": 0.5}])
    w, e = scene(a, being("Bob", 2, 2))
    die(w, e, a, "old age")
    left = lambda: sorted(t["kind"] for t in w.lying.values())
    w.tick += 1201
    e.step()
    assert left() == ["axe", "metal", "wood"]
    w.tick += 2400
    e.step()
    assert left() == ["axe", "metal"]
    w.tick += 10**6
    e.step()
    assert left() == ["axe", "metal"]


# ---------- viewers and saves ----------

def test_viewers_see_axes_metal_and_what_lies_about():
    a, b = being(axe=9, metal=2), being("Bob", 20, wood=2)
    w, e = scene(a, b)
    die(w, e, b, "starved")
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    (x, y, kind, amount), = header["lying"]
    assert kind == "wood" and amount == 2
    assert header["agents"][0]["carries"] == {"axe": True, "metal": 2} and agent_detail(w, "Ann")["axe"] == 9
    box = inspect(w, x, y)["things"][0]
    assert box["title"] == "Wood" and box["facts"] == ["2 wood", "Left by Bob", "Gone in about 15.0 days if nobody takes it"]
    w.under[:2, 5, 5], w.under[2, 5, 5] = Mat.ORE, Mat.SOIL
    assert inspect(w, 5, 5)["things"][0]["facts"][0] == "Gives 2 metal to whoever digs here"


def test_in_an_older_save_some_of_the_grown_get_an_axe(tmp_path, monkeypatch):
    import json

    monkeypatch.setattr(saves, "SAVES", tmp_path)
    beings = [being(n, x) for n, x in (("Ann", 4), ("Bob", 8), ("Cid", 12), ("Dot", 16))]
    w, e = scene(*beings)
    info, state, arrays = saves.snapshot(e, "old")
    for key in ("lying", "next_lying"):
        del state["world"][key]
    for a in state["world"]["agents"].values():
        del a["v"]["axe"], a["v"]["metal"]
    saves.write(saves.path_for("old"), info, state, arrays)
    have = [a for a in saves.read(saves.path_for("old"), w.cfg).world.agents.values() if a.axe]
    assert len(have) == 2 and all(a.knows == ["trees and wood", "metal and axes"] for a in have)
    saves.write(saves.path_for("new"), *saves.snapshot(e, "new"))
    assert not any(a.axe for a in saves.read(saves.path_for("new"), w.cfg).world.agents.values())


def test_who_felled_a_tree_is_kept_in_saves_and_forgotten_with_the_stump(tmp_path):
    from tonglands.systems.plants import _rot_stumps

    a = being(axe=25)
    w, e = scene(a)
    for x in (15, 17):
        tree(w, x, 16)
        do(w, e, a, action="take", target="t1")
        a.wood = 0
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    assert saves.read(tmp_path / "a.npz", load()).world.fellers == {(15, 16): a.id, (17, 16): a.id}
    dig_cell(w, 15, 16)
    _rot_stumps(w, 1.0)
    assert w.fellers == {(17, 16): a.id}

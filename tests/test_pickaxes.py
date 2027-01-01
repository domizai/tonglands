"""Pickaxes, and the stone that is broken out of bare rock with them."""

import copy
from collections import deque

import numpy as np

from tonglands import saves
from tonglands.agents import goods, stores
from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents import choices
from tonglands.agents.knowledge import all_of
from tonglands.agents.perception import perceive
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agent_detail, decode_frame, encode_frame, inspect
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS


def being(id="Ann", x=16, y=16, **kw):
    return Agent(**{"id": id, "x": x, "y": y, "energy": 9000, "wake": False, "knows": [], "results": deque(maxlen=60), **kw})


def scene(*beings, rock=(), **over):
    w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "time.start": 12.0, "deer.enabled": False, "wolves.enabled": False, "monster.enabled": False, "weather.lightning_per_day": 0.0, **over}))
    w.agents = {a.id: a for a in beings}
    w.water[:] = w.food[:] = w.shelter[:] = w.top[:] = 0
    w.veg[:], w.under[:] = Veg.NONE, Mat.SOIL
    w.springs[:], w.brim[:] = False, 0
    for x, y in rock:
        w.under[:, y, x] = Mat.STONE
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


# ---------- pickaxes ----------

def test_some_founders_have_a_pickaxe_and_know_what_it_is_for():
    for seed in range(1, 6):
        w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "world.seed": seed, "climate.settle_days": 0.0}))
        have = [a for a in w.agents.values() if a.pickaxe]
        assert len(have) == 2 and all(a.pickaxe == 30 and "stone and pickaxes" in a.knows and not a.axe for a in have)
        assert {c for a in w.agents.values() for c in a.knows} == set(all_of(w.cfg))  # nothing else got lost


def test_everybody_else_in_the_world_is_as_without_them():
    with_, without = (fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "pickaxe.founders": n})) for n in (0.34, 0.0))
    assert [(a.id, a.x, a.y, a.axe, a.genome) for a in with_.agents.values()] == [(a.id, a.x, a.y, a.axe, a.genome) for a in without.agents.values()]
    assert any("stone and pickaxes" in a.knows for a in without.agents.values())  # then it is dealt like everything else


def test_a_pickaxe_is_made_of_metal_and_wood_and_is_not_an_axe():
    a = being()
    w, e = scene(a)
    assert "you need 1 metal" in do(w, e, a, action="build", what="a pickaxe")
    a.metal = 2
    assert "you need 1 wood" in do(w, e, a, action="build", what="pick axe")
    a.wood = 2
    assert "you make a pickaxe; it is good for breaking stone about 30 times" in do(w, e, a, action="build", what="a new pickaxe")
    assert (a.pickaxe, a.axe, a.metal, a.wood) == (30, 0, 1, 1)
    assert "can't carry another" in do(w, e, a, action="build", what="pickaxe")
    assert "you make an axe" in do(w, e, a, action="build", what="axe") and (a.axe, a.pickaxe) == (25, 30)
    a.pickaxe, a.metal, a.wood, a.knows = 0, 1, 1, []
    w.intents.append(("Ann", {"thought": "", "action": "build", "what": "pickaxe"}))
    e.step()
    assert a.pickaxe and a.knows == ["stone and pickaxes"]


# ---------- stone ----------

def test_rock_is_too_hard_without_a_pickaxe():
    a = being()
    w, e = scene(a, rock=[(20, 16)])
    assert seen(w, a)["r1"] == {"id": "r1", "kind": "bare rock", "dir": "E", "dist": 4}
    assert "too hard for your hands; it takes a pickaxe" in do(w, e, a, action="dig", target="r1")
    assert (a.x, a.stone, int(w.top[16, 20])) == (16, 0, 0)  # and it hasn't gone there for nothing
    b = being(pickaxe=5)
    w, e = scene(b, rock=[(17, 16)])
    assert "hard rock is in the way" in do(w, e, b, action="dig", target="E")  # a ditch still ends there


def test_with_a_pickaxe_one_walks_there_and_breaks_stone_out_layer_by_layer():
    a = being(pickaxe=30)
    w, e = scene(a, rock=[(20, 16)])
    before, high = a.energy, float(w.elev[16, 20])
    assert "you break 2 stone out of the rock with your pickaxe; you carry 2 stone; there is more below" in do(w, e, a, action="dig", target="r1")
    assert (a.stone, a.pickaxe, int(w.top[16, 20])) == (2, 29, 1) and w.elev[16, 20] == high - 1 and a.energy < before - 30
    event = next(ev for ev in e.events if ev["kind"] == "dug")
    assert event["stone"] == 2 and (event["x"], event["y"]) == (20, 16)
    for words in ("the rock", "stone"):  # also by its name, and as something to take
        a.stone = 0
        assert "you break 2 stone" in do(w, e, a, action="take", target=words)
    assert "there is no more in this place" in a.results[-1] and w.top[16, 20] == 3 and "r1" not in seen(w, a)


def test_who_breaks_stone_learns_about_it_and_not_about_ditches():
    a = being(pickaxe=3)
    w, e = scene(a, rock=[(17, 16)])
    _, a.targets = perceive(w, a)
    w.intents.append(("Ann", {"thought": "", "action": "dig", "target": "r1"}))
    e.step()
    assert a.stone == 2 and a.knows == ["stone and pickaxes"]


def test_what_is_too_much_stays_there_and_a_pickaxe_wears_out():
    a, b = being(pickaxe=2, stone=3), being("Bob", 18)
    w, e = scene(a, b, rock=[(17, 16)])
    assert "you break 1 stone" in do(w, e, a, action="dig", target="r1") and "the rest lies there" in a.results[-1] and a.stone == 4
    assert "you can't carry more stone (you have 4)" in do(w, e, a, action="dig", target="r1") and a.pickaxe == 1
    (i, thing), = w.lying.items()
    assert thing["kind"] == "stone" and "you pick up 1 stone" in do(w, e, b, action="take", target=i) and b.stone == 1 and not w.lying
    a.stone = 0
    assert "your pickaxe is worn out and breaks" in do(w, e, a, action="dig", target="r1") and a.pickaxe == 0


def test_below_the_soil_there_is_stone_and_below_the_stone_metal():
    a = being(pickaxe=9)
    w, e = scene(a)
    w.under[0, 16, 17], w.under[1, 16, 17], w.under[2, 16, 17] = Mat.SOIL, Mat.STONE, Mat.ORE
    assert "r1" not in seen(w, a)
    do(w, e, a, action="dig", target="E")
    assert w.top[16, 17] == 1 and "r1" in seen(w, a)
    assert "there is no more in this place" in do(w, e, a, action="dig", target="r1") and "m1" in seen(w, a)
    assert "get 1 metal" in do(w, e, a, action="dig", target="m1")


# ---------- sharing it ----------

def test_stone_and_pickaxes_change_hands():
    a, b = being(axe=3, pickaxe=7, stone=4), being("Bob", 17, wood=2, stone=1)
    w, e = scene(a, b)
    assert "you give 1 pickaxe to Bob" in do(w, e, a, action="give", target="Bob", text="my pickaxe") and (a.axe, a.pickaxe, b.axe, b.pickaxe) == (3, 0, 0, 7)
    assert "you give 1 axe to Bob" in do(w, e, a, action="give", target="Bob", text="the axe") and b.axe == 3
    assert "you give 3 stone to Bob" in do(w, e, a, action="give", target="Bob", text="stone") and (a.stone, b.stone) == (1, 4)
    assert "can't carry more stone" in do(w, e, a, action="give", target="Bob", text="stone")
    a.wood = 2
    assert "you offer Bob 2 wood for 1 pickaxe" in goods.trade(w, e, a, b, "wood", "your pick axe")
    assert "you and Ann trade" in goods.trade(w, e, b, a, "pickaxe", "wood") and a.pickaxe == 7
    assert "you offer Ann 2 stone for 1 pickaxe" in goods.trade(w, e, b, a, "stones", "pickaxe")
    w.cfg["skills"]["steal_chance"], w.cfg["skills"]["steal_bonus"] = 50.0, 0.0
    b.skills["steal"] = 1.0
    for _ in range(60):
        if b.pickaxe:
            break
        goods.steal(w, e, b, a, "the pickaxe")
    assert b.pickaxe == 7 and a.pickaxe == 0


def test_both_can_be_put_down_and_kept_in_a_shelter():
    a = being(pickaxe=7, stone=4)
    w, e = scene(a)
    w.shelter[16, 17] = 1.0
    assert "you put 4 stone into the shelter" in do(w, e, a, action="put", target="s1", text="stone")
    assert "you put 1 pickaxe into the shelter" in do(w, e, a, action="put", target="s1", text="pickaxe") and (a.pickaxe, a.stone) == (0, 0)
    assert stores.room(w, (17, 16), "other") == w.cfg["shelter"]["store_other"] - 5
    do(w, e, a, action="take", target="s1", text="the pickaxe")
    do(w, e, a, action="take", target="s1", text="stone")
    assert (a.pickaxe, a.stone) == (7, 4) and not w.stores
    assert "you put 4 stone on the ground" in do(w, e, a, action="put", text="stones")
    w.tick += 10**6
    e.step()
    assert [t["kind"] for t in w.lying.values()] == ["stone"]  # it stays
    assert "you pick up 4 stone" in do(w, e, a, action="take", target="the stone")


def test_what_the_dead_had_lies_there():
    a, b = being(axe=2, pickaxe=9, stone=3), being("Bob", 20)
    w, e = scene(a, b)
    die(w, e, a, "starved")
    assert sorted(t["kind"] for t in w.lying.values()) == ["axe", "pickaxe", "stone"] and not (a.axe or a.pickaxe or a.stone)
    assert "you pick up 1 pickaxe; it is good for breaking stone about 9 more times" in do(w, e, b, action="take", target="the pickaxe") and (b.pickaxe, b.axe) == (9, 0)
    assert "good for about 2 more trees" in do(w, e, b, action="take", target="the axe") and b.axe == 2


# ---------- viewers, one's own being, saves ----------

def test_viewers_see_both():
    a = being(pickaxe=9, stone=2)
    w, e = scene(a, rock=[(5, 5)])
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert header["agents"][0]["carries"] == {"pickaxe": True, "stone": 2}
    assert (agent_detail(w, "Ann")["pickaxe"], agent_detail(w, "Ann")["stone"]) == (9, 2)
    assert {"title": "Bare rock", "facts": ["Gives 6 stone to whoever has a pickaxe"]} in inspect(w, 5, 5)["things"]


def test_ones_own_being_can_break_stone_if_it_has_a_pickaxe():
    me = being(human=True)
    w, e = scene(me, rock=[(18, 16)])
    entry = lambda: next(o for o in choices.at(w, me, 18, 16)["options"] if o["label"] == "Break out stone")
    assert entry()["why"] == "you need a pickaxe to break stone"
    me.pickaxe = 5
    assert entry()["act"]["action"] == "dig"
    me.stone = 4
    assert entry()["why"] == "you carry 4 stone, as much as you can"


def test_in_an_older_save_some_of_the_grown_get_a_pickaxe(tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    w, e = scene(*[being(n, x) for n, x in (("Ann", 4), ("Bob", 8), ("Cid", 12))])
    now = copy.deepcopy(w.cfg)
    del w.cfg["pickaxe"]
    info, state, arrays = saves.snapshot(e, "old")
    for a in state["world"]["agents"].values():
        del a["v"]["pickaxe"], a["v"]["stone"]
    saves.write(saves.path_for("old"), info, state, arrays)
    beings = saves.read(saves.path_for("old"), now).world.agents.values()
    have = [a for a in beings if a.pickaxe]
    assert len(have) == 1 and have[0].knows == ["stone and pickaxes"] and all(a.stone == 0 for a in beings)
    w.cfg["pickaxe"] = now["pickaxe"]
    saves.write(saves.path_for("new"), *saves.snapshot(e, "new"))
    assert not any(a.pickaxe for a in saves.read(saves.path_for("new"), now).world.agents.values())


# ---------- rock in new worlds ----------

def test_worlds_can_be_given_bare_rock_but_are_left_as_they_are():
    natural = lambda w: int(((w.surface_material() == Mat.STONE) & (w.water <= 0.05)).sum())
    assert natural(fresh_world(load(overrides={"world.width": 48, "world.height": 48, "world.seed": 1, "climate.settle_days": 0.0}))) == 0  # some have none
    for size, seed in ((32, 1), (32, 6), (48, 1), (48, 7), (48, 11)):
        w = fresh_world(load(overrides={"world.width": size, "world.height": size, "world.seed": seed, "climate.settle_days": 0.0, "terrain.rock_outcrops": 2.0}))
        bare = (w.surface_material() == Mat.STONE) & (w.water <= 0.05)
        assert bare.sum() >= 18 and (w.under[:3, bare] == Mat.STONE).mean() > 0.9 and not w.veg[bare].any()


def test_outcrops_change_nothing_else_and_rocky_worlds_get_none():
    make = lambda n, seed: fresh_world(load(overrides={"world.width": 48, "world.height": 48, "world.seed": seed, "climate.settle_days": 0.0, "terrain.rock_outcrops": n}))
    with_, without = make(2.0, 1), make(0, 1)
    other = with_.under[0] == without.under[0]
    assert 0.98 < other.mean() < 1.0 and np.array_equal(with_.elev, without.elev) and np.array_equal(with_.water, without.water)
    assert (with_.veg[other] == without.veg[other]).mean() > 0.97
    assert (with_.under == Mat.ORE).sum() == (without.under == Mat.ORE).sum()  # metal stays
    assert np.array_equal(make(2.0, 5).under, make(0, 5).under)

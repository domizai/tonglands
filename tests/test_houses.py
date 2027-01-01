"""Houses: what they take, where they can stand, what they give, and that every one keeps a way in."""

from collections import deque

import numpy as np
import pytest

from tonglands import saves
from tonglands.agents import avatar, belongings, stores
from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent, felt_temperature
from tonglands.agents.genome import founder
from tonglands.agents.knowledge import all_of, learn_from_deeds, manual
from tonglands.agents.perception import perceive
from tonglands.agents.tiredness import brings, faster
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import decode_frame, encode_frame, inspect
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS, houses
from tonglands.systems import monster as huge
from tonglands.systems.shelters import shelters

HUE = {"fur_hue": 0.6, "fur_light": 0.4}


def being(id="Ann", x=16, y=16, **kw):
    a = Agent(**{"id": id, "x": x, "y": y, "energy": 9000, "wake": False, "knows": ["houses", "shelters"], "born": -6000, "results": deque(maxlen=60), **kw})
    a.genome = {**founder(load(), np.random.default_rng(3)), **HUE}
    return a


def scene(*beings, **over):
    w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "time.start": 12.0, "deer.enabled": False, "wolves.enabled": False, "monster.enabled": False, "weather.lightning_per_day": 0.0, "terrain.metal_veins": 0, **over}))
    w.agents = {a.id: a for a in beings}
    w.water[:] = w.food[:] = w.shelter[:] = w.top[:] = w.rain[:] = w.damp[:] = 0
    w.veg[:], w.under[:], w.elev[:] = Veg.NONE, Mat.SOIL, 30.0
    w.springs[:], w.brim[:] = False, 0
    return w, Engine(w, SYSTEMS)


def do(w, e, a, **decision):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", **decision})
    return a.results[-1]


ALL = {"wood": 6, "clay": 4, "stone": 4}


def put_up(w, x, y, by=None, quality=0.5, **looks):
    """A finished house."""
    houses.begin(w, x, y, by or being())
    w.houses[(x, y)].update(looks)
    houses.lay(w, x, y, houses.needs(w, x, y), quality)
    return w.houses[(x, y)]


def test_a_house_grows_piece_by_piece_whoever_brings_them():
    a, b = being(wood=2, clay=3), being("Bob", 17, stone=4)
    w, e = scene(a, b)
    said = do(w, e, a, action="build", what="house")
    assert "you begin a house with 2 wood and 3 clay; it still takes 4 wood, 1 clay and 4 stone" in said
    assert (a.wood, a.clay) == (0, 0) and w.house[16, 16] == houses.BEGUN and houses.progress(w, 16, 16) == pytest.approx(5 / 14)
    assert any(p["name"] == "my house" for p in a.places)
    s1 = next(s for s in perceive(w, b)[0]["seen"] if s["id"] == "s1")
    assert s1["kind"] == "house being built" and s1["state"] == "it still takes 4 wood, 1 clay and 4 stone"
    assert "you work on the house with 4 stone" in do(w, e, b, action="build", what="house", target="s1")
    assert any("Bob works on your house" in r for r in a.results)
    a.wood, a.clay = 8, 2
    assert "with 4 wood and 1 clay; it is finished" in do(w, e, a, action="build", what="house")
    assert (a.wood, a.clay) == (4, 1) and w.house[16, 16] == houses.FINISHED and w.shelter[16, 16] == 1 and w.makers[(16, 16)] == ["Ann", "Bob"]
    assert "is in good order and needs nothing" in do(w, e, a, action="build", what="house", target="s1")
    assert "you are in a house: solid" in perceive(w, a)[0]["self"]["situation"]


def test_without_any_of_it_one_is_told_what_it_takes():
    a = being()
    w, e = scene(a)
    assert "it takes 6 wood, 4 clay and 4 stone; you have none of that" in do(w, e, a, action="build", what="house") and not w.houses
    belongings.put(w, "stone", 9, 17, 16)  # what lies there counts too
    assert "with 4 stone" in do(w, e, a, action="build", what="a house") and next(iter(w.lying.values()))["amount"] == 5


def test_whoever_never_heard_of_houses_and_has_only_wood_builds_a_shelter():
    a = being(knows=["shelters"], wood=8)
    w, e = scene(a)
    assert "you start a shelter" in do(w, e, a, action="build", what="house") and not w.houses
    b = being(knows=[], wood=1, stone=1)
    w, e = scene(b)
    assert "you begin a house" in do(w, e, b, action="build", what="house")  # it can be found out
    learn_from_deeds(w, e, 0)
    assert "houses" in b.knows


def test_on_a_shelter_it_takes_less_wood_and_protects_until_it_is_finished():
    a = being(wood=8)
    w, e = scene(a)
    do(w, e, a, action="build", what="shelter")
    assert w.shelter[16, 16] == 1
    a.clay = 1
    said = do(w, e, a, action="build", what="house", target="s1")
    assert "you begin a house on the shelter, whose wood goes into it, with 1 clay; it still takes 2 wood, 3 clay and 4 stone" in said
    assert w.shelter[16, 16] == pytest.approx(1, abs=1e-3) and houses.roofs(w, 16, 16)[1] == 0  # still what it was
    assert [p["name"] for p in a.places] == ["my house"]
    assert "the shelter" not in do(w, e, a, action="build", what="shelter", target="s1")  # it is a house now
    w.shelter[20, 20] = 0.5
    assert houses.needs(w, 20, 20)["wood"] == 4


def test_a_house_gives_more_than_a_shelter_and_the_more_the_better_it_is_built():
    a = being()
    w, _ = scene(a)
    a.tired, w.temperature[:] = 40, 0.0
    cold = felt_temperature(w, a)
    w.shelter[16, 16] = 1
    warm, rest, gives = felt_temperature(w, a) - cold, faster(w, a), brings(w, a)
    w.shelter[16, 16] = 0
    found = []
    for quality in (0.0, 0.5, 1.0):
        houses.gone(w, 16, 16)
        w.shelter[16, 16] = 0
        put_up(w, 16, 16, quality=quality)
        found.append((felt_temperature(w, a) - cold, faster(w, a), brings(w, a)))
    assert warm == pytest.approx(15) and [round(f[0]) for f in found] == [16, 20, 24]
    assert found[1][1] == pytest.approx(7 / 4) and rest == pytest.approx(7 / 5)
    hours = lambda f: 7 / f[1]
    day = w.cfg["time"]["day_ticks"]
    assert [round(f[2] * day / 24 * hours(f)) for f in found] == [160, 200, 240] and gives < found[0][2]


def test_it_lasts_longer_and_is_repaired_with_anything_it_is_made_of():
    a = being(clay=4)
    w, e = scene(a)
    put_up(w, 16, 16, quality=0.0)
    w.shelter[24, 24] = 1
    for _ in range(200):
        e.step()
    assert 1 - w.shelter[24, 24] == pytest.approx(3 * (1 - w.shelter[16, 16]), rel=0.02)
    w.shelter[16, 16] = 0.5
    said = do(w, e, a, action="build", what="house")
    assert "you repair the house with 4 clay" in said and w.shelter[16, 16] > 0.75
    w.shelter[16, 16] = 0.02
    e.step()
    assert not w.houses and not w.house.any()  # nothing is left


def test_it_holds_more_food_than_a_shelter_and_that_keeps_longer():
    a = being()
    w, e = scene(a)
    w.shelter[20, 20] = 1
    put_up(w, 16, 16)
    house, shelter = (16, 16), (20, 20)
    assert (stores.room(w, house, "food"), stores.room(w, shelter, "food")) == (24, 12)
    assert stores.room(w, house, "wood") == stores.room(w, shelter, "wood") == 16
    assert (stores.keeps(w, house), stores.keeps(w, shelter)) == (pytest.approx(3), pytest.approx(2))
    for site in (house, shelter):
        w.stores[site] = [{"kind": "berries", "amount": 10.0, "by": ["Ann"]}]
    w.temperature[:] = 15.0
    for _ in range(300):
        stores.spoil(w, 10)
    left = [10 - w.stores[s][0]["amount"] if s in w.stores else 10 for s in (house, shelter)]
    assert 0 < left[0] < left[1]
    # Until it is finished, it holds what a shelter holds.
    houses.begin(w, 24, 24, a)
    houses.lay(w, 24, 24, {"clay": 2}, 0.0)
    assert stores.room(w, (24, 24), "food") == 12
    facts = next(t for t in inspect(w, 16, 16)["things"] if t["title"] == "House")
    assert any("room for 24 food" in f for f in facts["facts"]) and any(b["name"] == "Food in it" for b in facts["bars"])


def test_a_wildfire_destroys_a_shelter_but_only_damages_a_house():
    w, e = scene()
    w.shelter[8, 8] = 1
    put_up(w, 24, 24, quality=0.0)
    w.heat[:] = 0
    lost = lambda: (1 - w.shelter[8, 8], 1 - w.shelter[24, 24])
    for t in range(500):  # as long as a forest burns
        w.heat[8, 8] = w.heat[24, 24] = 1.0
        shelters(w, e)
        if t == 40:
            assert lost()[0] == pytest.approx(0.82, abs=0.02) and lost()[1] == pytest.approx(0.066, abs=0.01)
    assert w.shelter[8, 8] == 0 and 0.1 < w.shelter[24, 24] < 0.3 and (24, 24) in w.houses
    a = being(x=24, y=24, wood=6)  # it can be repaired
    w.agents["Ann"] = a
    assert "you repair the house with 6 wood" in do(w, e, a, action="build", what="house")


# ---------- side by side ----------

def test_every_house_keeps_a_way_in():
    w, e = scene()
    for x, y in ((16, 16), (15, 16), (17, 16)):
        assert houses.no_way_in(w, x, y) is None
        put_up(w, x, y)
    assert houses.no_way_in(w, 16, 15) is None  # the middle one has two neighbours: a third is fine
    put_up(w, 16, 15)
    assert "last free side of the house beside it" in houses.no_way_in(w, 16, 17)
    assert houses.no_way_in(w, 15, 17) is None and houses.no_way_in(w, 17, 17) is None  # across the corner doesn't count
    a = being(x=16, y=17, wood=6, clay=4, stone=4)
    w.agents["Ann"] = a
    w.structure[18, 15:18] = 1  # nowhere else to go
    w.structure[17, 15] = w.structure[17, 17] = 1
    assert "it would close the last free side" in do(w, e, a, action="build", what="house") and (16, 17) not in w.houses
    w, _ = scene()
    for x, y in ((16, 15), (16, 17), (15, 16), (17, 16)):
        put_up(w, x, y)
    assert "on all four sides" in houses.no_way_in(w, 16, 16)
    w.shelter[16, 16] = 1  # nor on a shelter there
    a = being(clay=4)
    w.agents["Ann"] = a
    assert "on all four sides" in do(w, Engine(w, SYSTEMS), a, action="build", what="house", target="s1") and (16, 16) not in w.houses


def test_no_arrangement_ever_closes_a_house_however_many_are_built():
    w, _ = scene()
    dice = __import__("random").Random(4)
    cells = [(x, y) for x in range(8, 16) for y in range(8, 16)]
    dice.shuffle(cells)
    for c in cells:
        if houses.no_way_in(w, *c) is None:
            put_up(w, *c)
    assert len(w.houses) > 30 and all(len(houses.beside(w, *c)) < 4 for c in w.houses)
    assert all(houses.no_way_in(w, *c) for c in cells if c not in w.houses)


def test_a_new_house_is_covered_like_its_neighbours_and_has_walls_of_its_own():
    w, _ = scene()
    looks = []
    for i in range(12):
        w.tick = i
        looks.append(put_up(w, 4 + i, 16))
    assert len({h["roof"] for h in looks}) == 1 and len({h["walls"] for h in looks}) == 2 and len({h["form"] for h in looks}) == 2
    painted = [h["paint"] for h in looks if h["walls"] == "clay"]
    assert all(h["paint"] is None for h in looks if h["walls"] == "stone") and [0.6, 0.4] in painted
    apart = set()
    for i in range(8):
        apart.add(put_up(w, 2 + 3 * i, 24)["roof"])
    assert len(apart) > 1  # on their own, chance decides


def test_between_two_groups_it_goes_with_the_larger_one():
    w, _ = scene()
    for x, roof in ((10, "straw"), (11, "straw"), (13, "stone")):
        put_up(w, x, 16)
        w.houses[(x, 16)]["roof"] = roof
    assert put_up(w, 12, 16)["roof"] == "straw"
    houses.gone(w, 11, 16)
    assert w.houses[(12, 16)]["roof"] == "straw"  # and stays so


# ---------- what else happens to it ----------

def test_the_monster_damages_a_house_and_breaks_it_the_second_time():
    a = being(x=20)
    w, e = scene(a, **{"monster.enabled": True})
    put_up(w, 16, 16)
    w.stores[(16, 16)] = [{"kind": "wood", "amount": 3, "by": ["Ann"]}]
    m = huge.Monster(1, 16, 16, "north", w.tick)
    huge._tread(w, e, m)
    assert w.shelter[16, 16] == pytest.approx(0.4) and w.houses and w.stores
    huge._tread(w, e, m)
    assert not w.houses and not w.stores and any(t["kind"] == "wood" for t in w.lying.values())


def test_saves_keep_houses_and_worlds_from_before_get_the_knowledge(tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    a, b = being(wood=2), being("Bob", 20, knows=["fire"])
    w, e = scene(a, b)
    do(w, e, a, action="build", what="house")
    put_up(w, 20, 20)
    saves.write(saves.path_for("houses"), *saves.snapshot(e, "houses"))
    again = saves.read(saves.path_for("houses"), load()).world
    assert again.houses == w.houses and (again.house == w.house).all() and again.agents["Bob"].knows == ["fire"]
    # From before there were houses.
    a.knows, b.knows = ["shelters"], ["fire"]
    w.houses, w.house[:], w.shelter[:] = {}, 0, 0
    info, state, arrays = saves.snapshot(e, "old")
    for key in ("house", "houses"):
        state["world"].pop(key)
    state["world"]["cfg"].pop("house")
    saves.write(saves.path_for("old"), info, state, arrays)
    old = saves.read(saves.path_for("old"), load()).world
    assert old.houses == {} and not old.house.any() and old.agents["Ann"].knows == ["shelters", "houses"] and old.agents["Bob"].knows == ["fire"]


def test_the_page_is_told_what_each_house_looks_like():
    w, e = scene(being())
    put_up(w, 16, 16, walls="clay", paint=[0.6, 0.4], roof="straw", form="round")
    houses.begin(w, 20, 20, being())
    houses.lay(w, 20, 20, {"wood": 6, "clay": 1}, 0.0)
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert header["shelters"] == []
    whole, begun = header["houses"]
    assert whole == [16, 16, 1.0, "round", "clay", "straw", [0.6, 0.4]] and begun[:3] == [20, 20, 0.47]
    w.shelter[16, 16] = 0.2
    assert decode_frame(encode_frame(e, {"layers": []}))[0]["houses"][0][2] == pytest.approx(0.73)
    facts = {t["title"]: t["facts"] for t in inspect(w, 16, 16)["things"]}
    assert "Well built" in facts["House"] and any("still takes 3 clay and 4 stone" in f for f in next(t for t in inspect(w, 20, 20)["things"])["facts"])


def test_what_one_knows_of_houses_comes_from_the_settings():
    cfg = load()
    assert "houses" in all_of(cfg)
    text = manual(cfg, ["houses"])
    assert "A house takes 6 wood, 4 clay and 4 stone" in text and "it takes 4 wood less" in text and "needs a side without a house" in text
    cfg["house"].update(wood=9, stone=2)
    assert "9 wood, 4 clay and 2 stone" in manual(cfg, ["houses"])


def test_the_menu_offers_houses_and_says_why_not():
    w, e = scene()
    assert avatar.enter(w, e, "Robin", 16, 16) is None
    me = w.agents["Robin"]
    me.wood = me.metal = me.clay = me.stone = me.axe = me.pickaxe = 0
    at = lambda x, y: {o["label"]: o for o in avatar.options(w, {"x": x, "y": y})["options"]}
    assert at(18, 16)["Build a house here"]["why"] == "it takes 6 wood, 4 clay and 4 stone; you have none of that, in your hands or close by"
    me.clay = 2
    here = at(me.x + 1, me.y)["Build a house here"]
    assert here["act"]["what"] == "house"
    assert avatar.command(w, e, {"do": "act", **here["act"]}) is None
    for _ in range(12):
        me.acted = -1
        e.step()
    site = next(iter(w.houses))
    assert avatar.options(w, {"x": site[0], "y": site[1], "id": "Robin"})["title"] == "Robin"
    me.x, me.y = site[0] + 1, site[1]
    menu = at(*site)
    assert "it takes 6 wood, 2 clay and 4 stone" in menu["Build on it"]["why"] and "Sleep here" in menu
    w.shelter[20, 20] = 1
    me.stone = 1
    assert "act" in at(20, 20)["Make a house of it"]
    for x, y in ((20, 21), (20, 19), (19, 20), (21, 20)):
        put_up(w, x, y)
    assert "on all four sides" in at(20, 20)["Make a house of it"]["why"]
    w.shelter[20, 19] = 0.5
    assert "act" in at(19, 20)["Repair it"] and "Repair it" not in at(21, 20)

"""Bows: made of wood with their first arrows, shot from further away than a spear is thrown; arrows are lost."""

import json

import pytest
from test_deer import being, do, run, scene
from test_monster import meadow

from tonglands import saves
from tonglands.agents import avatar, bows, goods
from tonglands.agents.actions import apply_decision
from tonglands.agents.chronicle import Chronicler
from tonglands.agents.knowledge import all_of, learn_from_deeds, manual
from tonglands.agents.perception import perceive
from tonglands.agents.sight import sees
from tonglands.config import load
from tonglands.protocol import agent_detail, decode_frame, encode_frame
from tonglands.server import fresh_world

SURE = {"skills.hunt_chance": 1.0, "agents.attack_chance": 1.0, "bow.falloff": 0.0, "spear.falloff": 0.0}
MISS = {"skills.hunt_chance": 0.0, "skills.hunt_bonus": 0.0, "agents.attack_chance": 0.0, "skills.attack_bonus": 0.0}
last = lambda a: a.results[-1].split(": ", 1)[1]


def archer(id="A", x=50, arrows=6, **kw):
    return being(id, x, bow=1, arrows=arrows, **kw)


def test_a_bow_comes_with_its_first_arrows_if_there_is_wood_for_them():
    a = being(wood=1, knows=[])
    w, e = scene(a)
    do(w, e, a, "build", what="a bow")
    assert last(a).startswith("build bow: you need 2 wood") and not a.bow
    a.wood = 2
    do(w, e, a, "build", what="a bow")
    assert (a.bow, a.arrows, a.wood) == (1, 0, 0) and "It takes arrows; 1 wood makes 3" in last(a)
    learn_from_deeds(w, e, 0)
    assert "bows" in a.knows
    a.wood = 8
    do(w, e, a, "build", what="bow and arrows")  # it has a bow: it means arrows
    assert (a.arrows, a.wood) == (3, 7) and last(a).startswith("you make 3 arrows; you carry 3")
    for _ in range(4):
        do(w, e, a, "build", what="arrows")
    assert (a.arrows, a.wood) == (9, 5) and "can't carry more" in last(a)
    do(w, e, a, "build", what="a bow")
    assert "you have one, and can't carry another" in last(a)
    b = being(wood=3)
    w, e = scene(b)
    do(w, e, b, "build", what="bow")
    assert (b.bow, b.arrows, b.wood) == (1, 3, 0) and last(b) == "you make a bow and 3 arrows. With it you can attack from 10 steps away"
    assert {"kind": "bow", "amount": 1} in (has := perceive(w, b)[0]["self"]["carrying"]) and {"kind": "arrows", "amount": 3} in has


def test_an_arrow_hits_from_afar_and_is_gone():
    a = archer(x=60)
    w, e = scene(a, deer=[(50, 50)], **SURE)
    do(w, e, a, "attack", "mellow1")
    assert last(a) == "you shoot an arrow at mellow1 from 10 steps and hit; it is wounded; you have 5 arrows left"
    assert a.x == 60 and w.deer["mellow1"].health == pytest.approx(0.4) and not w.spears and not w.lying
    assert e.events[-1]["shot"] == 10 and "thrown" not in e.events[-1]
    w.deer["mellow1"].x, a.arrows = 50, 1
    do(w, e, a, "attack", "mellow1")
    assert "you kill mellow1 with an arrow from 10 steps; there is 8.0 meat on it; that was your last arrow" in last(a)


def test_a_miss_startles_and_without_arrows_one_has_to_go_close():
    a = archer(x=60, arrows=1)
    w, e = scene(a, deer=[(50, 50)], **MISS)
    do(w, e, a, "attack", "mellow1")
    assert "miss; that was your last arrow" in last(a) and w.deer["mellow1"].running_until > w.tick
    do(w, e, a, "attack", "mellow1")
    assert a.plan["near"] == 1


def test_it_uses_what_suits_the_distance():
    a = archer(spears=1)
    w, _ = scene(a)
    assert [bows.weapon(w, a, d, being=False) for d in (1, 2, 5, 6, 10, 11)] == ["spear", "spear", "spear", "bow", "bow", ""]
    assert bows.weapon(w, a, 3, being=False, keeps_spear=True) == "bow"  # a Snarl that comes is met with the spear in hand
    a.spears = 0
    assert [bows.weapon(w, a, d, being=False) for d in (1, 2)] == ["", "bow"] and bows.reach(w, a, being=False) == 10
    a.arrows = 0
    assert bows.reach(w, a, being=False) == 1
    w.cfg["bow"]["on_beings"], a.arrows = False, 3
    assert (bows.reach(w, a, being=True), bows.reach(w, a, being=False)) == (1, 10)
    assert bows.aim(w, "bow", 10) == pytest.approx(0.82)


def test_whoever_is_hit_knows_who_it_was_only_if_it_sees_the_archer():
    a, v, c = archer(), being("V", 58), being("C", 59)
    w, e = scene(a, v, c, **SURE)
    do(w, e, a, "attack", "V")
    assert v.energy == 3800 and "A shoots an arrow at you: you lose 1200 energy" in v.results[-1] and v.bonds["A"]["attacked"] == 1
    assert "you see A shoot an arrow at V" in c.results[-1]
    assert "1 of them with an arrow" in Chronicler(e).material(w)[0]
    a, v, c = archer(), being("V", 58), being("C", 59)
    w, e = scene(a, v, c, **SURE)
    a.targets = {"V": ("agent", "V")}
    w.time_of_day, w.cfg["agents"]["night_sight"] = 0.0, 0.1  # two steps far
    assert not sees(w, v, a.x, a.y)
    apply_decision(w, e, a, {"thought": "", "action": "attack", "target": "V"})
    assert "somebody you can't see shoots an arrow at you" in v.results[-1] and "attacked" not in v.bonds.get("A", {})
    assert "you can't see who shot it" in c.results[-1] and "saw_attack" not in c.bonds.get("A", {})


def test_arrows_only_scratch_the_monster():
    a = archer(x=16, y=20, arrows=9)
    w, e = meadow(a, at=(8, 20), **{"skills.hunt_chance": 1.0, "bow.falloff": 0.0, "monster.enabled": True})
    m = w.monsters["huge1"]
    before = m.health
    do(w, e, a, "attack", "huge1")
    lost = (before - m.health) * w.cfg["monster"]["health"]
    assert lost == pytest.approx(0.2 * w.cfg["agents"]["attack_damage"], rel=0.05)
    assert "you shoot an arrow at huge1 from 8 steps and hit; it is only scratched and turns on you; you have 8 arrows left" in a.results[-1] and m.after == "A"
    a.spears = 1  # then it would rather go close enough to throw that
    do(w, e, a, "attack", "huge1")
    assert a.plan["near"] == 5 and a.arrows == 8


def test_bows_and_arrows_change_hands_and_are_left_behind():
    a, b = archer(arrows=7), being("B", 51)
    w, e = scene(a, b)
    do(w, e, a, "give", "B", text="arrows")
    assert (a.arrows, b.arrows) == (0, 7) and "7 arrows" in a.results[-1]
    do(w, e, a, "give", "B", text="the bow")
    assert (a.bow, b.bow) == (0, 1)
    assert [goods.kind_named(x) for x in ("a bow and arrows", "some arrows", "a bowl", "rainbow")] == ["bow", "arrows", None, None]
    do(w, e, b, "put", text="arrows")
    lies = next(t for t in w.lying.values() if t["kind"] == "arrows")
    assert lies["id"].startswith("arrows") and lies["amount"] == 7 and not b.arrows
    do(w, e, a, "take", lies["id"])
    run(w, e, a)
    assert a.arrows == 7
    b.energy = -1
    e.step()
    assert any(t["kind"] == "bow" and t["of"] == "B" for t in w.lying.values()) and not b.bow


def test_one_or_two_founders_know_about_bows_and_older_worlds_learn_of_them(tmp_path, monkeypatch):
    for seed in range(1, 5):
        w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "world.seed": seed, "climate.settle_days": 0.0}))
        assert 1 <= sum("bows" in a.knows for a in w.agents.values()) <= 2
        assert all((a.bow, a.arrows) == ((1, 6) if "bows" in a.knows else (0, 0)) for a in w.agents.values())
        assert {c for a in w.agents.values() for c in a.knows} == set(all_of(w.cfg))
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    a, b = being(knows=["spears"]), being("B", 52, knows=["fire"])
    w, e = scene(a, b)
    a.born = b.born = w.tick - 6000
    info, state, arrays = saves.snapshot(e, "old")
    state["world"]["cfg"].pop("bow")
    saves.write(saves.path_for("old"), info, state, arrays)
    again = saves.read(saves.path_for("old"), load()).world
    assert (again.agents["A"].knows, again.agents["B"].knows) == (["spears", "bows"], ["fire"])


def test_without_arrows_to_begin_with_nobody_has_a_bow_and_nobody_gets_more_than_it_can_carry():
    small = {"world.width": 32, "world.height": 32, "world.seed": 1, "climate.settle_days": 0.0}
    assert not any(a.bow or a.arrows for a in fresh_world(load(overrides={**small, "bow.start_arrows": 0})).agents.values())
    assert max(a.arrows for a in fresh_world(load(overrides={**small, "bow.start_arrows": 50})).agents.values()) == 9


@pytest.mark.parametrize("own, has", [({"knows": ["bows"]}, (1, 6)), ({"knows": []}, (0, 0)), ({"knows": [], "bow": True}, (1, 6)), ({"knows": ["bows"], "bow": False}, (0, 0))])
def test_the_avatar_begins_with_a_bow_if_it_knows_about_them_or_as_it_is_set(own, has):
    w, _ = scene(being())
    w.cfg["avatar"] = own
    me = being("Me", 60)
    avatar.give_body(w, me)
    assert (me.bow, me.arrows) == has


def test_the_page_the_menu_and_the_rules_know_of_them():
    a = archer()
    w, e = scene(a)
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert "bows" not in header
    detail = agent_detail(w, "A")
    assert (detail["bow"], detail["arrows"]) == (1, 6)
    assert "A bow takes 2 wood, and 1 wood makes 3 arrows" in manual(w.cfg, ["bows"])
    assert avatar.enter(w, e, "Robin", 54, 50) is None
    me = w.agents["Robin"]
    me.wood, me.bow, me.arrows = 1, 1, 0
    menu = json.dumps(avatar.options(w, {"x": me.x, "y": me.y, "id": "Robin"})["options"])
    assert "A bow" in menu and "you have a bow already" in menu and "3 arrows" in menu

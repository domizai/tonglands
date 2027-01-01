"""Spears: made of wood, thrown with attack at Mellows and beings, lying where they fall, changing hands."""

import pytest
from test_deer import being, do, run, scene

from tonglands.agents import spears
from tonglands.agents.chronicle import Chronicler
from tonglands.agents.goods import kind_named
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.protocol import agent_detail, decode_frame, encode_frame, inspect

HIT = {"skills.hunt_chance": 1.0, "agents.attack_chance": 1.0, "spear.falloff": 0.0, "spear.damage": 1.0}
MISS = {"skills.hunt_chance": 0.0, "skills.hunt_bonus": 0.0, "agents.attack_chance": 0.0, "skills.attack_bonus": 0.0}


def seen(w, a, sid="spear1"):
    return next((s for s in perceive(w, a)[0]["seen"] if s["id"] == sid), None)


def test_a_spear_is_made_of_wood():
    a = being()
    w, e = scene(a)
    do(w, e, a, "build", what="a spear")
    assert "you need 1 wood" in a.results[-1] and not a.spears
    a.wood = 4
    for _ in range(3):
        do(w, e, a, "build", what="wooden spear")
    assert (a.spears, a.wood) == (2, 2) and "can't carry more" in a.results[-1] and a.skills["build"] > 0
    assert {"kind": "spear", "amount": 2} in perceive(w, a)[0]["self"]["carrying"]
    assert "A made a spear" in Chronicler(e).material(w)[0]


def test_a_thrown_spear_hits_a_deer_and_has_to_be_fetched():
    a = being(x=55, spears=1)
    w, e = scene(a, deer=[(50, 50)], **HIT)
    do(w, e, a, "attack", "mellow1")
    d = w.deer["mellow1"]
    assert d.health == pytest.approx(0.4) and a.spears == 0 and a.x == 55
    assert "you throw your spear at mellow1 from 5 steps and hit; it is wounded; spear1 lies 5 steps to the W" in a.results[-1]
    assert seen(w, a) == {"id": "spear1", "kind": "spear on the ground", "dir": "W", "dist": 5}
    e.step()
    assert d.doing == "running"
    do(w, e, a, "take", "my spear")
    run(w, e, a)
    assert a.spears == 1 and not w.spears and "you pick up spear1; you carry 1 spear" in a.results[-1]
    do(w, e, a, "take", "spear1")
    assert "not there any more" in a.results[-1]


def test_whoever_passes_the_spear_it_has_thrown_picks_it_up():
    a, b = being(x=55, spears=1), being("B", 60)
    w, e = scene(a, b, deer=[(50, 50)], **MISS)
    do(w, e, a, "attack", "mellow1")
    s = w.spears["spear1"]
    s["x"], s["y"] = 55, 53
    e.step()
    assert not a.spears  # three steps away
    s["x"], s["y"] = 58, 50
    for i in range(12):
        b.x = 59 if i % 2 else 57
        e.step()
    assert "spear1" in w.spears and not b.spears  # somebody else's
    do(w, e, a, "move_to", "E")
    run(w, e, a)
    assert a.spears == 1 and not w.spears and any("in passing, you pick up spear1; you carry 1 spear" in r for r in a.results)


def test_it_leaves_what_it_has_put_down_or_cannot_carry_and_sleeps_on():
    a = being(x=55, spears=1)
    w, e = scene(a, **MISS)
    do(w, e, a, "put", text="spear")
    e.step()
    assert not a.spears and len(w.spears) == 1
    s = next(iter(w.spears.values()))
    s["thrown"], a.spears = True, w.cfg["spear"]["max"]
    e.step()
    assert len(w.spears) == 1
    a.spears, a.sleeping_until = 0, w.tick + 50
    e.step()
    assert not a.spears
    a.sleeping_until = 0
    e.step()
    assert a.spears == 1 and not w.spears


def test_a_spear_hits_harder_than_a_bare_hand():
    a, v = being(x=51, spears=1), being("V", 52)
    w, e = scene(a, v, deer=[(50, 50)], **{**HIT, "spear.damage": 1.7})
    do(w, e, a, "attack", "V")
    assert v.energy == 5000 - 2040 and a.spears == 1
    do(w, e, a, "attack", "mellow1")
    assert not w.deer["mellow1"].alive
    w.cfg["spear"]["on_beings"] = False
    do(w, e, a, "attack", "V")
    assert v.energy == 5000 - 2040 - 1200


def test_a_hunter_with_a_spear_only_goes_as_close_as_needed():
    a = being(x=60, spears=1)
    w, e = scene(a, deer=[(50, 50)], **HIT)
    w.deer["mellow1"].health = 0.1
    w.cfg["deer"]["notice"] = w.cfg["deer"]["notice_hunter"] = 0.0
    w.cfg["deer"]["walk"] = 0.0
    do(w, e, a, "attack", "mellow1")
    run(w, e, a)
    assert a.x == 55 and "you kill mellow1 with your spear from 5 steps; there is 8.0 meat on it; spear1 lies" in a.results[-1]
    assert "you get within 5 steps of mellow1" in a.results[-2]


def test_close_by_the_spear_stays_in_the_hand_and_far_throws_miss_more():
    a = being(x=51, spears=1)
    w, e = scene(a, deer=[(50, 50)], **HIT)
    do(w, e, a, "attack", "mellow1")
    assert a.spears == 1 and "you hit mellow1" in a.results[-1]
    w.cfg["spear"]["falloff"] = 0.1
    assert [round(spears.aim(w, d), 1) for d in (1, 2, 5, 20)] == [1.0, 0.9, 0.6, 0.0]


def test_a_miss_scares_the_deer_and_lands_on_dry_ground():
    a = being(x=54, spears=1)
    w, e = scene(a, deer=[(50, 50)], **MISS)
    w.water[48:53, 48:53] = 1.0
    w.water[50, 52] = w.water[50, 50] = 0.0
    w.time_of_day = 0.0
    do(w, e, a, "attack", "mellow1")
    s = w.spears["spear1"]
    assert (s["x"], s["y"]) == (52, 50) and "miss" in a.results[-1] and w.deer["mellow1"].health == 1.0
    assert w.deer["mellow1"].running_until > w.tick


def test_beings_can_be_hit_from_a_distance_unless_switched_off():
    a, v, c = being("A", 50, spears=1), being("V", 54), being("C", 60)
    w, e = scene(a, v, c, **HIT)
    do(w, e, a, "attack", "V")
    assert v.energy == 3800 and "A throws a spear at you: you lose 1200 energy" in v.results[-1] and v.wake
    assert "you see A throw a spear at V" in c.results[-1] and v.bonds["A"]["attacked"] == 1
    assert "landed 1 times, missed 0 times, 1 of them with a thrown spear" in Chronicler(e).material(w)[0]
    b = being("B", 50, spears=1)
    w, e = scene(b, being("V", 54), **{**HIT, "spear.on_beings": False})
    do(w, e, b, "attack", "V")
    assert b.plan["near"] == 1 and b.spears == 1 and "you attack animals from up to" in system_prompt(w.cfg)


def test_who_could_make_a_spear_learns_what_it_would_change():
    a = being(wood=3)
    w, _ = scene(a, deer=[(60, 50)])
    fact = "you have no spear: a Mellow takes 2 hits with bare hands, 1 hit with a spear, from up to 5 steps away; your 3 wood is enough to build one"
    says = lambda: fact in perceive(w, a)[0]["self"]["situation"]
    assert says()
    for change in ({"wood": 0}, {"spears": 1}, {"energy": 100}):
        before = {k: getattr(a, k) for k in change}
        vars(a).update(change)
        assert not any("no spear" in s for s in perceive(w, a)[0]["self"]["situation"])
        vars(a).update(before)
    w.deer.clear()
    assert not says()


def test_without_anyone_to_attack_nobody_hears_of_spears():
    off = {"agents.attack": False}
    assert "you attack animals from" in system_prompt(load(overrides=off)) and "you attack from" in system_prompt(load())
    assert "spear takes" not in system_prompt(load(overrides={**off, "deer.enabled": False}))


def test_whoever_finds_a_spear_can_take_it_and_its_owner_sees_that():
    a, b = being("A", 55, spears=1), being("B", 51)
    w, e = scene(a, b, deer=[(50, 50)], **HIT)
    do(w, e, a, "attack", "mellow1")
    do(w, e, b, "take", "spear1")
    assert b.spears == 1 and "B picks up the spear you threw" in a.results[-1]


def test_spears_change_hands():
    a, b = being("A", 50, spears=1, wood=2), being("B", 51)
    w, e = scene(a, b)
    assert next(s for s in perceive(w, b)[0]["seen"] if s["id"] == "A")["carries"] == ["wood", "spear"]
    do(w, e, a, "give", "B", text="my spear")
    assert (a.spears, a.wood, b.spears) == (0, 2, 1) and "A gives you 1 spear" in b.results[-1]
    do(w, e, a, "trade", "B", give="wood", want="spear")
    do(w, e, b, "trade", "A", give="spear", want="wood")
    assert (a.spears, a.wood, b.spears, b.wood) == (1, 0, 0, 2) and kind_named("wooden spear") == "spear"
    w.cfg["agents"]["steal_chance"] = 1.0
    do(w, e, b, "steal", "A", text="spear")
    assert b.spears == 1 and "1 spear you carried is gone" in a.results[-1]
    b.alive, b.died, b.cause, b.wood = False, w.tick, "starved", 0
    do(w, e, a, "take", "B")
    assert a.spears == 1 and "you take a spear from B, who is dead" in a.results[-1]


def test_a_spear_left_lying_stays_or_rots_if_one_wants_it():
    a = being(spears=1)
    w, e = scene(a)
    spears.throw(w, a, 53, 50, True)
    w.tick += 4801
    e.step()
    assert w.spears
    w.cfg["spear"]["lasts"] = 4800
    e.step()
    assert not w.spears


def test_the_viewer_gets_spears():
    a = being(spears=2)
    w, e = scene(a)
    spears.throw(w, a, 53, 50, True)
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert header["spears"] == [[53, 50]] and header["agents"][0]["spear"] and agent_detail(w, "A")["spears"] == 1
    assert inspect(w, 53, 50)["things"][0] == {"title": "Spear", "facts": ["Thrown by A", "Stays until somebody takes it"]}

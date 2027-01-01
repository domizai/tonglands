"""Clay beside water, pots from the fire, and food that goes bad, slower in a pot and in the cold."""

import numpy as np
import pytest

from tonglands import saves
from tonglands.agents import pots, relations
from tonglands.agents.actions import apply_decision, schema, step_plan
from tonglands.agents.body import Agent
from tonglands.agents.character import TRAITS, anger_at
from tonglands.agents.knowledge import known
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.agents.system import die
from tonglands.agents import choices
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agent_detail, agents_summary
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate
from tonglands.things import describe as things_at


def scene(*beings, **over):
    """Flat grass, 18 degrees, no weather."""
    w = generate(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "weather.lightning_per_day": 0.0, "deer.enabled": False, "wolves.enabled": False, "time.start": 12.0, "terrain.clay_patches": 0, "tiredness.enabled": False, **over}))
    w.water[:], w.food[:], w.top[:], w.structure[:], w.rain[:], w.cloud[:] = 0, 0, 0, 0, 0, 0
    w.under[:], w.veg[:], w.temperature[:] = Mat.SOIL, Veg.GRASS, 18.0
    w.springs[:], w.damp[:], w.moisture[:] = False, 0, 0.2
    w.agents = {a.id: a for a in beings}
    return w, Engine(w, SYSTEMS)


def being(id="Ann", x=20, y=20, **kw):
    return Agent(**{"id": id, "x": x, "y": y, "energy": 6000, "wake": False, "traits": dict.fromkeys(TRAITS, 0.5), **kw})


def do(w, e, a, action, target="", ticks=0, **kw):
    a.targets = {**a.targets, **perceive(w, a)[1]}
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})
    for _ in range(ticks):
        if a.plan is None:
            break
        step_plan(w, e, a)
        w.tick += 1
    return a.results[-1] if a.results else ""


def pot(id="pot9", **food):
    return {"id": id, "holds": [{"kind": k, "food": v} for k, v in food.items()], "quality": 0.0, "by": "Ann"}


# ---------- clay ----------

def test_every_world_has_clay_and_mostly_beside_water():
    for seed in range(1, 13):
        w = generate(load(overrides={"world.width": 32, "world.height": 32, "world.seed": seed}))
        clay, wet = w.surface_material() == Mat.CLAY, w.water > w.cfg["water"]["wet_depth"]
        shown = clay & ~wet & (w.veg == Veg.NONE)
        assert shown.sum() >= 5, seed
        if wet.mean() > 0.05:
            beside = np.any([np.roll(wet, (y, x), (0, 1)) for y in range(-2, 3) for x in range(-2, 3)], axis=0)
            assert beside[shown].mean() > 0.5, seed


def test_clay_is_seen_dug_and_carried():
    a = being()
    w, e = scene(a)
    w.under[:, 20, 23] = Mat.CLAY
    seen = perceive(w, a)[0]["seen"]
    assert next(s for s in seen if s["id"] == "k1")["dist"] == 3
    assert do(w, e, a, "dig", "k1", 20).endswith("you dig in the clay and get 2 clay; you carry 2 clay")
    do(w, e, a, "take", "clay1", 20)  # as small models call it
    assert a.clay == 4 and w.top[20, 23] == 2
    assert "you can't carry more clay" in do(w, e, a, "dig", "k1")
    assert {"kind": "clay", "amount": 4} in perceive(w, a)[0]["self"]["carrying"]


# ---------- making one ----------

def test_a_pot_takes_clay_a_burning_fire_and_time():
    a = being(clay=2)
    w, e = scene(a, **{"skills.pot_chance": 1.0})
    assert "it takes a burning campfire beside you" in do(w, e, a, "build", what="a clay pot")
    w.campfire[20, 25] = 500
    do(w, e, a, "build", ticks=4, what="pot")  # it goes there first
    assert a.plan["kind"] in ("move", "pottery")
    do(w, e, a, "build", "", 12, what="pot")
    while a.plan and a.plan["kind"] == "move":
        step_plan(w, e, a)
        w.tick += 1
    assert a.plan["kind"] == "pottery" and a.clay == 2 and agents_summary(w)[0]["state"] == "making a pot"
    do(w, e, a, "say", text="Look, I make a pot!")
    assert a.plan["kind"] == "pottery"  # one can talk meanwhile
    for _ in range(60):
        step_plan(w, e, a)
        w.tick += 1
    assert a.plan is None and a.clay == 0 and len(a.pots) == 1 and "your pot is done" in a.results[-1]
    assert a.skills["pottery"] > 0 and any(v["kind"] == "made" and v["what"] == "pot" for v in e.events)
    a.clay = 2
    do(w, e, a, "build", what="pot", ticks=60)
    assert len(a.pots) == 1 and [t["owner"] for t in w.lying.values() if t["kind"] == "pot"] == ["Ann"]  # the second stands beside it


def test_without_clay_or_if_the_fire_dies_there_is_none():
    a = being()
    w, e = scene(a)
    w.campfire[20, 21] = 500
    w.under[:, 20, 20] = Mat.CLAY
    assert "k1" not in perceive(w, a)[1]  # not the ground under its feet
    assert "you need 2 clay, in your hands or within a step, and have 0" in do(w, e, a, "build", what="pot")
    a.clay = 3
    do(w, e, a, "build", what="pot", ticks=5)
    w.campfire[20, 21] = 0
    step_plan(w, e, a)
    assert a.plan is None and a.clay == 1 and "gone out too soon" in a.results[-1]
    a.clay, w.campfire[20, 21] = 2, 20
    assert "burns for only about 20 more ticks" in do(w, e, a, "build", what="pot") and a.plan is None
    w.campfire[20, 21] = 500
    do(w, e, a, "build", what="pot", ticks=5)
    do(w, e, a, "move_to", "N")
    assert a.clay == 2 and any("you keep the clay" in r for r in a.results)


def test_beginners_break_more_of_them():
    a, b = being(), being("Bob", 30, skills={"pottery": 1.0})
    w, _ = scene(a, b)
    assert pots.chance(w, a) == pytest.approx(0.67) and pots.chance(w, b) == pytest.approx(0.97)
    fine, plain = {**pot(), "quality": 1.0}, pot()
    assert pots.keeps(w, fine) == 2 * pots.keeps(w, plain)


# ---------- food goes bad ----------

def test_food_goes_bad_by_its_kind_the_cold_and_the_pot():
    w, _ = scene()
    day = w.cfg["time"]["day_ticks"]
    left = lambda kind, t=18.0, longer=1.0, days=2: (1 - pots.lost(w, kind, t, 20, longer)) ** (days * day / 20)
    assert left("berries") == pytest.approx(0.5, abs=0.01) and left("grain") > 0.97 and left("fish") < 0.45
    assert left("berries", 8) == pytest.approx(0.5 ** 0.5, abs=0.01) and left("berries", -3) > 0.95
    assert left("berries", longer=5) == pytest.approx(0.5 ** 0.2, abs=0.01)
    w.cfg["spoiling"]["enabled"] = False
    assert left("berries") == 1


def test_it_goes_bad_in_hands_in_pots_and_on_the_ground():
    a = being(carrying=[{"kind": "berries", "food": 1.0}, {"kind": "fish", "food": 0.031}], pots=[pot(berries=1.0)])
    w, e = scene(a)
    pots.stand(w, pot("pot5", berries=1.0), 30, 30, "Ann")
    for _ in range(int(w.cfg["time"]["day_ticks"]) // 20):  # a day
        w.tick += 20
        pots.spoil(w)
    hand, mine, there = a.carrying[0]["food"], pots.inside(a.pots[0]), pots.inside(w.lying["pot5"])
    assert len(a.carrying) == 1 and hand == pytest.approx(0.5 ** 0.5, abs=0.02) and mine == pytest.approx(there) and mine > 0.9
    assert any("the last of your fish has gone bad" in r for r in a.results)


# ---------- filling, putting down, taking ----------

def test_food_goes_in_and_out_and_the_pot_can_be_put_down():
    a = being(carrying=[{"kind": "grain", "food": 2.0}, {"kind": "berries", "food": 0.8}], pots=[pot()], wood=3)
    w, e = scene(a)
    assert "you put 2.00 grain into pot9" in do(w, e, a, "put", "pot9", text="grain")
    assert "holds 2.0 grain and 0.8 berries, with room for 1.2 more" in do(w, e, a, "put", "pot9", text="all my food")
    assert not a.carrying and "only food goes into a pot" in do(w, e, a, "put", "pot9", text="wood")
    assert do(w, e, a, "put", text="the pot").endswith("you put pot9 down beside you; it holds 2.0 grain and 0.8 berries")
    assert not a.pots and w.lying["pot9"]["owner"] == "Ann"
    seen = next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "pot9")
    assert seen["kind"] == "clay pot" and seen["whose"] == "yours" and seen["holds"] == "2.0 grain and 0.8 berries; room for 1.2 food"
    assert "you take 0.80 berries out of pot9" in do(w, e, a, "take", "pot9", text="berries") and a.carrying[0]["kind"] == "berries"
    do(w, e, a, "put", text="berries")
    assert not a.carrying and any(t["kind"] == "berries" for t in w.lying.values())
    before = a.energy
    assert "grain" in do(w, e, a, "eat", "grain") and a.energy > before and pots.inside(w.lying["pot9"]) == pytest.approx(1.0)
    assert do(w, e, a, "take", "pot9").endswith("you pick up pot9; it holds 1.0 grain") and a.pots and "pot9" not in w.lying
    do(w, e, a, "put", text="wood")
    assert a.wood == 0 and next(t for t in w.lying.values() if t["kind"] == "wood")["amount"] == 3


def test_small_models_are_understood():
    a = being(carrying=[{"kind": "grain", "food": 1.0}, {"kind": "fish", "food": 0.5}, {"kind": "roots", "food": 0.4}], pots=[pot()], wood=2)
    w, e = scene(a)
    assert "you see no pot3" in do(w, e, a, "put", "pot3", text="grain")
    assert "0.50 fish" in do(w, e, a, "put", "fish", text="pot9")  # the wrong way round
    do(w, e, a, "put", "pot9", text="grain roots wood")
    assert not a.carrying and {i["kind"] for i in a.pots[0]["holds"]} == {"fish", "grain", "roots"} and a.wood == 2


def test_a_full_pot_takes_no_more_and_nobody_carries_two():
    a = being(carrying=[{"kind": "roots", "food": 3.0}], pots=[pot(grain=3.0)])
    w, e = scene(a)
    do(w, e, a, "put", "pot9", text="roots")
    assert pots.inside(a.pots[0]) == pytest.approx(4.0) and a.carrying[0]["food"] == pytest.approx(2.0)
    assert do(w, e, a, "put", "pot9", text="roots").endswith("pot9 is full")
    a.carrying.clear()
    pots.stand(w, pot("pot5", fish=1.0), 21, 20, None)
    assert "you take 1.00 fish out of pot5" in do(w, e, a, "take", "pot5") and len(a.pots) == 1


def test_whoever_sees_their_pot_emptied_is_angry_unless_it_is_family():
    ann, bob, kid = being(), being("Bob", 22), being("Kid", 22, 21, parents=["Ann"])
    ann.children = ["Kid"]
    w, e = scene(ann, bob, kid)
    pots.stand(w, pot(grain=3.0), 21, 20, "Ann")
    do(w, e, kid, "take", "pot9", text="grain")
    assert anger_at(w, ann, "Kid") == 0
    w.lying["pot9"]["holds"] = [{"kind": "grain", "food": 3.0}]
    do(w, e, bob, "take", "pot9", text="grain")
    assert anger_at(w, ann, "Bob") > 0.2 and "took from your pot" in relations.history(ann, "Bob") and ann.wake
    ann.anger.clear(), ann.bonds.clear()
    ann.sleeping_until = 10**9
    pots.stand(w, pot(grain=3.0), 21, 20, "Ann")
    do(w, e, bob, "eat", "pot9")
    assert not ann.anger and not ann.bonds  # it noticed nothing


def test_pots_are_given_traded_stolen_and_left_behind():
    ann, bob = being(pots=[pot(grain=2.0)], clay=3), being("Bob", 21, carrying=[{"kind": "fish", "food": 1.0}])
    w, e = scene(ann, bob, **{"agents.steal_chance": 1.0})
    assert "you give 1 pot with 2.0 grain to Bob" in do(w, e, ann, "give", "Bob", text="the pot") and not ann.pots and bob.pots
    do(w, e, bob, "trade", "Ann", give="the pot", want="clay")
    do(w, e, ann, "trade", "Bob", give="clay", want="pot")
    assert ann.pots and not bob.pots and bob.clay == 2 and ann.clay == 1
    do(w, e, bob, "steal", "Ann", text="pot")
    assert bob.pots and not ann.pots
    die(w, e, bob, "old age")
    left = [t for t in w.lying.values() if t["kind"] == "pot"]
    assert not bob.pots and left[0]["holds"] == [{"kind": "grain", "food": 2.0}] and left[0]["owner"] is None and any(t["kind"] == "clay" for t in w.lying.values())
    assert "holds 2.0 grain" in do(w, e, ann, "take", "pot9", ticks=5)


# ---------- what they know, and what one sees ----------

def test_the_manual_says_how_and_facts_come_at_the_right_moment():
    a = being(clay=2, wood=1, carrying=[{"kind": "grain", "food": 1.0}])
    w, _ = scene(a)
    assert "pottery" in known(w.cfg, a) and "A pot is built of 2 clay beside a burning campfire" in system_prompt(w.cfg)
    said = " ".join(perceive(w, a)[0]["self"]["situation"])
    assert "you have clay enough for a pot" in said and "you see none (you have 1 wood)" in said
    w.campfire[20, 21] = 100
    pots.stand(w, pot(), 19, 20, "Ann")
    said = " ".join(perceive(w, a)[0]["self"]["situation"])
    assert "one burns beside you" in said and "pot9 within your reach is empty: put, with pot9 as target" in said
    a.knows = ["fire"]
    assert "pot" not in " ".join(perceive(w, a)[0]["self"]["situation"])
    assert "put" in str(schema(w.cfg))


def test_the_page_gets_them_and_a_person_can_use_them():
    a = being(clay=2, pots=[pot(grain=1.5)], carrying=[{"kind": "fish", "food": 1.0}], human=True)
    w, e = scene(a)
    detail = agent_detail(w, "Ann")
    assert detail["clay"] == 2 and detail["pots"] == [{"id": "pot9", "holds": [{"kind": "grain", "food": 1.5}]}]
    assert agents_summary(w)[0]["carries"]["pot"] == "done"
    menu = str(choices.at(w, a, 20, 20, "Ann"))
    assert "Put down" in menu and "Into the pot" in menu
    pots.stand(w, a.pots.pop(), 21, 20, "Ann")
    card = next(t for t in things_at(w, 21, 20) if t["title"] == "Clay pot")
    assert "Holds 1.5 grain" in card["facts"] and any("Ann" in f for f in card["facts"])
    menu = choices.at(w, a, 21, 20)
    assert menu["title"] == "Pot" and {"Pick up the pot", "Take out 1.5 grain", "Put in 1.0 fish"} <= {o["label"] for o in menu["options"]}
    act = next(o["act"] for o in menu["options"] if o["label"].startswith("Put in"))
    apply_decision(w, e, a, choices.decide(w, a, act))
    assert pots.inside(w.lying["pot9"]) == pytest.approx(2.5)


def test_saves_keep_them(tmp_path):
    a = being(clay=1, pots=[pot(grain=1.5)])
    w, e = scene(a)
    pots.stand(w, pot("pot5", fish=1.0), 30, 30, "Ann")
    saves.write(tmp_path / "s.npz", *saves.snapshot(e, "s"))
    back = saves.read(tmp_path / "s.npz", load()).world
    assert back.agents["Ann"].pots == a.pots and back.agents["Ann"].clay == 1 and back.lying["pot5"]["holds"] == [{"kind": "fish", "food": 1.0}]

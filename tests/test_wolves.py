"""Snarls: how packs live on Mellows, whom they attack and whom not, and how beings get rid of them."""

import pytest
from test_deer import being, do, run, scene

from tonglands.agents import choices
from tonglands.agents.actions import apply_decision
from tonglands.agents.chronicle import Chronicler
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.materials import Veg
from tonglands.protocol import decode_frame, encode_frame, inspect
from tonglands.systems import wolves
from tonglands.terrain import generate

BITES = {"wolves.bite_lands": 1.0}
HIT = {"skills.hunt_chance": 1.0, "wolves.dodge": 0.0}


def night(*agents, pack=(), deer=(), fed=0.4, **over):
    """The meadow at midnight with a hungry pack."""
    w, e = scene(*agents, deer=deer, **over)
    w.tick, w.time_of_day = 1200, 0.0
    w.wolves, w.next_wolf = {}, 1
    w.packs = {1: {"x": pack[0][0], "y": pack[0][1], "until": 10**9, "prey": None, "since": 0, "calm": 0}} if pack else {}
    for x, y in pack:
        wolves._add(w, x, y, 1, born=w.tick - 5000, lifespan=12000).fed = fed
    return w, e


def steps(e, n):
    for _ in range(n):
        e.step()


def test_a_generated_world_has_wolves_only_where_there_are_deer():
    w = generate(load(overrides={"world.width": 128, "world.height": 128}))
    assert 2 <= len(w.wolves) <= len(w.deer) / 3
    assert min(wolves.distance(w, o.x, o.y, d.x, d.y) for o in w.wolves.values() for d in w.deer.values()) > 10
    assert not generate(load(overrides={"deer.enabled": False})).wolves and not generate(load(overrides={"wolves.enabled": False})).wolves


def test_a_hungry_pack_hunts_a_deer_at_night_and_eats():
    w, e = night(pack=[(50, 50), (52, 50)], deer=[(60, 50)])
    d = w.deer["mellow1"]
    steps(e, 400)
    assert d.cause == "killed by Snarls" and d.food < 8.0 and min(o.fed for o in w.wolves.values()) > 0.45


def test_fed_wolves_rest_and_by_day_they_only_hunt_when_starving():
    w, e = night(pack=[(50, 50)], deer=[(60, 50)], fed=0.9)
    steps(e, 50)
    assert w.packs[1]["prey"] is None and w.wolves["snarl1"].doing == "resting"
    for fed, after in ((0.4, None), (0.1, "mellow1")):
        w, e = night(pack=[(50, 50)], deer=[(60, 50)], fed=fed)
        w.tick = 600
        e.step()
        assert w.packs[1]["prey"] == after


def test_a_lone_being_is_warned_bitten_and_can_die():
    a, c = being("A", 58), being("C", 70)
    w, e = night(a, c, pack=[(50, 50)], **BITES, **{"agents.night_sight": 1.0})
    e.step()
    assert w.packs[1]["prey"] == "A" and "a Snarl comes towards you from the W, 8 steps away" in a.results[-1] and a.wake
    p = perceive(w, a)[0]
    assert any(s.startswith("1 Snarl is after you, the nearest") and "snarl1" in s for s in p["self"]["situation"])
    assert next(s for s in p["seen"] if s["id"] == "snarl1")["doing"] == "coming towards you"
    assert next(s for s in perceive(w, c)[0]["seen"] if s["id"] == "snarl1")["doing"] == "hunting A"
    steps(e, 30)
    assert "snarl1 bites you: you lose 350 energy" in " ".join(a.results) and a.energy < 4700
    assert "you see snarl1 attack A" in " ".join(c.results) and "Snarls went for A and bit" in Chronicler(e).material(w)[0]
    a.energy = 100
    steps(e, 20)
    assert not a.alive and a.cause == "killed by Snarls" and w.wolves["snarl1"].fed > 0.7


def test_a_sleeper_wakes_with_the_first_bite():
    a = being("A", 56, sleeping_until=5000, idle_since=1200)
    w, e = night(a, pack=[(50, 50)], **BITES)
    e.step()
    assert not a.results and a.is_sleeping(w.tick)
    steps(e, 20)
    assert not a.is_sleeping(w.tick) and "bites you" in a.results[-1]


@pytest.mark.parametrize("safety, why", [("company", "you are not alone"), ("fire", "there is a campfire next to you"), ("shelter", "you are in a shelter")])
def test_company_fire_and_shelter_keep_wolves_off(safety, why):
    a = being("A", 60)
    b = being("B", 80)
    w, e = night(a, b, pack=[(50, 50), (51, 51)])
    e.step()
    assert w.packs[1]["prey"] == "A"
    if safety == "company":
        b.x = 62
    elif safety == "fire":
        w.campfire[50, 61] = 500
    else:
        w.shelter[50, 60] = 1.0
    e.step()
    assert w.packs[1]["prey"] is None and any(f"the Snarls turn away from you: {why}" in r for r in a.results)
    steps(e, 150)
    assert a.energy > 4800 and not any("bites" in r for r in a.results)


def test_a_blow_drives_one_off_and_a_death_the_whole_pack():
    a = being("A", 51)
    w, e = night(a, pack=[(50, 50), (52, 50)], **HIT)
    do(w, e, a, "attack", "snarl1")
    one = w.wolves["snarl1"]
    assert "you hit snarl1; it is wounded and runs off" in a.results[-1] and one.health == pytest.approx(0.4)
    steps(e, 20)
    assert wolves.distance(w, one.x, one.y, 51, 50) > 5 and one.doing == "running away"
    two = w.wolves["snarl2"]
    two.health, two.x, two.y = 0.1, 52, 50
    do(w, e, a, "attack", "snarl2")
    assert "you kill snarl2; there is 3.0 meat on it" in a.results[-1] and w.packs[1]["prey"] is None and w.packs[1]["calm"] > w.tick
    do(w, e, a, "take", "snarl2")
    assert a.carrying[0]["kind"] == "meat"
    assert inspect(w, 52, 50)["things"][0]["title"] == "snarl2, dead"


def test_the_spear_stays_in_hand_when_the_wolf_comes_anyway():
    a = being("A", 56, spears=1)
    w, e = night(a, pack=[(50, 50)], **HIT)
    e.step()
    do(w, e, a, "attack", "snarl1")
    assert a.plan["near"] == 1 and a.spears == 1
    run(w, e, a)
    assert "you kill snarl1" in a.results[-1] and a.spears == 1
    w, e = night(a, pack=[(52, 50)], fed=1.0, **HIT)
    do(w, e, a, "attack", "snarl1")
    assert a.spears == 0


def test_killing_a_wolf_together_is_remembered():
    a, b = being("A", 51), being("B", 49)
    w, e = night(a, b, pack=[(50, 50)], **HIT)
    do(w, e, a, "attack", "snarl1")
    do(w, e, b, "attack", "the Snarl")
    assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "B")["history"] == "killed a Snarl together with you"


def test_the_visitor_is_company_and_prey_like_anybody():
    me, a = being("Me", 56, human=True), being("A", 58)
    w, e = night(me, a, pack=[(50, 50)])
    steps(e, 5)
    assert w.packs[1]["prey"] is None
    a.x = 100
    steps(e, 5)
    assert w.packs[1]["prey"] == "Me"


def test_a_dead_one_tells_the_viewer_what_it_died_of_and_can_be_eaten_from():
    a = being("A", 51)
    w, e = night(a, pack=[(50, 50)], **HIT)
    snarl = w.wolves["snarl1"]
    snarl.died, snarl.cause, snarl.hunters, snarl.food, snarl.doing = w.tick, "hunted", ["A"], 3.0, "dead"
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert header["wolves"][0][5][0] == "Killed by A" and header["wolves"][0][5][1].startswith("3.0 meat on it, rotten in")
    menu = choices.at(w, a, 50, 50, "snarl1")
    assert menu["title"] == "snarl1, dead" and [o["label"] for o in menu["options"]] == ["Eat from it", "Take meat"]
    before = a.energy
    apply_decision(w, e, a, choices.decide(w, a, menu["options"][0]["act"]))
    assert a.energy > before + 1000 and snarl.food < 3.0


def test_beings_can_be_left_out():
    a = being("A", 56)
    w, e = night(a, pack=[(50, 50)], **{"wolves.on_beings": False})
    steps(e, 60)
    assert w.packs[1]["prey"] is None and a.energy > 4900


def test_wolves_eat_what_beings_have_killed():
    w, e = night(pack=[(50, 50)], deer=[(60, 50)])
    from tonglands.systems.deer import die

    die(w, e, w.deer["mellow1"], "hunted")
    steps(e, 150)
    assert w.deer["mellow1"].food < 7.0 and w.wolves["snarl1"].doing == "eating"


def test_wolves_breed_with_the_deer_starve_without_and_come_back():
    quick = {"wolves.breed": 0.02, "wolves.pup_every": 100, "wolves.grown_after": 100, "agents.enabled": False}
    herd = [(80 + i % 5, 80 + i // 5) for i in range(20)]
    w, e = night(pack=[(50, 50), (52, 50)], deer=herd, fed=1.0, **quick)
    steps(e, 400)
    assert 3 <= len(wolves.pack_living(w)) <= 6
    w, e = night(pack=[(50, 50)], fed=0.001)
    steps(e, 10)
    assert w.wolves["snarl1"].cause == "starved"
    w, e = night(deer=herd, **{"wolves.come_back_after": 50, "wolves.breed": 0.0})
    steps(e, 130)
    assert len(wolves.pack_living(w)) == 2


def test_the_viewer_gets_wolves_and_the_rules_name_them():
    w, e = night(pack=[(50, 50)])
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert header["wolves"] == [["snarl1", 50, 50, "roaming", 1.0]] and header["status"]["wolves"] == 1
    assert inspect(w, 50, 50)["things"][0]["title"] == "snarl1, Snarl"
    assert "snarl2" in system_prompt(load()) and "wolf" not in system_prompt(load(overrides={"wolves.enabled": False}))


def test_the_hunted_learn_what_helps_and_what_of_it_is_at_hand():
    a, b = being("A", 58, wood=2), being("B", 70)
    w, e = night(a, b, pack=[(50, 50)], **{"agents.night_sight": 1.0})
    e.step()
    facts = lambda: next((s for s in perceive(w, a)[0]["self"]["situation"] if "drives a Snarl off" in s), "")
    assert facts().startswith("Snarls run faster than you") and facts().endswith("beside another being: B is 12 steps to the E")
    b.x = 100
    assert facts().endswith("your 2 wood is enough for a campfire")
    a.wood, a.spears = 0, 1
    assert "a blow with your spear drives a Snarl off" in facts()
    w.cfg["agents"]["wolf_fact"] = False
    assert not facts()
    w.packs[1]["prey"] = None
    assert not any("wol" in s for s in perceive(w, a)[0]["self"]["situation"])


def test_the_panel_says_whom_a_snarl_hunts_and_when_it_attacks():
    from tonglands.things import describe

    a = being("A", 58)
    w, e = night(a, pack=[(50, 50)], **BITES)
    seen = lambda: decode_frame(encode_frame(e, {"layers": []}))[0]["wolves"][0]
    e.step()
    assert seen()[3] == "hunting A"
    assert describe(w, *seen()[1:3])[0]["facts"][0] == "Hunting A, alone" and not any(f.startswith("After") for f in describe(w, *seen()[1:3])[0]["facts"])
    for _ in range(40):
        e.step()
        if wolves.distance(w, w.wolves["snarl1"].x, w.wolves["snarl1"].y, a.x, a.y) <= 1:
            break
    assert seen()[3] == "attacking A"
    w.packs[1]["prey"] = None
    w.wolves["snarl1"].doing = "resting"
    assert seen()[3] == "resting"


def test_whoever_watches_sees_every_bite_once_on_beings_and_on_mellows():
    a = being("A", 51)
    w, e = night(a, pack=[(50, 50)], deer=[(90, 90)], **BITES)
    pack = w.packs[w.wolves["snarl1"].pack]
    row = lambda: next(o for o in decode_frame(encode_frame(e, {"layers": []}))[0]["wolves"] if o[0] == "snarl1")
    assert len(row()) == 5  # it hasn't bitten anybody yet
    wolves._bite(w, e, w.wolves["snarl1"], a, pack)
    assert row()[5:] == [[], [w.tick, True, 51, 50]]
    w.tick += 8
    w.cfg["wolves"]["bite_lands"] = 0.0
    mellow = next(iter(w.deer.values()))
    wolves._bite(w, e, w.wolves["snarl1"], mellow, pack)
    assert row()[5:] == [[], [w.tick, False, mellow.x, mellow.y]]

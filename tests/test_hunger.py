"""Close to starving: agents are told plainly, and what they do about it works at once."""

import re
from collections import deque

import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.protocol import agents_summary
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents):
    w = generate(load(overrides={"world.width": 96, "world.height": 96, "weather.lightning_per_day": 0.0, "agents.energy_per_token": 0.05}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A1", x=50, energy=700, food=(), **kw):
    """A thought costs this one 100 energy."""
    carrying = [{"kind": k, "food": f} for k, f in food]
    return Agent(id=id, x=x, y=50, energy=energy, wake=False, last_tokens=2000, results=deque(maxlen=50), carrying=carrying, **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def situation(w, a):
    return perceive(w, a)[0]["self"]["situation"]


def test_starving_is_said_first_and_with_what_the_food_at_hand_would_do():
    a = being(food=[("fruit", 0.2), ("fruit", 0.6), ("berries", 0.1)])
    w, _ = scene(a)
    assert situation(w, a)[:2] == [
        "you are starving: you die in 7 thoughts unless you eat",
        "you carry 0.80 fruit: eating it gives you 1600 energy, enough for 16 more thoughts",
    ]
    a.energy = 120
    assert situation(w, a)[0] == "you are starving: you die after this thought unless you eat now"
    a.energy = 5000
    assert not any("starving" in s for s in situation(w, a))
    a.energy, a.carrying = 700, []
    assert "starving" in situation(w, a)[0] and not any("eating it gives" in s for s in situation(w, a))


def test_a_meal_is_more_than_the_first_crumb():
    a = being(food=[("fruit", 0.15), ("fruit", 0.15), ("berries", 0.3), ("fruit", 0.9)])
    w, e = scene(a)
    do(w, e, a, "eat", "fruit")
    assert "you eat 1.00 fruit" in a.results[-1] and a.energy == 700 + 2000
    assert [(i["kind"], round(i["food"], 2)) for i in a.carrying] == [("berries", 0.3), ("fruit", 0.2)]


def test_eating_the_seeds_of_what_one_carries_means_the_fruit():
    a = being(food=[("fruit", 0.5)])
    w, e = scene(a)
    do(w, e, a, "eat", "fruit seeds")
    assert "you eat 0.50 fruit" in a.results[-1]
    do(w, e, a, "eat", "fruit seeds")
    assert "too small to fill you" in a.results[-1]


def test_crumbs_that_cost_more_than_they_give_are_not_offered():
    a = being()
    w, _ = scene(a)
    w.veg[50, 51:53], w.food[50, 51], w.food[50, 52] = Veg.BERRY, 0.06, 0.3
    foods = [s for s in perceive(w, a)[0]["seen"] if s["id"].startswith("f")]
    assert len(foods) == 1 and foods[0]["dist"] == 2


def test_an_offer_nobody_could_accept_is_refused_with_the_reason():
    a, b = being("A1", wood=4), being("A2", 51, food=[("fruit", 0.5)], wood=8)
    w, e = scene(a, b)
    do(w, e, a, "trade", "A2", give="wood", want="fruit")
    assert "can't accept" in a.results[-1] and not a.trades and not b.results


def test_walking_to_where_one_stands_says_so():
    a, b = being("A1"), being("A2", 51)
    w, e = scene(a, b)
    do(w, e, a, "move_to", "A2")
    e.step()
    assert "you are already next to A2; moving there changes nothing" in a.results[-1]


def test_a_viewer_learns_who_starves_and_which_person_was_warned_of_fire():
    fed, hungry, dead, person = being("A1", energy=9000), being("A2", x=52, energy=300), being("A3", x=54, energy=300, alive=False), being("Me", x=56, energy=1, human=True)
    w, _ = scene(fed, hungry, dead, person)
    fed.warned_of_fire = person.warned_of_fire = 3
    seen = lambda: {a["id"]: (a.get("starving", False), a.get("fire", False)) for a in agents_summary(w)}
    assert seen() == {"A1": (False, False), "A2": (True, False), "A3": (False, False), "Me": (True, True)}
    w.cfg["character"]["enabled"] = False  # without feelings it is all one knows
    assert seen()["A1"] == (False, True)


def test_a_wildfire_close_by_shows_in_the_face_of_those_who_are_scared_and_as_the_panel_says():
    from tonglands.agents.system import _warn_of_fire
    from tonglands.protocol import agent_detail

    brave, timid = being("A1", energy=9000), being("A2", x=52, energy=9000)
    w, _ = scene(brave, timid)
    brave.traits, timid.traits = {"courage": 0.9}, {"courage": 0.1}
    w.burning[50, 54] = True
    for a in (brave, timid):
        _warn_of_fire(w, a)
        assert a.warned_of_fire is not None and "a wildfire is close" in a.wake_reasons
    faces = {a["id"]: (a.get("mood", ""), a.get("fire", False)) for a in agents_summary(w)}
    assert faces == {"A1": ("", False), "A2": ("scared", False)}
    assert not any("scared" in f or "terrified" in f for f in agent_detail(w, "A1")["feels"])
    assert any("a wildfire came close" in f for f in agent_detail(w, "A2")["feels"])


def test_a_viewer_learns_how_long_a_body_has_been_lying_there():
    w, e = scene(being("A1", energy=9000), being("A2", x=52, energy=1))
    die(w, e, w.agents["A2"], "starved")
    w.tick += w.cfg["life"]["corpse_ticks"] // 4
    assert {a["id"]: a.get("lain") for a in agents_summary(w)} == {"A1": None, "A2": 0.25}


def test_a_viewer_sees_who_is_young_or_old_and_how_each_is_built():
    w, _ = scene(being("A1"), being("A2", x=52), being("A3", x=54), being("Me", x=56, human=True))
    life, genes = w.cfg["life"], w.cfg["genes"]
    span = genes["lifespan"]["mean"]
    w.tick = span * 2
    for name, share in (("A1", life["adult_share"] / 2), ("A2", 0.5), ("A3", (1 + life["looks_old"]) / 2), ("Me", 0.01)):
        w.agents[name].born = round(w.tick - span * share)
    w.agents["A2"].genome = {k: g["mean"] for k, g in genes.items()} | {"strength": genes["strength"]["mean"] * 1.5}
    seen = {a["id"]: (a.get("grown"), a.get("old"), a.get("build")) for a in agents_summary(w)}
    assert seen == {"A1": (0.5, None, None), "A2": (None, None, [1.5, 1.0, 1.0]), "A3": (None, 0.5, None), "Me": (round(0.01 / life["adult_share"], 3), None, None)}


def test_a_viewer_gets_the_looks_in_numbers():
    from tonglands.agents.genome import LOOKS, founder
    w, _ = scene(being("A1"), being("A2", x=52))
    w.agents["A2"].genome = founder(w.cfg, w.rng)
    seen = {a["id"]: a.get("look") for a in agents_summary(w)}
    assert seen["A1"] is None and seen["A2"] == [round(w.agents["A2"].genome[k], 3) for k in LOOKS]


def test_a_death_names_those_who_saw_it():
    near, far, asleep = being("A1", energy=9000), being("A2", x=90, energy=9000), being("A3", x=51, energy=9000, sleeping_until=500)
    w, e = scene(near, far, asleep, being("A4", x=53, energy=1))
    die(w, e, w.agents["A4"], "starved")
    assert next(ev for ev in e.events if ev["kind"] == "died")["seen_by"] == ["A1"]


def test_a_viewer_sees_what_somebody_carries_and_only_the_food_there_is_most_of():
    rich, poor = being("A1", food=[("fruit", 0.4), ("berries", 0.5), ("fruit", 0.4)], wood=3, spears=2), being("A2", x=52, food=[("fish", 0.01)])
    w, _ = scene(rich, poor)
    seen = {a["id"]: a.get("carries") for a in agents_summary(w)}
    assert seen == {"A1": {"wood": 3, "spears": 2, "food": "fruit"}, "A2": None}


def carcass(w, x, y=50, meat=1.8, kind="snarl1"):
    from tonglands.systems.wolves import Wolf

    o = Wolf(number=int(kind[5:]), x=x, y=y, pack=1, born=0, lifespan=10**6)
    o.died, o.cause, o.food, o.doing = 0, "killed", meat, "dead"
    w.wolves[o.id] = o
    return o


def test_beside_a_dead_snarl_nobody_starves_on_crumbs_without_knowing_better():
    a = being()
    w, e = scene(a)
    w.wolves.clear()
    w.veg[50, 49], w.food[50, 49] = Veg.ROOTS, 0.11
    snarl = carcass(w, 51)
    at_hand = lambda: next(s for s in situation(w, a) if s.startswith("food within reach"))
    assert at_hand() == "food within reach: f1 (roots, one meal of it gives you about 200 energy), snarl1 (meat of a dead Snarl, one meal of it gives you about 2000 energy)"
    do(w, e, a, "eat", "snarl1")
    assert a.energy > 2600 and snarl.food < 0.81
    a.energy = 9000  # whoever isn't starving is told what it is, no more
    assert at_hand() == "food within reach: f1 (roots), snarl1 (meat of a dead Snarl)"


@pytest.mark.parametrize("action", ["take", "eat"])
def test_of_a_carcass_with_nothing_left_on_it_just_that_is_said(action):
    a = being()
    w, e = scene(a)
    w.wolves.clear()
    carcass(w, 51, meat=0.0)
    do(w, e, a, action, "snarl1")
    assert a.results[-1].endswith(f"{action} snarl1: nothing is left on it") and not a.carrying and a.energy == 700


def test_a_carcass_further_away_is_named_to_those_who_starve():
    a = being()
    w, _ = scene(a)
    w.wolves.clear()
    snarl = carcass(w, 54)
    said = "snarl1, 4 steps away, is a dead Snarl with 1.8 meat on it"
    assert said in situation(w, a) and not any("within reach" in s for s in situation(w, a))
    a.energy = 9000
    assert said not in situation(w, a)
    a.energy, snarl.food = 700, 0.1
    assert not any("dead Snarl" in s for s in situation(w, a))


def test_several_plants_count_together_and_mushrooms_are_not_judged():
    a = being(knows=[])
    w, _ = scene(a)
    w.wolves.clear()
    for x in (49, 51):
        w.veg[50, x], w.food[50, x] = Veg.BERRY, 0.3
    w.veg[51, 50], w.food[51, 50] = Veg.TOADSTOOL, 0.8
    said = next(s for s in situation(w, a) if s.startswith("food within reach"))
    assert said.count("about 1200 energy") == 2 and "(white mushrooms with red dots)" in said


def test_food_on_the_ground_counts_as_well():
    from tonglands.agents.belongings import put

    a = being()
    w, _ = scene(a)
    w.wolves.clear()
    i = put(w, "fish", 0.5, 51, 50)["id"]
    assert f"food within reach: {i} (fish on the ground, one meal of it gives you about 1000 energy)" in situation(w, a)


def test_nobody_is_promised_energy_from_mushrooms_it_does_not_know():
    a = being(food=[("white mushrooms", 0.6)])
    w, _ = scene(a)
    a.knows = []
    said = lambda: [s for s in situation(w, a) if "mushrooms" in s or "fruit" in s]
    assert said() == ["you carry 0.60 white mushrooms, which you can eat"]
    a.carrying = [{"kind": "pink mushrooms", "food": 0.6}]  # neither of the good ones, or it would learn from that which are which
    assert said() == ["you carry 0.60 pink mushrooms, which you can eat"]
    a.carrying.append({"kind": "fruit", "food": 0.2})  # less of it, but of this it knows
    assert said() == ["you carry 0.20 fruit: eating it gives you 400 energy, enough for 4 more thoughts"]
    a.knows = ["mushrooms"]
    assert said()[0].startswith("you carry 0.60 pink mushrooms: eating it gives you 1200 energy")
    a.carrying = [{"kind": "white mushrooms", "food": 0.6}]
    assert not said()


def test_who_starves_is_told_of_food_in_its_pots_and_in_its_shelter():
    a, b = being(), being("A2", x=51)
    w, _ = scene(a, b)
    a.knows = ["mushrooms"]
    a.pots = [{"id": "pot1", "holds": [{"kind": "fruit", "food": 0.5}, {"kind": "white mushrooms", "food": 3.0}], "quality": 0.0, "by": "A1"}]
    pot = lambda id, owner, food: {"id": id, "kind": "pot", "amount": 1, "x": 50, "y": 51, "tick": 0, "owner": owner, "holds": [{"kind": "meat", "food": food}], "quality": 0.0, "by": owner}
    w.lying = {"pot2": pot("pot2", "A1", 2.0), "pot3": pot("pot3", "A2", 2.0)}
    a.places = [{"name": "my shelter", "x": 50, "y": 45, "kind": None, "visited": 0, "from": None, "held": "0.3 pink mushrooms, 0.2 white mushrooms, 8 wood"}]
    facts = situation(w, a)
    assert facts[1:4] == [
        "pot1, which you carry, holds 0.50 fruit: eating it gives you 1000 energy, enough for 10 more thoughts",
        "pot2, your pot beside you, holds 1.00 meat: eating it gives you 2000 energy, enough for 20 more thoughts",
        "my shelter, 5 steps N, held 0.3 pink mushrooms when you were last there",
    ]
    assert not any(s.startswith("pot3") for s in facts)  # that is somebody else's
    a.energy = 5000
    assert not any("eating it gives" in s or "when you were last there" in s for s in situation(w, a))


def test_it_can_eat_right_away_what_it_was_told_of():
    a = being(energy=700)
    w, e = scene(a)
    a.pots = [{"id": "pot1", "holds": [{"kind": "fruit", "food": 0.5}], "quality": 0.0, "by": "A1"}]
    do(w, e, a, "eat", "pot1")
    assert "you eat 0.50 fruit" in a.results[-1] and a.energy == 1700
    w.shelter[45, 50], w.makers[(50, 45)], w.stores[(50, 45)] = 1.0, ["A1"], [{"kind": "grain", "amount": 0.4, "by": ["A1"]}]
    a.places = [{"name": "my shelter", "x": 50, "y": 45, "kind": "shelter", "visited": 0, "from": None, "held": "0.4 grain"}]
    do(w, e, a, "eat", "my shelter")
    for _ in range(80):
        e.step()
        if any("you eat 0.40 grain" in r for r in a.results):
            break
    assert any("you eat 0.40 grain" in r for r in a.results), list(a.results)[-3:]


def test_hunger_comes_before_starving_and_names_the_food_as_well():
    a = being(food=[("fruit", 0.8)])
    w, _ = scene(a)
    w.cfg["agents"].update(hungry=30, hunger_warning=12)
    told = lambda energy: (setattr(a, "energy", energy), [s for s in situation(w, a) if re.search("hungry|starving|full|you carry .* fruit", s)])[1]
    assert told(2500) == ["you are hungry: your energy lasts for about 24 more thoughts", "you carry 0.80 fruit: eating it gives you 1600 energy, enough for 16 more thoughts"]
    assert told(1000)[0].startswith("you are starving") and len(told(1000)) == 2  # not both
    assert told(4000) == []
    assert told(8000)[0].startswith("you are well fed")
    w.cfg["agents"]["hungry"] = 0
    assert told(2500) == []


def last_moment(**kw):
    """It has thought its last energy away."""
    a = being(energy=-50, **kw)
    w, e = scene(a)
    a.knows = []
    return w, e, a


def test_whoever_would_starve_eats_what_it_has_by_itself():
    w, e, a = last_moment(food=[("berries", 0.1), ("fruit", 0.7)])
    e.step()
    assert a.alive and 1300 < a.energy < 1400
    assert "you eat 0.70 fruit" in a.results[-1] and "would have starved" in a.results[-1] and "you nearly starved" in a.wake_reasons
    assert [i["kind"] for i in a.carrying] == ["berries"]


def test_it_eats_from_its_own_pot_but_from_nobody_elses():
    pot = lambda id, owner: {"id": id, "kind": "pot", "amount": 1, "x": 50, "y": 51, "tick": 0, "owner": owner, "holds": [{"kind": "meat", "food": 2.0}], "quality": 0.0, "by": owner}
    w, e, a = last_moment()
    a.pots = [{"id": "pot1", "holds": [{"kind": "grain", "food": 0.5}], "quality": 0.0, "by": "A1"}]
    e.step()
    assert a.alive and not a.pots[0]["holds"]
    w, e, a = last_moment()
    w.lying = {"pot2": pot("pot2", "A1")}
    e.step()
    assert a.alive and 0.9 < w.lying["pot2"]["holds"][0]["food"] <= 1.0
    w, e, a = last_moment()
    w.lying = {"pot3": pot("pot3", "A2")}
    e.step()
    assert not a.alive and a.cause == "starved"


def test_a_crumb_too_small_is_followed_by_the_next():
    w, e, a = last_moment(food=[("fruit", 0.06), ("roots", 0.05)])
    a.energy = -150
    e.step()
    assert a.alive and not a.carrying and a.energy > 0
    w, e, a = last_moment(food=[("fruit", 0.06)])
    a.energy = -150
    e.step()
    assert not a.alive


def test_mushrooms_it_does_not_know_stay_a_risk_and_known_poison_is_left():
    w, e, a = last_moment(food=[("white mushrooms", 0.5)])
    e.step()
    assert not a.alive and a.cause == "poisoned by mushrooms"
    w, e, a = last_moment(food=[("white mushrooms", 0.5), ("fruit", 0.3)])
    e.step()
    assert a.alive  # what it is sure of comes first
    w, e, a = last_moment(food=[("white mushrooms", 0.5)])
    a.knows = ["mushrooms"]
    e.step()
    assert not a.alive and a.cause == "starved"


def test_the_reflex_can_be_turned_off_is_not_for_people_and_does_not_help_against_wounds():
    w, e, a = last_moment(food=[("fruit", 0.7)])
    w.cfg["agents"]["eats_to_live"] = False
    e.step()
    assert not a.alive
    w, e, a = last_moment(food=[("fruit", 0.7)])
    a.human = True
    e.step()
    assert not a.alive
    w, e, a = last_moment(food=[("fruit", 0.7)])
    a.hurt_by = "bitten by a Snarl"
    e.step()
    assert not a.alive and a.cause == "bitten by a Snarl"


def test_grain_gives_more_wherever_it_is_eaten_from_and_none_is_wasted():
    pot = {"id": "pot1", "holds": [{"kind": "grain", "food": 1.0}], "quality": 0.0, "by": "A1"}
    for where in ("hand", "pot", "shelter", "plant", "ground"):
        a = being(energy=2000, food=[("grain", 1.0)] if where == "hand" else [])
        w, e = scene(a)
        w.cfg["agents"].update(food_energy=2000.0, grain_fills=1.5, max_energy=10000.0)
        if where == "pot":
            a.pots = [{**pot, "holds": [{"kind": "grain", "food": 1.0}]}]
        elif where == "shelter":
            w.shelter[50, 50], w.makers[(50, 50)], w.stores[(50, 50)] = 1.0, ["A1"], [{"kind": "grain", "amount": 1.0, "by": ["A1"]}]
        elif where == "plant":
            w.veg[50, 51], w.growth[50, 51], w.food[50, 51] = Veg.GRAIN, 1.0, 1.0
        elif where == "ground":
            w.lying = {"food1": {"id": "food1", "kind": "grain", "amount": 1.0, "x": 50, "y": 50, "tick": 0, "owner": None}}
        assert perceive(w, a)  # nothing of it upsets what it sees
        if where == "ground":
            continue
        _, a.targets = perceive(w, a)
        target = {"hand": "grain", "pot": "pot1", "shelter": "grain"}.get(where) or next(i for i, t in a.targets.items() if t[0] == "plant" and t[1:3] == (51, 50))
        do(w, e, a, "eat", target)
        assert a.energy == 5000, (where, a.results[-1])
    # Nearly full, it eats less of it than of anything else, and not a crumb over the brim.
    for kind, eaten in (("fruit", 0.6), ("grain", 0.4)):
        a = being(energy=8800, food=[(kind, 1.0)])
        w, e = scene(a)
        w.cfg["agents"].update(food_energy=2000.0, grain_fills=1.5, max_energy=10000.0)
        do(w, e, a, "eat", kind)
        assert a.energy == pytest.approx(10000) and a.carrying[0]["food"] == pytest.approx(1 - eaten)


def test_the_starving_are_told_what_grain_gives():
    a = being(food=[("grain", 0.5)])
    w, _ = scene(a)
    w.veg[50, 51], w.growth[50, 51], w.food[50, 51] = Veg.GRAIN, 1.0, 1.0
    facts = situation(w, a)
    assert "you carry 0.50 grain: eating it gives you 1500 energy, enough for 15 more thoughts" in facts
    assert any("wild grain, one meal of it gives you about 3000 energy" in s for s in facts)

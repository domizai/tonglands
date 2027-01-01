"""Trade needs two to agree; theft needs luck, practice, and nobody looking."""

from collections import deque

import pytest

from tonglands.agents.actions import apply_decision, schema
from tonglands.agents.body import Agent
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.agents.skills import skill, steal_chance
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id, x=50, berries=0, wood=0, seeds=0, **kw):
    a = Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), wood=wood, **kw)
    a.carrying = [{"kind": "berries", "food": 0.5} for _ in range(berries)]
    a.add_seeds("grain", seeds, None)
    return a


def trade(w, e, a, target, give, want):
    apply_decision(w, e, a, {"thought": "", "action": "trade", "target": target, "give": give, "want": want})


def steal(w, e, a, target, text=""):
    apply_decision(w, e, a, {"thought": "", "action": "steal", "target": target, "text": text})


def kinds(e):
    return [ev["kind"] for ev in e.events]


def test_a_trade_happens_when_both_agree():
    a, b = being("A1", wood=3), being("A2", 51, berries=1)
    w, e = scene(a, b)
    assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "A2")["carries"] == ["berries"]
    trade(w, e, a, "A2", "some wood", "berries")
    assert a.wood == 3 and "you offer A2 2 wood for 0.50 berries" in a.results[-1]
    assert "A1 offers you 2 wood for 0.50 berries" in b.results[-1] and b.wake
    assert "A1 offers you wood for your berries" in perceive(w, b)[0]["self"]["situation"]
    trade(w, e, b, "A1", "berries", "wood")
    assert (a.wood, b.wood) == (1, 2) and len(a.carrying) == 1 and not b.carrying
    assert "you and A1 trade: you get 2 wood for 0.50 berries" in b.results[-1] and "A2 agrees" in a.results[-1]
    assert "offers you" not in " ".join(perceive(w, b)[0]["self"]["situation"]) and kinds(e)[-1] == "traded"


def test_a_different_answer_is_a_counter_offer():
    a, b = being("A1", wood=2, seeds=5), being("A2", 51, berries=1)
    w, e = scene(a, b)
    trade(w, e, a, "A2", "wood", "berries")
    trade(w, e, b, "A1", "berries", "grain seeds")
    assert a.wood == 2 and "A2 offers you 0.50 berries for 3 grain seeds" in a.results[-1]
    trade(w, e, a, "A2", "seeds", "berries")
    assert a.seed_count("grain") == 2 and b.seed_count("grain") == 3 and a.carrying and a.wood == 2


def test_repeating_an_offer_one_can_only_accept_means_yes():
    a, b = being("A1", wood=2), being("A2", 51, berries=1)
    w, e = scene(a, b)
    trade(w, e, a, "A2", "wood", "berries")
    trade(w, e, b, "A1", "wood", "berries")
    assert b.wood == 2 and a.carrying


@pytest.mark.parametrize("give, want, why", [("berries", "wood", "you carry no berries"), ("wood", "fruit", "carries no fruit"), ("love", "berries", "name what you give"), ("wood", "wood", "change nothing")])
def test_offers_that_make_no_sense(give, want, why):
    a, b = being("A1", wood=2), being("A2", 51, berries=1, wood=1)
    w, e = scene(a, b)
    trade(w, e, a, "A2", give, want)
    assert why in a.results[-1] and not a.trades


def test_an_offer_runs_out_and_a_full_hand_stops_a_deal():
    a, b = being("A1", berries=1), being("A2", 51, wood=2)
    w, e = scene(a, b)
    trade(w, e, a, "A2", "berries", "wood")
    w.tick += w.cfg["life"]["offer_ticks"] + 1
    trade(w, e, b, "A1", "wood", "berries")
    assert b.wood == 2 and "has not agreed" in b.results[-1]  # now it's b's offer
    a.wood = 8
    trade(w, e, a, "A2", "berries", "wood")
    assert "you can't carry that much" in a.results[-1] and a.carrying and b.wood == 2


def test_a_theft_that_works_leaves_the_victim_guessing():
    a, v, w1 = being("A1"), being("A2", 51, berries=2), being("A3", 55)
    w, e = scene(a, v, w1, **{"agents.steal_chance": 1.0})
    a.skills["steal"] = 1.0  # a master is never seen
    steal(w, e, a, "A2", "berries")
    assert len(a.carrying) == len(v.carrying) == 1 and "0.50 berries you carried is gone" in v.results[-1]
    assert "A1" not in " ".join(v.results) and not v.wake and not w1.results


def test_a_theft_that_fails_is_known_to_all_who_see_it():
    a, v, near, far = being("A1"), being("A2", 51, wood=2, sleeping_until=99), being("A3", 55), being("A4", 100)
    w, e = scene(a, v, near, far, **{"agents.steal_chance": 0.0, "agents.steal_asleep": 0.0, "skills.steal_bonus": 0.0})
    steal(w, e, a, "A2")
    assert v.wood == 2 and "A1 tries to steal wood from you" in v.results[-1] and not v.is_sleeping(w.tick)
    assert "you see A1 try to steal from A2" in near.results[-1] and not far.results
    assert "who notices" in a.results[-1]


def test_stealing_gets_better_with_practice_and_is_easier_from_sleepers():
    a, v, s = being("A1"), being("A2", 51, wood=2), being("A3", 49, wood=2, sleeping_until=10**6)
    w, e = scene(a, v, s)
    first = steal_chance(w, a, v)
    assert steal_chance(w, a, s) > first
    for _ in range(10):
        a.wood = 0
        steal(w, e, a, "A2")
        v.wood = 2
    assert skill(a, "steal") > 0.3 and steal_chance(w, a, v) > first + 0.1


def test_nothing_to_steal_and_switching_it_off():
    a, v = being("A1"), being("A2", 51, wood=1)
    w, e = scene(a, v)
    steal(w, e, a, "A2", "fruit")
    assert "carries no fruit" in a.results[-1]
    v.wood = 0
    steal(w, e, a, "A2")
    assert "carries nothing" in a.results[-1]
    off = load(overrides={"agents.steal": False})
    assert "steal" not in system_prompt(off) and "steal" not in str(schema(off)) and "- steal:" in system_prompt(load())

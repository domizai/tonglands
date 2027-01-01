"""A person in the world: a being like the others in everything but who decides for it, and marked in the data."""

import asyncio
import json
import re
import tomllib
from collections import deque

import aiohttp
import pytest
from aiohttp.test_utils import TestClient, TestServer

from tonglands import saves
from tonglands.agents import avatar, belongings, choices
from tonglands.agents.actions import apply_decision, step_plan
from tonglands.agents.body import Agent, appetite, food_room, looks, maturity, not_ready_because, not_yet, steps
from tonglands.agents.chronicle import Chronicler, facts
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.perception import perceive
from tonglands.agents.relations import history
from tonglands.config import DEFAULT_CONFIG, ROOT, load
from tonglands.engine import Engine
from tonglands.leap import leap
from tonglands.materials import Mat, Veg
from tonglands.server import make_app
from tonglands.systems import SYSTEMS
from tonglands.systems.structures import WALL, put_up
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:], w.top[:] = 0, 0
    w.under[0] = Mat.SOIL
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    e = Engine(w, SYSTEMS)
    assert avatar.command(w, e, {"do": "enter", "name": "Robin", "x": 50, "y": 50}) is None
    return w, e, w.agents["Robin"]


def being(id="A1", x=53, energy=5000, **kw):
    return Agent(id=id, x=x, y=50, energy=energy, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def walk(w, e, steps=60):
    """As many ticks' worth of walking."""
    for _ in range(steps):
        me = avatar.avatar_of(w)
        if me and avatar.walks(me):
            step_plan(w, e, me)


def test_agents_see_and_hear_a_being_like_any_other():
    a = being()
    w, e, me = scene(a)
    seen = next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "Robin")
    assert seen["kind"] == "being" and seen["looks"].startswith("grown") and "human" not in json.dumps(perceive(w, a)[0])
    avatar.command(w, e, {"do": "say", "text": "A1, why are you alone?"})
    assert a.heard[-1]["from"] == "Robin" and a.wake
    do(w, e, a, "say", text="Hello robin, I like the quiet.")
    said = [ev for ev in e.events if ev["kind"] == "said"]
    assert said[0]["visitor"] and said[0]["to"] == ["A1"] and "visitor" not in said[1] and said[1]["to"] == ["Robin"]


def test_it_walks_without_waiting_for_ticks():
    w, e, me = scene()
    avatar.command(w, e, {"do": "walk", "x": 60, "y": 50})
    walk(w, e, int(10 / me.genome["speed"]) + 2)  # as fast as its body is
    assert (me.x, me.y) == (60, 50) and w.tick == 0


def test_taking_giving_and_being_remembered():
    a = being()
    w, e, me = scene(a)
    assert avatar.command(w, e, {"do": "take", "what": "food"}) == "there is no food in sight"
    w.veg[50, 47], w.food[50, 47] = Veg.BERRY, 0.5
    avatar.command(w, e, {"do": "take", "what": "food"})
    walk(w, e)
    assert "berries" in avatar.state(w)["carrying"]
    next_tick(w)
    avatar.command(w, e, {"do": "give", "to": "A1", "what": "berries"})
    walk(w, e)
    assert a.carrying and history(a, "Robin") == "gave you something"


def test_an_offer_can_be_accepted():
    a = being(x=51, wood=2)
    w, e, me = scene(a)
    me.carrying = [{"kind": "berries", "food": 0.5}]
    do(w, e, a, "trade", "Robin", give="wood", want="berries")
    assert avatar.state(w)["offers"] == [{"from": "A1", "give": "wood", "want": "berries"}]
    avatar.command(w, e, {"do": "accept", "from": "A1"})
    next_tick(w)
    assert me.wood == 2 and a.carrying and avatar.command(w, e, {"do": "accept", "from": "A1"}) == "that offer is no longer open"


def labels(w, me, x=0, y=0, who=""):
    """What the menu offers, with what is behind it."""
    out = {}
    for o in avatar.options(w, {"x": x, "y": y, "id": who})["options"]:
        out[o["label"]] = o
    return out


def next_tick(w):
    """A person has one deed in each."""
    avatar.avatar_of(w).acted = -1


def click(w, e, option, **more):
    next_tick(w)
    problem = avatar.command(w, e, {"do": "act", **option["act"], **more})
    walk(w, e)
    return problem


def test_it_has_a_founders_body_and_knowledge():
    w, e, me = scene(being(knows=["fire"]))
    assert me.energy == w.cfg["agents"]["start_energy"] and maturity(w, me) == 1.0 and looks(w, me) == "grown"
    assert 10000 <= me.genome["lifespan"] <= 20000 and len(me.knows) == 3 and "fire" not in me.knows
    young, _, other = scene(being())
    assert other.genome == me.genome  # the same world, tick and name


def test_it_gets_hungry_with_time_and_pays_for_deeds_and_for_setting_out():
    w, e, me = scene()
    before, cost = me.energy, w.cfg["agents"]["deed_cost"]
    avatar.command(w, e, {"do": "walk", "x": 55, "y": 50})
    walk(w, e, 5)
    avatar.command(w, e, {"do": "walk", "x": 55, "y": 52})  # another way, but it is walking already
    walk(w, e)
    assert (me.x, me.y) == (55, 52) and me.energy == before - cost
    avatar.command(w, e, {"do": "say", "text": "Is anybody here?"})
    assert me.energy == before - 2 * cost and avatar.state(w)["deeds"] == int((before - 2 * cost) / cost)
    e.step()
    assert me.energy < before - 2 * cost


def test_it_dies_like_the_others_and_comes_back_only_as_somebody_new():
    a = being(x=51)
    w, e, me = scene(a, **{"agents.attack_chance": 1.0, "agents.attack_damage": 10**9})
    me.wood = 2
    do(w, e, a, "attack", "Robin")
    e.step()
    assert not me.alive and me.cause == "killed by A1" and any("you see Robin die" in r for r in a.results)
    assert next(ev for ev in e.events if ev["kind"] == "died")["visitor"] and w.lying
    state = avatar.state(w)
    assert not state["here"] and state["died"]["id"] == "Robin" and state["died"]["cause"] == "killed by A1"
    assert avatar.command(w, e, {"do": "say", "text": "Hello?"}) == "you are not in the world"
    assert "choose a name" in avatar.enter(w, e, "Robin", 50, 50)
    assert avatar.enter(w, e, "Kim", 50, 50) is None and avatar.state(w)["id"] == "Kim"


def test_it_dies_of_old_age():
    w, e, me = scene()
    me.born = w.tick - me.genome["lifespan"] * 0.95
    assert looks(w, me) == "old"
    me.born = w.tick - me.genome["lifespan"]
    e.step()
    assert me.cause == "old age"


def test_out_of_the_world_it_gets_older_too():
    w, e, me = scene(being())
    me.wood, age = 2, me.age(w)
    avatar.leave(w, e)
    assert "Robin" not in w.agents and avatar.state(w)["away"][0]["id"] == "Robin"
    for _ in range(5):
        e.step()
    assert avatar.enter(w, e, "robin", 5, 5) is None
    back = w.agents["Robin"]
    assert back is me and back.age(w) == age + 5 and back.wood == 2 and (back.x, back.y) == (50, 50) and not w.away
    # Another time of day makes nobody older, and at the end of its life it doesn't come back.
    avatar.leave(w, e)
    leap(w, 3.0)
    assert me.age(w) == age + 5
    w.tick = me.born + int(me.genome["lifespan"]) + 1
    gone = avatar.state(w)
    assert gone["away"] == [] and gone["died"]["id"] == "Robin" and gone["died"]["cause"] == "old age"
    assert "choose a name" in avatar.enter(w, e, "Robin", 50, 50) and avatar.enter(w, e, "Kim", 50, 50) is None


def test_it_begins_just_old_enough_for_everything_and_gets_older():
    for tick in (0, 5000):
        w, e, _ = scene()
        avatar.leave(w, e)
        w.tick = tick
        assert avatar.enter(w, e, "Kim", 50, 50) is None
        me = w.agents["Kim"]
        assert not not_yet(w, me) and not_ready_because(w, me) is None
        me.born += 2  # two ticks younger, and it couldn't have children yet
        assert not_ready_because(w, me) == "your body is not ready yet"
        me.born -= 2
        age = me.age(w)
        e.step()
        assert me.age(w) == age + 1


def test_it_sleeps_until_it_is_rested_or_something_wakes_it():
    a = being(x=52)
    w, e, me = scene(a)
    me.tired = 8.0
    avatar.command(w, e, {"do": "act", "action": "sleep"})
    e.step()
    assert avatar.state(w)["asleep"] >= 1 and avatar.state(w)["waits"]
    for what in ({"do": "say", "text": "Hello"}, {"do": "walk", "x": 55, "y": 50}, {"do": "act", "action": "wait"}):
        assert avatar.command(w, e, what) == "you are asleep"
    assert "Get up" not in labels(w, me, who="Robin")
    # Not by leaving and coming back either.
    avatar.leave(w, e)
    avatar.enter(w, e, "Robin", 50, 50)
    assert me.is_sleeping(w.tick)
    do(w, e, a, "say", text="Robin, wake up!")
    assert not me.is_sleeping(w.tick) and "asleep" not in avatar.state(w)
    assert avatar.command(w, e, {"do": "say", "text": "I am awake"}) is None


def test_a_child_takes_two_who_agree():
    a = being(x=51, energy=9000)
    a.born = -4000
    w, e, me = scene(a)
    me.energy = 9000
    click(w, e, labels(w, me, who="A1")["Have a child together"])
    assert "Robin wants to have a child with you" in a.results[-1] and a.wake
    do(w, e, a, "reproduce", "Robin", child="Bimbo")
    child = w.agents["Bimbo"]
    assert child.parents == ["A1", "Robin"] and not child.human and child.wake and me.children == ["Bimbo"]
    assert me.energy < 9000 - 2600 and next(ev for ev in e.events if ev["kind"] == "born")["of_visitor"]
    assert labels(w, me, who="A1")["Have a child together"]["why"] == "your body needs more time since the last child"


def test_it_can_agree_to_a_child_and_name_it():
    a = being(x=51, energy=9000)
    a.born = -4000
    w, e, me = scene(a)
    do(w, e, a, "reproduce", "Robin")
    assert avatar.state(w)["wishes"] == ["A1"]
    option = labels(w, me, who="A1")["Agree to have a child"]
    assert option["ask"]["field"] == "child"
    click(w, e, option, child="Tilli")
    assert w.agents["Tilli"].parents == ["Robin", "A1"] and avatar.state(w)["wishes"] == []


def test_lightning_from_the_sky_may_strike_it_too():
    w, e, me = scene(**{"life.max_population": 0})
    e.step()
    assert me.cause == "struck from the sky"


def test_the_menu_of_a_plant_is_what_can_be_done_with_it():
    w, e, me = scene()
    w.veg[50, 53], w.food[50, 53] = Veg.BERRY, 0.5
    assert labels(w, me, 53, 50)["Eat"]["why"] == "you are full"  # founders begin with all they can hold
    me.energy = 6000
    menu = avatar.options(w, {"x": 53, "y": 50})
    assert menu["title"] == "Berry bush" and [o["label"] for o in menu["options"]][:2] == ["Eat", "Pick some"]
    before = me.energy
    click(w, e, menu["options"][0])
    assert me.energy > before and "you eat 0.50 berries" in me.results[-1] and steps(me.x - 53, me.y - 50) == 1
    assert "Eat" not in labels(w, me, 53, 50)  # there is nothing left on it


def test_the_menu_follows_what_one_carries():
    w, e, me = scene()
    me.axe = 0
    w.veg[50, 52], w.growth[50, 52] = Veg.TREE, 1.0
    click(w, e, labels(w, me, 52, 50)["Break off wood"])
    assert me.wood == 1 and "tree" in me.results[-1]
    me.axe = 5
    assert "Cut wood with the axe" in labels(w, me, 52, 50)
    assert set(labels(w, me, who="Robin")) == {"Make", "Sleep", "Call for help", "Put down"}
    ground = labels(w, me, 48, 48)
    assert avatar.options(w, {"x": 48, "y": 48})["plain"] and {"Walk here", "Build a shelter here", "Light a campfire here", "Dig a ditch here"} <= set(ground)
    click(w, e, ground["Light a campfire here"])
    assert w.campfire[48, 48] > 0 and steps(me.x - 48, me.y - 48) == 1  # beside it, not in it
    y, x = (int(v[0]) for v in w.campfire.nonzero())
    me.wood = 1
    assert avatar.options(w, {"x": x, "y": y})["title"] == "Campfire" and "Put wood on it" in labels(w, me, x, y)
    me.wood = 0
    assert labels(w, me, x, y)["Put wood on it"] == {"label": "Put wood on it", "why": "you have no wood, in your hands or close by"}
    w.campfire[y, x], w.cold_fire[y, x] = 0, 100
    assert "act" in labels(w, me, x, y)["Light it again"]  # there is still wood in it


def test_what_one_cannot_carry_any_more_stays_in_the_menu_and_says_why():
    bob = being("Bob", 51, 50, wood=2, axe=3, carrying=[{"kind": "fish", "food": 0.5}])
    w, e, me = scene(bob)
    w.veg[50, 53], w.growth[50, 53] = Veg.TREE, 1.0
    w.veg[50, 54], w.food[50, 54] = Veg.BERRY, 1.0
    w.under[0, 50, 55], w.under[0, 50, 56] = Mat.CLAY, Mat.ORE
    w.water[50, 57] = 1.0
    w.structure[50, 58], w.structure_state[50, 58] = 1, 1.0
    for i, (kind, n) in enumerate({"wood": 2, "axe": 9, "metal": 1, "fish": 0.5, "grain seeds": 3}.items()):
        w.lying[f"x{i}"] = {"id": f"x{i}", "kind": kind, "x": 40 + i, "y": 50, "tick": 0, "amount": n}
    spots = {53: "Break off wood", 54: "Pick some", 55: "Dig up clay", 56: "Dig out metal", 57: "Take water", 58: "Take a piece apart", 40: "Pick up 2 wood", 41: "Pick up the axe", 42: "Pick up 1 metal", 43: "Pick up 0.50 fish"}
    for x, label in spots.items():
        assert "act" in labels(w, me, x, 50)[label], label  # there is still room for all of it
    me.wood, me.axe, me.metal, me.clay, me.water = 8, 5, 3, 4, w.cfg["agents"]["max_water"]
    me.carrying = [{"kind": "berries", "food": food_room(w, me)}]
    spots[53] = "Cut wood with the axe"
    why = {x: labels(w, me, x, 50)[label] for x, label in spots.items()}
    assert not any("act" in o for o in why.values())
    assert why[53]["why"] == why[40]["why"] == why[58]["why"] == "you carry 8 wood, as much as you can"
    assert why[41]["why"] == "you have an axe already" and why[42]["why"] == "you carry 3 metal, as much as you can" and why[55]["why"] == "you carry 4 clay, as much as you can"
    assert why[57]["why"] == "you carry as much water as you can" and why[54]["why"] == why[43]["why"] and why[54]["why"].endswith(" food, as much as you can")
    assert "act" in labels(w, me, 44, 50)["Pick up 3 grain seeds"]  # seeds weigh nothing
    # What others have, and what they can't take.
    stealing = {o["label"]: o["why"] for o in labels(w, me, who="Bob")["Steal"]["options"]}
    assert stealing["the axe"] == "you have an axe already" and stealing["2 wood"] == "you carry 8 wood, as much as you can"
    giving = {o["label"]: o for o in labels(w, me, who="Bob")["Give"]["options"]}
    assert giving["the axe"]["why"] == "Bob has an axe already" and "act" in giving["2 wood"]
    click(w, e, {"act": {"action": "take", "x": 53, "y": 50, "target": "tree"}})  # nor does it work without the menu
    assert me.wood == 8 and w.growth[50, 53] == 1.0


def test_the_menu_says_why_the_last_piece_of_a_tree_stays():
    w, e, me = scene()
    w.veg[50, 52] = Veg.TREE
    entry = lambda grown: (w.growth.__setitem__((50, 52), grown), labels(w, me, 52, 50))[1]
    assert "act" in entry(0.4)["Break off wood"]
    assert entry(0.2)["Break off wood"]["why"] == "you need an axe to get more wood from this tree"
    assert entry(0.1)["Break off wood"]["why"] == "it is too small to give any wood"
    me.axe = 3
    assert "act" in entry(0.2)["Cut wood with the axe"]


def test_the_menu_says_what_it_takes_to_make_something():
    w, e, me = scene()
    make = lambda: {o["label"]: o for o in labels(w, me, who="Robin")["Make"]["options"]}
    assert make()["An axe"]["why"] == "it takes 1 metal and 1 wood; you have no metal and no wood, in your hands or right beside you"
    assert make()["A clay pot"]["why"] == "it takes 2 clay; you have no clay, in your hands or right beside you"
    me.wood, me.clay = 2, 1
    assert make()["A pickaxe"]["why"] == "it takes 1 metal and 1 wood; you have no metal, in your hands or right beside you" and "act" in make()["A spear"]
    assert make()["A clay pot"]["why"] == "it takes 2 clay; you have 1 clay, in your hands or right beside you"
    me.clay, me.metal = 2, 1
    assert make()["A clay pot"]["why"] == "you have to be right beside a burning campfire"
    click(w, e, make()["An axe"])
    assert (me.axe, me.wood, me.metal) == (w.cfg["axe"]["lasts"], 1, 0) and make()["An axe"]["why"] == "you have an axe already"


def test_ones_own_sight_doesnt_limit_what_one_can_do_as_the_person_sees_everything():
    from tonglands.systems import deer as herds
    w, e, me = scene()
    w.deer, me.spears = {}, 1
    me.genome["sight"], me.genome["speed"] = 20, 1.0
    herds._add(w, 80, 50, 1, born=0, lifespan=15000)
    animal = next(iter(w.deer.values()))
    w.time_of_day = 0.0  # midnight, and it is far beyond what one sees even by day
    menu = labels(w, me, who=animal.id)
    assert list(menu) == ["Hunt", "Walk here"] and "why" not in menu["Hunt"]
    assert click(w, e, menu["Hunt"]) is None and me.x > 50
    walk(w, e, 40)  # it doesn't lose sight of it on the way, but gets as close as its spear needs
    assert steps(80 - me.x, 50 - me.y) <= 6 and not any("lose sight" in r for r in me.results)
    # The others still can only go after what they see.
    herds._add(w, 80, 90, 1, born=0, lifespan=15000)
    other = list(w.deer.values())[-1]
    a = w.agents["A1"] = Agent(id="A1", x=50, y=90, energy=5000, wake=False, results=deque(maxlen=50))
    a.targets = {other.id: ("animal", 80, 90, other.id)}
    apply_decision(w, e, a, {"thought": "", "action": "attack", "target": other.id})
    step_plan(w, e, a)
    assert "you lose sight of" in a.results[-1]


def test_it_fetches_water_from_however_far_away():
    w, e, me = scene()
    w.time_of_day, me.water = 0.0, 0.0
    w.tended[50, 52], w.veg[50, 52] = 1.0, Veg.GRAIN
    assert "Water it" not in labels(w, me, 52, 50)  # there is none in the whole world
    w.water[50, 95] = 1.0
    w.water[50, 10] = 1.0  # nearer, on the other side
    assert "act" in labels(w, me, 52, 50)["Water it"] and me.targets["w1"] == ("cell", 10, 50)


def test_the_menu_offers_to_plant_seeds_and_what_one_could_eat():
    w, e, me = scene()
    me.carrying = [{"kind": "grain", "food": 1.0}, {"kind": "roots", "food": 0.1}, {"kind": "meat", "food": 1.0}]
    me.seeds.clear()
    me.add_seeds("berry", 2, None)
    menu = lambda: json.dumps(avatar.options(w, {"x": 52, "y": 50})["options"])
    assert "Berry seeds" in menu() and "Grain, instead of eating it" in menu()
    assert "Roots, instead" not in menu() and "Meat, instead" not in menu()  # too few for a single plant, and no plant at all
    me.add_seeds("grain", 2, None)
    assert "Grain seeds" in menu() and "Grain, instead" not in menu()  # they cost no meal


def test_whoever_speaks_to_a_person_names_it_only_once():
    a, b = being(), being("A2", 51, 51)
    w, e, me = scene(a, b)
    for text in ("@Robin please teach me how to build a clay pot.", "I wonder what Robin has in mind.", "@A2 @Robin come here, Robin!"):
        do(w, e, a, "say", text=text)
    assert [ev["to"] for ev in e.events if ev["kind"] == "said"] == [["Robin"], ["Robin"], ["A2", "Robin"]]
    assert b.heard[0]["to"] == "Robin"  # not "Robin and Robin"


def test_who_can_hear_one_is_known_before_one_speaks():
    corner, beyond, over = being("Bob", 58, 58), being("Cid", 59, 50), being("Dot", 42, 45)
    w, e, me = scene(corner, beyond, over)
    state = avatar.state(w)
    assert state["hearing"] == w.cfg["agents"]["hearing"] == 8 and sorted(state["near"]) == ["Bob", "Dot"]  # also in the corner of the square
    assert avatar.command(w, e, {"do": "say", "text": "Hello!"}) is None
    e.step()
    assert sorted(next(ev for ev in e.events if ev["kind"] == "said" and ev["agent"] == "Robin")["heard_by"]) == ["Bob", "Dot"]


def test_it_walks_to_where_one_wants_something_put_down():
    w, e, me = scene()
    assert not any(o.startswith("Put down here") for o in labels(w, me, 58, 50))  # empty hands
    me.wood, me.pickaxe, me.spears, me.pots = 3, 7, 1, [{"id": "pot1", "holds": [], "by": "Robin", "quality": 0.0}]
    there = lambda x: {o["label"]: o for o in labels(w, me, x, 50)["Put down here"]["options"]}
    assert list(there(58)) == ["3 wood", "a spear", "the pickaxe", "the pot"]
    click(w, e, there(58)["3 wood"])
    assert me.wood == 0 and [(t["kind"], t["x"], t["y"]) for t in w.lying.values()] == [("wood", 58, 50)]
    assert steps(me.x - 58, me.y - 50) == 1 and "you put 3 wood on the ground there" in me.results[-1]
    click(w, e, there(58)["the pickaxe"])  # onto a cell where something lies already
    click(w, e, there(45)["the pot"])
    assert sorted((t["kind"], t["x"]) for t in w.lying.values()) == [("pickaxe", 58), ("pot", 45), ("wood", 58)] and not me.pots and not me.pickaxe
    click(w, e, labels(w, me, 49, 50)["Put down here a spear"])
    assert [(s["x"], s["y"]) for s in w.spears.values()] == [(49, 50)] and me.spears == 0
    # Not into water, a fire or a tree; in a shelter it is kept.
    me.wood = 2
    w.water[50, 40], w.campfire[50, 41], w.veg[50, 42], w.shelter[50, 43] = 1.0, 100, Veg.TREE, 1.0
    for x in (40, 41, 42, 43):
        assert not any(o.startswith("Put down here") for o in labels(w, me, x, 50)), x
    assert "Keep here 2 wood" in labels(w, me, 43, 50)


def test_whoever_is_in_a_shelter_can_still_do_everything_with_it():
    bob = being("Bob", 52, 50)
    w, e, me = scene(bob)
    w.shelter[50, 50] = w.shelter[50, 52] = 0.4
    assert labels(w, me, who="Robin")["Build on the shelter with your wood"]["why"] == "you have no wood, in your hands or close by, and it takes 5 more"
    me.wood = 2
    click(w, e, labels(w, me, who="Robin")["Build on the shelter with your wood"])
    assert 0.6 < w.shelter[50, 50] < 0.7 and me.wood == 0
    w.stores[(50, 50)] = [{"kind": "stone", "amount": 3, "by": ["Robin"]}]
    click(w, e, labels(w, me, who="Robin")["Take out of the shelter 3 stone"])
    assert me.stone == 3
    click(w, e, labels(w, me, who="Robin")["Keep in the shelter 3 stone"])
    assert me.stone == 0 and w.stores[(50, 50)][0]["amount"] == 3
    # Somebody else sits in one: a click there finds them, and the shelter through them.
    me.wood = 1
    its = {o["label"]: o for o in labels(w, me, who="Bob")["The shelter"]["options"]}
    click(w, e, its["Build on it with your wood"])
    assert w.shelter[50, 52] > 0.5 and me.wood == 0
    w.shelter[:] = 0
    assert "The shelter" not in labels(w, me, who="Bob") and not any("shelter" in o for o in labels(w, me, who="Robin"))


def test_a_shelter_can_be_built_on_and_the_menu_says_what_is_missing():
    w, e, me = scene()
    me.wood = 3
    click(w, e, labels(w, me, 53, 50)["Build a shelter here"])
    entry = lambda: labels(w, me, 53, 50).get("Build on it with your wood")
    assert me.wood == 0 and w.shelter[50, 53] > 0
    assert entry()["why"] == "you have no wood, in your hands or close by, and it takes 5 more" and "act" not in entry()
    me.wood, me.x = 8, 45  # from further away
    click(w, e, entry())
    assert w.shelter[50, 53] >= 0.98 and me.wood > 0 and entry() is None  # there is nothing left to do


def test_water_to_drink_from_for_fields_and_to_fish_in():
    w, e, me = scene()
    w.water[50, 53] = 2.0
    menu = labels(w, me, 53, 50)
    assert {"Take water", "Fish"} <= set(menu)
    click(w, e, menu["Take water"])
    assert me.water > 0.1
    click(w, e, labels(w, me, 53, 50)["Fish"])
    assert me.plan["kind"] == "fish"
    for _ in range(w.cfg["agents"]["fish_ticks"] + 1):
        e.step()
    assert me.plan is None  # it takes its time, like for everybody


def test_the_menu_of_a_being():
    a = being(x=51, wood=2, knows=["fire"])
    w, e, me = scene(a)
    me.carrying, me.knows, me.axe = [{"kind": "berries", "food": 0.5}], ["fire", "farming"], 0
    menu = labels(w, me, who="A1")
    assert menu["Talk"]["talk"] == "A1" and {"Give 0.50 berries", "Teach about farming", "Attack"} <= set(menu)
    deal = menu["Offer a trade get 2 wood"]["options"] if "Offer a trade get 2 wood" in menu else menu["Offer a trade"]["options"][0]["options"]
    click(w, e, deal[0])
    assert "Robin offers you 0.50 berries for 2 wood" in a.results[-1]
    click(w, e, menu["Teach about farming"])
    assert me.plan["kind"] == "teach"
    a.alive, a.died = False, w.tick
    assert [*labels(w, me, who="A1")] == ["Take what A1 carried"]


def test_what_lies_about_and_what_runs():
    w, e, me = scene()
    lies = belongings.put(w, "wood", 2, 52, 50)
    x, y = lies["x"], lies["y"]
    click(w, e, labels(w, me, x, y)["Pick up 2 wood"])
    assert me.wood == 2 and not w.lying
    next_tick(w)
    assert avatar.command(w, e, {"do": "act", "action": "take", "id": "wood99"}) == "that is no longer there"


def test_others_can_teach_it():
    a = being(x=51, knows=["fire", "farming"])
    w, e, me = scene(a, **{"agents.lesson_ticks": 3})
    me.knows = ["fire"]
    do(w, e, a, "teach", "Robin", text="farming")
    for _ in range(4):
        e.step()
    assert "farming" in me.knows


def test_the_world_takes_its_time_while_a_person_is_in_it():
    w, e, me = scene()
    e.speed = 0
    assert e.interval() == 1 / w.cfg["agents"]["person_pace"]
    e.speed = 0.5
    assert e.interval() == 2.0
    e.speed = 0
    avatar.leave(w, e)
    assert e.interval() == 0


def test_nobody_watches_and_it_leaves(monkeypatch):
    monkeypatch.setattr("tonglands.host.AVATAR_ALONE", 0.3)

    async def run():
        world = generate(load(overrides={"world.width": 64, "world.height": 64, "agents.count": 0}))
        client = TestClient(TestServer(make_app(Engine(world, SYSTEMS))))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            await ws.send_str(json.dumps({"type": "avatar", "do": "enter", "name": "Robin", "x": 10, "y": 10}))
            await asyncio.sleep(0.6)
            assert avatar.avatar_of(world)  # somebody watches
            await ws.close()
            await asyncio.sleep(0.8)
            assert not avatar.avatar_of(world) and "Robin" in world.away
        finally:
            await client.close()

    asyncio.run(run())


def test_an_avatar_from_an_old_save_gets_a_body():
    w, e, me = scene()
    me.genome, me.energy, me.knows = {"speed": 1.0, "lifespan": 10**9, "sight": 20}, 1e6, None
    avatar.make_mortal(w)
    assert me.energy == 10000 and me.genome["lifespan"] <= 20000 and len(me.knows) == 3


def test_away_ones_are_saved(tmp_path):
    w, e, me = scene()
    avatar.leave(w, e)
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    assert saves.read(tmp_path / "a.npz", w.cfg).world.away["Robin"].genome == me.genome


def test_no_mind_thinks_for_it_and_the_world_does_not_wait_for_it():
    a = being()
    w, e, me = scene(a)
    rt = AgentRuntime(e, llm=None)
    me.wake = True
    assert not rt.busy(w)
    a.wake = True
    assert rt.busy(w)


def test_visits_are_marked_in_the_reports():
    w, e, me = scene(being())
    avatar.command(w, e, {"do": "say", "text": "Hello"})
    assert facts(list(e.events)).startswith("Visit: Robin")
    material = Chronicler(e).material(w)[0]
    assert "Robin is steered by the builder" in material and "Living now: 2" in material
    avatar.command(w, e, {"do": "leave"})
    assert "Robin" not in w.agents and not avatar.state(w)["here"]


def test_names_and_double_entry():
    w, e, me = scene()
    assert "already" in avatar.enter(w, e, "Kim", 5, 5)
    avatar.leave(w, e)
    for bad in ("", "x", "A1", "NW", "water", "two words"):
        assert "choose a name" in avatar.enter(w, e, bad, 5, 5)


def test_through_the_server():
    async def run():
        world = generate(load(overrides={"world.width": 64, "world.height": 64, "agents.count": 0}))
        client = TestClient(TestServer(make_app(Engine(world, SYSTEMS))))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")
            await ws.send_str(json.dumps({"type": "avatar", "do": "enter", "name": "Robin", "x": 10, "y": 10}))
            while True:
                msg = await asyncio.wait_for(ws.receive(), timeout=10)
                if msg.type == aiohttp.WSMsgType.TEXT and json.loads(msg.data)["type"] == "avatar":
                    break
            assert json.loads(msg.data)["id"] == "Robin"
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_while_the_world_is_paused_nothing_happens_but_one_can_choose_what_comes_next():
    async def run():
        world = generate(load(overrides={"world.width": 64, "world.height": 64, "agents.count": 0, "deer.enabled": False, "wolves.enabled": False}))
        engine = Engine(world, SYSTEMS)
        client = TestClient(TestServer(make_app(engine)))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")

            async def ask(**what):
                await ws.send_str(json.dumps({"type": "avatar", **what}))
                while True:
                    msg = await asyncio.wait_for(ws.receive(), timeout=10)
                    if msg.type == aiohttp.WSMsgType.TEXT and (m := json.loads(msg.data))["type"] == "avatar":
                        return m

            engine.running = False
            await ask(do="enter", name="Robin", x=30, y=30)
            me = avatar.avatar_of(world)
            assert me is not None
            at, energy = (me.x, me.y), me.energy
            for what in ({"do": "walk", "x": at[0] + 6, "y": at[1]}, {"do": "say", "text": "hello", "label": "Say hello"}, {"do": "take", "what": "food"}, {"do": "accept", "from": "A1"}, {"do": "act", "action": "sleep", "label": "Sleep"}):
                assert "problem" not in await ask(**what)
            await asyncio.sleep(0.4)
            assert avatar.state(world)["next"] == "Say hello, then Sleep"
            assert (me.x, me.y) == at and me.energy == energy and me.plan is None and not any(e["kind"] == "said" for e in engine.events)
            # Nor does a walk go on that was begun before.
            me.plan = {"kind": "move", "x": at[0] + 6, "y": at[1]}
            engine.waiting = True
            await asyncio.sleep(0.4)
            assert (me.x, me.y) == at
            me.plan = None
            # When it goes on, the words come first and then, a tick later, the deed.
            engine.speed, engine.running = 1, True
            await asyncio.sleep(0.3)
            assert [e["text"] for e in engine.events if e["kind"] == "said"] == ["hello"] and not me.is_sleeping(world.tick)
            await asyncio.sleep(1.8)
            assert me.is_sleeping(world.tick) and avatar.state(world)["next"] == ""
            engine.running = False
            while (told := await ask(do="leave"))["here"]:  # it is also told without asking
                pass
            assert "problem" not in told and avatar.avatar_of(world) is None
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_water_can_be_given_and_poured():
    a = being(x=51)
    w, e, me = scene(a)
    me.water = 1.0
    avatar.command(w, e, {"do": "give", "to": "A1", "what": "water"})
    assert a.water == 1.0 and me.water == 0 and "Robin gives you 1.0 water" in a.results[-1]
    me.water = 1.0
    next_tick(w)
    avatar.command(w, e, {"do": "give", "to": "A1", "what": "water"})
    assert "A1 can't carry more water" in me.results[-1] and me.water == 1.0
    w.veg[50, 53], w.tended[50, 53], w.growth[50, 53], w.soil[:] = Veg.GRAIN, 0.5, 0.5, 0.0
    next_tick(w)
    avatar.command(w, e, {"do": "pour"})
    walk(w, e)
    assert me.water == 0 and "the soil of 1 planted plant" in " ".join(me.results)
    do(w, e, a, "give", "Robin", text="water")  # agents can, too
    assert me.water == 1.0


def test_a_person_digs_exactly_where_they_point_and_nowhere_on_the_way():
    w, e, me = scene(**{"agents.enabled": False})
    w.elev[:], w.under[:] = 10.0, Mat.SOIL  # where clay shows, the menu says so instead
    dig = lambda x, y: next(o for o in avatar.options(w, {"x": x, "y": y})["options"] if o["label"] == "Dig a ditch here")
    for x, y in ((57, 53), (57, 54), (56, 50)):
        before = w.top.copy()
        next_tick(w)
        assert avatar.command(w, e, {"do": "act", **dig(x, y)["act"]}) is None
        walk(w, e)
        dug = [(int(a), int(b)) for b, a in zip(*(w.top - before).nonzero())]
        assert dug == [(x, y)] and w.top[y, x] == before[y, x] + 1
        assert steps(me.x - x, me.y - y) == 1 and me.plan is None
    assert "you dig a ditch 1 step to the" in me.results[-1]
    assert any(r.endswith("you arrive at the place to dig") for r in me.results) and not any("already next to" in r for r in me.results)
    # Right beside it, it needn't walk; and one can go deeper, until it is deep enough.
    at = (me.x, me.y)
    for _ in range(int(w.cfg["ground"]["max_depth"]) - 1):
        next_tick(w)
        avatar.command(w, e, {"do": "act", **dig(56, 50)["act"]})
    assert w.top[50, 56] == w.cfg["ground"]["max_depth"] and (me.x, me.y) == at
    assert dig(56, 50)["why"] == "A ditch that is as deep as you can dig is in the way"


def test_where_there_is_no_way_to_nothing_is_dug():
    w, e, me = scene(**{"agents.enabled": False})
    w.elev[:] = 10.0
    w.water[:, 53:55] = 3.0
    w.water[:, 20:22] = 3.0
    act = next(o for o in avatar.options(w, {"x": 57, "y": 50})["options"] if o["label"] == "Dig a ditch here")["act"]
    avatar.command(w, e, {"do": "act", **act})
    walk(w, e, 400)
    assert not w.top.any()


def every_deed(options):
    for o in options:
        yield from every_deed(o["options"]) if "options" in o else [o] if "act" in o else []


def things_far_away():
    """A world with one of everything 9 steps from Robin, and the cells they are in."""
    w, e, me = scene(**{"agents.enabled": False, "weather.rain_per_day": 0.0})
    w.elev[:], w.under[:] = 10.0, Mat.SOIL
    me.energy, me.wood, me.water, me.axe, me.clay = 6000, 3, 0.5, 5, 0
    me.carrying = [{"kind": "berries", "food": 0.3}]
    me.seeds = {"grain": {"amount": 3.0, "genome": {"yield": 1.0, "drought": 0.3, "speed": 1.0}}}
    at = {name: (59, 42 + 2 * i) for i, name in enumerate(("ground", "tree", "berries", "water", "wall", "campfire", "cold", "shelter", "wood"))}
    x, y = at["tree"]
    w.veg[y, x], w.growth[y, x] = Veg.TREE, 1.0
    x, y = at["berries"]
    w.veg[y, x], w.food[y, x] = Veg.BERRY, 0.5
    x, y = at["water"]
    w.water[y, x] = 2.0
    x, y = at["wall"]
    put_up(w, x, y, WALL)
    x, y = at["campfire"]
    w.fireplace[y, x], w.campfire[y, x] = True, 50
    x, y = at["cold"]
    w.fireplace[y, x], w.cold_fire[y, x] = True, 50
    x, y = at["shelter"]
    w.shelter[y, x] = 0.5
    w.stores[(x, y)] = [{"kind": "berries", "amount": 1.0, "by": ["Robin"]}, {"kind": "wood", "amount": 2, "by": ["Robin"]}]
    lies = belongings.put(w, "wood", 2, *at["wood"])
    at["wood"] = (lies["x"], lies["y"])
    return w, e, me, at


def test_whatever_one_does_to_a_cell_one_walks_there_first():
    """Every entry of every menu: nothing in the world changes until it is there, and then something happens at that cell."""
    _, _, _, at = things_far_away()
    todo = [(name, i, o["label"]) for name, cell in at.items() for i, o in enumerate(every_deed(avatar.options(things_far_away()[0], {"x": cell[0], "y": cell[1]})["options"])) if not o["label"].startswith("Swim")]  # that is no walk: test_boats.py
    assert len(todo) > 20
    look = lambda w, me: (w.veg.sum(), w.top.sum(), w.water.sum(), w.structure.sum(), w.fireplace.sum(), w.campfire.sum(), w.shelter.sum(), w.food.sum(), w.tended.sum(), len(w.lying), sum(i["amount"] for kept in w.stores.values() for i in kept), me.wood, me.water, len(me.carrying))
    for name, i, label in todo:
        w, e, me, at = things_far_away()
        x, y = at[name]
        option = list(every_deed(avatar.options(w, {"x": x, "y": y})["options"]))[i]
        assert option["label"] == label
        before = look(w, me)
        assert avatar.command(w, e, {"do": "act", **option["act"]}) is None
        for _ in range(80):
            away = steps(me.x - x, me.y - y)
            assert away <= 2 or look(w, me) == before, (name, label, away)
            walk(w, e, 1)
        assert steps(me.x - x, me.y - y) <= 1, (name, label, me.results)
        assert look(w, me) != before or label in ("Fish", "Sleep here"), (name, label, me.results)


def test_what_one_builds_stands_on_the_very_cell():
    for label, where in (("Build a wall here", "structure"), ("Light a campfire here", "fireplace"), ("Build a shelter here", "shelter"), ("Dig a ditch here", "top")):
        w, e, me = scene(**{"agents.enabled": False})
        w.elev[:], w.under[:], me.wood = 10.0, Mat.SOIL, 3
        w.shelter[52, 58] = 1.0  # another one close by is left as it is
        before = getattr(w, where).copy()
        click(w, e, labels(w, me, 57, 53)[label])
        changed = [(int(a), int(b)) for b, a in zip(*(getattr(w, where) != before).nonzero())]
        assert changed == [(57, 53)], (label, me.results)
    assert w.structure.sum() == 0


def test_the_seed_goes_into_the_cell_one_points_at():
    w, e, me = scene(**{"agents.enabled": False, "skills.sprout": 1.0})
    w.elev[:], w.under[:] = 10.0, Mat.SOIL
    me.seeds = {"grain": {"amount": 1.0, "genome": {"yield": 1.0, "drought": 0.3, "speed": 1.0}}}
    click(w, e, next(o for o in every_deed(avatar.options(w, {"x": 57, "y": 53})["options"]) if "grain" in o["label"].lower() or "seed" in o["label"].lower()))
    assert w.veg[53, 57] == Veg.GRAIN, me.results


def test_where_no_fire_can_burn_the_menu_says_so():
    w, e, me = scene()
    w.elev[:], me.wood = 10.0, 1
    w.damp[50, 53] = 1.0
    assert labels(w, me, 53, 50)["Light a campfire here"].get("why") == "it is too wet here to light a fire"


def test_it_is_seen_to_arrive_before_it_sets_to_work():
    """The picture is a little behind: without a moment's pause the wood would be gone before one sees it at the tree."""
    w, e, me, at = things_far_away()
    x, y = at["tree"]
    avatar.command(w, e, {"do": "act", **labels(w, me, x, y)["Cut wood with the axe"]["act"]})
    had, still = me.wood, 0
    while steps(me.x - x, me.y - y) > 1:
        assert not avatar.advance(w, e)  # between the ticks it gets no further
        walk(w, e, 1)
    while me.wood == had and still < 80:
        avatar.advance(w, e)  # but it needn't wait for the next one to set to work
        still += 1
    assert me.wood > had and 5 <= still <= 8


def said(e):
    return [ev["text"] for ev in e.events if ev["kind"] == "said"]


def test_one_deed_a_tick_and_the_next_one_is_kept():
    w, e, me = scene(**{"agents.enabled": False})
    cost, before = w.cfg["agents"]["deed_cost"], me.energy
    assert not avatar.state(w)["waits"]
    for words in ("one", "two", "three"):
        assert avatar.command(w, e, {"do": "say", "text": words, "label": f"Say {words}"}) is None
    assert said(e) == ["one"] and me.energy == before - cost  # what waits costs nothing yet
    assert avatar.state(w, ["B", "A"])["waits"] and avatar.state(w, ["B", "A"])["awaited"] == ["A", "B"] and avatar.state(w)["next"] == "Say three"
    assert avatar.take_turn(w, e) == (False, None)  # the same tick still
    w.tick += 1
    assert avatar.take_turn(w, e) == (True, None) and said(e) == ["one", "three"]  # the last word counts
    assert me.energy == before - 2 * cost and avatar.state(w)["waits"] and avatar.state(w)["next"] == ""
    avatar.command(w, e, {"do": "say", "text": "four"})
    avatar.command(w, e, {"do": "forget"})
    w.tick += 1
    assert avatar.take_turn(w, e) == (False, None) and len(said(e)) == 2 and not avatar.state(w)["waits"]


def test_it_can_walk_while_it_waits_but_does_nothing_there():
    w, e, me, at = things_far_away()
    x, y = at["tree"]
    avatar.command(w, e, {"do": "say", "text": "I get some wood."})
    avatar.command(w, e, {"do": "act", **labels(w, me, x, y)["Cut wood with the axe"]["act"], "label": "Cut wood with the axe"})
    had, energy = me.wood, me.energy
    walk(w, e, 100)
    assert steps(me.x - x, me.y - y) == 1 and me.wood == had
    assert avatar.state(w)["next"] == "Cut wood with the axe" and not avatar.advance(w, e)  # nothing to show anew
    w.tick += 1
    walk(w, e, 2)
    assert me.wood > had and me.energy == energy and avatar.state(w)["next"] == ""
    # Walking off, it thinks better of a deed, but not of what it wants to say.
    avatar.command(w, e, {"do": "act", "action": "sleep"})
    avatar.command(w, e, {"do": "walk", "x": 50, "y": 50})
    assert me.next_deed is None
    avatar.command(w, e, {"do": "say", "text": "Bye"})
    avatar.command(w, e, {"do": "walk", "x": 50, "y": 50})
    assert me.next_words["text"] == "Bye"


def test_what_has_become_impossible_meanwhile_costs_nothing():
    w, e, me = scene(**{"agents.enabled": False})
    w.elev[:], w.under[:] = 10.0, Mat.SOIL
    act = labels(w, me, 51, 50)["Dig a ditch here"]["act"]
    avatar.command(w, e, {"do": "say", "text": "Now I dig."})
    avatar.command(w, e, {"do": "act", **act, "label": "Dig a ditch here"})
    w.shelter[50, 51], energy = 1.0, me.energy
    w.tick += 1
    assert avatar.take_turn(w, e) == (True, "Dig a ditch here: that can't be done any more")
    assert me.energy == energy and not w.top.any() and not avatar.state(w)["waits"]


def test_everything_in_the_menus_can_wait_for_the_next_tick():
    w, e, me, at = things_far_away()
    for x, y in [*at.values(), (50, 50)]:
        for option in every_deed(avatar.options(w, {"x": x, "y": y})["options"]):
            assert choices.offered(w, me, json.loads(json.dumps({"do": "act", "label": option["label"], **option["act"]}))), option
    for option in every_deed(avatar.options(w, {"id": "Robin"})["options"]):
        assert choices.offered(w, me, {"do": "act", **option["act"]}), option


def test_one_is_told_for_whom_one_waits():
    a, b = being(), being(id="B1", x=54)
    w, e, me = scene(a, b)
    rt = AgentRuntime(e, llm=None)
    a.wake, b.wake = True, False
    assert list(rt.awaited(w)) == ["A1"] and rt.busy(w)
    a.wake = False
    assert list(rt.awaited(w)) == [] and not rt.busy(w)


def test_what_waits_is_saved(tmp_path):
    w, e, me = scene()
    for words in ("one", "two"):
        avatar.command(w, e, {"do": "say", "text": words})
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    back = saves.read(tmp_path / "a.npz", w.cfg).world.agents["Robin"]
    assert back.next_words == me.next_words == {"do": "say", "text": "two"} and back.acted == me.acted


def test_it_walks_with_the_ticks_and_not_while_the_others_think():
    async def run(speed, thinks=False):
        world = generate(load(overrides={"world.width": 64, "world.height": 64, "agents.count": 0, "deer.enabled": False, "wolves.enabled": False}))
        world.water[:], world.top[:], world.elev[:], world.veg[:], world.structure[:] = 0, 0, 10.0, Veg.GRASS, 0
        engine = Engine(world, SYSTEMS)
        engine.speed = speed
        client = TestClient(TestServer(make_app(engine)))
        await client.start_server()
        if thinks:
            engine.runtime.awaited = lambda world: iter(["Momo"])
        engine.running = True
        try:
            ws = await client.ws_connect("/ws")
            await ws.send_str(json.dumps({"type": "avatar", "do": "enter", "name": "Robin", "x": 30, "y": 30}))
            await asyncio.sleep(0.2)
            me = avatar.avatar_of(world)
            x, tick = me.x, world.tick
            await ws.send_str(json.dumps({"type": "avatar", "do": "walk", "x": x + 20, "y": me.y}))
            await asyncio.sleep(1.5)
            now = avatar.state(world)
            assert now["walks"] and now["waits"]
            await ws.close()
            return me.x - x, world.tick - tick
        finally:
            await client.close()

    async def all_of_them():
        return await asyncio.gather(run(1), run(0), run(0, thinks=True))

    slow, fast, thinking = asyncio.run(all_of_them())
    assert slow[0] <= 1 and 2 <= fast[0] <= fast[1] * 0.5, (slow, fast)
    assert thinking == (0, 0)


def test_one_can_stop_on_the_way():
    w, e, me = scene()
    avatar.command(w, e, {"do": "walk", "x": 60, "y": 50})
    walk(w, e, 8)
    at = me.x
    assert at > 50 and avatar.state(w)["walks"]
    avatar.command(w, e, {"do": "forget"})
    walk(w, e)
    assert me.x == at and not avatar.state(w)["walks"] and not avatar.state(w)["waits"]


def own(**settings):
    w, e, me = scene()
    w.agents.clear()
    w.cfg["avatar"] = settings
    problem = avatar.enter(w, e, "Kim", 50, 50)
    return w, e, w.agents.get("Kim"), problem


def test_a_person_can_set_the_body_of_their_own_being_and_of_nobody_else():
    usual = own()[2]
    w, e, me, _ = own(speed=1.5, lifespan=40000, sight=33.4, strength=2, talent_dig=3, fur_hue=0.67, start_energy=15000, max_energy=20000, axe=True, knows=["fishing", "hunting"])
    assert [me.genome[k] for k in ("speed", "lifespan", "sight", "strength", "talent_dig", "fur_hue")] == [1.5, 40000, 33, 2.0, 3.0, 0.67]
    assert me.axe == w.cfg["axe"]["lasts"] and me.knows == ["fishing", "hunting"] and me.energy == 15000
    assert not_ready_because(w, me) is None and not not_yet(w, me) and looks(w, me) == "grown"
    # The rest is as it would have been, and the others are as always.
    assert me.genome["capacity"] == usual.genome["capacity"] and me.genome["talent_fish"] == usual.genome["talent_fish"]
    other = being(energy=15000)
    assert appetite(w, other) == 0 and appetite(w, me) > 0
    me.energy = 20000
    assert appetite(w, me) == 0
    assert own(axe=False)[2].axe == 0 and own(knows=[])[2].knows == []


def test_a_slip_in_the_settings_of_ones_own_being_is_told():
    for settings, told in (({"sped": 1}, "sped means nothing. There are: speed"), ({"speed": "fast"}, "speed has to be a number above 0"), ({"speed": 0}, "above 0"), ({"fur_hue": 2}, "from 0 to 1"),
                           ({"axe": 1}, "true or false"), ({"knows": ["magic"]}, "some of these: shelters, houses, fire"), ({"max_energy": -1}, "0 for no limit"), ({"patience": 5}, "means nothing"), ({"lifespan": True}, "above 0")):
        w, e, me, problem = own(**settings)
        assert me is None and told in problem, (settings, problem)


def test_the_example_in_the_config_is_right():
    text = (ROOT / "config" / "default.toml").read_text().split("\n[avatar]\n")[1].split("\n[ablaze]\n")[0]
    lines = [m[1] for line in text.splitlines() if (m := re.match(r"(?:# )?(\w+ = .+)", line))]
    settings = tomllib.loads("\n".join(lines))
    genes = [g for g in load()["genes"] if g not in avatar.OF_A_MIND]
    assert set(settings) == {*genes, "start_energy", "max_energy", "axe", "pickaxe", "bow", "knows"}
    w, e, me, problem = own(**{**settings, "lifespan": settings["lifespan"] * load()["time"]["day_ticks"]})  # in the file it is in days
    assert problem is None and me.knows == ["fire", "farming"] and me.bow and me.arrows


def test_a_save_takes_ones_own_being_from_the_present_config(tmp_path):
    w, e, me = scene()
    w.cfg["avatar"] = {"speed": 0.5}
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    now = load()
    now["avatar"] = {"sight": 30}
    assert saves.read(tmp_path / "a.npz", now).world.cfg["avatar"] == {"sight": 30}


def test_the_config_is_read_again_when_one_steps_in(tmp_path):
    config = tmp_path / "my.toml"

    async def run():
        world = generate(load(overrides={"world.width": 64, "world.height": 64, "agents.count": 0}))
        client = TestClient(TestServer(make_app(Engine(world, SYSTEMS), config=config)))
        await client.start_server()
        try:
            ws = await client.ws_connect("/ws")

            async def enter(settings):
                config.write_text(DEFAULT_CONFIG.read_text().replace("\n[avatar]\n", f"\n[avatar]\n{settings}\n"))
                await ws.send_str(json.dumps({"type": "avatar", "do": "enter", "name": "Robin", "x": 30, "y": 30}))
                while True:
                    msg = await asyncio.wait_for(ws.receive(), timeout=10)
                    if msg.type == aiohttp.WSMsgType.TEXT and (m := json.loads(msg.data))["type"] == "avatar":
                        return m
            assert "can't be read" in (await enter("speed = = 1"))["problem"]
            assert "sped means nothing" in (await enter("sped = 1"))["problem"]
            assert (await enter("speed = 7"))["here"] and world.agents["Robin"].genome["speed"] == 0.7  # cells per hour, and per tick
            await ws.close()
        finally:
            await client.close()

    asyncio.run(run())


def test_a_message_and_a_deed_wait_side_by_side_during_a_pause():
    w, e, me = scene(**{"agents.enabled": False})
    w.elev[:], w.under[:] = 10.0, Mat.SOIL
    before, dig = me.energy, labels(w, me, 57, 50)["Dig a ditch here"]["act"]
    later = lambda **what: avatar.command(w, e, what, paused=True)
    assert later(do="walk", x=60, y=50, label="Walk there") is None and me.plan is None  # nor does it set out
    later(do="say", text="Hi", label="Say Hi")
    later(do="act", **dig, label="Dig a ditch here")  # instead of the walk
    later(do="say", text="Hello", label="Say Hello")  # instead of the other words
    assert avatar.state(w)["next"] == "Say Hello, then Dig a ditch here" and me.energy == before and not said(e)
    assert avatar.take_turn(w, e) == (True, None) and said(e) == ["Hello"]
    assert avatar.take_turn(w, e) == (False, None) and avatar.state(w)["next"] == "Dig a ditch here"
    w.tick += 1
    assert avatar.take_turn(w, e) == (True, None)
    walk(w, e)
    assert w.top[50, 57] == 1
    # Both can be taken back, and then the walk goes on that it was on.
    avatar.command(w, e, {"do": "walk", "x": 40, "y": 50})
    later(do="say", text="Bye")
    later(do="forget")
    assert me.next_words is None and avatar.walks(me)
    later(do="forget")
    assert not avatar.walks(me)


# ---------- saying no ----------

@pytest.mark.parametrize("what", ["child", "trade"])
def test_one_can_say_no_to_a_child_or_a_trade_or_leave_it_unanswered(what):
    def asked():
        a = being()
        w, e, me = scene(a)
        if what == "child":
            a.offers[me.id] = w.tick
        else:
            a.trades[me.id] = {"give": "wood", "want": "berries", "tick": w.tick}
        a.wake, a.wake_reasons = False, []
        return w, e, a, me

    key = {"child": "wishes", "trade": "offers"}[what]
    w, e, a, me = asked()
    before = me.energy
    assert avatar.state(w)[key]
    assert avatar.command(w, e, {"do": "decline", "from": "A1", "what": what}, paused=True) is None  # also while the world stands still
    assert not avatar.state(w)[key] and me.energy == before and me.acted != w.tick  # it is no deed
    assert a.wake and "Robin says no" in a.results[-1] and any(ev["kind"] == "declined" for ev in e.events)

    w, e, a, me = asked()
    avatar.command(w, e, {"do": "decline", "from": "A1", "what": what, "quiet": "quiet"})
    assert not avatar.state(w)[key] and not a.wake and not any("says no" in r for r in a.results)

    w, e, a, me = asked()  # too far away to hear it
    a.x = 30
    avatar.command(w, e, {"do": "decline", "from": "A1", "what": what})
    assert not avatar.state(w)[key] and not a.wake
    assert avatar.command(w, e, {"do": "decline", "from": "nobody", "what": what}) is None


def test_no_takes_back_a_yes_that_still_waits():
    a = being()
    w, e, me = scene(a)
    a.offers[me.id] = w.tick
    avatar.command(w, e, {"do": "act", "action": "reproduce", "id": "A1", "label": "Have a child with A1"}, paused=True)
    assert me.next_deed
    avatar.command(w, e, {"do": "decline", "from": "A1", "what": "child"}, paused=True)
    assert me.next_deed is None


def test_the_page_is_told_who_still_thinks_without_a_whole_frame():
    async def run():
        w, e, _ = scene(being())
        async with TestClient(TestServer(make_app(e))) as client:
            now = [["Momo", "A1", "Pip"]]
            e.runtime.awaited = lambda world: iter(now[0])
            ws = await client.ws_connect("/ws")
            e.running = True
            got = []

            async def next_one():
                while True:
                    m = await asyncio.wait_for(ws.receive(), 5)
                    if m.type == aiohttp.WSMsgType.TEXT and (told := json.loads(m.data))["type"] == "thinks":
                        return got.append(told["left"])

            await next_one()
            now[0] = ["Pip"]
            await next_one()
            now[0] = []
            await next_one()
            e.running = False
            await ws.close()
            return got

    assert asyncio.run(run()) == [["A1", "Momo", "Pip"], ["Pip"], []]

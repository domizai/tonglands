"""Everybody can swim across deep water, slowly, at a price, and only with empty hands."""


import pytest
from test_deer import being, do, scene

from tonglands import saves
from tonglands.agents import choices, swimming
from tonglands.agents.avatar import command, enter
from tonglands.agents.boats import not_here
from tonglands.agents.body import no_use, walkable
from tonglands.agents.knowledge import all_of
from tonglands.agents.mind import schema, system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.protocol import agent_detail


def river(*beings, x0=53, x1=57, y0=0, y1=None, depth=2.0):
    """Beings on flat land, and deep water from x0 to x1, all across the world or from y0 to y1."""
    w, e = scene(*beings)
    w.elev[y0:y1, x0 : x1 + 1] -= depth + 0.3  # a bed, or it would run all over the land
    w.water[y0:y1, x0 : x1 + 1] = depth
    w.cfg["genes"]["speed"]["mean"] = 1.0  # cells per tick on foot
    for a in beings:
        a.energy = 5000.0
    return w, e


def goes(w, e, a, target, most=200):
    do(w, e, a, "swim", target)
    for n in range(most):
        if a.plan is None and not a.swims:
            return n
        e.step()
    raise AssertionError(f"still under way: {a.plan}")


def told(a, words):
    return [r for r in a.results if words in r]


def test_it_gets_across_where_nobody_can_walk_and_leaves_all_it_carries():
    a = being(wood=3, spears=1, axe=5, water=0.5)
    a.carrying = [{"kind": "berries", "food": 1.0, "seeds": 0.0, "genome": {}}]
    w, e = river(a)
    took = goes(w, e, a, "E")
    assert a.x == 58 and not a.swims and walkable(w, a.x, a.y)
    assert (a.wood, a.spears, a.axe, a.water, a.carrying) == (0, 0, 0, 0.0, [])
    lying = {t["kind"] for t in w.lying.values()}
    assert {"wood", "axe", "berries"} <= lying and len(w.spears) == 1
    assert all(t["x"] < 53 and walkable(w, t["x"], t["y"]) for t in (*w.lying.values(), *w.spears.values()))  # on this side, on dry land
    assert told(a, "you put down") and told(a, "you have swum 5 steps and are at the other shore")
    assert 5 / 0.25 <= took <= 5 / 0.25 + 8  # four times as long as on foot
    assert [x["left"] for x in e.events if x["kind"] == "swam"] and not [x for x in e.events if x["kind"] == "fell_in"]
    a.plan, a.water, before = {"path": [(55, 50)]}, 0.5, float(w.water.sum())
    swimming._goes_in(w, e, a)
    assert a.water == 0 and float(w.water.sum()) == pytest.approx(before + 0.5, abs=0.01)  # no water gets lost
    a.plan, a.swims = None, False


def test_it_costs_more_than_walking():
    a, b = being(), being("B", 50)
    b.y = 20
    w, e = river(a, y0=40, y1=60)
    w.agents["B"] = b
    b.energy, a.genome, b.genome = 5000.0, {}, {}
    do(w, e, a, "swim", "E")
    do(w, e, b, "move_to", "E")
    while a.plan or a.swims:
        e.step()
    lost = (5000 - a.energy) - (5000 - b.energy)
    assert lost == pytest.approx(5 * 25, abs=10)
    c = being("C")  # whoever is slow pays no more for the same way
    w, e = river(c)
    w.cfg["genes"]["speed"]["mean"] = 0.4
    took = goes(w, e, c, "E")
    assert took > 45 and 5000 - c.energy == pytest.approx(5 * 25 + took * w.cfg["agents"]["metabolism"], abs=12)


def test_with_empty_hands_nothing_is_put_down_and_a_place_beyond_is_reached():
    a = being()
    w, e = river(a)
    a.places = [{"name": "my field", "x": 61, "y": 52, "kind": "", "from": None, "visited": 0}]
    goes(w, e, a, "my field")
    assert (a.x, a.y) == (61, 52) and not w.lying and told(a, "you go into the deep water and swim") and told(a, "are at my field")


def test_if_walking_is_quicker_it_walks_and_keeps_everything():
    a = being(wood=3)
    w, e = river(a, y0=49, y1=52)
    a.places = [{"name": "my field", "x": 60, "y": 50, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "swim", "my field")
    assert a.plan["kind"] == "move" and told(a, "on foot that is quicker than swimming")
    for _ in range(40):
        e.step()
        assert not a.swims
    assert (a.x, a.y, a.wood) == (60, 50, 3)


def test_where_there_is_no_water_or_no_shore_it_stays():
    a = being(wood=1)
    w, e = scene(a)
    do(w, e, a, "swim", "E")
    assert a.plan is None and told(a, "swim E: that way there is no deep water with a shore behind it") and a.wood == 1
    w.water[:, 53:] = 2.0
    w.water[:, :40] = 2.0
    do(w, e, a, "swim", "nonsense")
    assert a.plan is None and told(a, "swim nonsense: you see nothing like that")


def test_the_water_itself_means_the_other_side():
    a = being()
    w, e = river(a, x0=52, x1=56)
    _, a.targets = perceive(w, a)
    assert "w1" in a.targets
    goes(w, e, a, "w1")
    assert a.x >= 57


def test_in_the_water_nobody_thinks_and_a_save_goes_on_where_it_was(tmp_path):
    a = being(wood=2)
    w, e = river(a)
    do(w, e, a, "swim", "E")
    while not a.swims:
        e.step()
    e.step()
    assert a.state(w.tick) == "swimming" and swimming.crosses(a) and "path" not in agent_detail(w, "A")["plan"]
    w.intents.append(("A", {"thought": "", "action": "wait"}))
    e.step()
    assert swimming.crosses(a)  # it goes on
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    again = saves.read(tmp_path / "a.npz", load()).world
    b = again.agents["A"]
    assert swimming.crosses(b) and [tuple(c) for c in b.plan["path"]] == [tuple(c) for c in a.plan["path"]]
    for _ in range(40):
        e.step()
    assert a.x == 58 and not a.swims


def test_who_stands_on_the_shore_is_gone_around_and_who_has_no_energy_left_drowns():
    a, b = being(), being("B", 58)
    w, e = river(a, b)
    goes(w, e, a, "E")
    assert not a.swims and walkable(w, a.x, a.y) and (a.x, a.y) != (b.x, b.y) and a.x >= 57
    c = being("C")
    w, e = river(c)
    do(w, e, c, "swim", "E")
    while not c.swims:
        e.step()
    c.energy = 10.0
    for _ in range(4):
        e.step()
    assert not c.alive and c.cause == "drowned"


def test_only_whoever_stands_beside_deep_water_is_offered_it_and_told_what_it_means():
    a = being(x=52, wood=1)
    w, e = river(a)
    can_do = lambda: {x for s in schema(w.cfg, no_use(w, a) | not_here(w, a))["anyOf"] for x in s["properties"]["action"]["enum"]}
    said = lambda: [s for s in perceive(w, a)[0]["self"]["situation"] if "you can swim" in s]
    assert "swim" in can_do() and len(said()) == 1
    assert said()[0].startswith("there is deep water right beside you (") and "E" in said()[0].split("(")[1].split(")")[0].split(", ")
    assert "4 times slower than walking and takes 25 energy a step, and you put down all you carry first" in said()[0]
    a.x = 50
    assert "swim" not in can_do() and not said()
    a.x, w.ice[:] = 52, 1.5  # frozen over it carries
    assert "swim" not in can_do() and not said()
    others = [c for c in all_of(load()) if c not in ("water and ditches", "rowboats")]
    assert "swim" not in system_prompt(load(), chapters=others)  # nobody else reads about it, but for those who know about water
    assert "You can swim across deep water, empty-handed." in system_prompt(load(), chapters=["water and ditches"])
    assert "swim" not in load()["growing"]["early_actions"] + load()["growing"]["late_actions"]


def test_a_person_is_offered_it_and_told_what_happens_to_what_they_carry():
    a = being("B", 20)
    w, e = river(a)
    enter(w, e, "Kim", 50, 50)
    me = w.agents["Kim"]
    me.x, me.y, me.wood = 50, 50, 2
    labels = lambda x, y: [o["label"] for o in choices.at(w, me, x, y, "")["options"]]
    assert "Swim here (you put down all you carry)" in labels(60, 50) and "Swim across (you put down all you carry)" in labels(55, 50)
    assert not [l for l in labels(48, 50) if l.startswith("Swim")]
    option = next(o for o in choices.at(w, me, 60, 50, "")["options"] if o["label"].startswith("Swim"))
    assert command(w, e, {"do": "act", "label": option["label"], **option["act"]}) is None
    for _ in range(12):
        e.step()
    assert swimming.crosses(me) and me.wood == 0
    assert "swimming" in command(w, e, {"do": "act", "action": "build", "what": "campfire"})
    command(w, e, {"do": "say", "text": "It is cold!"})
    assert swimming.crosses(me)
    for _ in range(40):
        e.step()
    assert (me.x, me.y) == (60, 50) and not me.swims


def test_whoever_comes_to_deep_water_on_foot_is_told_what_swimming_would_mean_and_can_leave_it():
    a = being(wood=3, spears=1)
    w, e = river(a)
    a.places = [{"name": "my field", "x": 61, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "move_to", "my field")
    while a.plan:
        e.step()
    assert told(a, "the way is blocked by deep water; to swim across is 5 steps and takes 125 energy, and you would have to put down 3 wood and 1 spear first")
    assert (a.x, a.wood, a.spears) == (52, 3, 1)
    a.x = 45  # on the way to the water it can still change its mind
    do(w, e, a, "swim", "my field")
    e.step()
    assert a.plan["kind"] == "swim" and not a.swims
    do(w, e, a, "wait")
    for _ in range(5):
        e.step()
    assert not a.swims and (a.wood, a.spears) == (3, 1) and not w.lying
    a.wood = a.spears = 0
    do(w, e, a, "move_to", "my field")
    while a.plan:
        e.step()
    assert told(a, "takes 125 energy")[-1].endswith("takes 125 energy")


def test_whoever_falls_in_loses_everything_for_good():
    a = being(x=55, wood=3, axe=4, spears=1, water=0.5)
    a.carrying = [{"kind": "berries", "food": 1.0, "seeds": 0.0, "genome": {}}]
    w, e = river(a)
    e.step()
    assert a.swims and not swimming.crosses(a)
    assert (a.wood, a.axe, a.spears, a.water, a.carrying) == (0, 0, 0, 0.0, []) and not w.lying and not w.spears
    assert told(a, "All you carried has sunk and is gone: 1 axe, 3 wood")
    assert "3 wood" in next(x["left"] for x in e.events if x["kind"] == "fell_in")
    b = being(x=55)
    w, e = river(b)
    e.step()
    assert b.swims and not told(b, "has sunk")

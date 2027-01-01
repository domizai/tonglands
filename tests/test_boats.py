"""Rowboats: built at deep water, for one, with all it carries; out there one goes where one likes, and large fish live far out."""

import pytest
from test_deer import being, do, scene

from tonglands import saves
from tonglands.agents import avatar, boats, choices
from tonglands.agents import swimming as swim
from tonglands.agents.body import walkable
from tonglands.agents.knowledge import CHAPTERS, all_of, known, least_needed, manual
from tonglands.agents.mind import schema, system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.protocol import agent_detail, decode_frame, encode_frame, inspect
from tonglands.server import fresh_world
from tonglands.systems.fish import far_out


def lake(*beings, x0=53, x1=66, y0=43, y1=57, depth=2.0):
    """Flat land with a lake from x0 to x1 and y0 to y1, full of fish."""
    w, e = scene(*beings)
    here = slice(y0, y1 + 1), slice(x0, x1 + 1)
    w.elev[here] -= depth + 0.3
    w.water[here], w.fish[here] = depth, 1.0
    w.cfg["genes"]["speed"]["mean"] = 1.0
    for a in beings:
        a.energy = 5000.0
    return w, e


def until_done(w, e, a, most=200):
    for n in range(most):
        if a.plan is None:
            return n
        e.step()
    raise AssertionError(f"still under way: {a.plan}")


def told(a, words):
    return [r for r in a.results if words in r]


def can(w, a):
    from tonglands.agents.body import no_use

    return {x for s in schema(w.cfg, no_use(w, a) | boats.not_here(w, a))["anyOf"] for x in s["properties"]["action"]["enum"]}


def sailor(**kw):
    """Somebody in a boat, at the western shore."""
    a = being(x=52, **kw)
    w, e = lake(a)
    boats.get_in(w, e, a, boats._launch(w, 53, 50, ["A"]))
    return w, e, a


def test_it_is_built_beside_deep_water_and_lies_there():
    a = being(x=52, wood=6)
    w, e = lake(a)
    do(w, e, a, "build", what="a rowboat")
    assert a.wood == 1 and len(w.boats) == 1
    boat = next(iter(w.boats.values()))
    assert boat["x"] == 53 and boat["by"] == ["A"] and boat["in"] is None and told(a, "it lies in the water beside you")
    assert [x["what"] for x in e.events if x["kind"] == "made"] == ["rowboat"]
    b = being(wood=6)
    w, e = lake(b)
    do(w, e, b, "build", what="boat")
    assert not w.boats and b.wood == 6 and told(b, "it needs water beside you that is deep enough for it to float in")
    b.x, b.wood = 52, 2
    do(w, e, b, "build", what="rowboat")
    assert not w.boats and told(b, "you need 5 wood") and told(b, "you have 2")


def test_one_rows_across_with_everything_and_the_boat_stays_there():
    a = being(x=52, wood=3, spears=1)
    w, e = lake(a)
    boat = boats._launch(w, 53, 50, ["A"])
    assert "row" in can(w, a)
    do(w, e, a, "row", "E")
    assert a.boat == boat["id"] and boat["in"] == "A" and not a.swims
    took = until_done(w, e, a)
    assert a.x == 67 and not a.boat and boat["in"] is None and (boat["x"], boat["y"])[0] == 66
    assert (a.wood, a.spears) == (3, 1) and not w.lying and told(a, "you get out of the rowboat")
    assert 13 / 0.5 - 2 <= took <= 13 / 0.5 + 6  # twice as fast as swimming
    assert 5000 - a.energy == pytest.approx(13 * 5 + took * w.cfg["agents"]["metabolism"], abs=12)


def test_on_the_water_one_goes_anywhere_and_thinks_there():
    w, e, a = sailor()
    a.places = [{"name": "the middle", "x": 60, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "move_to", "the middle")
    until_done(w, e, a)
    assert (a.x, a.y) == (60, 50) == (w.boats[a.boat]["x"], w.boats[a.boat]["y"]) and told(a, "you arrive at the middle")
    before = a.energy
    for _ in range(10):
        e.step()
    assert before - a.energy < 5 and a.boat and not a.swims  # it costs nothing to sit there
    assert can(w, a) >= {"move_to", "fish", "eat", "say", "wait"} and not can(w, a) & {"build", "sleep", "dig", "plant", "put", "swim", "row"}
    line = next(s for s in perceive(w, a)[0]["self"]["situation"] if "you sit in a rowboat" in s)
    assert "the nearest shore is 7 steps to the" in line and "There are many fish here" in line
    do(w, e, a, "build", what="campfire")
    assert told(a, "build: you can't do that in a rowboat; go ashore first")
    a.wood = 2
    do(w, e, a, "move_to", "W")
    until_done(w, e, a)
    assert a.x == 52 and not a.boat and walkable(w, a.x, a.y)


def test_what_takes_a_walk_brings_it_ashore_first():
    from tonglands.materials import Veg

    w, e, a = sailor()
    a.x = w.boats[a.boat]["x"] = 56
    w.veg[50, 49], w.growth[50, 49], w.food[50, 49] = Veg.BERRY, 1.0, 1.0
    _, a.targets = perceive(w, a)
    do(w, e, a, "take", "f1")
    until_done(w, e, a)
    assert a.carrying and not a.boat and a.x <= 50


def test_it_holds_one_and_whoever_built_it_minds_if_another_takes_it():
    a, b, c = being(x=52), being("B", 52), being("C", 52)
    b.y, c.y = 51, 49
    w, e = lake(a, b, c)
    boat = boats._launch(w, 53, 50, ["A"])
    seen = next(s for s in perceive(w, b)[0]["seen"] if s["id"] == boat["id"])
    assert seen["kind"] == "rowboat" and seen["whose"] == "A's" and seen["state"].startswith("empty")
    do(w, e, b, "row")
    assert b.boat == boat["id"] and told(b, "you sit in the rowboat")
    assert told(a, "B gets into your rowboat") and a.bonds["B"]
    assert [x.get("of") for x in e.events if x["kind"] == "rowed"] == ["A"]
    assert "row" not in can(w, c)
    do(w, e, c, "row")
    assert not c.boat and told(c, "there is no empty rowboat within a step")
    assert next(s for s in perceive(w, c)[0]["seen"] if s["id"] == boat["id"])["state"] == "B sits in it"
    assert next(s for s in perceive(w, c)[0]["seen"] if s["id"] == "B")["doing"] == "sitting in a rowboat"


def test_large_fish_live_where_only_a_boat_gets_one():
    w, e, a = sailor()
    assert not far_out(w, 53, 50) and far_out(w, 54, 50) and far_out(w, 60, 50)
    w.cfg["skills"]["fish_chance"] = 1.0

    def catch(x):
        a.x = w.boats[a.boat]["x"] = x
        got = []
        for _ in range(8):
            a.carrying.clear()
            w.fish[43:58, 53:67], w.water[43:58, 53:67] = 1.0, 2.0
            do(w, e, a, "fish")
            assert a.plan["kind"] == "fish" and (a.plan["x"], a.plan["y"]) == (x, 50)
            until_done(w, e, a)
            got += [i["food"] for i in a.carrying]
        return got

    near, far = catch(53), catch(60)
    assert max(near) <= 1.0 and 0.8 <= min(far) and max(far) > 1.2 and told(a, "they are larger out here")
    assert "Far from the shore they are 2 times as large, but only a boat gets you there" in CHAPTERS["fishing"][0](load())


def test_a_swimmer_goes_where_it_likes_too_but_it_costs_to_stay():
    a = being(x=52, wood=2)
    w, e = lake(a)
    a.places = [{"name": "the middle", "x": 58, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "swim", "the middle")
    until_done(w, e, a)
    assert (a.x, a.y) == (58, 50) and a.treads and a.swims and a.wood == 0
    before = a.energy
    for _ in range(10):
        e.step()
    assert before - a.energy == pytest.approx(10 * (5 + w.cfg["agents"]["metabolism"]), abs=3) and a.treads
    assert {"move_to", "say"} <= can(w, a) and not can(w, a) & {"fish", "eat", "take", "build", "sleep", "row"}
    assert any("you are in deep water and swim; the nearest shore is" in s for s in perceive(w, a)[0]["self"]["situation"])
    boat = boats._launch(w, 59, 50, ["B"])
    assert "row" in can(w, a)
    do(w, e, a, "row", "W")
    assert a.boat == boat["id"] and not a.swims and not a.treads
    until_done(w, e, a)
    assert a.x == 52 and not a.boat
    a.energy, a.places = 5000.0, [{"name": "the middle", "x": 58, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "swim", "the middle")
    until_done(w, e, a)
    do(w, e, a, "move_to", "N")
    until_done(w, e, a)
    assert not a.swims and not a.treads and walkable(w, a.x, a.y)


def test_it_wears_out_is_mended_and_drops_whoever_sits_in_it():
    a = being(x=52, wood=5)
    w, e = lake(a)
    boat = boats._launch(w, 53, 50, ["B"])
    boat["state"] = 0.42
    do(w, e, a, "build", what="rowboat")
    assert len(w.boats) == 1 and a.wood == 2 and boat["state"] == pytest.approx(1.0, abs=0.05) and boat["by"] == ["B", "A"]
    w, e, a = sailor(wood=2)
    w.cfg["boat"]["lasts"] = 15
    boat = w.boats[a.boat]
    e.step()
    assert 1 - boat["state"] == pytest.approx(1 / (15 * w.cfg["time"]["day_ticks"]), rel=0.01)
    a.x = boat["x"] = 60
    boat["state"] = 1e-6
    e.step()
    e.step()
    assert not w.boats and not a.boat and a.swims and not a.treads and a.wood == 0 and told(a, "falls apart under you")


def test_when_the_lake_freezes_one_climbs_out_onto_the_ice_and_the_dead_leave_it():
    from tonglands.agents.system import die

    w, e, a = sailor()
    a.x = w.boats[a.boat]["x"] = 58
    w.ice[43:58, 53:67] = 1.9
    w.temperature[:] = -12.0
    e.step()
    assert a.boat
    do(w, e, a, "move_to", "W")
    until_done(w, e, a)
    assert not a.boat and a.x < 58 and boats.beside(w, a) is None
    w, e, a = sailor()
    boat = w.boats[a.boat]
    die(w, e, a, "old age")
    assert boat["in"] is None and not a.boat


def test_one_founder_can_build_them_has_one_and_older_worlds_learn_of_them(tmp_path, monkeypatch):
    some = 0
    for seed in range(1, 6):
        w = fresh_world(load(overrides={"world.width": 48, "world.height": 48, "world.seed": seed, "climate.settle_days": 0.0}))
        who = [a.id for a in w.agents.values() if "rowboats" in a.knows]
        assert len(who) == 1 and len(w.boats) <= 1 and all(b["by"] == who for b in w.boats.values())
        some += len(w.boats)
    assert some >= 1
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    a, b = being(knows=["fishing"]), being("B", 52, knows=["fire"])
    w, e = scene(a, b)
    a.born = b.born = w.tick - 6000
    info, state, arrays = saves.snapshot(e, "old")
    state["world"]["cfg"].pop("boat")
    saves.write(saves.path_for("old"), info, state, arrays)
    again = saves.read(saves.path_for("old"), load()).world
    assert (again.agents["A"].knows, again.agents["B"].knows) == (["fishing", "rowboats"], ["fire"])


def test_saves_and_the_page_have_them_and_the_rules_only_for_those_who_know(tmp_path):
    w, e, a = sailor()
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    again = saves.read(tmp_path / "a.npz", load()).world
    assert again.boats == w.boats and again.agents["A"].boat == a.boat
    head, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert head["boats"] == [[a.boat, 53, 50, 1.0, "A"]] and head["agents"][0]["boat"] == a.boat and agent_detail(w, "A")["boat"] == a.boat
    assert any(t["title"] == "Rowboat" and "A sits in it" in t["facts"] for t in inspect(w, 53, 50)["things"])
    assert "rowboat" in manual(load(), ["rowboats"]) and "You know how to build a rowboat" in system_prompt(load(), chapters=["rowboats"])
    assert "rowboat" not in system_prompt(load(), chapters=[c for c in all_of(load()) if c != "rowboats"]).replace("nothing yet about rowboats", "")
    a.knows, a.used = ["walls", "rowboats"], {}
    e.emit("rowed", agent="A", x=1, y=1)
    from tonglands.agents.knowledge import learn_from_deeds

    learn_from_deeds(w, e, 0)
    assert least_needed(w, a) == "walls"


def test_at_the_shore_those_who_know_hear_that_wood_is_enough_for_one():
    a, b = being(x=50, wood=6, knows=["rowboats"]), being("B", 50, wood=6, knows=["fire"])
    b.y = 47
    w, e = lake(a, b, y0=0, y1=127)
    for x in (a, b):
        x.places = [{"name": "my field", "x": 70, "y": x.y, "tick": 0, "kind": "", "from": None, "visited": 0}]
        do(w, e, x, "move_to", "my field")
        until_done(w, e, x)
    assert told(a, "your 6 wood is enough for a rowboat, in which you keep what you carry")
    assert told(b, "to swim across is") and not told(b, "rowboat")


def test_the_menu_of_a_person():
    w, e = lake(being("B", 20))
    avatar.enter(w, e, "Kim", 50, 50)
    me = w.agents["Kim"]
    me.x, me.y, me.wood = 50, 50, 2
    boat = boats._launch(w, 53, 50, ["B"])
    options = lambda x, y, who="": choices.at(w, me, x, y, who)["options"]
    labels = lambda *at: [o["label"] for o in options(*at)]
    get_in = next(o for o in options(53, 50) if o["label"] == "Get in")
    assert avatar.command(w, e, {"do": "act", "label": "Get in", **get_in["act"]}) is None
    for _ in range(20):
        e.step()
    assert me.boat == boat["id"] and me.wood == 2
    assert "Row here" in labels(60, 50) and "Row ashore here" in labels(50, 50) and not [l for l in labels(60, 50) if l.startswith("Swim")]
    fire = lambda: next(o for o in options(50, 50) if o["label"].startswith("Light a campfire"))
    assert "act" in fire()  # at the shore one gets out for it
    me.x = boat["x"] = 60
    assert fire()["why"] == "not in a rowboat; go ashore first"
    me.x = boat["x"] = 53
    avatar.command(w, e, {"do": "walk", "x": 60, "y": 50})
    until_done(w, e, me)
    assert (me.x, me.boat) == (60, boat["id"])
    avatar.command(w, e, {"do": "walk", "x": 50, "y": 50})
    until_done(w, e, me)
    assert (me.x, me.y, me.boat) == (50, 50, "")
    avatar.leave(w, e)
    assert known(w.cfg, w.agents["B"]) and all(b["in"] is None for b in w.boats.values())


def test_a_person_swims_into_the_lake_or_across():
    w, e = lake(being("B", 20), y0=0, y1=127)  # too long to walk around
    avatar.enter(w, e, "Kim", 50, 50)
    me = w.agents["Kim"]
    me.x, me.y, me.wood, me.energy = 50, 50, 2, 9000.0
    menu = {o["label"]: o for o in choices.at(w, me, 57, 50)["options"]}
    into, across = "Swim here (you put down all you carry)", "Swim across (you put down all you carry)"
    assert {into, across} <= set(menu)
    avatar.command(w, e, {"do": "act", "label": into, **menu[into]["act"]})
    until_done(w, e, me)
    assert (me.x, me.y) == (57, 50) and me.treads and me.wood == 0
    avatar.command(w, e, {"do": "walk", "x": 52, "y": 50})
    until_done(w, e, me)
    assert me.x == 52 and not me.swims and not me.treads
    avatar.command(w, e, {"do": "act", "label": across, **menu[across]["act"]})
    until_done(w, e, me, 300)
    assert not me.swims and walkable(w, me.x, me.y) and (me.x, me.y) != (52, 50)


def test_whoever_is_stopped_by_water_hears_of_the_boat_that_lies_there():
    a = being(x=48, wood=1, knows=["rowboats"])
    w, e = lake(a, y0=0, y1=127)
    a.places = [{"name": "my field", "x": 70, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    boat = boats._launch(w, 53, 50, ["B"])  # not its own: it has to think of it
    do(w, e, a, "move_to", "my field")
    until_done(w, e, a)
    assert told(a, f"an empty rowboat ({boat['id']}) lies right beside you: with row you get in, and keep what you carry") and not told(a, "wood is enough")
    a.results.clear()
    a.x, a.y, a.places[0]["y"] = 48, 44, 44
    do(w, e, a, "move_to", "my field")
    until_done(w, e, a)
    assert told(a, "steps to the S") and told(a, "beside it, you get in with row")
    a.x, a.y = 48, 50
    _, a.targets = perceive(w, a)
    for _ in range(2):  # on arrival, and when it is there already
        a.results.clear()
        do(w, e, a, "move_to", boat["id"])
        until_done(w, e, a)
        assert told(a, f"you are right beside {boat['id']}; with row you get in")
    boat["in"] = "B"
    a.results.clear()
    do(w, e, a, "move_to", "my field")
    until_done(w, e, a)
    assert told(a, "5 wood is enough for a rowboat") and not told(a, "empty rowboat")


def test_whoever_is_stopped_by_water_takes_its_own_boat_and_goes_on():
    from tonglands.materials import Veg

    def across(by, y=50, **more):
        a = being(x=50, wood=2)
        w, e = lake(a, y0=0, y1=127, x1=57)
        w.veg[50, 59], w.growth[50, 59], w.food[50, 59] = Veg.BERRY, 1.0, 1.0
        boat = boats._launch(w, 53, y, by)
        _, a.targets = perceive(w, a)
        assert a.targets["f1"][1:3] == (59, 50)
        return w, e, a, boat

    w, e, a, boat = across(["A"], y=54)
    do(w, e, a, "take", "f1")
    until_done(w, e, a)
    assert a.carrying and a.wood == 2 and not a.boat and not a.swims and a.x == 58 and boat["in"] is None and boat["x"] == 57
    assert told(a, f"water is in the way to f1; you take your rowboat ({boat['id']})") and told(a, "you get out of the rowboat") and not told(a, "blocked")
    assert [x["kind"] for x in e.events if x["kind"] in ("rowed", "swam")] == ["rowed"]
    # Not that of another, not from far away, not one in which somebody sits, and not if it is switched off.
    for by, y, change in ((["B"], 50, {}), (["A"], 65, {}), (["A"], 50, {"in": "B"}), (["A"], 50, None)):
        w, e, a, boat = across(by, y)
        boat.update(change or {})
        if change is None:
            w.cfg["boat"]["fetch"] = 0
        do(w, e, a, "take", "f1")
        until_done(w, e, a)
        assert not a.carrying and a.x == 52 and told(a, "the way is blocked by deep water"), (by, y, change)


def test_what_can_only_be_done_on_land_is_done_there_and_a_direction_leads_out_onto_the_water():
    a = being(x=52, wood=2)
    w, e = lake(a, y0=0, y1=127)
    boats._launch(w, 53, 50, ["A"])
    a.places = [{"name": "camp", "x": 67, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "move_to", "camp")
    until_done(w, e, a)
    assert (a.x, a.y) == (67, 50) and not a.boat and told(a, "you arrive at camp")
    b = being(x=52)
    w, e = lake(b, y0=0, y1=127, x1=90)
    boats._launch(w, 53, 50, ["A"])
    do(w, e, b, "move_to", "E")
    until_done(w, e, b)
    assert b.boat and b.x > 54


def test_its_boat_is_taken_or_gone_before_it_gets_there():
    a = being(x=52)
    w, e = lake(a, y0=0, y1=127)
    boat = boats._launch(w, 53, 56, ["A"])
    a.places = [{"name": "camp", "x": 67, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "move_to", "camp")
    for _ in range(30):
        e.step()
        if a.plan and a.plan.get("fetch"):
            break
    assert a.plan["fetch"] == boat["id"]
    del w.boats[boat["id"]]
    until_done(w, e, a)
    assert not a.boat and not a.swims and told(a, "the way is blocked by deep water")


def test_the_avatar_does_so_too():
    w, e = lake(being("B", 20), y0=0, y1=127)
    avatar.enter(w, e, "Kim", 50, 50)
    me = w.agents["Kim"]
    me.x, me.y = 50, 50
    boats._launch(w, 53, 50, ["Kim"])
    assert avatar.command(w, e, {"do": "walk", "x": 70, "y": 50}) is None
    until_done(w, e, me)
    assert (me.x, me.y, me.boat) == (70, 50, "")


# ---------- shallow water ----------

def shallows(*beings, wide=4, depth=0.35, **where):
    """A lake as above, with a strip of shallow water in the west of it, x = 53 to 52 + wide."""
    w, e = lake(*beings, y0=0, y1=127, **where)
    w.elev[:, 53:53 + wide] += 2.0 - depth
    w.water[:, 53:53 + wide] = depth
    return w, e


def test_it_is_built_at_any_shore_whose_water_leads_to_deep_water():
    for x in (52, 54):  # on dry land, and standing in the water
        a = being(x=x, wood=5)
        w, e = shallows(a)
        do(w, e, a, "build", what="rowboat")
        (boat,) = w.boats.values()
        assert boats.floats(w, boat["x"], boat["y"]) and not swim.deep(w, boat["x"], boat["y"]) and "row" in can(w, a)
    # A pool without deep water; and one with a single deep cell, which is enough unless more is asked for.
    a = being(x=52, wood=10)
    w, e = shallows(a)
    w.water[:, 57:67] = 0.35
    do(w, e, a, "build", what="rowboat")
    assert not w.boats and a.wood == 10 and told(a, "it needs water that leads to deep water; here there is none")
    w.water[50, 60] = 2.0
    w.cfg["boat"]["deep_cells"] = 2
    do(w, e, a, "build", what="rowboat")
    assert not w.boats
    w.cfg["boat"]["deep_cells"] = load()["boat"]["deep_cells"]
    assert load()["boat"]["deep_cells"] == 1
    do(w, e, a, "build", what="rowboat")
    assert len(w.boats) == 1
    # Too little to float in.
    b = being(x=52, wood=5)
    w, e = shallows(b, depth=0.1)
    do(w, e, b, "build", what="rowboat")
    assert not w.boats and told(b, "deep enough for it to float in")
    w.cfg["boat"]["deep_cells"] = 0
    w.water[:, 53:67] = 0.3
    do(w, e, b, "build", what="rowboat")
    assert len(w.boats) == 1  # any water will do


def test_one_rows_through_shallow_and_deep_water_and_gets_out_on_dry_land():
    a = being(x=52, wood=2)
    w, e = shallows(a)
    boat = boats._launch(w, 53, 50, ["A"])
    do(w, e, a, "row", "E")
    seen = set()
    for _ in range(200):
        if a.plan is None:
            break
        e.step()
        seen.add((a.x, bool(a.boat)))
    assert a.x == 67 and all(sat for x, sat in seen if 53 <= x <= 66) and boat["x"] == 66 and a.wood == 2
    do(w, e, a, "row", "W")
    until_done(w, e, a)
    assert a.x == 52 and boat["x"] == 53


def test_nobody_walks_through_a_boat_and_it_lies_aground_when_the_water_goes():
    a = being(x=52)
    w, e = shallows(a)
    boat = boats._launch(w, 54, 50, ["B"])
    a.places = [{"name": "the edge", "x": 56, "y": 50, "tick": 0, "kind": "", "from": None, "visited": 0}]
    do(w, e, a, "move_to", "the edge")
    for _ in range(40):
        e.step()
        assert (a.x, a.y) != (54, 50)
    assert (a.x, a.y) == (56, 50)
    a.x = 53
    w.water[50, 54] = 0.05
    assert "row" not in can(w, a)
    line = next(s for s in perceive(w, a)[0]["self"]["situation"] if boat["id"] in s)
    assert "lies aground right beside you" in line and f"With take and target {boat['id']} you take it apart for 4 wood" in line
    boats.get_in(w, e, a, boat)
    assert any("a rowboat that lies aground" in s for s in perceive(w, a)[0]["self"]["situation"])
    do(w, e, a, "move_to", "W")
    until_done(w, e, a)
    assert not a.boat and boat["in"] is None


def test_it_is_taken_apart_in_shallow_water_and_gives_part_of_its_wood():
    a, b = being(x=52), being("B", 52)
    b.y = 52
    w, e = shallows(a, b)
    boat = boats._launch(w, 53, 50, ["B"])
    assert any("you take it apart for 4 wood" in s for s in perceive(w, a)[0]["self"]["situation"])
    do(w, e, a, "take", boat["id"])
    assert not w.boats and a.wood == 4 and told(a, "you take the rowboat apart and get 4 wood") and told(b, "A takes your rowboat apart") and b.bonds["A"]
    assert [(x["amount"], x["of"]) for x in e.events if x["kind"] == "boat_apart"] == [(4, "B")]
    worn = boats._launch(w, 53, 50, ["A"])
    worn["state"] = 0.5
    a.x = 48
    do(w, e, a, "take", worn["id"])  # walks there first
    until_done(w, e, a)
    assert not w.boats and a.wood == 6
    # Not where it is deep, and not while somebody sits in it.
    far = boats._launch(w, 57, 50, ["A"])
    a.x = 56
    do(w, e, a, "take", far["id"])
    assert w.boats and told(a, "it lies in deep water, where nobody can stand")
    assert not any("take it apart" in s for s in perceive(w, a)[0]["self"]["situation"])
    far["x"], far["in"] = 55, "B"
    do(w, e, a, "take", far["id"])
    assert w.boats and told(a, "B sits in it")
    # What it can't carry lies there.
    far["in"], a.wood = None, int(w.cfg["agents"]["max_wood"]) - 1
    do(w, e, a, "take", far["id"])
    assert not w.boats and sum(t["amount"] for t in w.lying.values() if t["kind"] == "wood") == 3


def test_a_person_clicks_on_the_water_to_build_one_and_on_it_to_take_it_apart():
    w, e = shallows(being("B", 20))
    avatar.enter(w, e, "Kim", 47, 50)
    me = w.agents["Kim"]
    me.x, me.y, me.wood = 47, 50, 2
    entry = lambda x, y, words: next(o for o in choices.at(w, me, x, y)["options"] if o["label"].startswith(words))
    assert "it takes 5 wood; you have 2 wood" in entry(54, 50, "Build a rowboat here")["why"]
    me.wood = 6
    assert "nobody can stand beside this" in entry(60, 50, "Build a rowboat here")["why"]
    for x in (54, 57):  # shallow and deep
        me.x, me.wood = 47, 6
        assert avatar.command(w, e, {"do": "act", **entry(x, 50, "Build a rowboat here")["act"]}) is None
        until_done(w, e, me)
        assert boats.at(w, x, 50) and me.wood == 1
    assert "deep water" in entry(57, 50, "Take it apart")["why"]
    avatar.command(w, e, {"do": "act", **entry(54, 50, "Take it apart for 4 wood")["act"]})
    until_done(w, e, me)
    assert not boats.at(w, 54, 50) and me.wood == 5
    w.water[:, 57:67] = 0.35
    assert "leads to deep water" in entry(54, 50, "Build a rowboat here")["why"]
    assert not [o for o in choices.at(w, me, 40, 50)["options"] if "rowboat" in o["label"]]


def test_one_gets_out_in_shallow_water_for_what_cannot_be_done_in_a_boat():
    a = being(x=52, wood=3)
    w, e = shallows(a)
    boat = boats._launch(w, 54, 50, ["A"])
    boats.get_in(w, e, a, boat)
    assert {"sleep", "dig", "take"} <= can(w, a) and not can(w, a) & {"row", "swim"}
    assert any("You can stand beside the boat here" in s for s in perceive(w, a)[0]["self"]["situation"])
    do(w, e, a, "fish")
    assert a.boat  # that one does in it
    a.plan = None
    do(w, e, a, "put", text="wood")
    assert not a.boat and boat["in"] is None and (boat["x"], boat["y"]) == (54, 50) and not a.swims and a.wood == 0
    assert (a.x, a.y) != (54, 50) and walkable(w, a.x, a.y) and told(a, "you get out of the rowboat") and told(a, "stand in shallow water")
    # Its own boat, while it sits in it.
    boats.get_in(w, e, a, boat)
    do(w, e, a, "take", boat["id"])
    assert not w.boats and not a.boat and a.wood == 4
    # Far out there is nowhere to stand.
    far = boats._launch(w, 62, 50, ["A"])
    boats.get_in(w, e, a, far)
    assert "sleep" not in can(w, a) and not any("You can stand" in s for s in perceive(w, a)[0]["self"]["situation"])
    do(w, e, a, "put", text="wood")
    assert a.boat and a.wood == 4 and told(a, "you can't do that in a rowboat")
    do(w, e, a, "take", far["id"])
    assert a.boat and told(a, "you sit in it")
    do(w, e, a, "row", "E")  # it sits in one already: it rows on
    until_done(w, e, a)
    assert a.x == 67 and not a.boat


def test_a_person_gets_out_where_it_wants_to():
    w, e = shallows(being("B", 20))
    avatar.enter(w, e, "Kim", 50, 50)
    me = w.agents["Kim"]
    boat = boats._launch(w, 54, 50, ["Kim"])
    entry = lambda x, y, words, who="": next(o for o in choices.at(w, me, x, y, who)["options"] if o["label"] == words)
    boats.get_in(w, e, me, boat)
    for x, y, words, who, there in ((54, 50, "Get out", "Kim", None), (54, 50, "Get out", "", None), (55, 51, "Get out here", "", (55, 51))):
        if not me.boat:
            boats.get_in(w, e, me, boat)
        e.step()
        assert avatar.command(w, e, {"do": "act", **entry(x, y, words, who)["act"]}) is None
        e.step()
        assert not me.boat and boat["in"] is None and walkable(w, me.x, me.y) and there in (None, (me.x, me.y))
    boat["x"] = 62
    boats.get_in(w, e, me, boat)
    assert entry(62, 50, "Get out", "Kim")["why"] == "it is too deep to stand beside it here"
    assert not [o for o in choices.at(w, me, 63, 50)["options"] if o["label"] == "Get out here"]

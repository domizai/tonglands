"""The ways to what somebody sees: what it is told of them, and that it walks them."""

from test_deer import being, do, scene
from test_hunger import carcass

from tonglands.agents import ways
from tonglands.agents.perception import perceive
from tonglands.materials import Veg
from tonglands.systems.structures import BRIDGE, WALL, put_up


def dig(w, xs, ys, depth=2.0):
    """Deep water, in a bed, or it would run over the land."""
    for y in ys:
        for x in xs:
            w.water[y, x], w.elev[y, x] = depth, 10.0 - depth - 0.3


def lake(*beings, end=70, **kw):
    """A bush with berries at 60, 64, and a long lake four cells wide before it that ends in the south in the row before `end`."""
    w, e = scene(*beings, **kw)
    w.wolves.clear()
    w.veg[64, 60], w.food[64, 60] = Veg.BERRY, 1.0
    dig(w, range(53, 57), range(20, end))
    w.cfg["genes"]["speed"]["mean"] = 1.0
    return w, e


def island(*beings, x0=54, x1=58, **kw):
    """Land with a ring of deep water around it, two cells wide, and nothing else."""
    w, e = scene(*beings, **kw)
    w.wolves.clear()
    for y in range(58, 71):
        dig(w, [x for x in range(x0 - 2, x1 + 3) if not (x0 <= x <= x1 and 60 <= y <= 68)], [y])
    return w, e


def here(id="A", x=50, **kw):
    return being(id, x, 64, **{"results": kw.pop("results", None) or being().results, **kw})


def told(w, a):
    return {s["id"]: s.get("way") for s in perceive(w, a)[0]["seen"]}


def goes(w, e, a, action, target, most=300):
    at = [(a.x, a.y)]
    do(w, e, a, action, target)
    for _ in range(most):
        if a.plan is None:
            break
        e.step()
        if (a.x, a.y) != at[-1]:
            at.append((a.x, a.y))
    return at


def test_where_nothing_lies_in_between_nothing_is_said():
    a = here()
    w, _ = lake(a)
    w.water[:] = 0
    assert told(w, a)["f1"] is None
    dig(w, [55], [64])  # a puddle: one goes around it with hardly a step more
    assert told(w, a)["f1"] is None


def test_it_is_told_both_ways_and_walks_the_one_on_foot_as_long_as_it_was_told():
    a = here()
    w, e = lake(a, end=76)
    n = ways.Land(w, a).on_foot(ways.Land(w, a).cell(60, 64))
    assert n >= 20 and told(w, a)["f1"] == f"on foot {n} steps; swimming 10 steps, 4 of them in deep water"
    at = goes(w, e, a, "take", "f1")
    assert a.carrying and "you take" in a.results[-1] and len(at) - 1 == n - 1  # up to right beside it
    assert all(w.water[y, x] <= 0.5 for x, y in at)


def test_only_a_way_that_is_quicker_is_one_through_water():
    a = here()
    w, _ = lake(a, end=69)
    way = told(w, a)["f1"]
    assert way is None or "swimming" not in way


def test_without_a_way_it_is_told_what_lies_in_between_and_how_much_closer_it_gets():
    a = here(x=46)
    w, e = island(a)
    carcass(w, 56, 64)
    no = "no way on foot in sight, deep water in between; "
    assert told(w, a)["snarl1"] == no + "you can get 5 steps closer; swimming 10 steps, 2 of them in deep water"
    at = goes(w, e, a, "take", "snarl1")
    assert at[-1][0] == 51 and "the way is blocked by deep water; to swim across is 2 steps" in a.results[-1]
    assert told(w, a)["snarl1"] == no + "you are as close as you can get; swimming 5 steps, 2 of them in deep water"


def test_a_wall_is_named_and_a_bridge_or_ice_is_a_way():
    a = here()
    w, _ = island(a)
    carcass(w, 56, 64)
    wet = w.water > 0
    w.structure[64, 52:54] = BRIDGE
    assert told(w, a)["snarl1"] is None
    w.structure[:], w.ice[wet] = 0, 1.5
    assert told(w, a)["snarl1"] is None
    w.ice[:], w.water[:], w.structure[wet] = 0, 0, WALL
    assert told(w, a)["snarl1"] == "no way on foot in sight, a wall in between; you can get 1 step closer"


def test_closer_to_it_another_way_may_come_into_sight():
    a = here(x=46)
    w, e = lake(a, end=90)
    w.veg[78, 60], w.food[78, 60], w.food[64, 60] = Veg.BERRY, 1.0, 0
    assert told(w, a)["f1"].startswith("no way on foot in sight, deep water in between; you can get 6 steps closer")
    at = goes(w, e, a, "take", "f1")
    assert at[-1] == (52, 78) and "the way is blocked by deep water" in a.results[-1] and "; from here you see a way on foot, " in a.results[-1]
    assert told(w, a)["f1"].startswith("on foot ")  # from here it sees where the lake ends
    goes(w, e, a, "take", "f1")
    assert a.carrying and a.x > 56


def test_the_way_to_a_place_it_knows_is_told_as_far_as_it_sees_by_day():
    a = here()
    place = lambda name, x: {"name": name, "x": x, "y": 64, "tick": 0, "kind": "", "from": None, "visited": 0}
    a.places = [place("my shelter", 60), place("my field", 48), place("my far field", 90)]
    w, e = lake(a, end=76)
    w.time_of_day = 0.0  # in the dark it sees none of them, but it knows the land
    places = {p["name"]: p.get("way") for p in perceive(w, a)[0]["your_places"]}
    assert places["my shelter"].startswith("on foot ") and places["my field"] is None and places["my far field"] is None
    steps = int(places["my shelter"].split()[2])
    assert len(goes(w, e, a, "move_to", "my shelter")) - 1 == steps and (a.x, a.y) == (60, 64)


def test_whoever_starves_is_told_it_where_the_meat_is_named():
    a = here(energy=700, last_tokens=2000)
    w, _ = island(a, **{"agents.energy_per_token": 0.05})
    carcass(w, 54, 64)
    assert any(s.startswith("snarl1, 4 steps away, is a dead Snarl with 1.8 meat on it; no way on foot in sight") for s in perceive(w, a)[0]["self"]["situation"])


def test_the_water_is_named_and_not_who_stands_at_its_shore():
    a, b = here(), here("B", 51)  # on the spot that is closest to it
    w, e = island(a, b)
    carcass(w, 56, 64)
    goes(w, e, a, "take", "snarl1")
    assert "the way is blocked by deep water" in a.results[-1] and "blocked by B" not in " ".join(a.results)


def test_who_stands_on_the_only_bridge_sends_nobody_all_around_the_lake():
    a, b = here(), here("B", 54)
    w, e = lake(a, b, end=80)
    for x in range(53, 57):
        put_up(w, x, 64, BRIDGE)
    at = goes(w, e, a, "take", "f1")
    assert at[-1] == (53, 64) and "the way is blocked by B" in a.results[-1]


def test_whoever_is_in_a_boat_or_in_the_water_is_told_nothing_of_walking():
    a = here(x=54)
    w, _ = lake(a)
    assert set(told(w, a).values()) == {None}

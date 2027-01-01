"""Places: remembered, named, found again, told to others, and lost."""

from collections import deque

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agent_detail
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "skills.sprout": 1.0, **over}))
    w.water[:] = 0
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.top[:] = 0
    w.under[0] = Mat.SOIL
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A1", x=50, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def places(w, a):
    return {p["name"]: (p["dir"], p["dist"]) for p in perceive(w, a)[0].get("your_places", [])}


def test_what_an_agent_makes_is_remembered_and_found_again():
    a = being(wood=4)
    a.add_seeds("grain", 5, None)
    w, e = scene(a)
    assert "your_places" not in perceive(w, a)[0]
    do(w, e, a, "build")
    a.x = 60
    do(w, e, a, "plant")
    a.x = 100
    assert places(w, a) == {"my grain field": ("W", 40), "my shelter": ("W", 50)}
    do(w, e, a, "move_to", "my shelter")
    for _ in range(300):
        e.step()
    assert abs(a.x - 50) <= 1 and "you arrive at my shelter" in " ".join(a.results)
    a.wood = 2
    a.x = 52
    do(w, e, a, "build", "my shelter")
    for _ in range(10):
        e.step()
    assert len(a.places) == 2 and w.shelter[50, 50] > 0.6  # the same shelter, not a second one


def test_naming_a_place_and_renaming_what_was_made():
    a = being(wood=2)
    w, e = scene(a)
    do(w, e, a, "name", text="Quiet Hill")
    assert "you call this place Quiet Hill" in a.results[-1] and places(w, a) == {"Quiet Hill": ("here", 0)}
    a.x = 70
    do(w, e, a, "build")
    do(w, e, a, "name", text="home")
    assert "you now call my shelter home" in a.results[-1] and set(places(w, a)) == {"Quiet Hill", "home"}
    a.x = 90
    do(w, e, a, "name", text="Home")
    assert "already call another place home" in a.results[-1]
    a.x = 70
    do(w, e, a, "name", text="This is home.")
    assert "this is home" in a.results[-1]
    for nonsense in ("f1", "A3", "NW", "  "):
        do(w, e, a, "name", text=nonsense)
        assert "no name for a place" in a.results[-1]
    assert [ev["kind"] for ev in e.events].count("named") == 2  # what changed nothing is no event


def test_hearing_a_name_tells_where_it_is():
    a, near, far = being("A1", wood=2), being("A2", 54), being("A3", 90)
    w, e = scene(a, near, far)
    do(w, e, a, "build")
    do(w, e, a, "say", text="We need shelter from the cold.")
    assert not near.places  # the word alone isn't the place
    do(w, e, a, "say", text="Come to my shelter, it is dry.")
    assert places(w, near) == {"A1's shelter": ("W", 4)} and not far.places
    assert perceive(w, near)[0]["your_places"][0]["told_by"] == "A1"
    do(w, e, a, "say", text="Come to my shelter!")
    assert len(near.places) == 1
    near.x, far.x = 80, 82
    do(w, e, near, "say", text="A1's shelter is good.")  # passed on by someone who was only told
    assert places(w, far) == {"A1's shelter": ("W", 32)}


def test_a_place_that_is_gone_is_noticed_only_on_arrival():
    a = being(wood=2)
    w, e = scene(a)
    do(w, e, a, "build")
    a.x = 70
    w.shelter[:] = 0
    e.step()
    assert "my shelter" in places(w, a)
    a.x = 51
    e.step()
    assert not a.places and "you are at my shelter, but there is nothing left of it" in a.results[-1]


def test_the_place_not_visited_for_longest_is_forgotten():
    a = being()
    w, e = scene(a, **{"agents.max_places": 3})
    for i, name in enumerate(("one", "two", "three", "four")):
        a.x, w.tick = 10 + 20 * i, i * 10
        do(w, e, a, "name", text=name)
    assert set(places(w, a)) == {"two", "three", "four"}


def test_the_viewer_knows_the_places():
    a = being()
    w, e = scene(a)
    do(w, e, a, "name", text="Berry Corner")
    assert agent_detail(w, "A1")["places"] == [{"name": "Berry Corner", "x": 50, "y": 50, "from": None}]


def test_directions_and_food_come_before_names_that_merely_contain_them():
    a = being()
    w, e = scene(a)
    do(w, e, a, "name", text="home")
    a.add_seeds("grain", 3, None)
    a.x = 80
    do(w, e, a, "plant")
    a.x = 64
    do(w, e, a, "move_to", "E")
    assert (a.plan["x"], a.plan["y"]) == (84, 50)
    w.veg[50, 66], w.food[50, 66] = Veg.GRAIN, 0.5
    do(w, e, a, "eat", "grain")
    assert (a.plan["x"], a.plan["y"]) == (66, 50) and a.plan["then"]["action"] == "eat"
    do(w, e, a, "move_to", "the grain field to the east")
    assert a.plan["x"] == 80


def buildings(w, a):
    return {p["name"]: (p["x"], p["y"]) for p in a.places if p["kind"] == "shelter"}


def test_every_building_is_a_place_of_its_own():
    a = being(wood=8)
    w, e = scene(a)
    x, y = a.x, a.y
    do(w, e, a, "build", "shelter")
    first = buildings(w, a)["my shelter"]
    a.x, a.wood = x + 1, 8
    do(w, e, a, "build", what="house")
    a.x, a.y, a.wood = x, y + 2, 8
    do(w, e, a, "build", what="shelter")
    named = buildings(w, a)
    assert set(named) == {"my shelter", "my house", "my shelter 2"} and named["my shelter"] == first
    for name, (i, j) in named.items():
        assert w.shelter[j, i] > 0 and (w.house[j, i] > 0) == (name == "my house")


def test_what_each_of_them_holds_is_told_apart_and_only_the_one_that_is_gone_is_forgotten():
    a = being()
    w, e = scene(a)
    for n, name in enumerate(("my shelter", "my house")):
        spot = (a.x + n, a.y)
        w.shelter[spot[1], spot[0]], w.makers[spot] = 1.0, [a.id]
        w.stores[spot] = [{"kind": ("grain", "meat")[n], "amount": 1.0 + n, "by": [a.id]}]
        a.places.append({"name": name, "x": spot[0], "y": spot[1], "kind": "shelter", "visited": 0, "from": None})
    from tonglands.systems.houses import FINISHED

    w.house[a.y, a.x + 1] = FINISHED
    w.houses[(a.x + 1, a.y)] = {"wood": 6, "clay": 4, "stone": 4}
    e.step()
    assert {p["name"]: p["held"] for p in a.places} == {"my shelter": "1.0 grain", "my house": "2.0 meat"}
    w.shelter[a.y, a.x] = 0
    e.step()
    assert list(buildings(w, a)) == ["my house"]


def test_in_older_worlds_they_are_told_apart_once_it_is_back_there():
    """As it was seen: two shelters and a house within three steps, all of them one place, called my house, where the first shelter stands."""
    from tonglands.systems.houses import FINISHED

    a = being()
    w, e = scene(a)
    x, y = a.x, a.y
    for spot in ((x, y), (x + 1, y), (x + 2, y + 1), (x + 1, y + 1)):
        w.shelter[spot[1], spot[0]], w.makers[spot] = 1.0, [a.id]
    w.makers[(x + 1, y + 1)] = ["Somebody"]
    w.house[y, x + 1], w.houses[(x + 1, y)] = FINISHED, {"wood": 6, "clay": 4, "stone": 4}
    a.places = [{"name": "my house", "x": x, "y": y, "kind": "shelter", "visited": 0, "from": None}, {"name": "home", "x": x + 9, "y": y, "kind": "shelter", "visited": 0, "from": None}]
    a.x = x + 20
    e.step()
    assert set(buildings(w, a)) == {"my house", "home"}  # from afar it knows no better
    a.x = x
    e.step()
    named = buildings(w, a)
    assert {k: v for k, v in named.items() if k != "home"} == {"my shelter": (x, y), "my house": (x + 1, y), "my shelter 2": (x + 2, y + 1)}
    e.step()
    assert buildings(w, a) == named


def test_who_hears_of_a_house_learns_of_it_though_it_knows_the_shelter_beside_it():
    a, b = being("A1"), being("A2", 52)
    w, e = scene(a, b)
    a.places = [{"name": "my shelter", "x": 40, "y": 50, "kind": "shelter", "visited": 0, "from": None}, {"name": "my house", "x": 41, "y": 50, "kind": "shelter", "visited": 0, "from": None}]
    do(w, e, a, "say", text="Come to my shelter!")
    do(w, e, a, "say", text="Come to my house!")
    assert {p["name"]: p["x"] for p in b.places} == {"A1's shelter": 40, "A1's house": 41}

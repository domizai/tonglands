"""What the viewer says about things agents made."""

from collections import deque

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import inspect
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "skills.sprout": 1.0, **over}))
    w.water[:], w.top[:], w.rain[:] = 0, 0, 0
    w.under[:4] = Mat.SOIL
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id, x=50, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def thing(w, x, y, title):
    return next(" | ".join(t["facts"]) for t in inspect(w, x, y)["things"] if t["title"].startswith(title))


def test_a_shelter_says_how_complete_it_is_whom_it_helps_and_who_built_it():
    a, b = being("A1", wood=4), being("A2", 51, wood=2)
    w, e = scene(a, b)
    assert inspect(w, 50, 50)["things"] == []
    do(w, e, a, "build", what="shelter")
    do(w, e, b, "build", what="shelter")
    text = thing(w, 50, 50, "Shelter")
    assert "75% complete: mostly closed" in text and "Adds 11 °C" in text
    assert "Protects A1 and A2 right now" in text and "Built by A1 and A2" in text and "days without repairs" in text


def test_a_campfire_says_how_long_it_burns_and_warns_when_unwatched():
    a = being("A1", wood=1)
    w, e = scene(a)
    do(w, e, a, "build", what="campfire")
    y, x = map(int, next(zip(*w.campfire.nonzero())))
    text = thing(w, x, y, "Campfire")
    assert "Burns for about 200 more ticks" in text and "Warms A1 right now" in text and "Lit and fed by A1" in text and "Unwatched" not in text
    a.x = 90
    assert "Unwatched: a spark could start a wildfire" in thing(w, x, y, "Campfire")


def test_walls_ditches_and_crops():
    a = being("A1", wood=2)
    a.add_seeds("grain", 9, None)
    w, e = scene(a)
    do(w, e, a, "build", "E", what="wall")
    assert "Nobody can walk through it" in thing(w, 51, 50, "Wall") and "Built by A1" in thing(w, 51, 50, "Wall")
    do(w, e, a, "dig", "W")
    do(w, e, a, "dig", "W")
    assert "2 layers deep, dry" in thing(w, 49, 50, "Ditch") and "Dug by A1" in thing(w, 49, 50, "Ditch")
    a.x = 70
    do(w, e, a, "plant")
    y, x = map(int, next(zip(*(w.tended > 0).nonzero())))
    assert "0% grown, bears nothing yet" in thing(w, x, y, "Grain") and "Sown by A1" in thing(w, x, y, "Grain")


def test_a_new_thing_forgets_the_old_makers():
    a, b = being("A1", wood=2), being("A2", 60, wood=2)
    w, e = scene(a, b)
    do(w, e, a, "build", what="shelter")
    w.shelter[:] = 0
    b.x, a.x = 50, 80
    do(w, e, b, "build", what="shelter")
    assert "Built by A2" in thing(w, 50, 50, "Shelter")


def test_the_viewer_gets_planted_crops_but_no_wild_ones():
    from tonglands.protocol import decode_frame, encode_frame

    w, e = scene()
    w.veg[10, 10:12], w.growth[10, 10:12], w.food[10, 10:12], w.moisture[10, 10:12] = Veg.GRAIN, 1.0, 0.5, 0.1
    w.tended[10, 11] = 0.4
    header, _ = decode_frame(encode_frame(e, {"x": 0, "y": 0, "w": 128, "h": 128, "max_dim": 128, "layers": []}))
    assert header["crops"] == [[11, 10, int(Veg.GRAIN), 1.0, 0.5, 0.1]]


def test_wild_plants_and_water_have_something_to_tell_too():
    from tonglands.materials import Veg
    from tonglands.things import describe, nature
    w = generate(load(overrides={"world.width": 64, "world.height": 64}))
    w.water[:], w.top[:], w.tended[:], w.burning[:], w.vigor[:] = 0, 0, 0, False, 1.0
    w.veg[10, 10], w.growth[10, 10], w.age[10, 10], w.moisture[10, 10] = Veg.TREE, 0.65, 2400, 0.4
    tree, = nature(w, 10, 10)
    assert tree["title"] == "Tree" and tree["facts"] == ["Gives 3 pieces of wood", "65% grown, 10.0 days old", "Soil is moist"]
    assert tree["bars"] == [{"name": "Growth", "share": 0.65}, {"name": "Moisture", "share": 0.4}]
    w.veg[10, 11], w.food[10, 11], w.burning[10, 11], w.vigor[10, 11] = Veg.BERRY, 0.4, True, 0.1
    bush, = nature(w, 11, 10)
    assert bush["title"] == "Berry bush" and {"On fire", "Bears 0.40 food", "Withering"} <= set(bush["facts"])
    w.tended[10, 11] = 0.5  # a planted one is told of with what they have made
    assert nature(w, 11, 10) == [] and describe(w, 11, 10)[0]["title"] == "Berry bush, planted" and len(describe(w, 11, 10)[0]["bars"]) == 2
    w.veg[10, 12] = Veg.GRASS
    assert nature(w, 12, 10) == []
    w.water[10, 13], w.fish[10, 13], w.river[10, 13] = 1.4, 0.7, False
    lake, = nature(w, 13, 10)
    assert lake["title"] == "Lake" and "Many fish" in lake["facts"] and "too deep" in lake["facts"][0] and lake["bars"] == [{"name": "Fish", "share": 0.7}]
    w.shelter[20, 20] = 0.5
    assert describe(w, 20, 20)[0]["bars"] == [{"name": "Condition", "share": 0.5}]


def test_a_viewer_learns_how_steep_a_cell_is():
    from tonglands.protocol import inspect
    from tonglands.systems.shelters import can_build, drop

    w = generate(load(overrides={"world.width": 48, "world.height": 48, "structures.steepest": 0.75}))
    for x, y in ((3, 5), (20, 31), (47, 47)):
        slope = inspect(w, x, y)["slope"]
        assert slope == {"falls": round(drop(w, x, y), 2), "most": 0.75}
        assert not (can_build(w, x, y) and slope["falls"] > 0.76)

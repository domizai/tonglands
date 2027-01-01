"""What lies within a step counts for making and building, and so does what is kept in a shelter of one's own there."""

from collections import deque

from tonglands.agents import avatar, belongings
from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.materials import within
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS


def being(id="Ann", x=16, y=16, **kw):
    return Agent(**{"id": id, "x": x, "y": y, "energy": 9000, "wake": False, "knows": [], "results": deque(maxlen=60), **kw})


def scene(*beings, **over):
    w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "time.start": 12.0, "deer.enabled": False, "wolves.enabled": False, "monster.enabled": False, "weather.lightning_per_day": 0.0, "terrain.metal_veins": 0, **over}))
    w.agents = {a.id: a for a in beings}
    w.water[:] = w.food[:] = w.shelter[:] = w.top[:] = w.rain[:] = w.damp[:] = 0
    w.veg[:], w.under[:], w.elev[:] = Veg.NONE, Mat.SOIL, 30.0
    w.springs[:], w.brim[:] = False, 0
    return w, Engine(w, SYSTEMS)


def do(w, e, a, **decision):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", **decision})
    return a.results[-1]


lay = lambda w, kind, n, x, y, **more: belongings.put(w, kind, n, x, y, **more)
there = lambda w: sorted((t["kind"], t["amount"], t["x"]) for t in w.lying.values())


def test_a_tool_can_be_made_of_what_lies_around_one():
    a = being()
    w, e = scene(a)
    lay(w, "metal", 3, 17, 17), lay(w, "wood", 5, 15, 16), lay(w, "wood", 5, 18, 16)  # the last two steps away
    assert (within(w, a, "metal"), within(w, a, "wood")) == (3, 5)
    assert any("metal enough for an axe; it also takes 1 wood (you have 5)" in s for s in (setattr(a, "knows", ["metal and axes"]), *perceive(w, a)[0]["self"]["situation"])[1:])
    said = do(w, e, a, action="build", what="axe")
    assert "you make an axe" in said and said.endswith("; you used 1 metal that lay ready and 1 wood that lay ready")
    assert a.axe and (a.metal, a.wood) == (0, 0) and there(w) == [("metal", 2, 17), ("wood", 4, 15), ("wood", 5, 18)]
    assert "you make a pickaxe" in do(w, e, a, action="build", what="pickaxe") and "you make a spear" in do(w, e, a, action="build", what="spear")


def test_what_one_carries_goes_first_and_an_empty_heap_is_gone():
    a = being(metal=1)
    w, e = scene(a)
    lay(w, "metal", 1, 17, 16), lay(w, "wood", 1, 16, 16)
    assert do(w, e, a, action="build", what="axe").endswith("; you used 1 wood that lay ready")
    assert a.metal == 0 and there(w) == [("metal", 1, 17)]


def test_too_far_away_is_no_help():
    a = being()
    w, e = scene(a)
    lay(w, "metal", 1, 18, 16), lay(w, "wood", 1, 17, 16)
    assert "you need 1 metal, in your hands or within a step" in do(w, e, a, action="build", what="axe") and len(w.lying) == 2


def test_a_shelter_and_a_wall_can_be_built_from_a_pile():
    a = being(wood=2)
    w, e = scene(a)
    lay(w, "wood", 9, 17, 16)
    assert "it is solid; you used 6 wood that lay ready" in do(w, e, a, action="build", what="shelter")
    assert a.wood == 0 and there(w) == [("wood", 3, 17)]
    a.x = 18
    assert "you build a wall 3 steps long to the E with 3 wood" in do(w, e, a, action="build", what="wall", target="E") and not w.lying


def test_a_fire_takes_only_one_piece_of_a_pile():
    a = being()
    w, e = scene(a)
    lay(w, "wood", 6, 17, 16)
    assert "you light a campfire with 1 wood" in do(w, e, a, action="build", what="campfire") and there(w) == [("wood", 5, 17)]
    a.wood = 2
    assert "you put 2 wood on the campfire" in do(w, e, a, action="build", what="campfire") and there(w) == [("wood", 5, 17)]


def test_clay_beside_the_fire_becomes_a_pot():
    a = being(clay=1)
    w, e = scene(a, **{"skills.pot_chance": 1.0})
    w.campfire[16, 17] = 500
    lay(w, "clay", 2, 15, 16)
    do(w, e, a, action="build", what="pot")
    assert a.plan["kind"] == "pottery" and a.clay == 2 and there(w) == [("clay", 1, 15)]
    for _ in range(60):
        e.step()
    assert len(a.pots) == 1 and a.clay == 0


def test_what_is_kept_counts_only_in_ones_own_shelter():
    a, b = being(), being("Bob", 18)
    w, e = scene(a, b)
    w.shelter[16, 17] = 1.0
    w.makers[(17, 16)] = ["Ann"]
    w.stores[(17, 16)] = [{"kind": "metal", "amount": 1, "by": ["Ann"]}, {"kind": "wood", "amount": 1, "by": ["Ann"]}]
    assert within(w, b, "wood") == 0 and "you need 1 metal" in do(w, e, b, action="build", what="axe")
    assert "you make an axe" in do(w, e, a, action="build", what="axe") and a.axe and not w.stores


def test_the_menu_of_ones_own_being_goes_by_the_same_rule():
    w, e = scene()
    assert avatar.enter(w, e, "Robin", 16, 16) is None
    me = w.agents["Robin"]
    me.wood = me.metal = me.axe = me.pickaxe = 0
    make = lambda: {o["label"]: o for o in next(o for o in avatar.options(w, {"id": "Robin"})["options"] if o["label"] == "Make")["options"]}
    at = lambda x: {o["label"]: o for o in avatar.options(w, {"x": x, "y": me.y})["options"]}
    assert make()["An axe"]["why"] == "it takes 1 metal and 1 wood; you have no metal and no wood, in your hands or right beside you"
    lay(w, "metal", 1, me.x + 1, me.y), lay(w, "wood", 4, me.x - 1, me.y)
    assert "act" in make()["An axe"]
    # For another place, it counts what lies there: it would leave the pile here behind.
    assert at(me.x + 8)["Build a shelter here"]["why"] == "you have no wood, in your hands or close by"
    lay(w, "wood", 2, me.x + 9, me.y)
    assert "act" in at(me.x + 8)["Build a shelter here"] and "act" in at(me.x + 8)["Light a campfire here"]

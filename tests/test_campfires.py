"""Campfires: warmth for everyone around, as long as somebody brings wood and keeps watch."""

from collections import deque

import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent, cold_drain, walkable
from tonglands.agents.perception import perceive
from tonglands.agents.relations import history
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import decode_frame, encode_frame
from tonglands.systems import SYSTEMS
from tonglands.systems.campfires import campfires, light, sides_in_water, too_wet
from tonglands.systems.ground import pour_out
from tonglands.systems.plants import can_sow
from tonglands.systems.shelters import can_build
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "time.day_ticks": 1200, "campfire.ticks_per_wood": 200, "campfire.max_ticks": 800, "genes.speed.mean": 0.25, **over}))
    w.water[:], w.top[:], w.rain[:] = 0, 0, 0
    w.under[0] = Mat.SOIL
    w.veg[:], w.growth[:], w.fuel[:] = Veg.GRASS, 1.0, 0.2
    w.food[:] = 0
    w.temperature[:] = 2.0
    w.time_of_day = 0.0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=50, **kw):
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=50), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def fire_at(w):
    ys, xs = w.campfire.nonzero()
    return int(xs[0]), int(ys[0])


def test_a_campfire_warms_everyone_around_it():
    a, near, far = being(wood=2), being("N", 52), being("F", 60)
    w, e = scene(a, near, far)
    cold = cold_drain(w, a)
    do(w, e, a, "build", what="a small campfire")
    assert "you light a campfire with 2 wood; it will burn for about 400 ticks" in a.results[-1] and a.wood == 0
    assert cold_drain(w, a) < 0.3 * cold and cold_drain(w, near) < cold and cold_drain(w, far) == cold
    p = perceive(w, a)[0]
    assert "a campfire warms you" in p["self"]["situation"]
    assert next(s for s in p["seen"] if s["id"] == "c1")["state"] == "burns well"
    x, y = fire_at(w)
    assert not walkable(w, x, y)


def test_others_feed_it_and_that_is_remembered():
    a, b = being(wood=1), being("B", 55, wood=2)
    w, e = scene(a, b)
    do(w, e, a, "build", what="campfire")
    do(w, e, b, "build", "c1", what="fire")
    for _ in range(40):
        e.step()
        if not b.plan:
            break
    assert "you put 2 wood on the campfire" in b.results[-1] and int((w.campfire > 0).sum()) == 1
    assert history(a, "B") == "kept the fire going for you"
    b.wood = 4
    do(w, e, b, "build", what="campfire")
    assert b.wood == 2  # it takes no more than it can hold
    do(w, e, b, "build", what="campfire")
    assert "needs no more wood" in b.results[-1]


ORDINARY = 0.00045


def rained_on(w, e, ticks, rain=ORDINARY):
    w.rain[:] = rain
    for _ in range(ticks):
        campfires(w, e)
    w.rain[:] = 0


def test_rain_puts_a_fire_out_and_its_wood_stays():
    w, e = scene(being())
    light(w, 60, 60, 4)
    rained_on(w, e, 120)
    assert w.campfire[60, 60] == 680  # it burns no faster in the rain
    rained_on(w, e, 10)
    assert w.campfire[60, 60] == 0 and 650 < w.cold_fire[60, 60] < 680
    assert [ev["kind"] for ev in e.events] == ["rained_out"]
    assert not walkable(w, 60, 60)
    for _ in range(20000):  # nobody comes: in the end nothing is left of it
        campfires(w, e)
    assert not w.fireplace.any() and not w.damp.any()


def test_a_short_shower_does_no_harm():
    w, e = scene(being())
    light(w, 60, 60, 4)
    rained_on(w, e, 80)
    for _ in range(300):
        campfires(w, e)
    rained_on(w, e, 80)
    assert w.campfire[60, 60] > 0


@pytest.mark.parametrize("state, burns", [(0.0, False), (0.5, True), (1.0, True)])
def test_next_to_a_shelter_it_stays_dry_longer(state, burns):
    w, e = scene(being())
    w.shelter[60, 60] = state
    light(w, 61, 60, 4)
    light(w, 63, 60, 4)  # too far away from it
    rained_on(w, e, 200)
    assert (w.campfire[60, 61] > 0) == burns and w.campfire[60, 63] == 0
    rained_on(w, e, 300)
    assert (w.campfire[60, 61] > 0) == (state == 1.0)


def test_a_cold_fire_is_lit_again_once_it_is_dry_without_new_wood():
    a = being(wood=2)
    w, e = scene(a)
    do(w, e, a, "build", what="campfire")
    x, y = fire_at(w)
    rained_on(w, e, 130)
    cold = next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "c2")
    assert cold["kind"] == "cold fireplace" and "too wet to light" in cold["state"]
    do(w, e, a, "build", "c2", what="campfire")
    assert "still too wet to light; it will be dry enough in about" in a.results[-1] and w.campfire[y, x] == 0
    a.wood = 1
    do(w, e, a, "build", what="campfire")
    assert "too wet around you" in a.results[-1] and a.wood == 1  # nor can another one be lit a step further
    a.wood = 0
    for _ in range(155):
        campfires(w, e)
    assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "c2")["state"] == "dry enough to be lit again"
    do(w, e, a, "build", what="campfire")
    assert "you light the cold fireplace again with the wood that lay there" in a.results[-1]
    assert w.campfire[y, x] > 200 and w.cold_fire[y, x] == 0 and int((w.campfire > 0).sum()) == 1
    assert e.events[-1]["kind"] == "campfire" and e.events[-1]["again"]


def test_somebody_walks_to_a_cold_fire_to_light_it():
    a = being(x=55)
    w, e = scene(a)
    w.cold_fire[50, 50] = 400
    do(w, e, a, "build", "c2", what="campfire")
    for _ in range(40):
        e.step()
        if not a.plan:
            break
    assert w.campfire[50, 50] > 0


def test_water_puts_it_out():
    w, e = scene(being())
    light(w, 60, 60, 1)
    pour_out(w, 61, 60, 1.0)
    assert w.campfire[60, 60] == 0 and w.cold_fire[60, 60] == 200 and too_wet(w, 60, 60)


def test_nothing_grows_or_is_built_in_a_cold_fireplace():
    w, _ = scene(being())
    w.cold_fire[60, 60] = 100
    w.veg[60, 60] = Veg.NONE
    assert not can_build(w, 60, 60) and not can_sow(w, 60, 60)


@pytest.mark.parametrize("watch, catches", [("nobody", True), ("awake", False), ("asleep", True)])
def test_an_unwatched_fire_can_set_dry_grass_alight(watch, catches):
    a = being(x=52 if watch != "nobody" else 90, sleeping_until=10**9 if watch == "asleep" else -1)
    w, e = scene(a, **{"campfire.spark": 0.2})
    w.moisture[:] = 0.1
    light(w, 50, 50, 4)
    for _ in range(100):
        campfires(w, e)
    assert bool(w.burning.any()) == catches and any(ev["kind"] == "spark" for ev in e.events) == catches


def test_wet_or_bare_ground_is_safe():
    w, e = scene(being(x=90), **{"campfire.spark": 1.0})
    w.moisture[:] = 0.8
    light(w, 50, 50, 4)
    w.moisture[78:83, 78:83], w.fuel[78:83, 78:83] = 0.1, 0.0
    light(w, 80, 80, 4)
    for _ in range(100):
        campfires(w, e)
    assert not w.burning.any()


def test_seen_from_far_away_at_night_only():
    a = being(x=20)
    w, _ = scene(a)
    light(w, 55, 50, 2)
    assert next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "c1")["dist"] == 35
    w.time_of_day = 0.5
    assert not any(s["id"] == "c1" for s in perceive(w, a)[0]["seen"])


def test_the_viewer_gets_campfires():
    w, e = scene(being())
    light(w, 10, 12, 1)
    header, _ = decode_frame(encode_frame(e, {"x": 0, "y": 0, "w": 128, "h": 128, "max_dim": 128, "layers": []}))
    assert header["campfires"] == [[10, 12, 200, 0.0]] and header["cold_fires"] == []
    w.damp[12, 10] = 1.0
    campfires(w, e)
    header, _ = decode_frame(encode_frame(e, {"x": 0, "y": 0, "w": 128, "h": 128, "max_dim": 128, "layers": []}))
    assert header["campfires"] == [] and header["cold_fires"][0][:3] == [10, 12, 199]


def test_water_poured_by_the_viewer_puts_it_out_too():
    from tonglands.systems.water import pour

    w, e = scene(being())
    light(w, 60, 60, 1)
    pour(w, 60, 60)
    campfires(w, e)
    assert w.campfire[60, 60] == 0 and w.cold_fire[60, 60] > 0


def test_the_info_box_tells_a_wet_fire_from_a_cold_one():
    from tonglands.things import describe

    w, _ = scene(being())
    light(w, 60, 60, 2)
    w.damp[60, 60], w.rain[60, 60] = 0.7, ORDINARY
    fire = next(t for t in describe(w, 60, 60) if t["title"] == "Campfire")
    assert any("soaked, it goes out" in f for f in fire["facts"]) and fire["bars"][1]["name"] == "Wetness"
    w.campfire[60, 60], w.cold_fire[60, 60] = 0, 300
    cold = next(t for t in describe(w, 60, 60) if t["title"] == "Cold fireplace")
    assert any("Too wet to light for about 61 ticks" in f for f in cold["facts"])


def test_rising_water_puts_a_fire_out():
    w, e = scene(being())
    light(w, 60, 60, 4)
    w.water[60, 61] = 0.5  # a stream on one side does nothing to it
    campfires(w, e)
    assert w.campfire[60, 60] > 0 and not e.events
    w.water[61, 60] = 0.5  # on two sides the ground there is soaked: it goes out, and its wood stays there, wet
    campfires(w, e)
    assert w.campfire[60, 60] == 0 and w.cold_fire[60, 60] > 500 and too_wet(w, 60, 60)
    assert [ev["kind"] for ev in e.events] == ["flooded_out"]
    w.water[60, 60] = 0.1  # and once it stands there it carries the wood away
    campfires(w, e)
    assert w.fireplace.any()  # not at once: a bucketful would do it otherwise
    for _ in range(20):
        campfires(w, e)
    assert not w.fireplace.any() and len(e.events) == 1


def test_what_was_soaked_from_below_dries_once_the_water_is_gone():
    w, e = scene(being())
    light(w, 60, 60, 4)
    w.water[60, 61] = w.water[60, 59] = 0.5
    campfires(w, e)
    w.water[:] = 0
    assert too_wet(w, 60, 60)
    for _ in range(int(w.cfg["campfire"]["dry_after"])):
        campfires(w, e)
    assert w.cold_fire[60, 60] > 0 and not too_wet(w, 60, 60)


def test_nobody_lights_a_fire_right_beside_water():
    a = being(wood=4)
    w, e = scene(a)
    w.water[:, a.x + 2 :] = 0.5  # the shore is two steps to the east
    for _ in range(6):  # whichever of the free cells it takes
        do(w, e, a, "build", what="campfire")
        x, y = fire_at(w)
        assert sides_in_water(w, x, y) == 0 and x <= a.x
        w.campfire[:] = 0
        a.wood = 4
    w.water[:] = 0.5
    w.water[a.y - 1 : a.y + 2, a.x] = 0  # on a spit of land there is water beside every place
    do(w, e, a, "build", what="campfire")
    assert "water right beside" in a.results[-1] and a.wood == 4 and not w.campfire.any()

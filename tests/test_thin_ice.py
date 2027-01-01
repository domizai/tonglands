"""Ice that melts under somebody: they are warned, and swim to the shore if they fall in."""

import pytest
from test_deer import being, scene

from tonglands.agents.body import to_shore
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.perception import perceive
from tonglands.agents.system import agents_tick
from tonglands.materials import Veg
from tonglands.systems import deer as herds
from tonglands.systems import wolves
from tonglands.systems.seasons import THIN

FROM, TO = 44, 59  # a lake, 1.5 deep


def lake(*agents, ice=1.0, warm=5.0, deer=(), snarl=None):
    w, e = scene(*agents, deer=deer, **{"tiredness.enabled": False})
    w.water[FROM:TO, FROM:TO], w.elev[FROM:TO, FROM:TO], w.ice[FROM:TO, FROM:TO], w.veg[FROM:TO, FROM:TO] = 1.5, 8.5, ice, Veg.NONE
    w.temperature[:] = warm
    if snarl:
        w.wolves, w.next_wolf, w.packs = {}, 1, {1: {"x": snarl[0], "y": snarl[1], "until": 10**9, "prey": None, "since": 0, "calm": 10**9}}
        wolves._add(w, *snarl, 1, born=w.tick - 5000, lifespan=12000).fed = 1.0
    e.systems = [agents_tick, herds.deer_herds, wolves.wolf_packs]
    return w, e


def run(e, ticks, until=lambda: False):
    for n in range(ticks):
        if until():
            return n
        e.step()
    return ticks


def test_whoever_stands_on_ice_that_gets_thin_is_told_once_and_woken():
    a = being("A", x=51, sleeping_until=10**9)
    w, e = lake(a)
    e.step()
    assert not a.warned_of_ice and a.is_sleeping(w.tick)
    w.ice[:] = THIN - 0.01
    run(e, 5)
    assert sum("the ice under you is melting and getting thin" in r for r in a.results) == 1
    assert a.wake and not a.is_sleeping(w.tick) and "the ice under you is getting thin" in a.wake_reasons
    p = perceive(w, a)[0]
    assert "you stand on the ice of frozen water; it is melting and thin" in p["self"]["situation"]
    assert next(s for s in p["seen"] if s["id"] == "w1")["ice"].startswith("it is melting and thin; you can walk on it")


@pytest.mark.parametrize("ice, warm, water", [(0.7, -3.0, 1.5), (1.2, 5.0, 1.5), (0.7, 5.0, 0.3)])
def test_no_warning_while_it_grows_is_thick_or_lies_over_shallow_water(ice, warm, water):
    a = being("A", x=51)
    w, e = lake(a, ice=ice, warm=warm)
    w.water[FROM:TO, FROM:TO] = water
    run(e, 3)
    assert not a.warned_of_ice and not any("getting thin" in r for r in a.results)


def test_far_from_the_shore_it_swims_there_by_itself_and_pays_for_every_tick():
    a = being("A", x=48, energy=9000)  # five steps to the west is land
    w, e = lake(a, ice=0.0)
    e.step()
    assert a.swims and a.state(w.tick) == "swimming" and "you are in deep water; you swim 5 steps to the W, to the shore" in a.results[-1]
    assert [x["kind"] for x in e.events] == ["fell_in"]
    ticks = run(e, 400, lambda: not a.swims)
    assert a.alive and a.x == FROM - 1 and 45 <= ticks <= 60 and 900 < 9000 - a.energy < 1500
    assert "you have swum to the shore and are out of the water" in a.results[-1] and a.wake


def test_it_swims_to_ice_that_still_carries_if_that_is_nearer():
    a = being("A", x=51)
    w, e = lake(a, ice=0.0)
    w.ice[50, 53] = 1.0
    e.step()
    assert "you swim 2 steps to the E, to the ice" in a.results[-1]
    run(e, 60, lambda: not a.swims)
    assert (a.x, a.y) == (53, 50) and "you have swum to the ice" in a.results[-1]


def test_the_weak_drown_far_out_and_not_near_the_shore():
    for x, lives in ((51, False), (45, True)):
        a = being("A", x=x, energy=900)
        w, e = lake(a, ice=0.0)
        run(e, 200, lambda: not a.alive or (e.events and not a.swims))
        assert a.alive == lives and (lives or a.cause == "drowned")


def test_beside_the_shore_one_step_is_enough():
    a = being("A", x=FROM, energy=9000)
    w, e = lake(a, ice=0.0)
    run(e, 3)
    assert not a.swims and a.x == FROM - 1 and a.energy > 8900 and not e.events


def test_nobody_thinks_while_swimming_and_the_world_does_not_wait_for_it():
    a = being("A", x=48, wake=True)
    w, e = lake(a, ice=0.0)
    e.step()
    rt = AgentRuntime(e, llm=None)
    a.wake = True
    assert rt._next_ones(w) == [] and not rt.busy(w)
    run(e, 100, lambda: not a.swims)
    assert rt.busy(w)


def test_mellows_and_snarls_swim_ashore_and_the_weak_drown():
    w, e = lake(being("A", x=20), ice=0.0, deer=[(48, 50)], snarl=(48, 53))
    d, o = w.deer["mellow1"], w.wolves["snarl1"]
    e.step()
    assert d.doing == o.doing == "swimming"
    from tonglands.agents.perception import _deer_doing
    assert _deer_doing(d).startswith("swimming")  # whoever sees it is told so
    run(e, 120)
    assert d.alive and o.alive and w.water[d.y, d.x] == w.water[o.y, o.x] == 0 and d.health < 1 and o.health < 1
    w, e = lake(being("A", x=20), ice=0.0, deer=[(51, 51)])
    d = w.deer["mellow1"]
    d.health = 0.1
    run(e, 120)
    assert not d.alive and d.cause == "drowned"


def test_there_is_a_way_around_others_and_none_where_there_is_no_land():
    w, _ = lake(being("A", x=45), ice=0.0)
    assert to_shore(w, 45, 50, set())[0][0] == 44
    assert to_shore(w, 45, 50, {(44, 50)})[0] in ((44, 49), (44, 51))
    w.water[:] = 2.0
    assert to_shore(w, 45, 50, set()) is None

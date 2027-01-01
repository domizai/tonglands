"""Beings on fire: who catches it, what their body does by itself, and what puts it out."""

import pytest
from test_deer import being, do, scene

from tonglands.agents import avatar, choices
from tonglands.agents.ablaze import catch, panics_for
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.perception import perceive
from tonglands.agents.system import agents_tick
from tonglands.protocol import agents_summary
from tonglands.systems import weather

BOLD, MIDDLING, TIMID = ({"courage": c} for c in (0.9, 0.5, 0.1))
STILL = {"ablaze.ignites": 0.0}


def tick(w, e, n=1):
    for _ in range(n):
        agents_tick(w, e)
        w.tick += 1


def burn_on(w, e, a, most=60):
    """Until the fire is out; how many ticks that took, and where it has been."""
    been = [(a.x, a.y)]
    for n in range(most):
        if not a.ablaze:
            return n, been
        tick(w, e)
        been.append((a.x, a.y))
    raise AssertionError("still on fire")


def test_burning_ground_sets_them_on_fire_and_they_burn_on_beside_it():
    a = being(traits=TIMID)
    w, e = scene(a, **STILL)
    w.burning[50, 50] = True
    tick(w, e)
    w.burning[:] = False
    assert a.ablaze and (a.x, a.y) != (50, 50) and any("you catch fire from the wildfire" in r for r in a.results)
    ticks, _ = burn_on(w, e, a)
    assert ticks == 19 and a.energy == pytest.approx(5000 - 20 * 100, abs=10)
    assert "the fire on you has burned out; in 19 ticks it has cost you 2000 energy; you ran around in panic" in a.results[-1] and a.wake


def test_the_fearful_run_in_circles_and_the_brave_roll():
    timid, bold, middling = being("T", 20, 20, traits=TIMID), being("B", 60, 60, traits=BOLD), being("M", 90, 90, traits=MIDDLING)
    w, e = scene(timid, bold, middling, **STILL)
    assert [panics_for(w, a) for a in (timid, middling, bold)] == [20, 10, 0]
    for a in (timid, middling, bold):
        catch(w, e, a, "the wildfire")
    screams = {v["agent"]: v["screams"] for v in e.events if v["kind"] == "caught_fire"}
    assert screams == {"T": True, "M": True, "B": False}
    out, been, did = {}, {a: [] for a in "TMB"}, {a: [] for a in "TMB"}
    for n in range(25):
        tick(w, e)
        for a in (timid, middling, bold):
            been[a.id].append((a.x, a.y))
            if a.ablaze:
                did[a.id].append(a.ablaze["how"])
            else:
                out.setdefault(a.id, n + 1)
    assert out == {"B": 10, "M": 15, "T": 20}
    assert set(did["T"]) == {"panics"} and set(did["B"]) == {"rolls"} and set(did["M"]) == {"panics", "rolls"}
    assert len(set(been["B"])) == 1 and len(set(been["T"])) > 5
    assert max(max(abs(x - 20), abs(y - 20)) for x, y in been["T"]) <= 6  # round and round, not away


def test_the_brave_run_to_water_close_by():
    a = being(traits=BOLD)
    w, e = scene(a, **STILL)
    w.water[50, 54] = 0.3
    catch(w, e, a, "the wildfire")
    ticks, _ = burn_on(w, e, a)
    assert ticks < 10 and (a.x, a.y) == (54, 50) and "you run to the water, and it puts out the fire on you" in a.results[-1]


def test_whoever_carries_water_uses_it_unless_they_panic():
    bold, timid = being("B", 20, 20, traits=BOLD, water=0.5), being("T", 60, 60, traits=TIMID, water=0.5)
    w, e = scene(bold, timid, **STILL)
    for a in (bold, timid):
        catch(w, e, a, "the wildfire")
    tick(w, e, 2)
    assert not bold.ablaze and bold.water == 0 and timid.ablaze and timid.water == 0.5


def test_rain_and_water_let_nobody_burn():
    a = being(traits=TIMID)
    w, e = scene(a)
    w.rain[:] = 0.001
    catch(w, e, a, "the lightning")
    assert not a.ablaze
    w.rain[:] = 0
    catch(w, e, a, "the lightning")
    tick(w, e)
    w.rain[:] = 0.001
    tick(w, e)
    assert not a.ablaze and "the rain puts out the fire on you" in a.results[-1]


def test_others_see_it_and_can_put_it_out():
    a, helper, far = being("A", traits=TIMID), being("H", 53, 50, water=1.0), being("F", 66, 50, sleeping_until=10**9)
    w, e = scene(a, helper, far, **STILL, **{"genes.speed.mean": 0.8})
    catch(w, e, a, "the wildfire")
    assert "you see A on fire and hear A scream, 3 steps to the W" in helper.results[-1] and helper.wake
    assert "you hear A scream, 16 steps to the W" in far.results[-1] and not far.is_sleeping(w.tick)
    assert next(s for s in perceive(w, helper)[0]["seen"] if s["id"] == "A")["doing"] == "on fire, running around and screaming"
    do(w, e, helper, "pour", "A")
    ticks, _ = burn_on(w, e, a)
    assert ticks < 12 and "H pours water on you, and the fire on you goes out" in "".join(a.results)
    assert a.bonds["H"]["put_out"] == 1 and helper.bonds["A"]["i_put_out"] == 1 and "the fire on A goes out" in helper.results[-1]


def test_nobody_thinks_while_on_fire_and_the_world_does_not_wait():
    a = being(traits=TIMID, wake=True)
    w, e = scene(a, **STILL)
    mind = AgentRuntime(e)
    assert mind.busy(w)
    catch(w, e, a, "the wildfire")
    assert not mind.busy(w)
    w.intents.append(("A", {"thought": "", "action": "sleep"}))
    tick(w, e)
    assert a.ablaze and not a.is_sleeping(w.tick) and a.wake


def test_one_can_die_of_it():
    a = being(traits=TIMID, energy=450)
    w, e = scene(a, **STILL)
    catch(w, e, a, "the wildfire")
    tick(w, e, 6)
    assert not a.alive and a.cause == "burned" and a.ablaze is None


def test_they_can_set_dry_grass_alight():
    a = being(traits=TIMID, energy=9000)
    w, e = scene(a, **{"ablaze.ignites": 1.0})
    w.moisture[:] = 0.0
    catch(w, e, a, "the wildfire")
    tick(w, e, 3)
    assert w.heat.max() == pytest.approx(0.6)


def test_who_survives_lightning_burns():
    a = being(x=32, y=32, energy=10000, traits=TIMID)
    w, e = scene(a)
    weather._hit(w, e, a)
    assert a.ablaze and a.energy == 1000 and "you catch fire from the lightning" in a.results[-1]


def test_a_person_steers_and_otherwise_the_body_rolls():
    me = being("Me", human=True)
    w, e = scene(me, **STILL)
    catch(w, e, me, "the wildfire")
    tick(w, e)
    assert me.ablaze["how"] == "rolls"
    assert avatar.command(w, e, {"do": "walk", "x": 56, "y": 50}) is None
    tick(w, e, 4)
    assert me.ablaze["how"] == "runs" and me.x > 50


def test_the_menu_offers_water_for_them():
    me, a = being("Me", human=True, water=1.0), being("A", 51, 50, traits=TIMID)
    w, e = scene(me, a, **STILL)
    labels = lambda: [o["label"] for o in choices.at(w, me, 51, 50, "A")["options"]]
    assert "Pour water on A" not in labels()
    catch(w, e, a, "the wildfire")
    assert labels()[0] == "Pour water on A"
    assert next(s for s in agents_summary(w) if s["id"] == "A")["ablaze"] == "panics"


def test_it_can_be_turned_off():
    a = being()
    w, e = scene(a, **{"ablaze.ticks": 0})
    w.burning[50, 50] = True
    tick(w, e)
    assert not a.ablaze and a.energy == pytest.approx(5000 - 30, abs=5)


def test_a_save_keeps_the_fire(tmp_path):
    from tonglands import saves
    from tonglands.config import load

    a = being(traits=TIMID)
    w, e = scene(a, **STILL)
    catch(w, e, a, "the wildfire")
    tick(w, e, 3)
    path = tmp_path / "x.npz"
    saves.write(path, *saves.snapshot(e, "x"))
    before = dict(a.ablaze)
    saves.put(e, saves.read(path, load()))
    assert e.world.agents["A"].ablaze == before

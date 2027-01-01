"""Seeing in the dark: only what is close, or lit by a fire."""

from collections import deque

import numpy as np
import pytest

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.agents.sight import darkness, lit, now, sees
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.systems import SYSTEMS, wolves
from tonglands.terrain import generate

GENOME = {"speed": 0.5, "sight": 20, "capacity": 3.0, "lifespan": 15000, "temperature": 0.8, "memory": 50, "patience": 9000}


def being(id, x, **kw):
    return Agent(id=id, x=x, y=50, energy=9000, born=-4000, genome=dict(GENOME), wake=False, results=deque(maxlen=50), **kw)


def scene(*agents, hour=0, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "deer.enabled": False, "wolves.enabled": False, "terrain.metal_veins": 0, "terrain.clay_patches": 0, "terrain.rock_outcrops": 0, **over}))
    w.water[:], w.food[:], w.veg[:] = 0, 0, Veg.GRASS
    w.agents = {a.id: a for a in agents}
    w.tick = round(hour * w.cfg["time"]["day_ticks"] / 24)
    w.time_of_day = hour / 24
    return w, Engine(w, SYSTEMS)


ids = lambda w, a: {s["id"] for s in perceive(w, a)[0]["seen"]}


def test_it_grows_dark_in_the_evening_and_light_in_the_morning():
    w, _ = scene()
    dark = []
    for hour in range(25):
        w.time_of_day = hour / 24 % 1
        dark.append(darkness(w))
    assert dark[7:18] == [0.0] * 11 and dark[21:] == [1.0] * 4 and dark[:4] == [1.0] * 4
    assert 0 < dark[18] < dark[19] < dark[20] < 1 and dark[4:7] == pytest.approx([dark[20], dark[19], dark[18]])


def test_at_night_only_what_is_close_is_seen():
    a, near, far = being("A", 50), being("N", 57), being("F", 62)
    w, _ = scene(a, near, far)
    w.veg[50, 45], w.food[50, 45] = Veg.BERRY, 1.0
    w.veg[50, 38], w.food[50, 38] = Veg.BERRY, 1.0
    w.water[50, 64] = 2.0
    p = perceive(w, a)[0]
    assert now(w, a) == 8 and ids(w, a) == {"N", "f1"} and "in the dark you see 8 steps far" in p["world"]["time"]
    w.time_of_day = 0.5
    p = perceive(w, a)[0]
    assert ids(w, a) == {"N", "F", "f1", "f2", "w1"} and p["world"]["time"] == "afternoon"


def test_a_fire_lights_what_is_around_it_for_all_to_see():
    a, warm, dark = being("A", 50), being("W", 66), being("D", 62)
    w, _ = scene(a, warm, dark, **{"campfire.light": 3})
    assert ids(w, a) == set()
    w.campfire[50, 68] = 200
    assert ids(w, a) == {"W", "c1"}  # the fire, and who sits beside it, but not who stands in the dark between
    assert "A" not in ids(w, warm)  # who is by the fire doesn't see further into the dark
    w.campfire[50, 68], w.burning[50, 64] = 0, True
    assert ids(w, a) == {"W", "D", "x1"}


def test_light_is_the_square_around_every_fire_across_the_edges_too():
    w, _ = scene(**{"campfire.light": 4})
    rng = np.random.default_rng(3)
    w.campfire[rng.integers(128, size=12), rng.integers(128, size=12)] = 100
    w.burning[1, 126] = True
    ys, xs = np.arange(-15, 26) % 128, np.arange(110, 151) % 128
    fires = np.argwhere((w.campfire > 0) | w.burning)
    ring = lambda a, b: min(abs(a - b), 128 - abs(a - b))
    slow = np.array([[any(ring(y, fy) <= 4 and ring(x, fx) <= 4 for fy, fx in fires) for x in xs] for y in ys])
    assert (lit(w, ys, xs) == slow).all() and slow.any() and not slow.all()


def test_the_night_hides_deeds_and_a_fire_shows_them():
    for fire in (False, True):
        a, victim, witness = being("A1", 50), being("A2", 51), being("A3", 64)
        w, e = scene(a, victim, witness, **{"agents.attack_chance": 1.0})
        if fire:
            w.campfire[52, 51] = 300
        a.targets = perceive(w, a)[1]
        apply_decision(w, e, a, {"thought": "", "action": "attack", "target": "A2"})
        die(w, e, victim, "killed")
        saw = " ".join(witness.results)
        assert ("you see A1 attack A2" in saw) == fire and ("you see A2 die" in saw) == fire


def test_wolves_are_noticed_when_they_come_close():
    a = being("A1", 64)
    w, e = scene(a, **{"wolves.enabled": True})
    w.tick, w.wolves, w.next_wolf = 1200, {}, 1
    w.packs = {1: {"x": 50, "y": 50, "until": 10**9, "prey": None, "since": 0, "calm": 0}}
    wolves._add(w, 50, 50, 1, born=w.tick - 5000, lifespan=12000).fed = 0.3
    hunted = lambda: any("after you" in s for s in perceive(w, a)[0]["self"]["situation"])
    e.step()
    assert w.packs[1]["prey"] == "A1" and not a.results and not a.wake and not hunted()
    for _ in range(40):
        e.step()
        if a.results:
            break
    assert "comes towards you" in a.results[0] and int(a.results[0].split(" steps away")[0].split()[-1]) in (7, 8)
    assert a.wake and hunted() and sum("towards you" in r for r in a.results) == 1


def test_nightfall_is_not_taken_for_old_age_and_the_dark_can_be_switched_off():
    a = being("A1", 50)
    w, e = scene(a, hour=17, **{"tiredness.enabled": False})
    for _ in range(300):
        e.step()
    assert now(w, a) == 8 and not any("it used to be" in r for r in a.results)
    w.cfg["agents"]["night_sight"] = 1.0
    assert now(w, a) == 20 and "dark" not in perceive(w, a)[0]["world"]["time"] and sees(w, a, 70, 50)

"""Sown fields have to feed those who sow them, within the time they have."""

import numpy as np
import pytest

from tonglands.agents.body import populate
from tonglands.agents.mind import charged_tokens
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.systems import SYSTEMS
from tonglands.systems.plants import grow_plants, plant_seed
from tonglands.terrain import generate


def field(species="grain", temperature=22.0, care=None):
    """Two plants of a kind on good ground: one sown by a beginner, one that came up by itself."""
    w = generate(load(overrides={"world.width": 96, "world.height": 96, "weather.lightning_per_day": 0.0}))
    w.water[:], w.veg[:], w.food[:], w.tended[:] = 0, Veg.NONE, 0, 0
    w.cfg["plants"]["spread_speed"] = 0.0
    care = w.cfg["skills"]["care"] if care is None else care
    assert plant_seed(w, 50, 50, species, None, tended=care, clear_grass=True)
    assert plant_seed(w, 60, 50, species, None, tended=0.0, clear_grass=True)
    w.moisture[:], w.temperature[:], w.fertility[:] = 1.0, temperature, 0.8
    return w


def grow(w, ticks):
    every = int(w.cfg["plants"]["every"])
    for _ in range(ticks // every):
        w.tick += every
        grow_plants(w, None)
        w.moisture[:], w.fertility[:] = 1.0, 0.8


def test_a_beginners_grain_bears_within_half_a_day():
    w = field()
    grow(w, 600)
    assert w.food[50, 50] >= 0.1
    assert w.growth[50, 60] < 1.0 and w.food[50, 60] == 0  # the wild one still takes its time


def test_a_picked_field_bears_again_sooner_than_a_wild_plant():
    w = field("berry")
    w.growth[50, 50] = w.growth[50, 60] = 1.0
    w.food[50, 50] = w.food[50, 60] = 0.0
    grow(w, 60)
    assert w.food[50, 50] > 3 * w.food[50, 60] > 0


def test_sown_plants_stand_the_cold_better_but_not_frost():
    cold = load()["species"]["grain"]["temp_min"]
    assert cold > 0
    w = field(temperature=cold)
    grow(w, 200)
    assert w.growth[50, 50] > 0.02 > w.growth[50, 60]
    w = field(temperature=-2.0)
    start = float(w.growth[50, 50])
    grow(w, 200)
    assert w.growth[50, 50] <= start


@pytest.mark.parametrize("seed", [5, 7, 42])
def test_agents_start_where_it_is_warm_enough_to_grow_food(seed):
    w = generate(load(overrides={"world.width": 160, "world.height": 160, "world.seed": seed}))
    populate(w)
    e = Engine(w, SYSTEMS)
    spots = [(a.y, a.x) for a in w.agents.values()]
    w.agents.clear()
    felt = []
    for _ in range(int(w.cfg["time"]["day_ticks"])):
        e.step()
        if w.tick % 50 == 0:
            felt.append(np.mean([w.temperature[p] for p in spots]))
    assert np.mean(felt) > w.cfg["agents"]["start_warmth"] - 3


def test_the_rules_every_agent_is_told_are_free():
    rules = "x" * 4000
    assert charged_tokens({"prompt_tokens": 3000, "completion_tokens": 80}, rules) == 2080
    assert charged_tokens({"prompt_tokens": 0, "completion_tokens": 0}, rules) == 0
    assert charged_tokens({"prompt_tokens": 1000, "completion_tokens": 80}, rules) == 80  # never less than the answer

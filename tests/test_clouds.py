"""Clouds form where the air is full, and by day where it rises, before it is."""

import numpy as np

from tonglands.config import load
from tonglands.systems.climate import capacity, climate, rising
from tonglands.terrain import generate


def scene(humidity, hour, **climate_config):
    w = generate(load(overrides={"world.width": 48, "world.height": 32, "world.seed": 3, "climate.settle_days": 0.0}))
    w.cfg["climate"].update(evaporation_water=0.0, evaporation_soil=0.0, air_diffusion=0.0, **climate_config)
    w.wind_strength, w.time_of_day = 0.0, hour / 24
    climate(w, None)  # as warm as it is at that hour
    w.vapour, w.cloud = (humidity * capacity(w)).astype(np.float32), np.zeros_like(w.cloud)
    return w


def test_in_air_that_isnt_full_clouds_form_only_where_it_rises():
    w = scene(0.7, 15)
    up = rising(w)
    climate(w, None)
    assert (w.cloud[up > 0.6] > 0).all() and (w.cloud[up == 0] == 0).all()
    assert 0.02 < (w.cloud > 0).mean() < 0.6


def test_more_of_them_by_day_and_none_without_rising_air():
    amount = []
    for hour in (15, 3):
        w = scene(0.7, hour)
        climate(w, None)
        amount.append(float(w.cloud.sum()))
    assert amount[0] > 0 and amount[1] == 0
    w = scene(0.7, 15, lift=0.0)
    climate(w, None)
    assert w.cloud.sum() == 0


def test_the_pattern_is_the_same_again_goes_round_the_world_and_wanders():
    w = scene(0.7, 15)
    now = rising(w)
    assert np.array_equal(now, rising(w)) and now.min() == 0 and 0.5 < now.max() <= 1
    for axis in (0, 1):  # nothing breaks off at the edge
        inside = np.abs(np.diff(now, axis=axis)).max()
        assert np.abs(now.take(0, axis) - now.take(-1, axis)).max() <= inside * 1.2
    w.tick += 60
    soon = np.abs(rising(w) - now).mean()
    w.tick += 540
    assert 0 < soon < np.abs(rising(w) - now).mean()


def test_no_water_is_made_or_lost():
    w = generate(load(overrides={"world.width": 48, "world.height": 48}))
    total = lambda: sum(float(a.sum(dtype=np.float64)) for a in (w.water, w.soil, w.vapour, w.cloud))
    before = total()
    for _ in range(300):
        climate(w, None)
        w.tick += 1
    assert abs(total() - before) < 0.001 * before

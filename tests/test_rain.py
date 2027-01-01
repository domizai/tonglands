"""Rain comes in showers that wet the ground, and a cloud that has rained itself out is gone."""

import numpy as np

from tonglands.agents.perception import soil_words
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.systems.climate import climate
from tonglands.terrain import generate


def under_a_cloud(density):
    """Dry land everywhere, no wind, and air so full that clouds neither grow nor dissolve."""
    w = generate(load(overrides={"world.width": 64, "world.height": 64, "weather.lightning_per_day": 0.0}))
    w.cfg["climate"].update(air_diffusion=0.0, condensation=0.0, soil_drain=0.0, evaporation_soil=0.0)
    w.wind_strength = 0.0
    w.water[:], w.soil[:], w.cloud[:], w.rain[:] = 0, 0, density, 0
    w.soil_capacity[:] = w.cfg["climate"]["soil_capacity"]
    return w


def test_one_shower_is_enough_for_dry_ground():
    w = under_a_cloud(1.05 * load()["climate"]["rain_threshold"])
    ticks = 0
    climate(w, None)
    while (w.rain > 0).any():
        ticks += 1
        assert ticks < 200, "it should stop raining"
        climate(w, None)
    assert ticks > 20  # long enough to notice
    assert soil_words(float(w.moisture.min())) == "moist"


def test_what_is_left_of_a_cloud_does_not_rain_again_by_itself():
    cc = load()["climate"]
    w = under_a_cloud(0.9 * cc["rain_threshold"])
    climate(w, None)
    assert not (w.rain > 0).any()  # not thick enough to begin
    w.rain[:] = 1e-4  # but if it is raining already, it goes on
    climate(w, None)
    assert (w.rain > 0).all()


def test_rain_neither_makes_nor_loses_water():
    w = generate(load(overrides={"world.width": 96, "world.height": 96, "weather.lightning_per_day": 0.0, "agents.count": 0}))
    w.agents.clear()
    w.cloud += 0.04
    e = Engine(w, SYSTEMS)

    def total():
        return sum(float(a.sum(dtype=np.float64)) for a in (w.water, w.soil, w.vapour, w.cloud))

    before = total()
    for _ in range(150):
        e.step()
    assert abs(total() - before) < 0.001 * before

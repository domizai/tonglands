"""Rivers: they stay within their banks, keep running between two rains, and no water is made up for it."""

import numpy as np
import pytest

from tonglands.config import load
from tonglands.engine import Engine
from tonglands.hydrology import NEIGHBOURS
from tonglands.systems import SYSTEMS
from tonglands.systems.springs import springs
from tonglands.terrain import generate


def world(size=64, seed=42, **over):
    w = generate(load(overrides={"world.width": size, "world.height": size, "world.seed": seed, "weather.lightning_per_day": 0.0, "agents.enabled": False, "deer.enabled": False, **over}))
    return w, Engine(w, SYSTEMS)


@pytest.mark.parametrize("seed", [42, 7, 11])
def test_a_new_river_stands_below_its_banks(seed):
    w, _ = world(128, seed)
    level = np.where(w.river, w.elev + w.water, -np.inf)
    lake = (w.water > 0) & ~w.river
    for d in NEIGHBOURS:
        beside = np.roll(level, d, (0, 1))
        assert not ((beside > w.elev + 1e-3) & ~w.river & ~lake).any(), "it would run out over its bank"


@pytest.mark.parametrize("size, seed", [(64, 42), (64, 7), (128, 42), (128, 7), (128, 11)])
def test_at_the_start_no_water_stands_higher_than_the_dry_ground_beside_it(size, seed):
    w, _ = world(size, seed)
    level, wet = w.elev + w.water, w.water > 0
    for d in NEIGHBOURS:
        dry_beside = wet & ~np.roll(wet, d, (0, 1))
        assert not (dry_beside & (level > np.roll(w.elev, d, (0, 1)) + 1e-3)).any()


@pytest.mark.parametrize("seed", [42, 7])
def test_rivers_still_run_after_two_days(seed):
    w, e = world(seed=seed)
    before = w.total_water()
    for _ in range(2400):
        e.step()
    assert (w.water[w.river] > 0.06).mean() > 0.9
    assert w.total_water() == pytest.approx(before, rel=1e-3)


def test_springs_give_what_the_lakes_lose_and_no_more_than_they_have():
    w, e = world(128, 7)
    total, here = float(w.water.sum(dtype=np.float64)), float(w.water[w.springs].sum())
    springs(w, e)
    gave = float(w.water[w.springs].sum()) - here
    assert 0.5 < gave / (w.cfg["water"]["spring_flow"] * w.springs.sum()) < 1.01
    assert float(w.water.sum(dtype=np.float64)) == pytest.approx(total, rel=1e-6)
    for _ in range(3000):  # without anything flowing back
        springs(w, e)
    lake = (w.brim > 0) & (w.brim - w.elev > 1.0) & ~w.springs
    assert (w.brim - w.elev - w.water)[lake].max() <= w.cfg["water"]["spring_depth"] + 0.01  # they stay nearly full
    w.brim[:] = 0  # a save from before there was one
    w.water = np.minimum(w.water, 0.4)
    before = w.water.copy()
    springs(w, e)
    assert np.array_equal(before, w.water)


def test_the_land_is_not_cut_to_pieces():
    w, e = world(128)
    for _ in range(600):
        e.step()
    assert (w.water[w.river] <= w.cfg["agents"]["deep_water"]).mean() > 0.4  # places to wade through


def test_the_page_is_told_where_the_beds_of_rivers_are():
    """Only there, and on slopes, does it let water be heard: a lake is silent."""
    import numpy as np

    from tonglands.config import load
    from tonglands.engine import Engine
    from tonglands.protocol import decode_frame, encode_frame
    from tonglands.terrain import generate

    world = generate(load(None, {"world.seed": 3, "world.width": 64, "world.height": 64}))
    _, layers = decode_frame(encode_frame(Engine(world, []), {"layers": ["river"]}))
    assert world.river.any()
    assert np.array_equal(layers["river"] > 0, world.river)

"""No walls of earth in a new world: what is too steep slides down before there are rivers, plants or beings."""

import numpy as np
import pytest

from tonglands.config import load
from tonglands.slopes import AROUND, no_steeper, slide
from tonglands.terrain import generate


def steepest(e) -> float:
    """Layers from a cell to any of its eight neighbours, per cell. The world runs into itself."""
    return max(float((np.abs(e - np.roll(e, (-dy, -dx), (0, 1))) / np.hypot(dx, dy)).max()) for dx, dy in AROUND)


def made(seed, kind, **over):
    return generate(load(overrides={"world.seed": seed, "world.width": 48, "world.height": 48, **{f"terrain.{k}": v for k, v in over.items()}}), landscape=kind)


def test_earth_slides_until_it_rests_and_none_is_lost():
    e = np.zeros((20, 20), np.float32)
    e[5:9, 5:9] = 12.0  # a tower
    e[0, 0] = 1.0  # and a small bump far away
    after = slide(e, 2.5)
    assert steepest(e) == 12.0 and steepest(after) <= 2.52
    assert after.sum() == pytest.approx(e.sum(), abs=0.01) and after[0, 0] == 1.0
    assert (after[5:9, 5:9] < 12.0).any() and (after[4, 5:9] > 0).all()
    assert np.array_equal(slide(after * 0.9, 2.5), after * 0.9)  # what isn't too steep stays exactly as it is


def test_the_highest_ground_that_is_nowhere_too_steep():
    e = np.full((12, 12), 9.0)
    e[6, 6] = 0.0
    low = no_steeper(e, 2.0)
    assert low[6, 7] == 2.0 and low[6, 9] == 6.0 and low[7, 7] == pytest.approx(2.0 * 2**0.5) and low[0, 0] == 9.0


@pytest.mark.parametrize("kind", ["hills", "forest", "lakes", "valley", "desert"])
def test_no_new_world_has_walls(kind):
    for seed in range(6):
        assert steepest(made(seed, kind).elev) <= 2.55


def test_mountains_stay_mountains_without_walls():
    before, after = [], []
    for seed in range(12):
        old, new = made(seed, "mountains", max_step=0), made(seed, "mountains")
        before.append(steepest(old.elev))
        after.append(steepest(new.elev))
        assert np.ptp(new.elev) > 0.8 * np.ptp(old.elev)
        # Water stands below its shores, as it always has.
        top = new.elev + new.water
        for dx, dy in AROUND:
            beside = np.roll(np.where(new.water > 0, top, -np.inf), (-dy, -dx), (0, 1))
            assert (beside[new.water <= 0] <= new.elev[new.water <= 0] + 1e-3).all()
    assert np.median(before) > 5 and np.median(after) <= 2.55 and np.mean(after) < 0.6 * np.mean(before)


def test_gentle_land_is_as_it_was():
    for seed in range(4):
        old, new = made(seed, "plains", max_step=0), made(seed, "plains")
        assert np.allclose(old.elev, new.elev, atol=1e-5) and np.allclose(old.water, new.water, atol=1e-5)

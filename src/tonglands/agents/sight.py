"""How far one sees: less in the dark, but what a fire lights can be seen from as far as by day.

ability(..., "sight") is what the eyes can do, by day. What is asked here is what they see now.
"""

import math

import numpy as np

from .body import ability, steps, wrap_delta


def darkness(world) -> float:
    """0 by day, 1 from about nine in the evening to three; dusk and dawn lie in between."""
    return min(1.0, max(0.0, (math.cos(2 * math.pi * world.time_of_day) + 0.1) / 0.75))


def by_day(world, agent) -> int:
    return int(ability(world, agent, "sight"))


def now(world, agent) -> int:
    """How far it sees where no fire burns."""
    far = by_day(world, agent)
    return max(min(far, 2), int(far * (1.0 - (1.0 - world.cfg["agents"]["night_sight"]) * darkness(world))))


def lit(world, ys: np.ndarray, xs: np.ndarray) -> np.ndarray:
    """Which cells of a window (rows and columns as they are on the map) a campfire or wildfire lights."""
    r = int(world.cfg["campfire"]["light"])
    if not (world.campfire.any() or world.burning.any()):
        return np.zeros((len(ys), len(xs)), bool)
    wide = np.ix_((ys[0] + np.arange(-r, len(ys) + r)) % world.h, (xs[0] + np.arange(-r, len(xs) + r)) % world.w)
    fire = ((world.campfire[wide] > 0) | world.burning[wide]).astype(np.int32)
    # How many fires there are in the square around each cell, from sums over all cells before it.
    sums = np.pad(fire.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    n = 2 * r + 1
    return (sums[n:, n:] - sums[:-n, n:] - sums[n:, :-n] + sums[:-n, :-n]) > 0


def sees(world, agent, x: int, y: int) -> bool:
    """Whether it can see what is at a place, if its eyes are open."""
    away = steps(*wrap_delta(world, agent.x, agent.y, x, y))
    if away > by_day(world, agent):
        return False
    return away <= now(world, agent) or bool(lit(world, np.array([y]), np.array([x]))[0, 0])

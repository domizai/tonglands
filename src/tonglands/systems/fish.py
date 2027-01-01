"""Fish: a stock that lives in deeper water, grows back, spreads, and can be fished out.

world.fish says how full of fish each cell is, 0..1. It grows fastest when half full, so a
water fished empty needs long to recover, and only from fish left there or swimming in from
next to it. Where the water gets too shallow, the fish are gone.
"""

import numpy as np

from .seasons import ice_opens

SIDES = [(0, 1), (0, -1), (1, 0), (-1, 0)]


def fishable(world) -> np.ndarray:
    return world.water >= world.cfg["fish"]["min_depth"]


def init_fish(world) -> None:
    home = fishable(world)
    # Small ponds and streams hold few: they need open water around them.
    room = home.astype(np.float32)
    for _ in range(3):
        room = (room + sum(np.roll(room, s, (0, 1)) for s in SIDES)) / 5.0
    rng = np.random.default_rng(int(world.cfg["world"]["seed"]) + 77)  # its own, so known worlds stay as they are
    world.fish = np.where(home, np.clip(room * rng.uniform(0.6, 1.0, home.shape), 0.0, 1.0), 0.0).astype(np.float32)


def fish_stock(world, engine) -> None:
    fc = world.cfg["fish"]
    every = int(fc["every"])
    if world.tick % every:
        return
    home = fishable(world)
    f = np.where(home, world.fish, 0.0)
    # Swimming to neighbouring water, from fuller to emptier. None get lost on the way.
    change = np.zeros_like(f)
    for side in ((0, 1), (1, 0)):
        back = (-side[0], -side[1])
        both = home & np.roll(home, back, (0, 1))
        flow = np.where(both, (f - np.roll(f, back, (0, 1))) * fc["spread"], 0.0)
        change += np.roll(flow, side, (0, 1)) - flow
    f = f + change
    f = f + fc["growth"] * every * f * (1.0 - f)
    world.fish = np.clip(f, 0.0, 1.0).astype(np.float32)


def _reach(world, x: int, y: int) -> tuple:
    """The water a line reaches: 5 by 5 cells."""
    return np.ix_(np.arange(y - 2, y + 3) % world.h, np.arange(x - 2, x + 3) % world.w)


def density(world, x: int, y: int) -> float:
    """How full of fish the water around a cell is, 0..1."""
    here = _reach(world, x, y)
    home = (world.water[here] >= world.cfg["fish"]["min_depth"]) & (world.ice[here] < ice_opens(world))  # through thick ice no line gets to them
    return float(world.fish[here][home].mean()) if home.any() else 0.0


def far_out(world, x: int, y: int) -> bool:
    """Whether nobody gets a line there from where one can stand: there the large ones live."""
    from ..agents.body import walkable

    return not any(walkable(world, x + sx, y + sy) for sx in (-1, 0, 1) for sy in (-1, 0, 1))


def land_fish(world, x: int, y: int, want: float) -> float:
    """Take up to `want` food in fish out of the water around a cell, at most 60% of what is there."""
    here, per_cell = _reach(world, x, y), world.cfg["fish"]["food_per_cell"]
    open_ = world.ice[here] < ice_opens(world)
    there = float(world.fish[here][open_].sum()) * per_cell
    got = min(want, 0.6 * there)
    if there > 0:
        world.fish[here] *= np.where(open_, 1.0 - got / there, 1.0)
    return got

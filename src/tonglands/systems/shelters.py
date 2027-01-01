"""Shelters: built by agents from wood, they keep cold and rain off everyone close by.

A shelter stands on one cell (world.shelter, 0 none to 1 complete) and protects its own cell
and the 8 around it, as well as it is built. It falls apart over days, more slowly the better
the builder (world.shelter_quality), and heat from a wildfire destroys it. More wood builds it
up again, whoever brings it. Water that stands in it takes away its warmth, but not its roof. Things can be kept in it (agents/stores.py). A house is a better one: houses.py.
"""

import numpy as np

from ..materials import FUNGI, Veg
from .houses import FINISHED, dry
from .houses import gone as nothing_left


def shelters(world, engine) -> None:
    """One tick of wear, and of fire damage."""
    if not world.shelter.any():
        return
    sc = world.cfg["shelter"]
    standing = world.shelter > 0
    wear = sc["wear"] / (1.0 + sc["quality_lasts"] * world.shelter_quality)
    wear = wear * (1.0 + (max(1.0, sc["flood_wear"]) - 1.0) * (1.0 - dry(world)))
    burnt = np.where(world.heat > 0.3, world.heat * sc["fire_damage"], 0.0)
    if world.houses:
        hc, houses = world.cfg["house"], world.house == FINISHED
        wear = np.where(houses, wear / max(1e-6, hc["lasts"]), wear)
        burnt = np.where(houses, burnt * hc["fire_damage"], burnt)
    world.shelter = np.where(standing, world.shelter - wear - burnt, 0.0).astype(np.float32)
    gone = standing & (world.shelter <= 0.02)
    if world.stores:
        from ..agents.stores import spill

        for y, x in np.argwhere(gone):
            spill(world, (int(x), int(y)))
    for y, x in np.argwhere(gone & (world.house > 0)):
        nothing_left(world, int(x), int(y))
    world.shelter[gone] = 0.0
    world.shelter_quality[gone] = 0.0


def protection(world, x: int, y: int) -> float:
    """How well a cell is protected, 0..1: the best shelter within one step."""
    ys, xs = np.arange(y - 1, y + 2) % world.h, np.arange(x - 1, x + 2) % world.w
    return float(world.shelter[np.ix_(ys, xs)].max())


def can_build(world, x: int, y: int) -> bool:
    """Whether a shelter, a wall or a campfire can stand there: nothing else does, and it is flat enough."""
    return is_free(world, x, y) and not too_steep(world, x, y)


def too_steep(world, x: int, y: int) -> bool:
    return drop(world, x, y) > world.cfg["structures"]["steepest"]


def drop(world, x: int, y: int) -> float:
    """How many layers the ground falls across a cell, from its highest corner to its lowest. A corner is as high as the
    four cells that meet there are on average, just as the land is drawn."""
    ys, xs = np.arange(y - 1, y + 2) % world.h, np.arange(x - 1, x + 2) % world.w
    e = world.elev[np.ix_(ys, xs)]
    corners = (e[:2, :2] + e[1:, :2] + e[:2, 1:] + e[1:, 1:]) / 4
    return float(corners.max() - corners.min())


def is_free(world, x: int, y: int) -> bool:
    x, y = x % world.w, y % world.h
    return bool(
        world.shelter[y, x] == 0
        and world.structure[y, x] == 0
        and not world.fireplace[y, x]
        and world.veg[y, x] in (Veg.NONE, Veg.GRASS, Veg.BUSH, *FUNGI)
        and not world.burning[y, x]
        and world.water[y, x] <= world.cfg["water"]["wet_depth"]
    )


def add_to_shelter(world, x: int, y: int, amount: float, quality: float) -> float:
    """Build up a shelter by `amount`; its quality is the mix of everyone's work. Returns its state."""
    x, y = x % world.w, y % world.h
    before = float(world.shelter[y, x])
    after = min(1.0, before + amount)
    if after > 0:
        added = after - before
        world.shelter_quality[y, x] = (world.shelter_quality[y, x] * before + quality * added) / after
    world.shelter[y, x] = after
    for field in (world.veg, world.growth, world.food, world.vigor, world.age, world.tended):
        field[y, x] = 0
    return after

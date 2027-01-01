"""What a world has of everything right now, for whoever watches: on what share of all cells there is some of it, and
how much that is. Only counted, nothing in the simulation depends on it."""

import numpy as np

from .materials import Mat, Veg
from .systems.plants import WOOD_SHARE, WOODY

# What the ground shows, where no water stands on it.
GROUND = {"soil": Mat.SOIL, "sand": Mat.SAND, "clay": Mat.CLAY, "stone": Mat.STONE}


def stocks(world) -> dict:
    """Shares in percent of all cells. Of wood, food and metal also the amount: in pieces, in meals, in pieces."""
    share = lambda where: round(100 * float(np.count_nonzero(where)) / world.water.size, 2)
    wet = world.water > world.cfg["water"]["wet_depth"]
    # As cut_wood() and dig_cell() would find it.
    pieces = np.where(np.isin(world.veg, WOODY) & ~world.burning, (world.growth / WOOD_SHARE + 1e-6).astype(int), 0)
    food = np.where(world.veg == Veg.TOADSTOOL, 0.0, world.food)
    # Down to where one can dig, without what has been dug away.
    deep = min(world.depth, int(world.cfg["ground"]["max_depth"]))
    layer = np.arange(deep)[:, None, None]
    metal = ((world.under[:deep] == Mat.ORE) & (layer >= world.top)).sum(axis=0)
    ground = world.surface_material()
    return {
        "water": share(wet),
        "wood": [share(pieces), int(pieces.sum())],
        "food": [share(food >= world.cfg["agents"]["min_food"]), round(float(food.sum(dtype="float64")) / world.cfg["agents"]["meal"])],
        "metal": [share(metal), int(metal.sum())],
        "grass": share(world.veg == Veg.GRASS),
        **{name: share((ground == mat) & ~wet) for name, mat in GROUND.items()},
    }

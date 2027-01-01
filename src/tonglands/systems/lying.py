"""What water and fire do to the things that lie on the ground (world.lying, and the spears in world.spears).

What each kind is like stands in kinds.py. What floats drifts from cell to cell to where the water stands lower, until it washes up or
comes to a lake that stands still. In shallow water food goes bad faster (agents/pots.py) and seeds drown; deep water swallows both, and
everything that doesn't float. A wildfire burns what can burn, and spoils the food in pots. On ice things lie as on land.
What is carried or kept in a shelter is none of this file's business.
"""

import math

from .. import kinds
from .seasons import on_ice
from .water import DISTANCE, NEIGHBOURS

RUNS = 0.01  # layers by which the water has to stand lower a step away to carry something there: a lake is never quite level


def in_water(world, thing: dict) -> float:
    """How deep it lies in water; 0 on land, on ice or in a puddle."""
    x, y = thing["x"], thing["y"]
    deep = float(world.water[y, x])
    return 0.0 if deep <= world.cfg["water"]["wet_depth"] or on_ice(world, x, y) else deep


def _hours(world, hours: float) -> float:
    """In ticks."""
    return hours * world.cfg["time"]["ticks_per_hour"]


def _downstream(world, x: int, y: int) -> tuple[int, int] | None:
    """The cell beside it to which the water runs most, unless something stands there."""
    here, best, most = float(world.elev[y, x] + world.water[y, x]), None, RUNS
    for (sy, sx), far in zip(NEIGHBOURS, DISTANCE):
        i, j = (x + sx) % world.w, (y + sy) % world.h
        if world.water[j, i] <= world.cfg["water"]["wet_depth"] or world.structure[j, i] or world.shelter[j, i] > 0 or world.fireplace[j, i] or on_ice(world, i, j):
            continue
        if (drop := (here - float(world.elev[j, i] + world.water[j, i])) / far) > most:
            best, most = (i, j), drop
    return best


def lying(world, engine) -> None:
    bc, deep = world.cfg["belongings"], world.cfg["agents"]["deep_water"]
    every = max(1, round(_hours(world, 1.0) / bc["drifts"])) if bc["drifts"] > 0 else 0
    drown = math.ceil(_hours(world, bc["seeds_drown"]))
    for things in (world.lying, world.spears):
        for n, (i, thing) in enumerate(list(things.items())):
            what, x, y = kinds.of(thing.get("kind", "spear")), thing["x"], thing["y"]
            if world.burning[y, x]:
                if what.burns:
                    del things[i]
                    continue
                if what.holds:
                    thing["holds"].clear()
            depth = in_water(world, thing)
            if not depth:
                thing.pop("soaked", None)
                continue
            if depth > deep and not what.floats:
                del things[i]
            elif what.drowns:
                thing["soaked"] = thing.get("soaked", 0) + 1
                if thing["soaked"] >= drown:
                    del things[i]
            elif what.floats and every and (world.tick + n) % every == 0 and (to := _downstream(world, x, y)):
                thing["x"], thing["y"] = to

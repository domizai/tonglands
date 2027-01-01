"""Ground: water seeping sideways into the soil and creeping downhill in it, and digging.

Seepage: soil next to standing water draws from it, and passes moisture on to soil a few cells
further. That makes river banks fertile and lets a dug channel water the fields beside it.

Creeping: what is in the soil moves on to lower cells, so hollows stay moist for longer than slopes.
In both, water only moves; nothing is created or lost.

Digging takes the top layer off a cell. Everything else follows from the other systems: water
runs into what lies lower, bare ground doesn't burn, deep water can't be walked through.
"""

import numpy as np

from ..materials import Mat, Veg
from .climate import SOIL_FACTOR, update_moisture
from .seasons import ice_opens
from .structures import NAMES
from .water import DISTANCE, NEIGHBOURS

SIDES = [(0, 1), (0, -1), (1, 0), (-1, 0)]
DIGGABLE = (Mat.SOIL, Mat.CLAY, Mat.SAND, Mat.ORE)


def seep(world, engine) -> None:
    gc = world.cfg["ground"]
    every = int(gc["every"])
    if world.tick % every or gc["seep"] <= 0:
        return
    wet = world.water > world.cfg["water"]["wet_depth"]
    if not wet.any():
        return
    cap = world.soil_capacity
    rate = min(0.2, gc["seep"] * every)

    # From standing water into the soil beside it. No cell gives more than a fifth of its water.
    wants = []
    asked = np.zeros_like(world.water)
    dry_room = np.where(wet, 0.0, cap - world.soil) * rate
    for side in SIDES:
        # What the neighbour on this side would take from here.
        w = np.where(wet, np.roll(dry_room, (-side[0], -side[1]), (0, 1)), 0.0)
        wants.append(w)
        asked += w
    share = np.minimum(1.0, np.divide(world.water * 0.2, asked, out=np.zeros_like(asked), where=asked > 0))
    for side, w in zip(SIDES, wants):
        given = w * share
        world.water -= given.astype(np.float32)
        world.soil += np.roll(given, side, (0, 1)).astype(np.float32)
    # A dry cell between several wet ones may get more than it holds: the rest stands on it.
    over = np.maximum(world.soil - cap, 0.0) * ~wet
    world.soil -= over
    world.water += over

    # On through the soil, from wetter to drier, within a few cells of the water.
    near = wet.copy()
    for _ in range(int(gc["reach"])):
        near = near | np.roll(near, 1, 0) | np.roll(near, -1, 0) | np.roll(near, 1, 1) | np.roll(near, -1, 1)
    active = near & ~wet & (cap > 0)
    frac = np.divide(world.soil, cap, out=np.zeros_like(world.soil), where=cap > 0)
    change = np.zeros_like(world.soil)
    for side in ((0, 1), (1, 0)):  # each pair of neighbours once
        other_frac, other_cap = np.roll(frac, (-side[0], -side[1]), (0, 1)), np.roll(cap, (-side[0], -side[1]), (0, 1))
        both = active & np.roll(active, (-side[0], -side[1]), (0, 1))
        flow = np.where(both, (frac - other_frac) * np.minimum(cap, other_cap) * rate, 0.0)
        change += np.roll(flow, side, (0, 1)) - flow
    world.soil = np.maximum(0.0, world.soil + change).astype(np.float32)


def creep(world, engine) -> None:
    """Soil water moves on to whatever lies lower next to it: the steeper, the more of it, and never uphill. So hollows
    stay moist for longer after a rain than the slopes above them. What reaches a river or lake joins it, and where the
    soil is full already, the water comes to the surface and runs on there."""
    gc = world.cfg["ground"]
    every = int(gc["every"])
    if world.tick % every or gc["creep"] <= 0:
        return
    wet = world.water > world.cfg["water"]["wet_depth"]
    # Down to the surface of water, not to its bed.
    level = world.elev + np.where(wet, world.water, 0.0)
    drops, total, steepest = [], np.zeros_like(world.soil), np.zeros_like(world.soil)
    for (dy, dx), dist in zip(NEIGHBOURS, DISTANCE):
        d = np.maximum(world.elev - np.roll(level, (-dy, -dx), (0, 1)), 0.0) / dist
        drops.append(d)
        total += d
        steepest = np.maximum(steepest, d)
    share = min(0.5, gc["creep"] * every) * np.minimum(1.0, steepest / gc["creep_slope"])
    leaves = np.where(wet, 0.0, world.soil * share)
    part = np.divide(leaves, total, out=np.zeros_like(leaves), where=total > 0)
    comes = np.zeros_like(leaves)
    for (dy, dx), d in zip(NEIGHBOURS, drops):
        comes += np.roll(d * part, (dy, dx), (0, 1))
    soil = world.soil - np.where(total > 0, leaves, 0.0) + np.where(wet, 0.0, comes)
    over = np.where(wet, 0.0, np.maximum(soil - world.soil_capacity, 0.0))
    world.soil = (soil - over).astype(np.float32)
    world.water += (over + np.where(wet, comes, 0.0)).astype(np.float32)


def _around(world, x: int, y: int) -> tuple:
    """The cell and its 8 neighbours, as an index."""
    return np.ix_(np.arange(y - 1, y + 2) % world.h, np.arange(x - 1, x + 2) % world.w)


def scoop(world, x: int, y: int, want: float) -> float:
    """Take up to `want` layers of water from around a cell, at most half of what stands there."""
    here = _around(world, x, y)
    there = np.where((world.water[here] > world.cfg["water"]["wet_depth"]) & (world.ice[here] < ice_opens(world)), world.water[here] * 0.5, 0.0)
    total = float(there.sum())
    if total <= 0:
        return 0.0
    got = min(want, total)
    world.water[here] -= (there * (got / total)).astype(np.float32)
    return got


def pour_out(world, x: int, y: int, amount: float) -> int:
    """Pour water over a cell and its neighbours: it puts out fire and soaks into the soil; what
    doesn't fit stands on the ground. Returns how many burning cells it put out."""
    here = _around(world, x, y)
    out = int(world.burning[here].sum())
    world.burning[here] = False
    world.cold_fire[here] += world.campfire[here]  # what is left of the wood stays, soaked
    world.campfire[here] = 0.0
    world.damp[here] = 1.0
    world.heat[here] = 0.0
    each = amount / 9.0
    fits = np.minimum(np.where(world.water[here] > world.cfg["water"]["wet_depth"], 0.0, world.soil_capacity[here] - world.soil[here]), each)
    fits = np.maximum(fits, 0.0)
    world.soil[here] += fits.astype(np.float32)
    world.water[here] += (each - fits).astype(np.float32)
    update_moisture(world)
    return out


def why_not_dig(world, x: int, y: int, rock: bool = False) -> str | None:
    """What stops digging in a cell, in words; None if nothing does. `rock`: that it is hard doesn't matter."""
    x, y = x % world.w, y % world.h
    if world.water[y, x] > world.cfg["agents"]["deep_water"]:
        return "deep water"
    if world.burning[y, x]:
        return "fire"
    if world.fireplace[y, x]:
        return "a campfire"
    if world.shelter[y, x] > 0:
        return "a house" if world.house[y, x] else "a shelter"
    if world.structure[y, x]:
        return f"a {NAMES[int(world.structure[y, x])]}"
    if world.veg[y, x] in (Veg.TREE, Veg.FRUIT_TREE):
        return "a tree"
    if world.tended[y, x] > 0:
        return "a planted field"
    if int(world.surface_material()[y, x]) not in DIGGABLE and not (rock and has_stone(world, x, y)):
        return "hard rock"
    if world.top[y, x] >= world.cfg["ground"]["max_depth"]:
        return "a ditch that is as deep as you can dig"
    return None


def has_metal(world, x: int, y: int) -> bool:
    """Whether the reddish rock shows there."""
    x, y = x % world.w, y % world.h
    return bool(world.top[y, x] < world.depth and int(world.under[world.top[y, x], y, x]) == Mat.ORE)


def has_clay(world, x: int, y: int) -> bool:
    """Whether clay shows there."""
    x, y = x % world.w, y % world.h
    return bool(world.top[y, x] < world.depth and int(world.under[world.top[y, x], y, x]) == Mat.CLAY)


def has_stone(world, x: int, y: int) -> bool:
    """Whether bare grey rock shows there."""
    x, y = x % world.w, y % world.h
    return bool(world.top[y, x] < world.depth and int(world.under[world.top[y, x], y, x]) == Mat.STONE)


def dig_cell(world, x: int, y: int) -> None:
    """Take off one layer. What grew there is gone; soil water that no longer fits stands in the hole."""
    x, y = x % world.w, y % world.h
    world.top[y, x] += 1
    world.elev[y, x] -= 1.0
    for field in (world.veg, world.growth, world.food, world.vigor, world.age, world.tended, world.fuel, world.felled, world.shoots, world.broken):
        field[y, x] = 0
    world.soil_capacity[y, x] = world.cfg["climate"]["soil_capacity"] * SOIL_FACTOR[int(world.surface_material()[y, x])]
    over = max(0.0, float(world.soil[y, x] - world.soil_capacity[y, x]))
    world.soil[y, x] -= over
    world.water[y, x] += over

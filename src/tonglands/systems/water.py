"""Surface water flowing downhill.

Flow is a mass-conserving relaxation on the height map, 8-connected, wrapping at the
edges. Each substep, every wet cell passes part of its water to neighbours whose
surface (ground plus water) lies lower, in proportion to the drop. A cell never
gives away more than `max_outflow` of its water (friction), and never more than half the drop to any one
neighbour, so levels settle instead of sloshing back and forth.

Where water comes from and where it goes (rain, evaporation, soil) is the climate
system's job (systems/climate.py). Here water only moves.
"""

import math

import numpy as np

NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
DISTANCE = [math.hypot(dy, dx) for dy, dx in NEIGHBOURS]


def flow_water(world, engine) -> None:
    wc = world.cfg["water"]
    water = world.water

    # Films too thin to matter evaporate, so the map doesn't fill with traces of water.
    # They go into the air, so no water is lost.
    film = (water > 0) & (water < wc["min_depth"])
    if film.any():
        world.vapour[film] += water[film]
        water[film] = 0.0

    # The bed of a river holds the water back: it runs slower and stands higher than on open ground.
    slow = np.where(world.river, wc["max_outflow"] * wc["river_speed"], wc["max_outflow"]).astype(np.float32)
    for _ in range(int(wc["substeps"])):
        _relax(world, wc["rate"], slow, wc["friction_depth"])


def _relax(world, rate: float, max_outflow: float | np.ndarray = 1.0, friction_depth: float = 0.0) -> None:
    water = world.water
    head = world.elev + water
    drops = []
    total = np.zeros_like(water)
    for (dy, dx), dist in zip(NEIGHBOURS, DISTANCE):
        # Drop from this cell to its neighbour at (y + dy, x + dx), per unit of distance.
        d = np.maximum(head - np.roll(head, (-dy, -dx), (0, 1)), 0.0) / dist
        drops.append(d)
        total += d
    # Friction: at most this share of a cell's water leaves per pass. Without it, water on a
    # slope races down in a thin film; with it, rivers run slower and deeper.
    share = max_outflow
    if friction_depth > 0:
        # Shallow water flows slower (like Manning's rule, speed grows with depth^(2/3)),
        # so small streams and runoff linger and stay visible instead of racing away.
        share = max_outflow * np.clip((water / friction_depth) ** (2.0 / 3.0), 0.02, 1.0)
    move = np.minimum(water * share, total * rate)
    share = np.divide(move, total, out=np.zeros_like(move), where=total > 0)
    water -= move
    for (dy, dx), d in zip(NEIGHBOURS, drops):
        water += np.roll(d * share, (dy, dx), (0, 1))


def pour(world, x: int, y: int, amount: float = 0.5, radius: int = 1) -> None:
    """Add water around a cell: full amount in the middle, less towards the edge of the brush.

    Wets the ground and takes all heat out, so a fire there goes out.
    """
    r = max(0, int(radius))
    offsets = np.arange(-r, r + 1)
    dy, dx = np.meshgrid(offsets, offsets, indexing="ij")
    dist = np.hypot(dy, dx)
    inside = dist <= r + 0.5
    weight = np.where(inside, 1.0 - 0.5 * dist / (r + 1), 0.0)
    ys = (y + dy[inside]) % world.h
    xs = (x + dx[inside]) % world.w
    world.water[ys, xs] += (amount * weight[inside]).astype(np.float32)
    world.moisture[ys, xs] = 1.0
    world.heat[ys, xs] = 0.0
    world.burning[ys, xs] = False
    world.damp[ys, xs] = 1.0  # so a campfire goes out as well

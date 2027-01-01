"""Drainage, rivers and ponds, computed once at world generation.

The world wraps around, so no water can leave over an edge. Every land cell
drains into a lake. A priority flood from the lakes gives each cell the cell it
drains into (its parent), the order of the flood, and the spill level of any
depression on the way. Flow accumulation along that tree gives the catchment of
every cell: how many cells of rain pass through it. Rivers are where the
catchment is large.
"""

import heapq

import numpy as np

from .noise import fbm
from .slopes import SHALLOW, no_steeper

NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def priority_flood(elev: np.ndarray, seeds: np.ndarray):
    """Flood from the seed cells uphill, 8-connected, wrapping at the edges.

    Returns (filled, parent, order) as flat arrays:
      filled  spill level: the lowest water level from which the cell drains to a seed
      parent  the cell this cell drains into (-1 for seeds)
      order   cells in flood order, seeds first; downstream always comes before upstream
    """
    h, w = elev.shape
    flat = elev.ravel().astype(np.float64).tolist()
    n = h * w
    filled = [0.0] * n
    parent = [-1] * n
    visited = [False] * n
    order = []

    seed_idx = np.flatnonzero(seeds.ravel()).tolist()
    if not seed_idx:
        seed_idx = [int(np.argmin(elev))]
    heap = []
    for s in seed_idx:
        visited[s] = True
        filled[s] = flat[s]
        heap.append((flat[s], s))
    heapq.heapify(heap)

    pop, push = heapq.heappop, heapq.heappush
    while heap:
        z, c = pop(heap)
        order.append(c)
        y, x = divmod(c, w)
        up, mid, down = ((y - 1) % h) * w, y * w, ((y + 1) % h) * w
        left, right = (x - 1) % w, (x + 1) % w
        for nb in (up + left, up + x, up + right, mid + left, mid + right, down + left, down + x, down + right):
            if not visited[nb]:
                visited[nb] = True
                f = flat[nb]
                if f < z:
                    f = z
                filled[nb] = f
                parent[nb] = c
                push(heap, (f, nb))

    return np.array(filled), np.array(parent, np.int64), np.array(order, np.int64)


def accumulate(parent: np.ndarray, order: np.ndarray, rain: np.ndarray) -> np.ndarray:
    """Catchment per cell: own rain plus everything upstream."""
    acc = rain.ravel().astype(np.float64).tolist()
    par = parent.tolist()
    for c in reversed(order.tolist()):
        p = par[c]
        if p >= 0:
            acc[p] += acc[c]
    return np.array(acc)


def rivers(elev: np.ndarray, water: np.ndarray, rc: dict, rng: np.random.Generator, most: float = 0.0) -> dict:
    """Carve rivers and fill ponds. Returns the new elevation and water, plus masks. `most`: layers a river falls from one cell to the
    next; 0: as many as it likes."""
    shape = elev.shape
    lakes = water > 0
    land = ~lakes

    # Rivers follow a slightly perturbed surface: smooth noise makes them meander,
    # fine noise breaks ties on flat ground. Only used for routing, not stored.
    route = (
        elev
        + fbm(shape, rc["meander_size"], 2, 0.5, rng) * rc["meander"]
        + rng.random(shape, dtype=np.float32) * rc["routing_noise"]
    )
    filled, parent, order = priority_flood(route, lakes)
    flow = accumulate(parent, order, np.ones(shape)).reshape(shape)
    filled = filled.reshape(shape)

    channel = land & (flow >= rc["threshold"])
    springs = _sources(channel, parent)
    entry = _entries(channel, lakes, parent)

    depth = np.where(
        channel,
        np.clip(rc["min_depth"] + rc["depth_per_doubling"] * np.log2(np.maximum(flow, 1) / rc["threshold"]), 0, rc["max_depth"]),
        0.0,
    )
    radius = np.where(channel, (flow >= rc["wide_1"]).astype(int) + (flow >= rc["wide_2"]).astype(int), -1)
    surface = np.where(channel, _within_banks(elev, filled, channel, radius, parent, order, rc["freeboard"], float((elev + water)[lakes].max(initial=-np.inf)), most), np.inf)
    river, surface, depth = _widen(channel, surface, depth, radius, land)

    # River bed: the water surface only falls downstream and stays below the banks.
    bed = np.minimum(elev, surface - depth)
    new_elev = np.where(river, bed, elev).astype(np.float32)
    river_water = np.where(river, surface - bed, 0.0)

    # Ponds: hollows on the way of the water, deep enough on the surface it was routed on. They are sunk
    # into the real ground, so that they stand below their banks.
    pond = land & ~river & (filled - route > rc["pond_min_depth"])
    pond, pond_level = _sink(pond, elev, np.where(river, new_elev + river_water, np.inf), rc["freeboard"], new_elev, most)
    pond_depth = np.maximum(filled - route, filled - elev) * rc["pond_depth"]
    new_elev = np.where(pond, np.minimum(new_elev, pond_level - pond_depth), new_elev).astype(np.float32)
    pond_water = np.where(pond, pond_level - new_elev, 0.0)

    new_water = (water + river_water + pond_water).astype(np.float32)
    return {
        "elev": new_elev,
        "water": new_water,
        "river": river,
        "flow": flow.astype(np.float32),
        "springs": springs,
        "entry": entry,
    }


def _sink(pond: np.ndarray, ground: np.ndarray, river: np.ndarray, freeboard: float, beds: np.ndarray, most: float) -> tuple[np.ndarray, np.ndarray]:
    """The level of every pond: even, and lower than its banks. A pond touches a river only where both
    stand equally high. Else the river would take the short way through the pond, and its bed around it
    would lie dry. With `most`, none stands so high above something close by that its banks would be steeper than that many layers
    per cell: it has run out until they are not. `beds`: the ground with the rivers in it. Returns the ponds and their levels."""
    h, w = pond.shape
    pond, out = pond.copy(), np.zeros(pond.shape)
    seen = np.zeros(pond.shape, bool)
    found = []
    for start in map(tuple, np.argwhere(pond)):
        if seen[start]:
            continue
        seen[start] = True
        cells, bank, stream = [start], np.inf, np.inf
        for y, x in cells:  # grows while it is gone through
            for dy, dx in NEIGHBOURS:
                c = ((y + dy) % h, (x + dx) % w)
                if not pond[c]:
                    if np.isfinite(river[c]):
                        stream = min(stream, river[c])
                    else:
                        bank = min(bank, ground[c])
                elif not seen[c]:
                    seen[c] = True
                    cells.append(c)
        found.append((min(bank - freeboard, stream), cells))
    high = no_steeper(beds, most) if most > 0 else None  # how high the ground may be everywhere
    for level, cells in sorted(found, key=lambda f: f[0]):  # from the lowest on, as each may be what is close by to the next
        if high is not None:
            shore = [(high[c], c) for y, x in cells for c in (((y + dy) % h, (x + dx) % w) for dy, dx in NEIGHBOURS) if not pond[c] and not np.isfinite(river[c])]
            level = min(level, min(shore)[0] - freeboard) if shore else level
            if np.isfinite(level):
                floor = np.full(pond.shape, np.inf)
                floor[tuple(zip(*cells))] = level - SHALLOW
                high = no_steeper(np.minimum(high, floor), most)
        # A river falls along the shore of a pond. Where it stands higher, a strip of bank stays.
        for y, x in cells:
            if any(level + 0.1 < river[c] < np.inf for c in (((y + dy) % h, (x + dx) % w) for dy, dx in NEIGHBOURS)):
                pond[y, x] = False
        for c in cells:
            out[c] = level if np.isfinite(level) else ground[c]
    return pond, out


def _within_banks(elev, filled, channel, radius, parent, order, freeboard: float, lake_level: float, most: float = 0.0) -> np.ndarray:
    """The level of the water in every channel cell: lower than the ground beside it, and falling all
    the way down. The course was found on a surface with bends added, where the real ground can be
    lower beside the river than under it; without this, the water ran out over its banks and the bed
    stayed dry. Where the course crosses a rise, this cuts a small gorge. It never stands lower than the
    lakes: they would run back into it. Where it would fall too far at once, it has cut itself deeper into the land above."""
    ground = np.where(channel, np.inf, elev)
    bank = np.minimum(elev, filled).astype(np.float64)
    lowest = ground
    for r in range(3):  # as far as the river is wide, and one cell more
        lowest = np.minimum.reduce([lowest, *(np.roll(lowest, d, (0, 1)) for d in NEIGHBOURS)])
        bank = np.where(radius == r, np.minimum(bank, lowest - freeboard), bank)
    level = bank.ravel().tolist()
    is_channel = channel.ravel().tolist()
    down = parent.tolist()
    for c in reversed(order.tolist()):  # from the springs to the lakes
        p = down[c]
        if is_channel[c] and p >= 0 and is_channel[p] and level[p] > level[c] - 0.005:
            level[p] = level[c] - 0.005
    level = np.maximum(np.array(level), lake_level)
    if most > 0:
        level = _down_to(level, elev, channel, radius, down, [c for c in order.tolist() if is_channel[c]], freeboard, lake_level, most)
    return level.reshape(elev.shape)


def _down_to(level, elev, channel, radius, down, course, freeboard: float, lake_level: float, most: float) -> np.ndarray:
    """Lowers rivers until they fall no more than `most` layers from cell to cell, and until none runs along a ledge so high above
    lower ground close by, or above another river, that its bank would have to be a wall. They still fall all the way down."""
    h, w = elev.shape
    is_channel = channel.ravel()
    for _ in range(30):
        before = level.copy()
        for c in course:  # from the lakes up to the springs
            p = down[c]
            if p >= 0:
                straight = c // w == p // w or c % w == p % w
                level[c] = min(level[c], (level[p] if is_channel[p] else lake_level) + most * (1.0 if straight else 2**0.5))
        ground = no_steeper(np.where(channel, level.reshape(h, w) - SHALLOW, elev), most)
        near = np.where(channel, np.inf, ground)
        for r in range(3):
            near = np.minimum.reduce([near, *(np.roll(near, d, (0, 1)) for d in NEIGHBOURS)])
            level = np.where((radius == r).ravel(), np.minimum(level, near.ravel() - freeboard), level)
        level = np.maximum(level, lake_level)
        for c in reversed(course):
            p = down[c]
            if p >= 0 and is_channel[p]:
                level[p] = max(lake_level, min(level[p], level[c] - 0.005))
        if np.abs(level - before)[is_channel].max(initial=0.0) < 0.01:
            break
    return level


def _entries(channel, lakes, parent) -> np.ndarray:
    """For every cell, the flat index of the first river or lake cell on its way downhill.

    Soil water drains there: rain that soaked into a hillside reaches the network at
    the spring or river cell its path first meets. River and lake cells are their own
    entry. Found by pointer jumping along the drainage tree (log2 of the path length
    passes), so it stays fast on large maps.
    """
    n = channel.size
    is_entry = (channel | lakes).ravel()
    nxt = np.where(is_entry | (parent < 0), np.arange(n), parent)
    while True:
        jumped = nxt[nxt]
        if np.array_equal(jumped, nxt):
            break
        nxt = jumped
    return nxt.reshape(channel.shape).astype(np.int64)


def _sources(channel: np.ndarray, parent: np.ndarray) -> np.ndarray:
    """Channel cells with no channel flowing into them: where rivers start."""
    idx = np.flatnonzero(channel.ravel())
    down = parent[idx]
    has_inflow = np.zeros(channel.size, bool)
    has_inflow[down[down >= 0]] = True
    return channel & ~has_inflow.reshape(channel.shape)


def _widen(channel, surface, depth, radius, land):
    """Grow big rivers sideways, one ring per step, keeping the channel's water level."""
    river = channel.copy()
    surface, depth, radius = surface.copy(), depth.copy(), radius.copy()
    for r in (1, 2):
        grow = river & (radius >= r)
        if not grow.any():
            break
        src_s = np.where(grow, surface, np.inf)
        src_d = np.where(grow, depth, 0.0)
        src_r = np.where(grow, radius, -1)
        best_s = np.full(river.shape, np.inf)
        best_d = np.zeros(river.shape)
        best_r = np.full(river.shape, -1)
        for dy, dx in NEIGHBOURS:
            s = np.roll(src_s, (dy, dx), (0, 1))
            better = s < best_s
            best_s = np.where(better, s, best_s)
            best_d = np.where(better, np.roll(src_d, (dy, dx), (0, 1)), best_d)
            best_r = np.where(better, np.roll(src_r, (dy, dx), (0, 1)), best_r)
        new = land & ~river & np.isfinite(best_s)
        river |= new
        surface[new] = best_s[new]
        depth[new] = best_d[new] * 0.7  # shallower towards the banks
        radius[new] = best_r[new]
    return river, surface, depth

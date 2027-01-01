"""Campfires: lit by agents with wood, they warm everyone close by for as long as the wood lasts.

world.campfire holds the ticks a fire still burns, 0 where there is none. Nobody can walk through one.
While somebody awake sits by it, it is safe; left alone, a spark can set dry plants next to it alight, and
that is an ordinary wildfire.

Rain makes things wet (world.damp, for every cell, so that nobody can just light another one a step
further), less so next to a shelter. Soaked, a fire goes out. What is left of its wood stays
(world.cold_fire), and once it is dry enough it can be lit again.

Water that rises puts a fire out as well: once it stands beside it on two sides the ground there is soaked, and once it stands
where the fire was it carries the wood away bit by bit. Nobody can light one with water right beside it.
"""

import numpy as np

from ..materials import Veg
from .seasons import snowed_in

AROUND = [(sx, sy) for sx in (-1, 0, 1) for sy in (-1, 0, 1) if sx or sy]


SWEPT_IN = 20  # ticks in which standing water has carried away even the largest fire: a bucketful that seeps away doesn't
SIDES = [(1, 0), (-1, 0), (0, 1), (0, -1)]


def sides_in_water(world, x: int, y: int) -> int:
    """On how many of its four sides water stands. With one of them, the shore already runs across the cell as the land is drawn."""
    return sum(bool(world.water[(y + sy) % world.h, (x + sx) % world.w] > world.cfg["water"]["wet_depth"]) for sx, sy in SIDES)


def _flood(world, engine) -> None:
    for y, x in np.argwhere(world.fireplace):
        under = world.water[y, x] > world.cfg["water"]["wet_depth"]
        if not under and sides_in_water(world, int(x), int(y)) < 2:
            continue
        burnt = world.campfire[y, x] > 0
        put_out(world, int(x), int(y))
        world.damp[y, x] = 1.0
        if under:
            world.cold_fire[y, x] = max(0.0, world.cold_fire[y, x] - world.cfg["campfire"]["max_ticks"] / SWEPT_IN)
        if burnt:
            engine.emit("flooded_out", x=int(x), y=int(y))


def campfires(world, engine) -> None:
    cc = world.cfg["campfire"]
    _flood(world, engine)
    if world.cold_fire.any():
        np.maximum(world.cold_fire - np.float32(cc["cold_rots"]) * (world.cold_fire > 0), 0.0, out=world.cold_fire)
    fires = np.argwhere(world.campfire > 0)
    for y, x in fires:
        world.campfire[y, x] = max(0.0, world.campfire[y, x] - 1.0)
        if world.damp[y, x] >= 1.0:
            if world.campfire[y, x] > 0:
                put_out(world, int(x), int(y))
                engine.emit("rained_out", x=int(x), y=int(y))
            continue
        if world.rain[y, x] > 0 or world.rng.random() >= cc["spark"] or _watched(world, int(x), int(y)):
            continue
        snowy = snowed_in(world)
        dry = [
            ((x + sx) % world.w, (y + sy) % world.h) for sx, sy in AROUND
            if world.fuel[(y + sy) % world.h, (x + sx) % world.w] > 0.05
            and world.moisture[(y + sy) % world.h, (x + sx) % world.w] < cc["dry_below"]
            and not world.burning[(y + sy) % world.h, (x + sx) % world.w]
            and not snowy[(y + sy) % world.h, (x + sx) % world.w]
        ]
        if dry:
            px, py = dry[int(world.rng.integers(len(dry)))]
            world.burning[py, px], world.heat[py, px] = True, 1.0
            engine.emit("spark", x=int(px), y=int(py))
    _get_wet(world, cc)  # last: what is soaked goes out before it dries


def _get_wet(world, cc) -> None:
    raining = world.rain > 0
    if not raining.any() and not world.damp.any():
        return
    soaks = np.clip(world.rain / cc["ordinary_rain"], 0.3, 2.0) / cc["wet_after"]
    if raining.any() and world.shelter.any():  # as for those who sit in it: the best one within a step counts
        roof = np.max([np.roll(world.shelter, (sy, sx), (0, 1)) for sy in (-1, 0, 1) for sx in (-1, 0, 1)], axis=0)
        soaks = soaks * (1.0 - roof)
    world.damp[:] = np.clip(world.damp + np.where(raining, soaks, -1.0 / cc["dry_after"]), 0.0, 1.0)


def kept_off(world, x: int, y: int) -> float:
    """The share of the rain that a shelter keeps off a cell."""
    from .shelters import protection

    return protection(world, x, y)


def put_out(world, x: int, y: int) -> None:
    """The fire goes out; the wood that is left stays there."""
    world.cold_fire[y, x] += world.campfire[y, x]
    world.campfire[y, x] = 0.0


def too_wet(world, x: int, y: int) -> bool:
    """Too wet to light a fire there."""
    return bool(world.damp[y % world.h, x % world.w] >= world.cfg["campfire"]["light_below"])


def dry_in(world, x: int, y: int) -> int:
    """Ticks without rain until a fire can be lit there."""
    cc = world.cfg["campfire"]
    return max(0, int(np.ceil((float(world.damp[y % world.h, x % world.w]) - cc["light_below"]) * cc["dry_after"])) + 1)


def _dist(world, x0: int, y0: int, x1: int, y1: int) -> int:
    dx, dy = abs(x0 - x1), abs(y0 - y1)
    return max(min(dx, world.w - dx), min(dy, world.h - dy))


def _watched(world, x: int, y: int) -> bool:
    reach = world.cfg["campfire"]["reach"]
    return any(a.alive and not a.is_sleeping(world.tick) and _dist(world, a.x, a.y, x, y) <= reach for a in world.agents.values())


def fire_warmth(world, x: int, y: int) -> float:
    """Degrees the campfires within reach add here: all of it next to the fire, less further away."""
    cc = world.cfg["campfire"]
    r = int(cc["reach"])
    near = world.campfire[np.ix_(np.arange(y - r, y + r + 1) % world.h, np.arange(x - r, x + r + 1) % world.w)]
    if not near.any():
        return 0.0
    ys, xs = np.nonzero(near)
    dist = int(np.maximum(np.abs(ys - r), np.abs(xs - r)).min())
    return cc["warmth"] * (1.0 - 0.25 * max(0, dist - 1))


def cold_fires(world, x: int, y: int, sight: int) -> list[tuple[int, int, int]]:
    """(distance, x, y) of the cold fireplaces within sight, the nearest first."""
    out = [(_dist(world, x, y, int(fx), int(fy)), int(fx), int(fy)) for fy, fx in np.argwhere(world.cold_fire > 0)]
    return sorted(f for f in out if f[0] <= sight)


def visible_fires(world, x: int, y: int, sight: int) -> list[tuple[int, int, int]]:
    """(distance, x, y) of the campfires one can see from here: at night from far away."""
    night = np.cos(2 * np.pi * world.time_of_day) > 0.3
    far = max(sight, int(world.cfg["campfire"]["seen_at_night"])) if night else sight
    out = [(_dist(world, x, y, int(fx), int(fy)), int(fx), int(fy)) for fy, fx in np.argwhere(world.campfire > 0)]
    return sorted(f for f in out if f[0] <= far)


def light(world, x: int, y: int, wood: int) -> int:
    """Light a fire, feed one, or light a cold one again. Returns the pieces of wood it took, besides those that lay there."""
    cc = world.cfg["campfire"]
    x, y = x % world.w, y % world.h
    world.campfire[y, x], world.cold_fire[y, x] = min(cc["max_ticks"], world.campfire[y, x] + world.cold_fire[y, x]), 0.0
    room = cc["max_ticks"] - float(world.campfire[y, x])
    used = min(wood, int(np.ceil(room / cc["ticks_per_wood"])))
    if used <= 0:
        return 0
    world.campfire[y, x] = min(cc["max_ticks"], world.campfire[y, x] + used * cc["ticks_per_wood"])
    world.veg[y, x] = Veg.NONE
    for field in (world.growth, world.food, world.vigor, world.age, world.tended, world.fuel):
        field[y, x] = 0
    return used

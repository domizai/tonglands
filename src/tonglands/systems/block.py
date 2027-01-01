"""The edge of a world that has none.

The world runs into itself on all sides: whoever walks out over the east edge comes in again in the west, on the same row, and
the land goes on there without a step. To be looked at, it has to be opened somewhere. That line is chosen once, when the world
begins, so that the first Tonglings are in the middle and not on both sides of it, and it stays there for good: every page
shows the same edges. The block one sees is the whole world, not a piece of it.

For what lives here the line means nothing. Only what comes from outside comes in over it: Mellows and Snarls after their kind
has died out (arrivals.py), and the monster (monster.py). In here, `u` and `v` are places counted from the corner of the block,
`x` and `y` those of the world.
"""

import math

import numpy as np


def _middle(at: list, size: int) -> float:
    """The middle of some places on a line that runs into itself: 62 and 2 of 64 lie around 0, not around 32."""
    angles = [v / size * 2 * math.pi for v in at]
    x, y = sum(map(math.cos, angles)), sum(map(math.sin, angles))
    return size / 2 if math.hypot(x, y) < 1e-6 else math.atan2(y, x) / (2 * math.pi) * size % size


def corner(world) -> tuple[int, int]:
    """The cell in the north-west corner of the block."""
    if world.cut is None:
        folk = [a for a in world.agents.values() if a.alive]
        world.cut = tuple(int(round(_middle(at, size) - size / 2)) % size for at, size in (([a.x for a in folk], world.w), ([a.y for a in folk], world.h)))
    return world.cut


def in_block(world, x: int, y: int) -> tuple[int, int]:
    cx, cy = corner(world)
    return (x - cx) % world.w, (y - cy) % world.h


def in_world(world, u: int, v: int) -> tuple[int, int]:
    cx, cy = corner(world)
    return int(u + cx) % world.w, int(v + cy) % world.h


def as_block(world, field: np.ndarray) -> np.ndarray:
    """A field of the world, as it lies in the block."""
    cx, cy = corner(world)
    return np.roll(field, (-cy, -cx), (0, 1))


def as_world(world, field: np.ndarray) -> np.ndarray:
    cx, cy = corner(world)
    return np.roll(field, (cy, cx), (0, 1))

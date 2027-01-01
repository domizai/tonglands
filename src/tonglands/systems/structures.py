"""Walls: built by agents from wood, one cell at a time.

A wall can't be walked through, by nobody, not even its builder; anyone can take it apart
again. In older saves there can be bridges, too: nobody can build them any more, but those
that stand still make a water cell walkable. world.structure says what stands on a cell,
world.structure_state how much of it is left: they wear out over days, and heat burns them.
Shelters have their own rules in shelters.py.
"""

import numpy as np

WALL, BRIDGE = 1, 2
NAMES = {WALL: "wall", BRIDGE: "bridge"}


def structures(world, engine) -> None:
    """One tick of wear, and of fire damage."""
    standing = world.structure > 0
    if not standing.any():
        return
    sc = world.cfg["structures"]
    burnt = np.where(world.heat > 0.3, world.heat * world.cfg["shelter"]["fire_damage"], 0.0)
    world.structure_state = np.where(standing, world.structure_state - sc["wear"] - burnt, 0.0).astype(np.float32)
    gone = standing & (world.structure_state <= 0.02)
    world.structure[gone] = 0
    world.structure_state[gone] = 0.0


def kind_at(world, x: int, y: int) -> int:
    return int(world.structure[y % world.h, x % world.w])


def put_up(world, x: int, y: int, kind: int) -> None:
    x, y = x % world.w, y % world.h
    world.structure[y, x] = kind
    world.structure_state[y, x] = 1.0
    if kind == WALL:
        for field in (world.veg, world.growth, world.food, world.vigor, world.age, world.tended):
            field[y, x] = 0


def take_down(world, x: int, y: int) -> int:
    """Returns the kind that stood there, 0 if none."""
    x, y = x % world.w, y % world.h
    kind = int(world.structure[y, x])
    world.structure[y, x] = 0
    world.structure_state[y, x] = 0.0
    return kind

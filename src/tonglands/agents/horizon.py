"""What can be made out beyond the reach of sight: lakes, forests, high ground, herds of deer, and smoke.

Up close an agent sees single plants and beings. Further away only large things show, without
detail: that there is a lake in the east, not whether it holds fish. They get ids (h1, h2, ...),
so an agent can walk there. Without them nobody has a reason to leave the place where it began.

The map is looked at in blocks of 8 x 8 cells. Blocks of a kind that touch are one thing, and
what already reaches into sight isn't mentioned again. By night only fires show.
"""

import numpy as np

from ..materials import Veg
from ..systems.deer import living
from .body import compass, steps, wrap_delta

BLOCK = 8
EVERY = 200  # ticks until lakes and forests are looked at afresh


def far_away(world, agent, sight: int, dim: int | None = None) -> tuple[list[dict], dict]:
    """The nearest thing of each kind beyond sight, and its targets (id -> cell). `dim`: how far it sees at
    dusk, when fires still show from as far as by day."""
    dim = sight if dim is None else dim
    reach = int(world.cfg["agents"]["horizon"])
    if reach <= sight:
        return [], {}
    found = []
    if np.cos(2 * np.pi * world.time_of_day) <= 0.3:  # by day
        for kind, mask, things in _landmarks(world):
            spot = _nearest(world, agent, things, dim, reach)
            if spot:
                found.append((*_cell_in(world, agent, mask, spot), kind))
        herds: dict = {}
        for d in living(world):
            herds.setdefault(d.herd, []).append((_dist(world, agent, d.x, d.y), d.x, d.y))
        herds = [min(h) for h in herds.values() if len(h) >= 3 and dim < min(h)[0] <= reach]
        if herds:
            found.append((*min(herds), "herd of Mellows"))
        smoke = "smoke"
    else:
        smoke = "the glow of a fire"
    fires = [(d, int(x), int(y)) for y, x in np.argwhere(world.burning | (world.campfire > 0)) if sight < (d := _dist(world, agent, int(x), int(y))) <= reach]
    # A fire that already reaches into sight is known; its smoke further off is nothing new.
    if fires and not any(_dist(world, agent, int(x), int(y)) <= sight for y, x in np.argwhere(world.burning)):
        found.append((*min(fires), smoke))
    seen, targets = [], {}
    for n, (d, x, y, kind) in enumerate(sorted(found), start=1):
        targets[f"h{n}"] = ("cell", x, y)
        seen.append({"id": f"h{n}", "kind": kind, "dir": compass(*wrap_delta(world, agent.x, agent.y, x, y)), "dist": f"about {round(d / 5) * 5}"})
    return seen, targets


def _dist(world, agent, x: int, y: int) -> int:
    return steps(*wrap_delta(world, agent.x, agent.y, x, y))


def _landmarks(world) -> list:
    """[(kind, cells of that kind, [blocks of each separate thing])], worked out once in a while."""
    known = getattr(world, "landmarks", None)
    if known and 0 <= world.tick - known[0] < EVERY:
        return known[1]
    rows, cols = world.h // BLOCK, world.w // BLOCK

    def share(a):
        return a[: rows * BLOCK, : cols * BLOCK].reshape(rows, BLOCK, cols, BLOCK).mean((1, 3), dtype=np.float32)

    height = share(world.elev)
    above = height - np.median(height)
    top = (height >= np.quantile(height, 0.9)) & (above >= 2.5)
    ground = np.ones((world.h, world.w), bool)
    out = []
    for kind, mask, blocks in (
        ("lake", world.water > world.cfg["water"]["wet_depth"], None),
        ("forest", world.veg == Veg.TREE, None),
        ("mountains", ground, top & (above >= 8)),
        ("hills", ground, top & (above < 8)),
    ):
        if blocks is None:
            blocks = share(mask) >= (0.35 if kind == "lake" else 0.5)
        out.append((kind, mask, _things(blocks)))
    world.landmarks = (world.tick, out)
    return out


def _things(blocks: np.ndarray) -> list[list[tuple[int, int]]]:
    """Groups of touching blocks, across the edges of the map too."""
    rows, cols = blocks.shape
    left = {(int(r), int(c)) for r, c in np.argwhere(blocks)}
    out = []
    while left:
        group = [left.pop()]
        for r, c in group:
            for dr, dc in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                n = ((r + dr) % rows, (c + dc) % cols)
                if n in left:
                    left.remove(n)
                    group.append(n)
        out.append(group)
    return out


def _nearest(world, agent, things: list, sight: int, reach: int):
    """The nearest block of the nearest thing that doesn't reach into sight yet."""
    best = None
    for group in things:
        near = min((_dist(world, agent, c * BLOCK + BLOCK // 2, r * BLOCK + BLOCK // 2), r, c) for r, c in group)
        if sight + BLOCK // 2 < near[0] <= reach and (best is None or near < best):
            best = near
    return best


def _cell_in(world, agent, mask: np.ndarray, spot: tuple) -> tuple[int, int, int]:
    """The cell of a block to walk to: the nearest one that is of the kind."""
    _, r, c = spot
    y0, x0 = r * BLOCK, c * BLOCK
    cells = np.argwhere(mask[y0 : y0 + BLOCK, x0 : x0 + BLOCK])
    if len(cells) == 0:  # felled or dried out since
        cells = [(BLOCK // 2, BLOCK // 2)]
    return min((_dist(world, agent, x0 + int(x), y0 + int(y)), x0 + int(x), y0 + int(y)) for y, x in cells)

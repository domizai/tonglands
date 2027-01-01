"""Animals that come from elsewhere: once a kind has died out, some walk in over an edge of the world, one after the other.

They come in where they are furthest from everybody, and head for a place further in. Nobody is told of it; whoever
watches the world finds it among the events.
"""

from .block import in_block, in_world

SIDES = {"north": (0, 1), "south": (0, -1), "west": (1, 0), "east": (-1, 0)}  # which way is in; y grows to the south
APART = 25  # ticks between one and the next


def gate(world, rng, others: list, free) -> tuple[str, int, int] | None:
    """Where they come in: of some places at the edge the one furthest from all the others. None if none is free."""
    from .deer import distance

    edge = [(side, x, y) for side, line in {
        "north": [(u, 0) for u in range(world.w)], "south": [(u, world.h - 1) for u in range(world.w)],
        "west": [(0, v) for v in range(world.h)], "east": [(world.w - 1, v) for v in range(world.h)],
    }.items() for x, y in (in_world(world, *c) for c in line) if free(x, y)]
    if not edge:
        return None
    spots = [edge[rng.integers(len(edge))] for _ in range(20)]
    return max(spots, key=lambda s: min((distance(world, s[1], s[2], *o) for o in others), default=0))


def inland(world, rng, at: tuple[str, int, int], free, worth) -> tuple[int, int]:
    """Where they head for: the best of some places further in, never so far that the way there led out over the edge."""
    side, x, y = at[0], *in_block(world, *at[1:])
    (ix, iy), best, small = SIDES[side], None, min(world.w, world.h)
    near, rim = min(9.0, 0.4 * small), min(6, small // 3)  # a herd keeps within some 5 steps of its place
    for _ in range(16):
        far, beside = rng.uniform(near, max(near, min(18, 0.45 * small))), rng.uniform(-6, 6)
        gx = min(world.w - 1 - rim, max(rim, round(x + ix * far + (beside if iy else 0))))
        gy = min(world.h - 1 - rim, max(rim, round(y + iy * far + (beside if ix else 0))))
        gx, gy = in_world(world, gx, gy)
        if free(gx, gy) and (best is None or worth(gx, gy) > best[0]):
            best = (worth(gx, gy), gx, gy)
    return best[1:] if best else in_world(world, x + ix * round(near), y + iy * round(near))


def next_in(world, group: dict, free) -> tuple[int, int] | None:
    """The cell where the next of a herd or a pack comes in now, or None: it isn't time, no one is left, or no room."""
    coming = group.get("coming")
    if not coming:
        return None
    if world.tick < coming["at"]:
        return None
    ix, iy = SIDES[coming["side"]]
    along = [(0, 0), *((s * n * abs(iy), s * n * abs(ix)) for n in (1, 2, 3) for s in (1, -1))]
    x, y = in_block(world, coming["x"], coming["y"])
    cells = [in_world(world, x + dx, y + dy) for dx, dy in along if 0 <= x + dx < world.w and 0 <= y + dy < world.h]
    cell = next((c for c in cells if free(*c)), None)
    coming["at"] = world.tick + APART
    if cell is not None:
        coming["left"] -= 1
        if coming["left"] <= 0:
            del group["coming"]
    return cell


def announce(world, engine, what: str, n: int, at: tuple[str, int, int]) -> dict:
    """The event for those who watch, and what the group has to know to come in one by one."""
    side, x, y = at
    engine.emit("came", animal=what, amount=n, side=side, x=x, y=y)
    return {"side": side, "x": x, "y": y, "left": n, "at": world.tick}

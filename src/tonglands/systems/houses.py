"""Houses: built of wood, clay and stone, on open ground or on a shelter, whose wood then goes into them.

A house is a better shelter. Its condition stands in world.shelter, as that of a shelter does, so it keeps off cold and rain, stores things
and falls apart like one, only slower. What makes it a house stands here:

    world.house     (h, w) 0 none, 1 begun, 2 finished
    world.houses    (x, y) -> {"wood", "clay", "stone": pieces built in so far, "form", "walls", "roof": what it looks like,
                               "paint": [hue, light] of the fur of whoever began it, or None}

Until it is finished it protects no better than what stands there of it, or than the shelter it is built on.

Houses side by side are connected (diagonally they are not): the viewer draws one roof over all of them, so a new one is covered like its
neighbours. Each needs a side without a house for its door. That is why none can be built where it would close the last one of a neighbour.
"""

import numpy as np

PIECES = ("wood", "clay", "stone")
BESIDE = ((0, 1), (1, 0), (0, -1), (-1, 0))
ROOFS, FORMS, WALLS = ("straw", "wood", "stone"), ("round", "rect"), ("stone", "clay")
BEGUN, FINISHED = 1, 2


def beside(world, x: int, y: int) -> list[tuple[int, int]]:
    """The houses that a house on this cell is or would be connected with, also those that are being built."""
    cells = [((x + dx) % world.w, (y + dy) % world.h) for dx, dy in BESIDE]
    return [c for c in dict.fromkeys(cells) if world.house[c[1], c[0]] and c != (x, y)]


def no_way_in(world, x: int, y: int) -> str | None:
    """Why there can't be a house on this cell: it, or one beside it, would have houses on all four sides. None if there can."""
    around = beside(world, x, y)
    if len(around) > 3:
        return "there are houses on all four sides, so there would be no way in"
    if any(len([c for c in beside(world, *n) if c != (x, y)]) >= 3 for n in around):
        return "it would close the last free side of the house beside it, and nobody could get in there"
    return None


def _group(world, start: tuple[int, int]) -> set[tuple[int, int]]:
    """All houses that are connected with one, over any number of others with the same roof."""
    roof, found, open_ = world.houses[start]["roof"], {start}, [start]
    while open_:
        for c in beside(world, *open_.pop()):
            if c not in found and world.houses[c]["roof"] == roof:
                found.add(c)
                open_.append(c)
    return found


def begin(world, x: int, y: int, being) -> None:
    """The first piece is about to be laid. What it looks like is decided now and stays: the roof as that of the houses beside it, of the
    larger group if they differ, all else by chance."""
    hc = world.cfg["house"]
    dice = np.random.default_rng([int(world.cfg["world"]["seed"]), int(world.tick), x, y, 977])  # its own: worlds go on as they would have
    form, walls, roof, painted = FORMS[dice.integers(2)], WALLS[dice.integers(2)], ROOFS[dice.integers(3)], dice.random() < hc["painted"]
    if near := beside(world, x, y):
        roof = world.houses[max(near, key=lambda c: len(_group(world, c)))]["roof"]
    saved = round(float(world.shelter[y, x]) * hc["shelter_saves"])
    world.houses[(x, y)] = {
        "wood": min(int(hc["wood"]), saved), "clay": 0, "stone": 0, "form": form, "walls": walls, "roof": roof,
        "paint": [round(float(being.genome[k]), 3) for k in ("fur_hue", "fur_light")] if painted and walls == "clay" else None,
    }
    world.house[y, x] = BEGUN


def needs(world, x: int, y: int) -> dict[str, int]:
    """How many pieces it still takes. For a cell without a house: what one takes there, less what a shelter on it saves."""
    hc, has = world.cfg["house"], world.houses.get((x, y))
    if has is None:
        has = {"wood": min(int(hc["wood"]), round(float(world.shelter[y, x]) * hc["shelter_saves"]))}
    return {k: n for k in PIECES if (n := int(hc[k]) - has.get(k, 0)) > 0}


def progress(world, x: int, y: int) -> float:
    """How much of it is built, 0 to 1."""
    hc = world.cfg["house"]
    return 1.0 - sum(needs(world, x, y).values()) / max(1, sum(int(hc[k]) for k in PIECES))


def lay(world, x: int, y: int, pieces: dict[str, int], quality: float) -> bool:
    """Build pieces in. Its quality is the mix of everyone's work. Returns whether it is finished now."""
    from .shelters import add_to_shelter

    site = world.houses[(x, y)]
    before = progress(world, x, y)
    for k, n in pieces.items():
        site[k] += n
    after, stood = progress(world, x, y), float(world.shelter[y, x])
    done = not needs(world, x, y)
    old = float(world.shelter_quality[y, x])
    add_to_shelter(world, x, y, (1.0 if done else max(stood, after)) - stood, quality)
    world.shelter_quality[y, x] = (old * before + quality * (after - before)) / after if stood > 0 else quality
    if done:
        world.house[y, x] = FINISHED
    return done


def per_piece(world, skill: float) -> float:
    """Share of a house that one piece of wood, clay or stone repairs."""
    return (1.0 + world.cfg["skills"]["build_bonus"] * skill) / max(1, sum(int(world.cfg["house"][k]) for k in PIECES))


def gone(world, x: int, y: int) -> None:
    """Nothing is left of what stood on a cell."""
    world.house[y, x] = 0
    world.houses.pop((x, y), None)


# ---------- what it is worth to those in it ----------

def better(world, quality: float) -> float:
    """What a house gives, compared with one by an average builder: less by a beginner, more by a master."""
    return 1.0 + world.cfg["house"]["quality_spread"] * (2.0 * quality - 1.0)


def dry(world, cells=...) -> np.ndarray:
    """How little the water that stands in a cell takes of what a shelter or a house there gives: 1 none, 0 all of it. The roof holds all the same."""
    depth, water = world.cfg["shelter"]["flood_depth"], world.water[cells]
    if depth <= 0:
        return np.ones_like(water)
    return np.where(water > world.cfg["water"]["wet_depth"], np.clip(1.0 - water / depth, 0.0, 1.0), 1.0).astype(np.float32)


def flooded(world, x: int, y: int) -> float:
    """How much of the protection one has there is lost to water, 0 to 1."""
    has, would = max(roofs(world, x, y)[:2]), max(roofs(world, x, y, floods=False)[:2])
    return 1.0 - has / would if would > 0 else 0.0


def roofs(world, x: int, y: int, floods: bool = True) -> tuple[float, float, float]:
    """What protects a cell, within one step: how good the best shelter is, how good the best house is, 0 to 1, and how well that was built. Less with
    water in it; without `floods` as if there were none."""
    ys, xs = np.arange(y - 1, y + 2) % world.h, np.arange(x - 1, x + 2) % world.w
    near = np.ix_(ys, xs)
    state = world.shelter[near] * dry(world, near) if floods else world.shelter[near]
    if not world.houses:
        return float(state.max()), 0.0, 0.0
    houses = np.where(world.house[np.ix_(ys, xs)] == FINISHED, state, 0.0)
    i = int(houses.argmax())
    return float(np.where(houses > 0, 0.0, state).max()), float(houses.flat[i]), float(world.shelter_quality[np.ix_(ys, xs)].flat[i])


def warmth(world, x: int, y: int) -> float:
    """How many degrees warmer it is there under a roof."""
    shelter, house, quality = roofs(world, x, y)
    return max(world.cfg["shelter"]["warmth"] * shelter, world.cfg["house"]["warmth"] * better(world, quality) * house)


def called(world, x: int, y: int) -> str:
    """What stands on a cell, in a word."""
    return ("shelter", "house being built", "house")[int(world.house[y % world.h, x % world.w])]


def around(world, x: int, y: int) -> str:
    """What one is in there: a house, if one protects it at least as well as a shelter does."""
    shelter, house, _ = roofs(world, x, y, floods=False)
    return "house" if house > 0 and house >= shelter else "shelter"


def listed(pieces: dict[str, int]) -> str:
    """"2 wood, 4 clay and 1 stone"."""
    words = [f"{n} {k}" for k, n in pieces.items()]
    return words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"

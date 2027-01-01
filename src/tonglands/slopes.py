"""No walls of earth: whatever is too steep slides down when a world is made, until nothing moves any more. The rest of the land
stays exactly as it was. That happens before there are rivers, plants or beings, and only then: later nothing slides."""

import numpy as np

HALF = ((1, 0), (0, 1), (1, 1), (1, -1))  # each pair of neighbours once
AROUND = [(dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy]
AT_REST = 0.01  # layers: less than that isn't worth another round
ROUNDS = 2000
SHALLOW = 0.5  # layers of water that stay in a pond right beside a steep shore


def _from(a: np.ndarray, dx: int, dy: int) -> np.ndarray:
    """For every cell what its neighbour there has. The world runs into itself."""
    return np.roll(a, (-dy, -dx), (0, 1))


def no_steeper(elev: np.ndarray, most: float) -> np.ndarray:
    """The highest ground that is nowhere higher than this one, and nowhere steeper than `most` layers per cell."""
    e = elev.astype(np.float64)
    for _ in range(sum(elev.shape)):
        new = np.minimum(e, np.min([_from(e, dx, dy) + most * np.hypot(dx, dy) for dx, dy in AROUND], axis=0))
        if np.array_equal(new, e):
            break
        e = new
    return e


def slide(elev: np.ndarray, most: float) -> np.ndarray:
    """Earth slides from a cell to its neighbour wherever it is steeper than `most` layers per cell. None is lost."""
    e = elev.astype(np.float64)
    for _ in range(ROUNDS):
        move, worst = np.zeros_like(e), 0.0
        for dx, dy in HALF:
            down = e - _from(e, dx, dy)
            too_much = np.sign(down) * np.maximum(0.0, np.abs(down) - most * np.hypot(dx, dy))
            worst = max(worst, float(np.abs(too_much).max()))
            part = too_much * 0.16  # to all sides at once: more, and it would swing back and forth
            move += np.roll(part, (dy, dx), (0, 1)) - part
        if worst < AT_REST:
            break
        e += move
    else:
        raise RuntimeError("the land doesn't come to rest")
    return e.astype(np.float32) if (e != elev).any() else elev


def shores(elev: np.ndarray, water: np.ndarray, pond: np.ndarray, most: float, freeboard: float) -> tuple[np.ndarray, np.ndarray]:
    """Rivers and ponds have been cut into the land. The beds of ponds rise towards their shores, though some water stays on them, and
    what still stands too high above a bed, or above what has been lowered for one, is carried off. Water stands as high as
    before, and no bank gets lower than the water beside it. Returns the ground and the water."""
    wet, top = water > 0, elev + water
    e = elev.astype(np.float64)
    shallow = np.where(pond, np.maximum(e, top - SHALLOW), e)
    for _ in range(max(elev.shape)):
        high = np.max([_from(e, dx, dy) - most * np.hypot(dx, dy) for dx, dy in AROUND], axis=0)
        new = np.where(pond, np.maximum(e, np.minimum(shallow, high)), e)
        if np.abs(new - e).max() < 1e-4:
            break
        e = new
    least = np.max([_from(np.where(wet, top + freeboard, -np.inf), *d) for d in AROUND], axis=0)
    for _ in range(max(elev.shape)):
        low = np.min([_from(e, dx, dy) + most * np.hypot(dx, dy) for dx, dy in AROUND], axis=0)
        new = np.where(wet, e, np.minimum(e, np.maximum(low, least)))
        if np.abs(new - e).max() < 1e-4:
            break
        e = new
    ground = np.where(e != elev, e, elev).astype(np.float32)
    return ground, np.where(pond, top - ground, water).astype(np.float32)

"""Noise and smoothing helpers, all vectorised with numpy.

The world wraps around (a torus), so everything here tiles seamlessly:
the last row and column are neighbours of the first.
"""

import numpy as np


def _fade(t: np.ndarray) -> np.ndarray:
    return t * t * t * (t * (t * 6 - 15) + 10)


def _axis(n: int, cell: float, rng: np.random.Generator):
    """Lattice positions along one axis, with a lattice count that divides n exactly."""
    count = max(1, round(n / cell))
    pos = (np.arange(n) + rng.random() * n / count) * count / n
    i0 = np.floor(pos).astype(np.int64)
    t = _fade(pos - i0).astype(np.float32)
    return i0 % count, (i0 + 1) % count, t, count


def value_noise(shape: tuple[int, int], cell: float, rng: np.random.Generator) -> np.ndarray:
    """Tileable smooth value noise in [0, 1], features about `cell` cells apart."""
    h, w = shape
    y0, y1, ty, ny = _axis(h, cell, rng)
    x0, x1, tx, nx = _axis(w, cell, rng)
    grid = rng.random((ny, nx)).astype(np.float32)
    ty, tx = ty[:, None], tx[None, :]
    a = grid[y0[:, None], x0[None, :]]
    b = grid[y0[:, None], x1[None, :]]
    c = grid[y1[:, None], x0[None, :]]
    d = grid[y1[:, None], x1[None, :]]
    top = a + (b - a) * tx
    bottom = c + (d - c) * tx
    return top + (bottom - top) * ty


def fbm(shape, cell, octaves, persistence, rng) -> np.ndarray:
    """Fractal sum of value noise, normalised by total amplitude (mean about 0.5)."""
    total = np.zeros(shape, np.float32)
    amp, norm = 1.0, 0.0
    for i in range(octaves):
        total += amp * value_noise(shape, max(cell / 2**i, 1.0), rng)
        norm += amp
        amp *= persistence
    return total / norm


def blur(a: np.ndarray, radius: float) -> np.ndarray:
    """Two passes of a separable box blur (close to Gaussian), wrapping at the edges."""
    r = int(radius)
    out = a.astype(np.float32)
    if r < 1:
        return out
    for _ in range(2):
        for axis in (0, 1):
            out = _box1d(out, r, axis)
    return out


def _box1d(a: np.ndarray, r: int, axis: int) -> np.ndarray:
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad, mode="wrap"), axis=axis, dtype=np.float64)
    n = a.shape[axis]
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(n), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)


def gradient(a: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Central differences (dy, dx) that wrap around the edges."""
    gy = (np.roll(a, -1, axis=0) - np.roll(a, 1, axis=0)) * 0.5
    gx = (np.roll(a, -1, axis=1) - np.roll(a, 1, axis=1)) * 0.5
    return gy, gx

"""Kinds of landscape: plains, desert, mountains ... The seed picks one, and what the config says about it under
[landscapes] takes the place of the usual settings while the world is made. A kind says how the land is shaped, what grows
there, how rivers run, and how warm and wet it is."""

import numpy as np

SECTIONS = ("terrain", "vegetation", "rivers")


def kind_of(cfg: dict) -> str:
    """The kind that belongs to this seed, the same at any size; "" if there are none."""
    kinds = {name: float(k.get("weight", 1.0)) for name, k in cfg.get("landscapes", {}).items()}
    total = sum(kinds.values())
    if total <= 0:
        return ""
    at = np.random.default_rng([int(cfg["world"]["seed"]), 60607]).random() * total  # dice of its own
    for name, weight in kinds.items():
        at -= weight
        if at < 0:
            return name
    return name


def settings(cfg: dict, kind: str) -> tuple[dict, dict, dict, dict]:
    """The settings for terrain, vegetation and rivers in such a landscape, and its climate. The config stays as it is."""
    k = cfg.get("landscapes", {}).get(kind, {})
    return (*({**cfg[s], **k.get(s, {})} for s in SECTIONS), {"warmer": 0.0, "wetter": 1.0, **k.get("climate", {})})


def shaped(n: np.ndarray, form: str) -> np.ndarray:
    """Height noise as hills, as sharp ridges, or as a valley that winds between two slopes. Mean and spread stay."""
    if form == "hills":
        return n
    mean, spread = float(n.mean()), max(float(n.std()), 1e-6)
    away = np.abs(n - mean) / spread  # 0 along a winding line, growing to both sides
    m = np.clip(away, 0.35, 1.5) if form == "valley" else -np.sqrt(away)  # a valley has a flat floor
    return (mean + (m - m.mean()) / max(float(m.std()), 1e-6) * spread).astype(np.float32)

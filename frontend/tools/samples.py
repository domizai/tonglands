"""Pieces of real worlds for the style test, in the format the server sends.

    uv run python frontend/tools/samples.py          all of them
    uv run python frontend/tools/samples.py desert   only this one
"""

import json
import sys
from pathlib import Path

from tonglands.config import load
from tonglands.engine import Engine
from tonglands.protocol import encode_frame, sides
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate

OUT = Path(__file__).resolve().parents[1] / "public" / "samples"
LAYERS = ["surface", "veg", "growth", "food", "moisture", "elev16", "water16"]
SAMPLES = {  # name: (seed, size of the world, x, y, width, height, and which kind of landscape, if not the usual one)
    "valley": (45, 128, 0, 16, 40, 40),
    "hills": (38, 128, 64, 80, 40, 40),
    "world": (42, 64, 0, 0, 64, 64),
    "desert": (3, 40, 0, 0, 40, 40, "desert"),
}

OUT.mkdir(parents=True, exist_ok=True)
for name, (seed, size, x, y, w, h, *kind) in SAMPLES.items():
    if sys.argv[1:] and name not in sys.argv[1:]:
        continue
    world = generate(load(overrides={"world.seed": seed, "world.width": size, "world.height": size, "agents.enabled": False, "weather.lightning_per_day": 0.0}), landscape=kind[0] if kind else "")
    engine = Engine(world, SYSTEMS)
    for _ in range(1200):  # a day, until the lakes are level
        engine.step()
    (OUT / f"{name}.bin").write_bytes(encode_frame(engine, {"x": x, "y": y, "w": w, "h": h, "layers": LAYERS}))
    (OUT / f"{name}.json").write_text(json.dumps(sides(world, x, y, w, h)))
    print(name, f"{(OUT / f'{name}.bin').stat().st_size // 1024} KB")

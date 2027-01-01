"""Genes: hidden from agents, read by the engine to build body and mind.

Each gene has a mean, a founder spread (relative), and hard limits in [genes.*].
Children inherit from one parent (alone) or pick each gene from either parent (together),
then every gene mutates a little. Integer genes stay integers.

The genes of the looks (`look = true`: shape and colour) are different. They mean nothing: they can be
seen (body.py), but no rule may read them, so that whoever prefers or avoids somebody for them does so for
the looks alone. Founders have any value there is, each as likely as the next, and a child gets a
mixture of both parents, weighted at random for each gene.
"""

import numpy as np

INTEGER_GENES = {"sight", "lifespan", "memory", "patience"}


# In the order in which a viewer gets them.
LOOKS = ("shape_top", "shape_waist", "shape_corner", "shape_slender", "fur_hue", "fur_light")


def gene_specs(cfg: dict) -> dict:
    return cfg["genes"]


def _within(value: float, spec: dict) -> float:
    """Back into the limits: around the circle, or thrown back from the end, so that nobody piles up there."""
    low, high = spec["min"], spec["max"]
    if spec.get("circle"):
        value = low + (value - low) % (high - low)
    elif not low <= value <= high:
        value = 2 * (low if value < low else high) - value
    return round(float(min(high, max(low, value))), 4)


def _mixed(cfg: dict, rng: np.random.Generator, spec: dict, a: float, b: float) -> float:
    """Between both parents. The weight is mostly near 0 or 1: with even mixtures all would soon look the same."""
    lc, span = cfg["life"], spec["max"] - spec["min"]
    apart = b - a
    if spec.get("circle"):  # the shorter way around
        apart = (apart + span / 2) % span - span / 2
    weight = rng.beta(lc["look_blend"], lc["look_blend"])
    return _within(a + weight * apart + rng.normal(0.0, lc["look_mutation"] * span), spec)


def _clamp(name: str, value: float, spec: dict):
    value = min(spec["max"], max(spec["min"], value))
    return int(round(value)) if name in INTEGER_GENES else round(float(value), 4)


def founder(cfg: dict, rng: np.random.Generator) -> dict:
    return {
        name: _within(rng.uniform(spec["min"], spec["max"]), spec) if spec.get("look")
        else _clamp(name, spec["mean"] * (1.0 + rng.normal(0.0, spec["spread"])), spec)
        for name, spec in gene_specs(cfg).items()
    }


def inherit(cfg: dict, rng: np.random.Generator, a: dict, b: dict | None = None) -> dict:
    mutation = cfg["life"]["mutation"]
    child = {}
    for name, spec in gene_specs(cfg).items():
        if spec.get("look"):
            mine = a.get(name, spec["mean"])
            child[name] = _mixed(cfg, rng, spec, mine, mine if b is None else b.get(name, spec["mean"]))
            continue
        base = a[name] if b is None or rng.random() < 0.5 else b[name]
        child[name] = _clamp(name, base * (1.0 + rng.normal(0.0, mutation)), spec)
    return child


def dress(world) -> None:
    """Gives looks to agents from saves made before there were any: to children those of their parents.
    With dice of its own, so that the world's fall as they would have."""
    specs = {k: s for k, s in gene_specs(world.cfg).items() if s.get("look")}
    for a in sorted(world.agents.values(), key=lambda a: a.born):
        if not a.genome or all(k in a.genome for k in specs):
            continue
        rng = np.random.default_rng([world.cfg["world"]["seed"], *a.id.encode()])
        known = [p.genome for i in a.parents if (p := world.agents.get(i)) and all(k in p.genome for k in specs)]
        looks = founder({"genes": specs}, rng) if not known else inherit({**world.cfg, "genes": specs}, rng, known[0], known[-1])
        a.genome.update({k: v for k, v in looks.items() if k not in a.genome})


def body_cost(cfg: dict, genome: dict) -> float:
    """Metabolism multiplier: faster, farther-seeing, stronger bodies cost more to run."""
    g = gene_specs(cfg)
    return (
        0.3
        + 0.3 * genome["speed"] / g["speed"]["mean"]
        + 0.2 * genome["sight"] / g["sight"]["mean"]
        + 0.1 * genome["capacity"] / g["capacity"]["mean"]
        + 0.1 * genome.get("strength", g["strength"]["mean"]) / g["strength"]["mean"]
    )

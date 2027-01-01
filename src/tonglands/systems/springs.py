"""Springs: what keeps the rivers running between two rains.

Rain and what drains from the soil are far too little for that: without springs, a river empties into
its lake within an hour and stays a dry bed with puddles. So water seeps from the lakes into the
ground and comes up again where rivers begin. It is the same water: what the springs give, the lakes
lose. If the lakes run low, so do the springs.
"""

import numpy as np


def springs(world, engine) -> None:
    wc = world.cfg["water"]
    if wc["spring_flow"] <= 0 or not world.springs.any():
        return
    # Only from deep water, and only the topmost of it: a river that runs through a lake must find it
    # nearly full. Else it would plunge into it over a step, and have to fill it up before it got further.
    keep = np.where(world.brim > 0, np.maximum(world.brim - world.elev - wc["spring_depth"], wc["spring_reserve"]), wc["spring_reserve"])
    spare = np.maximum(world.water - keep, 0.0)
    there = float(spare.sum())
    if there <= 0:
        return
    count = int(world.springs.sum())
    flow = min(wc["spring_flow"] * count, 0.05 * there)
    world.water -= (spare * (flow / there)).astype(np.float32)
    world.water[world.springs] += flow / count

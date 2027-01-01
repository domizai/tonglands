"""World generation: height map, underground, groundwater, lakes, vegetation.

The world wraps around on all sides, so every generated field tiles seamlessly.
"""

import numpy as np

from .materials import Mat, Veg
from .hydrology import rivers
from .noise import blur, fbm, gradient
from .systems.climate import init_climate
from .systems.clock import tick_at
from .systems.deer import init_deer
from .systems.fish import init_fish
from .systems.plants import init_plants
from .systems.weather import init_weather
from .systems.wolves import init_wolves
from .landscapes import settings, shaped
from .slopes import shores, slide
from .world import World


def landforms(h: int, w: int, tc: dict) -> tuple[float, float]:
    """How many cells wide the largest hills are, and what share that is of their usual size: a world has room for at least
    two of them side by side, or there would be neither hills nor valleys in a small one."""
    hills = min(float(tc["hill_size"]), min(h, w) / 2)
    return hills * tc["hill_share"], hills / tc["hill_size"]


def generate(cfg: dict, hour: float = 0.0, landscape: str = "") -> World:
    """A new world, at this hour of its first day. `landscape`: which kind (landscapes.py); without one as the config says."""
    day_ticks = int(cfg["time"]["day_ticks"])
    tick = tick_at(hour, day_ticks)
    wc = cfg["world"]
    tc, vc, rc, sky = settings(cfg, landscape)
    h, w, depth = int(wc["height"]), int(wc["width"]), int(wc["depth"])
    shape = (h, w)
    rng = np.random.default_rng(wc["seed"])
    max_h = float(tc["max_height"])

    # Height map. Contrast is applied around the noise mean, not the map's
    # min/max, so the same settings give the same landscape at any map size.
    # A sigmoid instead of a hard clip avoids flat plateaus at the top.
    hills, small = landforms(h, w, tc)
    if small == 1:
        n = fbm(shape, hills, tc["octaves"], tc["persistence"], rng)
    else:
        # The smallest bumps would be steps between neighbours here, so there are none.
        n = fbm(shape, hills, min(int(tc["octaves"]), max(2, int(np.log2(hills / 3)) + 1)), tc["persistence"], rng)
        # With so few hills, chance would make most of these worlds all sea or all land.
        n = 0.5 + (n - n.mean()) * (tc["small_spread"] / max(float(n.std()), 1e-6)) + rng.uniform(-1, 1) * tc["small_chance"] + tc["small_land"] * (1 - small)
    n = shaped(n, tc["form"]) + tc["land"]
    base = (1.0 / (1.0 + np.exp(-(n - 0.5) * 4.0 * tc["contrast"]))) ** tc["flatness"]
    lower = small ** tc["small_height"] * (rng.uniform(1 - tc["small_vary"], 1 + tc["small_vary"]) if small < 1 else 1)
    lower = min(1.0, lower * tc["relief"])
    max_h *= lower
    elev = (base * max_h).astype(np.float32)
    steepest = float(tc["max_step"])
    if steepest > 0:
        elev = slide(elev, steepest)

    # Lakes: everything below the lake level starts under water.
    lake_level = tc["lake_level"] * max_h
    water = np.clip(lake_level - elev, 0.0, None).astype(np.float32)

    # Rivers drain all land into the lakes; ponds fill deep depressions.
    # Rivers start at springs.
    lakes = water > 0
    hydro = rivers(elev, water, rc, rng, steepest)
    elev, water, springs = hydro["elev"], hydro["water"], hydro["springs"]
    if steepest > 0:
        elev, water = shores(elev, water, (water > 0) & ~lakes & ~hydro["river"], steepest, float(rc["freeboard"]))
    land = water == 0

    gy, gx = gradient(elev)
    slope = np.hypot(gx, gy)

    # Groundwater follows a smoothed surface, a bit below it, and meets the
    # surface of lakes, rivers and ponds.
    gw_raw = blur(elev, tc["groundwater_smoothing"] * small) - tc["groundwater_depth"]
    groundwater = np.where(land, np.minimum(gw_raw, elev), elev + water).astype(np.float32)

    under = _underground(shape, depth, elev, slope, water, lake_level, {**tc, "beach_height": tc["beach_height"] * lower}, rng, int(wc["seed"]))
    _metal(under, land & (slope < 2 * tc["steep"]), tc, int(wc["seed"]))
    banks = _clay_banks(under, land & (slope < 2 * tc["steep"]), ~land, elev, tc, int(wc["seed"]))
    _outcrops(under, land & (slope < 2 * tc["steep"]), slope, tc, int(wc["seed"]))
    top = np.zeros(shape, np.uint8)
    surface = under[0]

    # Moisture from depth to the water table; water cells are wet.
    gw_depth = elev - groundwater
    moisture = np.clip(1.0 - gw_depth / tc["moisture_reach"], 0.05, 1.0)
    moisture = np.where(land, moisture, 1.0).astype(np.float32)

    fert_noise = fbm(shape, 32, 3, 0.5, rng)
    soil_factor = np.select(
        [surface == Mat.SOIL, surface == Mat.CLAY, surface == Mat.SAND],
        [1.0, 0.35, tc["sand_fertility"]],
        default=0.0,
    )
    fertility = soil_factor * (0.3 + 0.7 * moisture) * (0.6 + 0.8 * fert_noise)
    fertility = np.clip(np.where(land, fertility, 0.0), 0.0, 1.0).astype(np.float32)

    veg = _vegetation(shape, surface, land, moisture, fertility, vc, rng)
    veg[banks] = Veg.NONE  # so that one sees it

    world = World(
        cfg=cfg,
        landscape=landscape,
        warmer=float(sky["warmer"]),
        tick=tick,
        belts=small**0.44,  # so that the sky is clear, broken and overcast in turn
        evaporation=small**0.5 * float(sky["wetter"]),
        time_of_day=tick / day_ticks,
        elev=elev,
        water=water,
        groundwater=groundwater,
        springs=springs,
        river=hydro["river"],
        flow=hydro["flow"],
        entry=hydro["entry"],
        brim=np.where(water > 0, elev + water, 0.0).astype(np.float32),
        under=under,
        top=top,
        veg=veg,
        heat=np.zeros(shape, np.float32),
        moisture=moisture,
        fuel=np.zeros(shape, np.float32),
        fertility=fertility,
        rng=rng,
    )
    init_weather(world)
    init_climate(world)
    init_plants(world)
    init_fish(world)
    init_deer(world)
    init_wolves(world)
    return world


def _metal(under, where, tc, seed: int) -> None:
    """Reddish rock with metal in it: a few small veins, far from each other, that show on the ground and go on below and
    beside. With dice of its own, so that everything else stays where it was."""
    dice = np.random.default_rng([seed, 733])
    depth, h, w = under.shape
    cells = np.argwhere(where)
    if not len(cells) or tc["metal_veins"] <= 0:
        return
    veins, shown, deep = [], int(tc["metal_cells"]), int(tc["metal_deep"])
    for _ in range(max(2, round(tc["metal_veins"] * len(cells) / 1000))):
        some = cells[dice.integers(len(cells), size=12)]
        away = lambda c: min((max(min(abs(c[0] - y), h - abs(c[0] - y)), min(abs(c[1] - x), w - abs(c[1] - x))) for y, x in veins), default=0)
        veins.append(max(some, key=away))
        # It grows from cell to cell; the first ones show.
        grown, edge = [], [tuple(veins[-1])]
        while edge and len(grown) < 2 * shown:
            y, x = edge.pop(int(dice.integers(len(edge))))
            if (y, x) in grown or not where[y, x]:
                continue
            grown.append((y, x))
            edge += [((y + dy) % h, (x + dx) % w) for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0))]
        for n, (y, x) in enumerate(grown):
            top = 0 if n < shown else 1
            under[top : min(depth, top + deep + int(dice.integers(2))), y, x] = Mat.ORE


def _clay_banks(under, where, water, elev, tc, seed: int) -> np.ndarray:
    """Bare patches of clay beside rivers and lakes; without any water, in the lowest places. With dice of its own, like metal.
    Returns where they are."""
    dice, new = np.random.default_rng([seed, 947]), np.zeros(water.shape, bool)
    many, size = float(tc["clay_patches"]), int(tc["clay_cells"])
    where = where & (under[0] != Mat.ORE)
    if many <= 0 or not where.any():
        return new
    beside = np.any([np.roll(water, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0) & where
    if beside.sum() < size:
        beside = where & (elev <= np.quantile(elev[where], 0.1))
    near = np.any([np.roll(beside, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1)], axis=0) & where
    starts, (h, w) = np.argwhere(beside), water.shape
    patches: list = []
    for _ in range(max(2, round(many * where.sum() / 1000))):
        some = starts[dice.integers(len(starts), size=12)]
        away = lambda c: min((max(min(abs(c[0] - y), h - abs(c[0] - y)), min(abs(c[1] - x), w - abs(c[1] - x))) for y, x in patches), default=0)
        patches.append(max(some, key=away))
        grown, edge = 0, [tuple(patches[-1])]
        while edge and grown < size:
            y, x = edge.pop(int(dice.integers(len(edge))))
            if new[y, x] or not near[y, x]:
                continue
            new[y, x] = True
            grown += 1
            edge += [((y + dy) % h, (x + dx) % w) for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0))]
    deep = min(len(under), int(tc["clay_deep"]))
    under[:deep, new] = Mat.CLAY
    return new


def _outcrops(under, where, slope, tc, seed: int) -> None:
    """Bare grey rock here and there, in worlds that have too little of it by themselves: on the steeper ground, and far from each other.
    With dice of its own, like metal."""
    many, size = float(tc["rock_outcrops"]), int(tc["rock_cells"])
    where = where & (under[0] != Mat.ORE) & (under[0] != Mat.CLAY)
    if many <= 0 or not where.any():
        return
    bare = under[0] == Mat.STONE
    missing = max(2, round(many * where.sum() / 1000)) - int((bare & where).sum()) // max(1, size)
    dice, new, (h, w) = np.random.default_rng([seed, 1171]), np.zeros(bare.shape, bool), bare.shape
    starts, there = np.argwhere(where & ~bare & (slope >= np.median(slope[where]))), []
    for _ in range(missing if len(starts) else 0):
        some = starts[dice.integers(len(starts), size=12)]
        away = lambda c: min((max(min(abs(c[0] - y), h - abs(c[0] - y)), min(abs(c[1] - x), w - abs(c[1] - x))) for y, x in there), default=0)
        there.append(max(some, key=away))
        grown, edge = 0, [tuple(there[-1])]
        while edge and grown < size:
            y, x = edge.pop(int(dice.integers(len(edge))))
            if new[y, x] or not where[y, x]:
                continue
            new[y, x] = True
            grown += 1
            edge += [((y + dy) % h, (x + dx) % w) for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0))]
    top = under[: int(tc["rock_deep"])]
    top[new & (top != Mat.ORE)] = Mat.STONE


def _underground(shape, depth, elev, slope, water, lake_level, tc, rng, seed=0) -> np.ndarray:
    h, w = shape
    max_h = float(tc["max_height"])
    k = np.arange(depth)[:, None, None]  # depth index of each layer

    # Soil: thick on flat lowland, gone on steep or high ground.
    flat = np.clip(1.0 - slope / tc["steep"], 0.0, 1.0)
    low = np.clip(1.2 - elev / max_h, 0.0, 1.0)
    variation = 0.6 + 0.8 * fbm(shape, 24, 3, 0.5, rng)
    soil = np.round(tc["soil_depth"] * flat * low * variation)

    shore = (elev < lake_level + tc["beach_height"]) | (water > 0)

    clay_n = fbm(shape, tc["clay_size"], 3, 0.5, rng)
    clay_mask = (clay_n > tc["clay_threshold"]) & (elev < lake_level + tc["clay_max_above_lake"])
    clay = np.where(clay_mask, tc["clay_thickness"], 0)

    under = np.full((depth, h, w), Mat.STONE, np.uint8)
    is_soil = k < soil
    under[is_soil] = Mat.SOIL
    under[is_soil & shore[None] & (k < 2)] = Mat.SAND
    if tc["sand"] > 0:
        # Desert: sand instead of soil, but not around water, where it stays green.
        drift = fbm(shape, max(6, min(h, w) / 4), 3, 0.5, np.random.default_rng([seed, 811]))
        dunes = (drift < np.quantile(drift, min(1.0, tc["sand"]))) & (blur((water > 0).astype(np.float32), tc["oasis"]) < 0.02)
        under[(k < np.maximum(soil, 2)) & (k < 4) & dunes[None] & (slope < tc["steep"])[None]] = Mat.SAND
    under[(k >= soil) & (k < soil + clay) & (under != Mat.SAND)] = Mat.CLAY

    stone = under == Mat.STONE

    # Ore veins: patches of a few layers at varying depth.
    ore_n = fbm(shape, tc["ore_size"], 2, 0.5, rng)
    ore_top = tc["ore_min_depth"] + (fbm(shape, 32, 2, 0.5, rng) * 6).astype(int)
    ore = (ore_n > tc["ore_threshold"])[None] & (k >= ore_top) & (k < ore_top + tc["ore_thickness"])
    under[stone & ore] = Mat.ORE

    roll = rng.random((depth, h, w), dtype=np.float32)
    stone = under == Mat.STONE
    under[stone & (k < tc["flint_max_depth"]) & (roll < tc["flint_rate"])] = Mat.FLINT
    pyrite_roll = 1.0 - roll  # reuse the same draw without overlapping flint
    under[stone & (k >= tc["pyrite_min_depth"]) & (pyrite_roll < tc["pyrite_rate"])] = Mat.PYRITE
    return under


def _vegetation(shape, surface, land, moisture, fertility, vc, rng) -> np.ndarray:
    """Wild plants: grass on fertile ground, forests in patches, bushes scattered,
    wild grain in patches on fertile lowland, roots on wet ground. A share of the
    bushes bear berries and a share of the trees bear fruit."""
    room = min(shape) / 3  # several patches side by side, or a small world would be all forest or have no tree
    forest = np.clip((fbm(shape, min(vc["forest_size"], room), 3, 0.5, rng) - vc["forest_level"]) * 4.0, 0.0, 1.0)
    grain_patch = fbm(shape, min(vc["grain_size"], room), 3, 0.5, rng) > vc["grain_threshold"]
    roll = rng.random(shape, dtype=np.float32)
    kind = rng.random(shape, dtype=np.float32)
    soil = land & (surface == Mat.SOIL)

    veg = np.zeros(shape, np.uint8)
    grass = land & (fertility > vc["grass_min_fertility"]) & (surface != Mat.STONE)
    veg[grass] = Veg.GRASS
    veg[grass & grain_patch & (fertility > 0.3)] = Veg.GRAIN
    roots = soil & (moisture > vc["roots_moisture"]) & (roll < vc["roots_density"])
    veg[roots] = Veg.ROOTS
    bush = soil & (roll > 1.0 - vc["bush_density"] * (0.4 + 0.6 * moisture))
    veg[bush] = np.where(kind[bush] < vc["berry_share"], Veg.BERRY, Veg.BUSH)
    tree = soil & (roll < vc["tree_density"] * forest * (0.4 + 0.6 * moisture))
    veg[tree] = np.where(kind[tree] < vc["fruit_tree_share"], Veg.FRUIT_TREE, Veg.TREE)
    # Without wood there is no shelter, no fire and no spear: even a steppe has a few trees, where the ground is wettest.
    lacking = int(np.ceil(vc["least_trees"] * land.sum())) - int((veg == Veg.TREE).sum())
    if lacking > 0:
        room = soil & np.isin(veg, (Veg.NONE, Veg.GRASS, Veg.BUSH))
        best = np.argsort(np.where(room, moisture + 0.1 * kind, -1.0), axis=None)[::-1][: min(lacking, int(room.sum()))]
        veg.flat[best] = Veg.TREE
    return veg

"""Water cycle: temperature, evaporation, vapour and clouds drifting with the wind, rain, soil water.

Water moves between four stores and is never created or destroyed:
surface water (world.water), soil water (world.soil), vapour and cloud, and in winter snow.
The world wraps around, so nothing drains off an edge either.

Per tick:
  1. Temperature from time of day, warm and cold belts across the map, and elevation.
  2. Evaporation from standing water and moist soil: faster when warm and when the air is dry.
  3. Vapour and clouds drift with the wind and spread out a little.
  4. Vapour beyond what the air can hold condenses into cloud; cloud in air that could hold
     more evaporates again. Warm air holds more, so clouds form over cold ground: mountains,
     cold belts, night. And where the sun makes the air rise, they form before it is full: patches that
     come and go, most of them in the afternoon.
  5. Dense clouds rain until they are mostly used up. On water the rain joins it; on land it soaks into the soil, and what
     the soil can't hold runs off as surface water.
     In the cold it falls as snow and lies until it melts (seasons.py).
  6. A little soil water sinks deep and comes out in the river or lake its drainage path first reaches, so
     rivers keep flowing between rains and shrink in a drought. The rest creeps from cell to cell (ground.py).

All rates and amounts are in the [climate] section of the config and can be tuned live.
"""

import math

import numpy as np

from ..materials import Mat
from .clock import WEATHER_DAY
from .seasons import chill, closed, drift, freeze, melt, snow_share, snows

WAVES = 6  # that make up the pattern of rising air
NIGHT_LIFT = 0.2  # so much of it is left before dawn

# How much water each exposed material holds, relative to good soil.
SOIL_FACTOR = np.zeros(len(Mat), np.float32)
SOIL_FACTOR[Mat.SOIL] = 1.0
SOIL_FACTOR[Mat.CLAY] = 0.8
SOIL_FACTOR[Mat.SAND] = 0.5
for _m in (Mat.STONE, Mat.ORE, Mat.FLINT, Mat.PYRITE):
    SOIL_FACTOR[_m] = 0.1


def temperature(world, swing: bool = True) -> np.ndarray:
    """In degrees C. Without `swing` the mean of day and night."""
    cc = world.cfg["climate"]
    belt = np.cos(2 * math.pi * np.arange(world.h) / world.h).astype(np.float32)[:, None]
    day = math.cos(2 * math.pi * (world.time_of_day - 0.625)) if swing else 0.0  # warmest at 15:00
    t = cc["base_temp"] + world.warmer - chill(world) + cc["day_amplitude"] * day + cc["belt_amplitude"] * world.belts * belt - cc["lapse_rate"] * world.elev
    return t.astype(np.float32)


def warmth(world, t: np.ndarray | None = None) -> np.ndarray:
    """How much water the air holds relative to 20 C (doubles about every 10 C by default)."""
    cc = world.cfg["climate"]
    t = world.temperature if t is None else t
    return np.exp(cc["capacity_per_degree"] * (t - 20.0)).astype(np.float32)


def capacity(world, t: np.ndarray | None = None) -> np.ndarray:
    return world.cfg["climate"]["air_capacity"] * warmth(world, t)


def rising(world) -> np.ndarray:
    """Where air rises, 0 to 1: patches over about a third of the land that come, wander and go within hours. Rising air cools,
    so clouds form there long before the air is full everywhere. It follows from seed and tick alone: nothing to be saved."""
    size = world.cfg["climate"]["lift_size"]
    rng = np.random.default_rng([int(world.cfg["world"]["seed"]), 71993])  # dice of its own
    waves = np.zeros((world.h, world.w), np.complex64)
    x, y = np.arange(world.w) / world.w, np.arange(world.h) / world.h
    for n in range(WAVES):
        angle, phase, pace = math.pi * (n + rng.random()) / WAVES, rng.random(), rng.uniform(0.5, 1.5) * rng.choice((-1, 1))
        kx, ky = (round(math.cos(angle) * world.w / size), round(math.sin(angle) * world.h / size))  # whole waves: the world is round
        if not (kx or ky):
            kx = 1
        turn = phase + pace * world.tick / WEATHER_DAY
        waves += np.outer(np.exp(2j * math.pi * (ky * y + turn)), np.exp(2j * math.pi * kx * x)).astype(np.complex64)
    return np.clip(waves.real / math.sqrt(WAVES / 2) * 0.8, 0.0, 1.0)


def update_moisture(world) -> None:
    """Moisture as fire and plants see it: 1 on standing water, else how full the soil is."""
    wet = world.water > world.cfg["water"]["wet_depth"]
    soil_frac = np.divide(world.soil, world.soil_capacity, out=np.zeros_like(world.soil), where=world.soil_capacity > 0)
    world.moisture = np.where(wet, 1.0, np.clip(soil_frac, 0.0, 1.0)).astype(np.float32)


def init_climate(world) -> None:
    cc = world.cfg["climate"]
    world.soil_capacity = (cc["soil_capacity"] * SOIL_FACTOR[world.surface_material()]).astype(np.float32)
    # Generated moisture says how full the soil starts; under water it is saturated.
    wet = world.water > world.cfg["water"]["wet_depth"]
    world.soil = (np.where(wet, 1.0, world.moisture) * world.soil_capacity).astype(np.float32)
    world.temperature = temperature(world)
    world.vapour = (cc["initial_humidity"] * capacity(world)).astype(np.float32)
    world.cloud = np.zeros_like(world.water)
    world.rain = np.zeros_like(world.water)
    update_moisture(world)


def settle(world, days: float) -> None:
    """Lets the weather of the last days happen, up to now: otherwise a world would begin under an empty sky, and it takes
    half a day until there are clouds. The water runs where it always does; nothing else changes meanwhile."""
    from .ground import creep, seep
    from .springs import springs
    from .water import flow_water
    from .weather import drift_wind
    now, day_ticks = world.time_of_day, int(world.cfg["time"]["day_ticks"])
    ticks = round(days * WEATHER_DAY)
    for left in range(ticks, 0, -1):
        world.time_of_day = (now - left / day_ticks) % 1
        for system in (drift_wind, climate, springs, flow_water, seep, creep):
            system(world, None)
    world.time_of_day = now


def climate(world, engine) -> None:
    cc = world.cfg["climate"]
    wet = world.water > world.cfg["water"]["wet_depth"]

    # 1. Temperature, and how much water the air can hold.
    world.temperature = t = temperature(world)
    warm = warmth(world, t)
    cap = cc["air_capacity"] * warm
    freeze(world, t, wet)
    iced = wet & closed(world)

    # 2. Evaporation, driven by warmth and by how dry the air still is.
    drive = np.minimum(warm, 4.0) * np.clip(1.0 - world.vapour / cap, 0.0, 1.0)
    # A shallow stream covers only part of a cell, so it evaporates less than a lake.
    cover = np.clip(world.water / cc["evaporation_cover_depth"], 0.0, 1.0)
    from_water = np.where(wet, np.minimum(world.water, cc["evaporation_water"] * world.evaporation * drive * cover * np.maximum(0.0, 1.0 - world.ice)), 0.0).astype(np.float32)
    soil_frac = np.divide(world.soil, world.soil_capacity, out=np.zeros_like(world.soil), where=world.soil_capacity > 0)
    from_soil = np.minimum(world.soil, cc["evaporation_soil"] * world.evaporation * drive * soil_frac * (1.0 - snow_share(world))).astype(np.float32)
    world.water -= from_water
    world.soil -= from_soil
    world.vapour += from_water + from_soil

    # 3. Drift with the wind, spread a little.
    speed = world.wind_strength * cc["cloud_speed"]
    dx, dy = math.cos(world.wind_dir) * speed, math.sin(world.wind_dir) * speed
    world.vapour = _diffuse(_advect(world.vapour, dy, dx), cc["air_diffusion"])
    world.cloud = _diffuse(_advect(world.cloud, dy, dx), cc["air_diffusion"])

    # 4. Condensation and re-evaporation of cloud.
    # Sun on the ground makes the air rise: most at 15:00, least before dawn.
    lift = cc["lift"] * (1.0 - NIGHT_LIFT) * 0.5 * (1.0 + math.cos(2 * math.pi * (world.time_of_day - 0.625))) + cc["lift"] * NIGHT_LIFT
    excess = world.vapour - (cap * (1.0 - lift * rising(world)) if lift > 0 else cap)
    condense = np.where(excess > 0, excess * cc["condensation"], 0.0)
    dissolve = np.where(excess < 0, np.minimum(world.cloud, -excess * cc["condensation"]), 0.0)
    change = (condense - dissolve).astype(np.float32)
    world.vapour -= change
    world.cloud += change

    # 5. Rain from dense clouds, onto water or into the soil; what the soil can't hold runs off.
    # Once it rains, a cloud goes on raining until little is left of it; then it takes a new cloud.
    # If it stopped at the point where rain starts, it would drizzle for ages without ever wetting
    # the ground. A shower spreads downwind into cloud that is nearly thick enough by itself.
    # Cold air holds little water: there it snows out of thinner clouds.
    cold = snows(world, t)
    full = np.where(cold, cc["rain_threshold"] * world.cfg["year"]["snow_clouds"], cc["rain_threshold"]) if cold.any() else cc["rain_threshold"]
    spent = full * cc["rain_until"]
    falling = world.rain > 0
    upwind = _advect(falling.astype(np.float32), dy, dx) > 0.01
    raining = (world.cloud > full) | (upwind & (world.cloud > 0.5 * (full + spent))) | (falling & (world.cloud > spent))
    rain = np.where(raining, world.cloud * cc["rain_rate"], 0.0).astype(np.float32)
    world.cloud -= rain
    world.rain = rain
    # In the cold it is snow, which stays where it falls until it melts; only open water swallows it.
    flakes = np.where(cold & (~wet | iced), rain, 0.0).astype(np.float32)
    world.snow += flakes
    drops = rain - flakes + melt(world, t, wet, np.where(cold, 0.0, rain))
    drift(world, t, ~wet | iced)
    world.water += np.where(wet, drops, 0.0).astype(np.float32)
    soil = world.soil + np.where(wet, 0.0, drops)
    runoff = np.maximum(soil - world.soil_capacity, 0.0)
    world.soil = (soil - runoff).astype(np.float32)
    world.water += runoff.astype(np.float32)

    # 6. What sinks deep comes out where its path first meets a river or lake.
    drain = (world.soil * cc["soil_drain"]).astype(np.float32)
    world.soil -= drain
    arrived = np.bincount(world.entry.ravel(), weights=drain.ravel(), minlength=world.water.size)
    world.water += arrived.reshape(world.water.shape).astype(np.float32)

    update_moisture(world)


def _advect(a: np.ndarray, dy: float, dx: float) -> np.ndarray:
    """Shift a field by a fractional number of cells, wrapping. Bilinear, so nothing is lost."""
    iy, ix = math.floor(dy), math.floor(dx)
    fy, fx = dy - iy, dx - ix
    a0 = np.roll(a, (iy, ix), (0, 1))
    a_x = np.roll(a0, 1, 1)
    a_y = np.roll(a0, 1, 0)
    a_xy = np.roll(a_x, 1, 0)
    return ((1 - fy) * (1 - fx) * a0 + (1 - fy) * fx * a_x + fy * (1 - fx) * a_y + fy * fx * a_xy).astype(np.float32)


def _diffuse(a: np.ndarray, rate: float) -> np.ndarray:
    if rate <= 0:
        return a
    mean = (np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) * 0.25
    return (a + rate * (mean - a)).astype(np.float32)

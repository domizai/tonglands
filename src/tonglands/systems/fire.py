"""Heat and fire as a cellular automaton.

Per tick:
  - Burning cells pass heat to their 8 neighbours, more downwind and uphill.
  - Heat cools down where nothing burns; water holds no heat.
  - A cell catches fire when its heat is above its ignition point. The ignition
    point depends on the vegetation and rises with moisture.
  - Burning uses up fuel and dries the surrounding soil (the water goes into the air). Without fuel the fire goes
    out and leaves ash, which makes the soil more fertile.
  - Water, snow, ground wetter than `douse_moisture`, or rain heavier than `rain_douse` puts a fire out;
    rain also cools everything it falls on.

`pace` slows all of this down together, so a slow fire takes the same course as a fast one,
only later. Changing the spread or the ignition chance alone mostly makes fires die out.
"""

import math

import numpy as np

from ..materials import Veg
from .seasons import snowed_in
from .climate import update_moisture
from .plants import species_table

NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def _ignition_points(world, fc) -> np.ndarray:
    """Ignition point per species, by its form. Bare ground does not burn."""
    by_form = np.array([np.inf, fc["ignite_grass"], fc["ignite_bush"], fc["ignite_tree"]], np.float32)
    return by_form[species_table(world.cfg)["form"]]


def _paced(fc: dict) -> dict:
    """The per-tick rates at the configured pace."""
    pace = fc["pace"]
    cooling = fc["cooling"] ** pace
    lost = 1.0 - fc["cooling"]
    return {
        **fc,
        "cooling": cooling,
        # Heat settles at spread / (1 - cooling); keep that level, only reach it later.
        "spread": fc["spread"] * ((1.0 - cooling) / lost if lost > 0 else pace),
        "ignite_chance": 1.0 - (1.0 - fc["ignite_chance"]) ** pace,
        "burn_rate": fc["burn_rate"] * pace,
        "drying": fc["drying"] * pace,
    }


def fire(world, engine) -> None:
    fc = _paced(world.cfg["fire"])
    burning = world.burning

    # Rain cools everything it falls on.
    if world.rain.any():
        world.heat = np.maximum(0.0, world.heat - world.rain * fc["rain_cooling"]).astype(np.float32)

    # Water, soaked ground and steady rain put fires out.
    wet = (world.water > world.cfg["water"]["wet_depth"]) | snowed_in(world)  # nothing burns under snow
    doused = burning & (wet | (world.moisture > fc["douse_moisture"]) | (world.rain > fc["rain_douse"]))
    if doused.any():
        burning[doused] = False
        world.heat[doused] = 0.0

    # Quiet world: only let leftover heat fade.
    if not burning.any():
        if world.heat.any():
            world.heat[wet] = 0.0
            world.heat *= fc["cooling"]
            world.heat[world.heat < 0.01] = 0.0
            _ignite(world, engine, fc)
        return

    src = burning.astype(np.float32)
    wx, wy = math.cos(world.wind_dir), math.sin(world.wind_dir)
    incoming = np.zeros_like(world.heat)
    for dy, dx in NEIGHBOURS:
        # Heat travels from (y, x) to (y + dy, x + dx).
        length = math.hypot(dx, dy)
        along_wind = (dx * wx + dy * wy) / length
        f = max(0.15, 1.0 + world.wind_strength * along_wind) / length
        rise = world.elev - np.roll(world.elev, (dy, dx), (0, 1))  # target minus source
        uphill = 1.0 + fc["uphill"] * np.clip(rise, 0.0, 2.0)
        incoming += np.roll(src, (dy, dx), (0, 1)) * uphill * f

    heat = world.heat * fc["cooling"] + incoming * fc["spread"]
    heat[burning] = 1.0
    heat[wet] = 0.0
    np.clip(heat, 0.0, 1.0, out=heat)
    world.heat = heat

    _ignite(world, engine, fc)

    # Burning uses fuel; without fuel the fire goes out and leaves ash.
    world.fuel[burning] -= fc["burn_rate"]
    out = burning & (world.fuel <= 0)
    if out.any():
        world.fuel[out] = 0.0
        burning[out] = False
        world.veg[out] = Veg.NONE
        world.growth[out] = 0.0
        world.food[out] = 0.0
        world.vigor[out] = 0.0
        world.tended[out] = 0.0
        world.age[out] = 0.0
        world.ash[out] = 1.0
        world.fertility[out] = np.minimum(1.0, world.fertility[out] + fc["ash_fertility"])

    # Heat dries the ground: soil water goes up into the air.
    dried = np.minimum(world.soil, heat * fc["drying"] * world.soil_capacity)
    world.soil -= dried
    world.vapour += dried
    update_moisture(world)


def _ignite(world, engine, fc) -> None:
    points = _ignition_points(world, fc)[world.veg] + world.moisture * fc["moisture_resist"]
    candidates = ~world.burning & (world.fuel > 0.01) & (world.heat > points)
    if not candidates.any():
        return
    catch = candidates & (world.rng.random(world.heat.shape, dtype=np.float32) < fc["ignite_chance"])
    world.burning |= catch

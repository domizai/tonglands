"""The year: summer, autumn, winter and spring, and what the cold does: snow and ice.

The year is one smooth curve of temperature. In midsummer it is as warm as [climate] says, in midwinter [year] colder
degrees less. Everything else follows from the temperature of each cell: rain falls as snow, snow lies and melts, still
water freezes over, plants rest and lose their leaves. So winter comes to the mountains first, and may never reach a desert.

Snow is water (world.snow, in layers): none is made or lost. world.ice says how thick ice is, 0 none to ICE_MOST; from
ICE_CARRIES on it closes the water and one can walk on it. As long as it is thinner than [year] ice_opens, anyone can make a
hole in it, for a line or to take water; the hole is only there meanwhile.
"""

import math

import numpy as np

from .clock import days

NAMES = ("winter", "spring", "summer", "autumn")
ICE_CARRIES = 0.6
THIN = 0.75  # below this ice that melts gives way before long: in an hour or two at 5 degrees
ICE_MOST = 2.0
SIDES = ((0, 1), (0, -1), (1, 0), (-1, 0))


def year_days(world) -> int:
    """How many days a year has; 0 without one."""
    return max(0, round(float((world.cfg.get("year") or {}).get("days", 0))))


def phase(world) -> float:
    """How far into the year it is, 0 to 1: 0 midwinter, 0.5 midsummer. Without a year it is always midsummer."""
    long = year_days(world)
    return (float(world.cfg["year"]["first_day"]) - 1 + days(world) + world.year_shift) / long % 1.0 if long else 0.5


def year_day(world) -> int:
    """The day of the year, from 1 on, which begins in midwinter; 0 without a year."""
    return int(phase(world) * year_days(world) + 1e-6) + 1 if year_days(world) else 0


def chill(world, at: float | None = None) -> float:
    """How many degrees colder it is than in midsummer."""
    colder = float((world.cfg.get("year") or {}).get("colder", 0.0))
    return colder * 0.5 * (1.0 + math.cos(2 * math.pi * (phase(world) if at is None else at)))


def season(world) -> str:
    """Its name; "" in a world without a year."""
    if not year_days(world):
        return ""
    return NAMES[int((phase(world) + 0.125) * 4) % 4]


def until_winter(world) -> tuple[bool, float]:
    """Whether it is winter, and how many days are left until it begins, or else until it ends."""
    at, long = phase(world), year_days(world)
    now = at >= 0.875 or at < 0.125
    return now, ((0.125 if now else 0.875) - at) % 1.0 * long


def thin(world) -> float:
    """How thin winter has made whoever lives on what grows: 0 from summer until winter begins, 1 in the moment it ends."""
    if not year_days(world):
        return 0.0
    off = abs((phase(world) - 0.125 + 0.5) % 1.0 - 0.5)  # of a year, from the end of winter
    return 0.5 * (1.0 + math.cos(4 * math.pi * off)) if off < 0.25 else 0.0


def turn_to(world, day: int) -> None:
    """Another day of the year, at once. It stays as late as it is, and nobody gets older."""
    if year_days(world):
        world.year_shift = float(min(max(1, int(day)), year_days(world)) - world.cfg["year"]["first_day"] - math.floor(days(world) + 1e-9))


def by_season(world) -> np.ndarray:
    """The temperature without day and night, which are too short for plants to follow."""
    from .climate import temperature

    return temperature(world, swing=False)


def leaves(world) -> np.ndarray:
    """How much of their leaves plants have that lose them, 0 to 1."""
    yc = world.cfg.get("year") or {}
    if not year_days(world):
        return np.ones_like(world.elev)
    bare, full = yc["bare_below"], yc["leaves_above"]
    return np.clip((by_season(world) - bare) / max(1e-3, full - bare), 0.0, 1.0).astype(np.float32)


def closed(world) -> np.ndarray:
    """Where ice covers the water."""
    return world.ice >= ICE_CARRIES


def on_ice(world, x: int, y: int) -> bool:
    return bool(world.ice[y % world.h, x % world.w] >= ICE_CARRIES)


def gives_way(world, x: int, y: int) -> bool:
    """Whether the ice there is thin and melting, over water that is too deep to stand in."""
    x, y = x % world.w, y % world.h
    return bool(ICE_CARRIES <= world.ice[y, x] < THIN and world.temperature[y, x] > 0 and world.water[y, x] > world.cfg["agents"]["deep_water"])


def ice_opens(world) -> float:
    """The thickness up to which one can make a hole."""
    return float((world.cfg.get("year") or {}).get("ice_opens", ICE_CARRIES))


def too_thick(world, x: int, y: int) -> bool:
    """Whether the ice is too thick for a hole there."""
    return bool(world.ice[y % world.h, x % world.w] >= ice_opens(world))


def snow_share(world) -> np.ndarray:
    """How high it lies, 0 to 1 for deep snow."""
    deep = float((world.cfg.get("year") or {}).get("deep_snow", 0.02))
    return np.clip(world.snow / max(1e-6, deep), 0.0, 1.0)


SNOWED_IN = 0.1  # of deep snow: from here on one says that snow lies there, and nothing catches fire (link.ts has it as well)


def snowed_in(world) -> np.ndarray:
    return snow_share(world) >= SNOWED_IN


def freeze(world, t: np.ndarray, wet: np.ndarray) -> None:
    """Ice grows in the cold on still water, the slower the deeper it is; what runs stays open longer. It melts in the warmth."""
    if not world.ice.any() and float(t.min()) >= 0.0:
        return
    yc = world.cfg["year"]
    # How steeply the surface falls towards the lowest water beside it: that is how fast it runs.
    head = np.where(wet, world.elev + world.water, np.inf)
    lowest = np.minimum.reduce([np.roll(head, s, (0, 1)) for s in SIDES])
    falls = np.where(wet & np.isfinite(lowest), np.maximum(0.0, np.where(wet, world.elev + world.water, 0.0) - np.where(np.isfinite(lowest), lowest, 0.0)), 0.0)
    still = 1.0 / (1.0 + falls / yc["still_water"])
    # Thick ice keeps the cold from the water: it grows ever more slowly.
    slow = 1.0 + 2.0 * np.maximum(0.0, world.ice - ICE_CARRIES)
    grows = np.where(t < 0.0, -t * yc["freezes"] * still / (0.4 + world.water) / slow, -t * yc["thaws"])
    world.ice = np.where(wet, np.clip(world.ice + grows, 0.0, ICE_MOST), 0.0).astype(np.float32)


def melt(world, t: np.ndarray, wet: np.ndarray, rain: np.ndarray | float = 0.0) -> np.ndarray:
    """Snow that turns to water in this tick, taken from what lies there: by the warmth, and by `rain`, which washes it away. Where the ice
    under it has gone, it falls in."""
    if not world.snow.any():
        return np.zeros_like(world.snow)
    gone = np.where(wet & ~closed(world), world.snow, np.minimum(world.snow, world.cfg["year"]["melts"] * np.maximum(t, 0.0) ** 1.5 + world.cfg["year"]["rain_melts"] * rain)).astype(np.float32)
    world.snow -= gone
    world.snow[world.snow < 1e-7] = 0.0
    return gone


def drift(world, t: np.ndarray, holds: np.ndarray) -> None:
    """The wind carries dry snow from where much lies to where there is less. `holds`: land, and ice."""
    if not world.snow.any():
        return
    share = world.cfg["year"]["drifts"] * min(1.5, world.wind_strength)
    for side in ((0, 1), (1, 0)):
        back = (-side[0], -side[1])
        free = holds & np.roll(holds, back, (0, 1)) & (t < 0.0)
        moves = np.where(free, (world.snow - np.roll(world.snow, back, (0, 1))) * share, 0.0).astype(np.float32)
        world.snow += np.roll(moves, side, (0, 1)) - moves


def snows(world, t: np.ndarray) -> np.ndarray:
    """Where what falls is snow. Over ground that is covered the air is colder: there it goes on snowing when it would rain elsewhere."""
    if not year_days(world):
        return np.zeros(t.shape, bool)
    bare, covered = snow_until(world)
    return t < (np.where(snow_share(world) > COVERED, covered, bare) if covered > bare and world.snow.any() else bare)


COVERED = 0.15  # of deep snow: from here on the ground counts as white


def snow_until(world) -> tuple[float, float]:
    """Up to how many degrees C it snows, over bare ground and over snow."""
    yc = world.cfg["year"]
    return float(yc["snow_below"]), float(max(yc["snow_below"], yc["snow_on_snow"]))

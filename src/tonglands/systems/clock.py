"""The calendar: which day it is and how late, from the ticks. How long a tick lasts can be changed while the world runs
([time] ticks_per_hour); the clock then goes on from where it is, only faster or slower, and everybody stays as old as they are."""

import math

from ..config import derive

WEATHER_DAY = 1200  # ticks: weather and lightning are counted in these, however long a day is


def tick_at(hour: float, day_ticks: int) -> int:
    """The tick of the day at which it is that late: the first one that isn't earlier, so that 8:15 doesn't show as 8:14."""
    return math.ceil(hour % 24 / 24 * day_ticks - 1e-6) % day_ticks


def days(world, tick: int | None = None) -> float:
    """Days since midnight before the world began."""
    return ((world.tick if tick is None else tick) + world.clock_shift) / world.cfg["time"]["day_ticks"]


def advance_clock(world, engine) -> None:
    """Time of day, 0 = midnight. Seasons and weather will hang off this later."""
    world.time_of_day = days(world) % 1.0


def keeping_time(world, change) -> None:
    """Does `change` to the settings, after which it is as late as before."""
    now, before = days(world), world.cfg["time"]["day_ticks"]
    change()
    if derive(world.cfg)["time"]["day_ticks"] == before:
        return
    world.clock_shift = now * world.cfg["time"]["day_ticks"] - world.tick
    if abs(world.clock_shift - round(world.clock_shift)) < 1e-6:
        world.clock_shift = round(world.clock_shift)
    _stay_as_old(world, world.cfg["time"]["day_ticks"] / before)


NEVER = -(10**8)  # long before anything can have happened


def _stay_as_old(world, longer: float) -> None:
    """A day has so many times as many ticks now: ages and lifespans, which are kept in ticks, have to go along. Shorter things, such as an
    anger or a wound, are left as they are and soon over."""
    then = lambda tick: tick if tick <= NEVER else round(world.tick - (world.tick - tick) * longer)
    for one in (*world.agents.values(), *world.deer.values(), *world.wolves.values()):
        one.born, one.last_birth = then(one.born), then(one.last_birth)
        if hasattr(one, "lifespan"):
            one.lifespan = max(1, round(one.lifespan * longer))
        if genome := getattr(one, "genome", None):
            for gene in ("lifespan", "patience"):
                if gene in genome:
                    genome[gene] = max(1, round(genome[gene] * longer))
            if "speed" in genome:  # in cells per tick
                genome["speed"] = genome["speed"] / longer
        if noticed := getattr(one, "noticed", None):
            noticed["speed"] = noticed["speed"] / longer
    world.age = (world.age * longer).astype(world.age.dtype)  # of the plants

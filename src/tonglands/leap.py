"""Another time of day, at once. The clock jumps ahead, and everything that remembers a tick jumps with it: nobody gets
older, sleeps shorter, misses an offer or finds that a body is gone. For everyone in the world no time has passed."""

import math

from .systems.climate import temperature
from .systems.clock import days, tick_at

AGENT = ("born", "sleeping_until", "idle_since", "died", "notebook_used", "last_birth")
DEER = ("born", "running_until", "next_bite", "last_birth", "died")
WOLF = ("born", "afraid_until", "next_bite", "last_birth", "died")
MONSTER = ("came", "next_strike", "busy_until", "roared", "after_until", "held_since", "died")
HERD = ("until", "scared", "raid")
PACK = ("until", "since", "calm")


def leap(world, hour: float) -> int:
    """To the next time it is that late, today or tomorrow. Returns how many ticks were left out."""
    day_ticks = int(world.cfg["time"]["day_ticks"])
    by = math.ceil((tick_at(hour, day_ticks) - world.tick - world.clock_shift) % day_ticks - 1e-6) % day_ticks
    if not by:
        return 0
    world.tick += by
    world.time_of_day = days(world) % 1.0
    for things, names in ((world.agents, AGENT), (world.away, AGENT), (world.deer, DEER), (world.wolves, WOLF), (world.monsters, MONSTER)):
        for thing in things.values():
            for name in names:
                if (then := getattr(thing, name)) is not None:
                    setattr(thing, name, then + by)
    for a in (*world.agents.values(), *world.away.values()):
        for name in ("started", "until"):
            if a.plan and name in a.plan:
                a.plan[name] += by
        for entry in (*a.notebook, *a.trades.values()):
            entry["tick"] += by
        for place in a.places:
            if place.get("visited") is not None:
                place["visited"] += by
        a.offers = {who: tick + by for who, tick in a.offers.items()}
    for groups, names in ((world.herds, HERD), (world.packs, PACK)):
        for group in groups.values():
            for name in names:
                if name in group:
                    group[name] += by
    for thing in (*world.spears.values(), *world.lying.values()):
        thing["tick"] += by
    for m in world.monsters.values():
        m.seen = {who: [last + by, near] for who, (last, near) in m.seen.items()}
        if m.strike:
            m.strike["tick"] += by
    world.temperature = temperature(world)
    return by

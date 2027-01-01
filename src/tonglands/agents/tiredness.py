"""Being awake makes tired, and only sleep helps.

`Agent.tired` counts in hours of the world: it grows by one for each hour awake, and sleep takes it away faster, so that a
night of `sleep_needed` hours by a campfire makes up for the rest of a `cycle`, which is two days,
in a good shelter one of `sleep_sheltered` hours, and out in the open only one of `sleep_wild`. Such a night costs energy in the open, none by a fire, and brings a little in a shelter. Up to `tired_after` nobody notices anything. From then on it
takes some of their speed, their sight and their aim, and from `exhausted_after` on a lot of it. At `drops_after` they fall
asleep wherever they are.
"""

import numpy as np


def _tc(world) -> dict:
    return world.cfg["tiredness"]


def _hours(world) -> float:
    """How much of an hour a tick is."""
    return 1.0 / world.cfg["time"]["ticks_per_hour"]


def _by_sleep(world) -> float:
    """Hours of being tired that one hour of sleep takes away."""
    cycle = max(2.0, _tc(world)["cycle"])
    need = min(cycle - 1.0, max(1.0, _tc(world)["sleep_needed"]))
    return (cycle - need) / need


def _by_fire(world, agent) -> bool:
    """A campfire burns within a step. Further away it still warms, but that isn't enough to sleep well."""
    near = np.ix_(np.arange(agent.y - 1, agent.y + 2) % world.h, np.arange(agent.x - 1, agent.x + 2) % world.w)
    return bool((world.campfire[near] > 0).any())


def _where(world, agent, wild: float, fire: float, sheltered: float, housed) -> float:
    """A value for the place where it sleeps: the better the shelter, the nearer to the third, and with a fire at least the second. `housed`: the
    value in a house in good order, by how much better or worse than usual it is."""
    from ..systems.houses import better, roofs

    shelter, house, quality = roofs(world, agent.x, agent.y)
    here = max(wild + (sheltered - wild) * shelter, wild + (housed(better(world, quality)) - wild) * house if house > 0 else wild)
    return fire if here < fire and _by_fire(world, agent) else here


def faster(world, agent) -> float:
    """How many times as much an hour of sleep does where it is: 1 beside a campfire, more in a good shelter, less in the open."""
    tc = _tc(world)
    need = tc["sleep_needed"]
    good = need / tc["sleep_sheltered"] if 0 < tc["sleep_sheltered"] < need else 1.0
    house = need / max(1.0, world.cfg["house"]["sleep"])
    return _where(world, agent, min(1.0, need / max(1.0, tc["sleep_wild"])), 1.0, good, lambda b: house * b) if tc["enabled"] else 1.0


def brings(world, agent) -> float:
    """Energy per tick while it sleeps, for a body of ordinary size; less than nothing if it costs some. It is given for being
    rested, so there is none for whoever isn't tired, or is full."""
    from .body import most_energy

    tc, most = _tc(world), most_energy(world, agent)
    hc = world.cfg["house"]
    an_hour = _where(world, agent, tc["night_wild"] / max(1.0, tc["sleep_wild"]), tc["night_fire"] / max(1.0, tc["sleep_needed"]), tc["night_sheltered"] / max(1.0, tc["sleep_sheltered"]), lambda b: hc["night"] * b / max(1.0, hc["sleep"] / b))
    return 0.0 if an_hour > 0 and (agent.tired <= 0 or 0 < most <= agent.energy) else an_hour * _hours(world)


def pass_tick(world, agent) -> None:
    if not _tc(world)["enabled"]:
        agent.tired = 0.0
    elif agent.is_sleeping(world.tick):
        agent.tired = max(0.0, agent.tired - _hours(world) * _by_sleep(world) * faster(world, agent))
        if agent.sleeping_until - world.tick < (left := ticks_to_rest(world, agent)) - 2:  # the fire has gone out, or the roof is gone
            agent.sleeping_until = world.tick + left
    else:
        agent.tired = min(_tc(world)["drops_after"], agent.tired + _hours(world))


def ticks_to_rest(world, agent) -> int:
    """How long it has to sleep to be rested, where it is."""
    return round(agent.tired / _by_sleep(world) / _hours(world) / faster(world, agent))


def alert(world, agent) -> float:
    """The share of its speed, sight and aim that being tired leaves it."""
    tc, t = _tc(world), agent.tired
    if t <= tc["tired_after"]:
        return 1.0
    if t <= tc["exhausted_after"]:
        return 1.0 - tc["tired_loses"] * (t - tc["tired_after"]) / max(1e-6, tc["exhausted_after"] - tc["tired_after"])
    far = min(1.0, (t - tc["exhausted_after"]) / max(1e-6, tc["drops_after"] - tc["exhausted_after"]))
    return 1.0 - tc["tired_loses"] - (tc["exhausted_loses"] - tc["tired_loses"]) * far


def word(world, agent) -> str:
    """For whoever watches: "rested", "awake", "tired" or "exhausted"."""
    tc = _tc(world)
    return "exhausted" if agent.tired > tc["exhausted_after"] else "tired" if agent.tired > tc["tired_after"] else "rested" if agent.tired <= 3.0 else "awake"


def drops(world, agent) -> bool:
    """Whether it can't stay awake any longer."""
    return _tc(world)["enabled"] and agent.tired >= _tc(world)["drops_after"] and not agent.is_sleeping(world.tick)


def fast_asleep(world, agent) -> bool:
    """So exhausted that voices don't wake it; danger does."""
    return agent.is_sleeping(world.tick) and agent.tired > _tc(world)["exhausted_after"]


def facts(world, agent) -> list[str]:
    """What it is told of it."""
    if not _tc(world)["enabled"]:
        return []
    how = word(world, agent)
    if how == "tired":
        return ["you are tired: you walk slower, see less far and hit less often, and it gets worse the longer you are awake"]
    if how == "exhausted":
        left = max(1, round(_tc(world)["drops_after"] - agent.tired))
        return [f"you are exhausted: you walk much slower, see much less far and often miss; if you stay awake, you fall asleep in about {left} hour{'s' if left > 1 else ''}, wherever you are then"]
    return ["you are well rested: sleep does nothing for you now"] if how == "rested" else []


def notice(world, agent, before: str) -> None:
    """It feels it when it gets worse."""
    now = word(world, agent)
    if now != before and now in ("tired", "exhausted") and before != "exhausted":
        agent.remember(world.tick, f"you are {'getting tired' if now == 'tired' else 'exhausted now'}")

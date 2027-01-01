"""Wind and lightning. A proper weather state machine (rain, storms, drought) comes later."""

import math

import numpy as np

from .clock import WEATHER_DAY
from .plants import FORMS, species_table


def init_weather(world) -> None:
    wc = world.cfg["weather"]
    world.wind_dir = float(world.rng.random() * 2 * math.pi)
    world.wind_strength = float(wc["wind_strength"])


def drift_wind(world, engine) -> None:
    """The wind direction wanders slowly; its strength breathes around the configured mean."""
    wc = world.cfg["weather"]
    world.wind_dir = (world.wind_dir + world.rng.normal(0.0, wc["wind_change"])) % (2 * math.pi)
    target = wc["wind_strength"]
    world.wind_strength = max(0.0, world.wind_strength + (target - world.wind_strength) * 0.01
                              + world.rng.normal(0.0, wc["wind_change"]))


def lightning(world, engine) -> None:
    """Strikes come from storm clouds and prefer trees. The hit cell gets maximum heat.

    `lightning_per_day` is the rate under a full storm cloud everywhere; under thinner
    clouds strikes get rarer (with the square of the cloud density), under clear sky none.
    """
    wc = world.cfg["weather"]
    expected = wc["lightning_per_day"] * (world.h * world.w / 100_000) / WEATHER_DAY
    for _ in range(world.rng.poisson(expected)):
        y, x = int(world.rng.integers(world.h)), int(world.rng.integers(world.w))
        storm = min(1.0, float(world.cloud[y, x]) / wc["storm_cloud"]) ** 2
        tall = species_table(world.cfg)["form"][world.veg[y, x]] == FORMS["tree"]
        if world.rng.random() > storm * (1.0 if tall else wc["lightning_open_ground"]):
            continue
        strike(world, engine, x, y, cause="lightning")
        hit = [a for a in world.agents.values() if a.alive and (a.x, a.y) == (x, y)] if world.cfg["agents"]["lightning_cost"] > 0 else []
        _seen(world, x, y, hit)
        for a in hit:
            _hit(world, engine, a)


def _hit(world, engine, agent) -> None:
    """Lightning strikes the very cell somebody stands on: always the same amount, whoever it is. Few live through it."""
    from ..agents.ablaze import catch
    from ..agents.character import frightened
    from ..agents.system import die

    cost = float(world.cfg["agents"]["lightning_cost"])
    agent.energy -= cost
    engine.emit("lightning_hit", agent=agent.id, x=agent.x, y=agent.y, lost=round(cost))
    if agent.energy <= 0:
        return die(world, engine, agent, "struck by lightning")
    if agent.is_sleeping(world.tick):
        agent.sleeping_until = world.tick
    agent.remember(world.tick, f"lightning strikes you: you lose {round(cost)} energy")
    agent.wake_up("lightning strikes you")
    catch(world, engine, agent, "the lightning")
    frightened(world, agent, "lightning struck you", 1.0)


def _seen(world, x: int, y: int, hit: list) -> None:
    """Whoever is awake and near enough sees it strike, by night as well. It wakes nobody and interrupts nothing."""
    from ..agents.body import compass, steps, wrap_delta
    from ..agents.sight import by_day

    whom = f"{' and '.join(a.id for a in hit)}, " if hit else ""
    for a in world.agents.values():
        if not a.alive or a in hit or a.is_sleeping(world.tick):
            continue
        dx, dy = wrap_delta(world, a.x, a.y, x, y)
        if (n := steps(dx, dy)) <= by_day(world, a):
            a.remember(world.tick, f"lightning strikes {whom}{n} step{'s' if n > 1 else ''} to the {compass(dx, dy)}" if n else "lightning strikes right where you stand")


def strike(world, engine, x: int, y: int, cause: str, log: bool = True) -> None:
    """Put maximum heat into one cell and, a little less, its neighbours."""
    ys = (y + np.array([-1, 0, 1])) % world.h
    xs = (x + np.array([-1, 0, 1])) % world.w
    world.heat[np.ix_(ys, xs)] = np.maximum(world.heat[np.ix_(ys, xs)], 0.7)
    world.heat[y, x] = 1.0
    if log:
        engine.emit(cause, x=int(x), y=int(y))

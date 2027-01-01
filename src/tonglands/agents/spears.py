"""Spears: made of wood, thrown with `attack`, and then lying where they fell for anyone to take.

There is no action of its own for them: whoever carries one attacks from further away. The further
the throw, the more often it misses, and afterwards the thrower stands there without it, until it
comes within a step of it again, if nobody else has taken it by then. They work
on deer and on beings alike ([spear] on_beings). world.spears holds the ones on the ground.
"""

from .body import compass, steps, walkable, wrap_delta
from .relations import sees
from .materials import lay_ready, use, within


def reach(world, agent, being: bool) -> int:
    """Steps from which this agent can attack: a being, or a deer."""
    sc = world.cfg["spear"]
    return int(sc["range"]) if agent.spears and (sc["on_beings"] or not being) else 1


def force(world, armed: bool, being: bool) -> float:
    """How much harder a blow with a spear is than one without, thrown or not."""
    sc = world.cfg["spear"]
    return sc["damage"] if armed and (sc["on_beings"] or not being) else 1.0


def aim(world, dist: int) -> float:
    """What is left of the chance to hit over a distance."""
    return max(0.0, 1.0 - world.cfg["spear"]["falloff"] * (dist - 1))


def throw(world, agent, x: int, y: int, hits: bool) -> str:
    """The spear leaves the hand and comes down where the target stood, or near it. Returns where it lies, in words."""
    agent.spears -= 1
    spots = [(x, y)]
    if not hits:
        near = [((x + sx) % world.w, (y + sy) % world.h) for sx in range(-2, 3) for sy in range(-2, 3) if sx or sy]
        spots = [near[i] for i in world.rng.permutation(len(near))] + spots
    # Out of deep water and off the walls, so that it can be fetched again.
    spot = next((s for s in spots if walkable(world, *s)), (agent.x, agent.y))
    spear = {"id": f"spear{world.next_spear}", "x": spot[0], "y": spot[1], "by": agent.id, "tick": world.tick, "thrown": True}
    world.next_spear += 1
    world.spears[spear["id"]] = spear
    dx, dy = wrap_delta(world, agent.x, agent.y, *spot)
    return f"{spear['id']} lies {steps(dx, dy)} steps to the {compass(dx, dy)}" if (dx, dy) != (0, 0) else f"{spear['id']} lies at your feet"


def pick_up(world, engine, agent, spear: dict) -> str:
    """Take a spear within reach from the ground. Returns the outcome."""
    if agent.spears >= world.cfg["spear"]["max"]:
        return f"take {spear['id']}: you can't carry more spears"
    del world.spears[spear["id"]]
    agent.spears += 1
    engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what="spear", amount=1)
    owner = world.agents.get(spear["by"])
    if owner is not None and owner is not agent and sees(world, owner, spear["x"], spear["y"]):
        owner.remember(world.tick, f"{agent.id} picks up the spear you threw")
    return f"you pick up {spear['id']}; you carry {spears_words(agent.spears)}"


def regain(world, engine, agent) -> None:
    """Whoever comes within a step of a spear it has thrown picks it up in passing: told where it lies, hardly anybody went back for it.
    Not one it has put down, and not while it is busy taking it anyway."""
    if not world.spears or agent.spears >= world.cfg["spear"]["max"] or agent.ablaze or agent.swims or agent.is_sleeping(world.tick):
        return
    then = (agent.plan or {}).get("then") or {}
    if then.get("action") == "take" and "spear" in str(then.get("target")):
        return
    for spear in list(world.spears.values()):
        if spear.get("thrown") and spear["by"] == agent.id and spear["tick"] < world.tick and steps(*wrap_delta(world, agent.x, agent.y, spear["x"], spear["y"])) <= 1:
            return agent.remember(world.tick, f"in passing, {pick_up(world, engine, agent, spear)}")


def make(world, engine, agent) -> str:
    sc = world.cfg["spear"]
    if agent.spears >= sc["max"]:
        return "build spear: you can't carry more spears"
    if within(world, agent, "wood") < sc["wood"]:
        tree = " (t1 is the nearest)" if "t1" in agent.targets else ""
        return f"build spear: you need {sc['wood']} wood, in your hands or within a step; take some from a tree first{tree}"
    used = use(world, agent, "wood", int(sc["wood"]))
    agent.spears += 1
    engine.emit("made", agent=agent.id, x=agent.x, y=agent.y, what="spear")
    return f"you make a spear; you carry {spears_words(agent.spears)}. With it you can attack from {int(sc['range'])} steps away" + lay_ready([used])


def spears_words(n: int) -> str:
    return f"{n} spear{'s' if n > 1 else ''}"


def rot(world) -> None:
    """Wood left lying doesn't last."""
    lasts = world.cfg["spear"]["lasts"]
    for spear in [s for s in world.spears.values() if lasts and world.tick - s["tick"] > lasts]:
        del world.spears[spear["id"]]

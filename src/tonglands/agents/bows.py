"""Bows and arrows: made of wood, for hitting from further away than a spear is thrown.

There is no action of its own for them: whoever attacks something uses what suits the distance. Right beside it that is a spear, or the bare
hands; up to where a spear can be thrown, the spear; beyond that the bow. An arrow is lost once it is shot, hit or miss. A being
carries one bow (agent.bow, 1 or 0) and a few arrows (agent.arrows). Against something as huge as the monster they do little.
The founders who know about bows begin with one.
"""

from . import hearts, spears
from .body import carries_most
from .materials import lay_ready, use, within

SPEAR, BOW, HANDS = "spear", "bow", ""


def equip(world, agent) -> None:
    """What somebody who knows about bows has to begin with: hardly anybody thinks of making one."""
    arrows = min(int(world.cfg["bow"]["start_arrows"]), carries_most(world, "arrows"))
    if arrows > 0:
        agent.bow, agent.arrows = 1, arrows


def shoots(world, agent, being: bool) -> bool:
    return bool(agent.bow and agent.arrows and (world.cfg["bow"]["on_beings"] or not being))


def reach(world, agent, being: bool, keeps_spear: bool = False) -> int:
    """Steps from which it can attack. `keeps_spear`: it wouldn't throw that now, but thrust it."""
    return max(1 if keeps_spear else spears.reach(world, agent, being), int(world.cfg["bow"]["range"]) if shoots(world, agent, being) else 1)


def weapon(world, agent, dist: int, being: bool, keeps_spear: bool = False) -> str:
    """What it attacks with over a distance."""
    if dist <= 1:
        return SPEAR if agent.spears else HANDS
    if agent.spears and not keeps_spear and dist <= spears.reach(world, agent, being):
        return SPEAR
    return BOW if shoots(world, agent, being) and dist <= world.cfg["bow"]["range"] else HANDS


def aim(world, weapon: str, dist: int) -> float:
    """What is left of the chance to hit over a distance."""
    return max(0.0, 1.0 - world.cfg["bow"]["falloff"] * (dist - 1)) if weapon == BOW else spears.aim(world, dist)


def force(world, weapon: str, being: bool) -> float:
    """How much harder than a bare hand."""
    return world.cfg["bow"]["damage"] if weapon == BOW else spears.force(world, weapon == SPEAR, being)


def shoot(agent) -> str:
    """The arrow is gone. Returns what is left, in words."""
    agent.arrows -= 1
    return f"you have {arrows_words(agent.arrows)} left" if agent.arrows else "that was your last arrow"


def arrows_words(n: int) -> str:
    return f"{n} arrow{'s' if n != 1 else ''}"


def make(world, engine, agent) -> str:
    """A bow, and the first arrows with it if there is wood enough: a bow alone is worth nothing."""
    bc = world.cfg["bow"]
    if agent.bow:
        return "build bow: you have one, and can't carry another"
    if within(world, agent, "wood") < bc["wood"]:
        return f"build bow: you need {bc['wood']} wood, in your hands or within a step; take some from a tree first{_tree(agent)}"
    used = [use(world, agent, "wood", int(bc["wood"]))]
    agent.bow = 1
    engine.emit("made", agent=agent.id, x=agent.x, y=agent.y, what="bow")
    hearts.first(world, agent, "bow", "you have made your first bow")
    n = 0
    if not agent.arrows and within(world, agent, "wood") >= bc["arrow_wood"]:
        used.append(use(world, agent, "wood", int(bc["arrow_wood"])))
        n = _gets(world, engine, agent)
    has = f" and {arrows_words(n)}" if n else ""
    then = f"With it you can attack from {int(bc['range'])} steps away" if agent.arrows else f"It takes arrows; {_price(bc)}"
    return f"you make a bow{has}. {then}{lay_ready(used)}"


def make_arrows(world, engine, agent) -> str:
    bc = world.cfg["bow"]
    if agent.arrows >= carries_most(world, "arrows"):
        return f"build arrows: you have {agent.arrows}, and can't carry more"
    if within(world, agent, "wood") < bc["arrow_wood"]:
        return f"build arrows: you need {bc['arrow_wood']} wood, in your hands or within a step; take some from a tree first{_tree(agent)}"
    used = use(world, agent, "wood", int(bc["arrow_wood"]))
    n = _gets(world, engine, agent)
    return f"you make {arrows_words(n)}; you carry {agent.arrows}" + ("" if agent.bow else ". Without a bow they are of no use") + lay_ready([used])


def _gets(world, engine, agent) -> int:
    n = min(int(world.cfg["bow"]["arrows"]), carries_most(world, "arrows") - agent.arrows)
    agent.arrows += n
    engine.emit("made", agent=agent.id, x=agent.x, y=agent.y, what="arrows", amount=n)
    return n


def _price(bc: dict) -> str:
    return f"{bc['arrow_wood']} wood makes {bc['arrows']}"


def _tree(agent) -> str:
    return " (t1 is the nearest)" if "t1" in agent.targets else ""

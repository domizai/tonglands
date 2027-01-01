"""Axes: made of metal and wood. With one a whole tree is felled, by hand only branches come off.

A being carries one at most, as the number of trees it is still good for (agent.axe, 0 = none). Half the
founders have one. Metal lies in reddish rock that shows here and there on the ground (terrain.py).
"""

import numpy as np

from ..systems.plants import WOOD_SHARE, cut_wood
from . import hearts
from .materials import lay_ready, use, within

CHAPTERS = ("trees and wood", "metal and axes")  # what goes with owning one


def equip(world, agents: list, knowing: bool = False) -> None:
    """Gives some of them an axe. With dice of its own, so that the world's fall as they would have.
    `knowing`: they learn at once what one has to know about it."""
    ac = world.cfg["axe"]
    dice = np.random.default_rng([int(world.cfg["world"]["seed"]), 5113])
    for i in dice.permutation(len(agents))[: round(ac["founders"] * len(agents))]:
        agents[i].axe = int(ac["lasts"])
        if knowing and agents[i].knows is not None:
            agents[i].knows += [c for c in CHAPTERS if c not in agents[i].knows]


def pieces(world, x: int, y: int, axe: int) -> int:
    """How many pieces of wood a tree gives: all of them with an axe, all but the last by hand."""
    there = int(float(world.growth[y % world.h, x % world.w]) / WOOD_SHARE + 1e-6)
    return there if axe else max(0, there - 1)


def cut(world, agent, x: int, y: int, room: int, by_hand: int, asked: int | None = None) -> tuple[int, str]:
    """Take wood from a tree. Returns how much, and what became of tree and axe, in words.
    `asked`: no more than so many pieces. What comes off by hand then is broken off, also by who has an axe, and the tree stands."""
    whole = pieces(world, x, y, 1)
    asked = whole if asked is None else asked
    if not agent.axe or asked <= min(by_hand, whole - 1):
        got = cut_wood(world, x, y, min(room, asked, by_hand, pieces(world, x, y, 0)))
        return got, f"you break {got} wood off the tree by hand"
    got = cut_wood(world, x, y, min(room, asked, whole))
    agent.axe -= 1 if got else 0
    did = f"you fell the tree with your axe and take {got} wood" if got == whole else f"you cut {got} wood from the tree with your axe{', as much as you can carry' if got == room else ''}; the rest of it stands"
    return got, did + ("" if agent.axe else "; your axe is worn out and breaks")


def make(world, engine, agent) -> str:
    ac = world.cfg["axe"]
    if agent.axe:
        return "build axe: you have one, and can't carry another"
    if within(world, agent, "metal") < ac["metal"]:
        rock = " (m1 is the nearest rock with some in it)" if "m1" in agent.targets else ""
        return f"build axe: you need {ac['metal']} metal, in your hands or within a step; dig for it where there is reddish rock{rock}"
    if within(world, agent, "wood") < ac["wood"]:
        tree = " (t1 is the nearest)" if "t1" in agent.targets else ""
        return f"build axe: you need {ac['wood']} wood, in your hands or within a step; take some from a tree first{tree}"
    used = [use(world, agent, kind, int(ac[kind])) for kind in ("metal", "wood")]
    agent.axe = int(ac["lasts"])
    engine.emit("made", agent=agent.id, x=agent.x, y=agent.y, what="axe")
    hearts.first(world, agent, "axe", "you have made your first axe")
    return f"you make an axe; it is good for about {agent.axe} trees" + lay_ready(used)

"""Pickaxes: made of metal and wood. With one stone is broken out of bare rock, which is too hard for anything else.

A being carries one at most, as the number of times it can still strike with it (agent.pickaxe, 0 = none). Some of the founders have
one, first of all those without an axe. Rock lies bare on steep ground and under the soil; every piece taken makes it lower.
"""

import numpy as np

from ..systems.ground import dig_cell, has_stone, why_not_dig
from . import belongings, hearts
from .body import carries_most
from .materials import lay_ready, use, within

CHAPTER = "stone and pickaxes"  # what goes with owning one


def equip(world, agents: list, knowing: bool = False) -> None:
    """Gives some of them a pickaxe. With dice of its own, so that the world's fall as they would have.
    `knowing`: they learn at once what one has to know about it."""
    pc = world.cfg["pickaxe"]
    dice = np.random.default_rng([int(world.cfg["world"]["seed"]), 5147])
    lot = [agents[i] for i in dice.permutation(len(agents))]
    for a in sorted(lot, key=lambda a: a.axe > 0)[: round(pc["founders"] * len(agents))]:
        a.pickaxe = int(pc["lasts"])
        if knowing and a.knows is not None and CHAPTER not in a.knows:
            a.knows.append(CHAPTER)


def make(world, engine, agent) -> str:
    pc = world.cfg["pickaxe"]
    if agent.pickaxe:
        return "build pickaxe: you have one, and can't carry another"
    if within(world, agent, "metal") < pc["metal"]:
        rock = " (m1 is the nearest rock with some in it)" if "m1" in agent.targets else ""
        return f"build pickaxe: you need {pc['metal']} metal, in your hands or within a step; dig for it where there is reddish rock{rock}"
    if within(world, agent, "wood") < pc["wood"]:
        tree = " (t1 is the nearest)" if "t1" in agent.targets else ""
        return f"build pickaxe: you need {pc['wood']} wood, in your hands or within a step; take some from a tree first{tree}"
    used = [use(world, agent, kind, int(pc[kind])) for kind in ("metal", "wood")]
    agent.pickaxe = int(pc["lasts"])
    engine.emit("made", agent=agent.id, x=agent.x, y=agent.y, what="pickaxe")
    hearts.first(world, agent, "pickaxe", "you have made your first pickaxe")
    return f"you make a pickaxe; it is good for breaking stone about {agent.pickaxe} times" + lay_ready(used)


def why_not(world, agent, x: int, y: int) -> str | None:
    """Why it can't break stone out of that rock, in words; None if it can."""
    if not agent.pickaxe:
        return "the rock is too hard for your hands; it takes a pickaxe"
    if agent.stone >= carries_most(world, "stone"):
        return f"you can't carry more stone (you have {agent.stone})"
    if stopped := why_not_dig(world, x, y, rock=True):
        return "it is as deep as you can get" if world.top[y % world.h, x % world.w] >= world.cfg["ground"]["max_depth"] else f"{stopped} is in the way"
    return None


def strike(world, engine, agent, x: int, y: int, side: str) -> str:
    """Breaks the top layer off a rock within reach. Returns the outcome."""
    pc = world.cfg["pickaxe"]
    dig_cell(world, x, y)
    agent.energy -= pc["cost"]
    agent.pickaxe -= 1
    there = int(pc["stone_per_layer"])
    got = min(there, carries_most(world, "stone") - agent.stone)
    agent.stone += got
    if there > got:
        belongings.put(world, "stone", there - got, x, y)
    engine.emit("dug", agent=agent.id, x=x % world.w, y=y % world.h, dir=side, cells=1, depth=int(world.top[y % world.h, x % world.w]), stone=there)
    hearts.first(world, agent, "stone", "you have broken your first stone out of a rock")
    more = "; there is more below" if has_stone(world, x, y) and not why_not_dig(world, x, y, rock=True) else "; there is no more in this place"
    return (
        f"you break {got} stone out of the rock with your pickaxe; you carry {agent.stone} stone"
        + ("; you can't carry more, the rest lies there" if there > got else "") + more
        + ("" if agent.pickaxe else "; your pickaxe is worn out and breaks")
    )

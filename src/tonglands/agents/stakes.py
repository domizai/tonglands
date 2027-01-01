"""When something is at stake for a being: then its model may reason for longer before it decides (`reasoning_at_stake` of a
local model in [[minds.models]]). The being itself isn't told; whoever watches reads why beside what it reasoned.

It goes by what the being perceives right now, never by what only the simulation knows.
"""

import re

from .body import cold_drain
from .perception import thoughts_left

# Why it thinks at this moment, as it is told itself (wake_up), and how that is put for whoever watches. Only what has
# just happened: an offer that stays open isn't thought over for longer each time.
DANGERS = [
    (r"attacks you\b", "it is attacked"),
    (r"(is|are) after you$", "Snarls are after it"),
    (r"strikes at you$", "the monster strikes at it"),
    (r"^lightning strikes you", "lightning struck it"),
    (r"^you were on fire", "it was on fire"),
    (r"^the ice under you", "the ice under it is getting thin"),
    (r"^you see something huge|is close to you$|^a terrible roar", "the monster is close"),
    (r"attacks someone near you$|strikes someone near you$|^someone is attacked near you", "somebody near it is attacked"),
    (r"^someone near you is on fire|^someone screams", "somebody near it is on fire"),
]
# What is between them, less pressing than hunger and cold.
MATTERS = [
    (r"^someone tries to steal from you|^someone takes from your|^someone takes food from your field", "something is taken from it"),
    (r"calls for help$", "somebody calls for help"),
    (r"^someone offers you a trade", "it is offered a trade"),
    (r"^someone wants to have a child with you", "somebody wants a child with it"),
]


def at_stake(world, agent, perception: dict) -> str:
    """What is at stake, in a few words, or "": the most pressing first."""
    mc = world.cfg["minds"]
    close = [s["id"] for s in perception["seen"] if s["dist"] <= mc["stake_near"]]
    happened = lambda table: next((words for what, words in table if any(re.search(what, why) for why in perception["why_now"])), "")
    if danger := happened(DANGERS):
        return danger
    if any(i in world.monsters and world.monsters[i].alive for i in close):
        return "the monster is close"
    if any(i in world.wolves and world.wolves[i].alive for i in close):
        return "a Snarl is close"
    if any(s["kind"] == "wildfire" and s["dist"] <= mc["stake_near"] for s in perception["seen"]):
        return "a wildfire is close"
    if thoughts_left(world, agent) is not None:
        return "it is starving"
    if cold_drain(world, agent) * 100 >= mc["stake_cold"]:
        return "it is freezing"
    return happened(MATTERS)

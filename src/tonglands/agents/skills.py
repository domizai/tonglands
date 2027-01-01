"""Skills: what an agent gets better at by doing it.

Every agent can do everything. A skill goes from 0 to 1: each use closes part of the gap
to mastery, faster with talent (a hidden, inherited gene per skill), and it fades when it
isn't used, so nobody stays excellent at everything. Those who watch from close by learn a
little too, so a skill can outlive its owner.

Agents never see a skill level. They are told what they can do now and could do before.
"""

from ..systems.deer import noticed_from
from .body import steps, wrap_delta

SKILLS = ("plant", "take", "attack", "hunt", "build", "steal", "dig", "fish", "pottery")


def skill(agent, name: str) -> float:
    return agent.skills.get(name, 0.0)


def practise(world, agent, name: str, watched: bool = True) -> None:
    sc = world.cfg["skills"]
    _learn(world, agent, name, sc["practice"])
    if not watched:
        return
    for other in world.agents.values():
        if other.id == agent.id or not other.alive or other.is_sleeping(world.tick):
            continue
        if steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y)) <= sc["watch_distance"]:
            _learn(world, other, name, sc["practice"] * sc["watching"])


def _learn(world, agent, name: str, rate: float) -> None:
    s = skill(agent, name)
    agent.skills[name] = min(1.0, s + min(1.0, rate * agent.gene(world, f"talent_{name}")) * (1.0 - s))


def fade(world, agent) -> None:
    """Once per tick."""
    keep = 1.0 - world.cfg["skills"]["fade"]
    for name in agent.skills:
        agent.skills[name] *= keep


# ---------- what a skill is worth ----------

def portion(world, agent) -> float:
    """Food one take gathers at most."""
    return world.cfg["agents"]["portion"] * (1.0 + world.cfg["skills"]["take_bonus"] * skill(agent, "take"))


def attack_chance(world, agent) -> float:
    return min(1.0, world.cfg["agents"]["attack_chance"] + world.cfg["skills"]["attack_bonus"] * skill(agent, "attack"))


def hunt_chance(world, agent) -> float:
    """How often a blow at a deer lands. A good hunter also gets closer before it runs (systems/deer.py)."""
    sc = world.cfg["skills"]
    return min(1.0, sc["hunt_chance"] + sc["hunt_bonus"] * skill(agent, "hunt"))


def steal_chance(world, agent, victim) -> float:
    ac = world.cfg["agents"]
    asleep = ac["steal_asleep"] if victim.is_sleeping(world.tick) else 0.0
    return min(1.0, ac["steal_chance"] + asleep + world.cfg["skills"]["steal_bonus"] * skill(agent, "steal"))


def stealth(world, agent) -> float:
    """How likely it is that a bystander misses a theft that works."""
    return 0.5 + 0.5 * skill(agent, "steal")


def fish_chance(world, agent, density: float) -> float:
    """Chance of a catch: half as many fish don't halve it, but in empty water there is none."""
    sc = world.cfg["skills"]
    return min(1.0, (sc["fish_chance"] + sc["fish_bonus"] * skill(agent, "fish")) * density ** 0.5)


def dig_length(world, agent) -> int:
    sc = world.cfg["skills"]
    return round(sc["dig_length"] + sc["dig_bonus"] * skill(agent, "dig"))


def seeds_at_once(world, agent) -> int:
    sc = world.cfg["skills"]
    return round(sc["seeds"] + sc["seeds_bonus"] * skill(agent, "plant"))


def sprout_chance(world, agent) -> float:
    sc = world.cfg["skills"]
    return min(1.0, sc["sprout"] + sc["sprout_bonus"] * skill(agent, "plant"))


def care(world, agent) -> float:
    """How well a plant is sown, 0..1: it grows faster and bears more ([plants] tended_*)."""
    first = world.cfg["skills"]["care"]
    return min(1.0, first + (1.0 - first) * skill(agent, "plant"))


def per_wood(world, agent) -> float:
    """Share of a shelter one piece of wood makes."""
    return (1.0 + world.cfg["skills"]["build_bonus"] * skill(agent, "build")) / world.cfg["shelter"]["wood_needed"]


# ---------- noticing ----------

def _ability(world, agent, name: str) -> str:
    if name == "plant":
        return f"you put {seeds_at_once(world, agent)} seeds into the ground at once and about {round(10 * sprout_chance(world, agent))} of 10 come up"
    if name == "take":
        return f"you can take {portion(world, agent):.1f} food at once"
    if name == "fish":
        return f"in water full of fish, you catch something about {round(10 * fish_chance(world, agent, 1.0))} of 10 times"
    if name == "pottery":
        sc = world.cfg["skills"]
        return f"about {round(10 * min(1.0, sc['pot_chance'] + sc['pot_bonus'] * skill(agent, 'pottery')))} of 10 of your pots hold in the fire"
    if name == "dig":
        return f"you dig {dig_length(world, agent)} steps at once"
    if name == "hunt":
        return f"about {round(10 * hunt_chance(world, agent))} of 10 of your blows at Mellows land, and you get within {round(noticed_from(world, agent))} steps before one runs"
    if name == "steal":
        chance = world.cfg["agents"]["steal_chance"] + world.cfg["skills"]["steal_bonus"] * skill(agent, "steal")
        return f"about {round(10 * chance)} of 10 of your thefts work"
    if name == "build":
        return f"you need about {round(1 / per_wood(world, agent))} wood for a whole shelter"
    return f"about {round(10 * attack_chance(world, agent))} of 10 of your attacks land"


def notice(world, agent) -> None:
    """Tell the agent, as plain facts, when it has become clearly better or worse at something."""
    for name in agent.skills:
        now = skill(agent, name)
        before, words = agent.noticed_skills.get(name) or (0.0, _ability_at(world, agent, name, 0.0))
        if abs(now - before) < 0.1:
            continue
        new = _ability(world, agent, name)
        if new == words:
            continue
        agent.remember(world.tick, f"{new} now; before: {words.removeprefix('you ')}")
        agent.noticed_skills[name] = (now, new)


def _ability_at(world, agent, name: str, level: float) -> str:
    """The words for another level of skill."""
    real = agent.skills[name]
    agent.skills[name] = level
    words = _ability(world, agent, name)
    agent.skills[name] = real
    return words

"""What somebody is like, and how they feel.

Each trait of the character is a number from 0 to 1. The being never sees it: it is told in words what it is like, and only
where it is far from the middle. No rule makes it do anything because of them. What the traits also decide is how strongly it
feels what happens to it: the same theft makes one furious and leaves another cold. Feelings have a reason and fade. Others are
told neither the one nor the other: they have to find out.

Children have each trait from one of their parents, not the middle of both, or all would soon be alike. Now and then a trait
comes out stronger in them, and now and then it is one that neither parent has.
"""

import numpy as np

from . import hearts, sight
from .body import in_days, maturity, steps, wrap_delta
from .tiredness import alert

# For each trait: what one is told who has little of it, and one who has a lot. How they talk is part of it.
TRAITS = {
    "temper": ("it takes a lot to upset you, and you speak calmly", "you get angry quickly, and then you say bluntly what you think"),
    "courage": ("you frighten easily and keep away from danger and quarrels", "you are hardly afraid of anything and never avoid a quarrel"),
    "generosity": ("you don't like to give anything away: what is yours is yours", "you love to share, even when you have little yourself"),
    "sociability": ("you like to be left alone, and use few words", "you love company and like to talk a lot"),
    "curiosity": ("you don't care for what is new and stick to what you know", "you want to know everything: what lies out there, how things work, what others are up to"),
    "forgiveness": ("when somebody wrongs you, you don't forget it and want to pay them back", "when somebody wrongs you, you soon let it go"),
    "honesty": ("you lie when it helps you, and don't mind taking what belongs to others", "you always say what is true, even if it hurts, and would be ashamed to steal"),
    "pride": ("you don't think much of yourself, and say sorry quickly", "you think highly of yourself, boast of what you can do, and hate to say sorry or to ask for help"),
    "humour": ("you take everything seriously", "you find something funny in everything, and love to joke and to tease others"),
    # New ones at the end: the dice of a founder fall in this order.
    "trust": ("you don't trust others easily: you doubt what they tell you, and wonder what they want when they are kind", "you believe what others tell you, and think well of everybody until they prove you wrong"),
    "warmth": ("you keep others at a distance, and it takes long until somebody means anything to you", "you take others to your heart quickly, and let them know that you like them"),
    "persistence": ("you soon tire of what takes long, and would rather begin something new", "what you have begun you finish, however long it takes"),
    "leadership": ("you would rather go along with what others want than decide for them", "you like to take the lead: you say what should be done, and want others to come along"),
}


# ---------- where it comes from ----------

def _dice(world, name: str):
    return np.random.default_rng([int(world.cfg["world"]["seed"]), 8461, *name.encode()])  # its own: the world's fall as they would have


def founder(world, name: str) -> dict:
    if not world.cfg["character"]["enabled"]:
        return {}
    dice = _dice(world, name)
    return {t: round(float(dice.random()), 3) for t in TRAITS}


def _bounced(v: float) -> float:
    """Thrown back from either end, so that nobody piles up there."""
    v = -v if v < 0 else 2 - v if v > 1 else v
    return round(float(min(1.0, max(0.0, v))), 3)


def child_of(cc: dict, dice, parents: list[dict]) -> dict:
    """`parents`: the traits of each; none for a person, who has none to pass on."""
    out = {}
    for t in TRAITS:
        theirs = [p[t] for p in parents if t in p]
        fresh = dice.random() < cc["new"] or not theirs or (len(theirs) < len(parents) and dice.random() < 0.5)
        if fresh:
            out[t] = _bounced(dice.random())
            continue
        v = theirs[int(dice.integers(len(theirs)))]
        if dice.random() < cc["stronger"]:  # further from the middle than its parent
            v += ((1.0 if v >= 0.5 else 0.0) - v) * dice.uniform(0.3, 0.7)
        out[t] = _bounced(v + dice.normal(0.0, cc["change"]))
    return out


def inherit(world, parents: list, name: str) -> dict:
    if not world.cfg["character"]["enabled"]:
        return {}
    return child_of(world.cfg["character"], _dice(world, name), [p.traits for p in parents])


def fill(world) -> None:
    """Gives a character to beings from saves made before there was any, or before there was one of the traits; to children
    that of their parents. What they have already stays."""
    for a in sorted(world.agents.values(), key=lambda a: a.born):
        if a.human or set(TRAITS) <= set(a.traits):
            continue
        known = [p for i in a.parents if (p := world.agents.get(i)) and p.traits]
        a.traits = {**(inherit(world, known, a.id) if known else founder(world, a.id)), **a.traits}
    for a in world.agents.values():  # and families are fond of each other
        for ids, is_ in ((a.children, "child"), (a.parents, "parent")):
            for i in ids:
                if i in world.agents and i not in a.fond:
                    hearts.family(world, a, i, is_)


def trait(agent, name: str) -> float:
    return agent.traits.get(name, 0.5)


def pronounced(cfg: dict, agent) -> list[str]:
    """The traits that are told, the strongest first."""
    cc = cfg["character"]
    far = {t: abs(v - 0.5) for t, v in agent.traits.items() if t in TRAITS}
    return sorted((t for t, d in far.items() if d >= cc["told_from"]), key=lambda t: -far[t])[: int(cc["told"])]


def in_words(cfg: dict, agent) -> list[str]:
    return [TRAITS[t][agent.traits[t] >= 0.5] for t in pronounced(cfg, agent)] if cfg["character"]["enabled"] else []


# ---------- feelings ----------

ANGRY, FURIOUS = 0.35, 0.75
SCARED, TERRIFIED = 0.35, 0.75
STRANGER_NEAR = 4  # steps: so close somebody unknown makes the mistrustful uneasy
CROWD = 4  # so many close by get on the nerves of somebody who likes to be alone


def _left(level: float, ticks: float, half: float) -> float:
    return level * 0.5 ** (ticks / max(1.0, half))


def anger_at(world, agent, other: str) -> float:
    """How angry it still is with somebody, 0 to 1. It fades by half in a time that depends on how forgiving it is."""
    a = agent.anger.get(other)
    if not a:
        return 0.0
    cc = world.cfg["character"]
    half = cc["anger_lasts"] * max(1.0, float(cc["anger_differs"])) ** (1.0 - 2.0 * trait(agent, "forgiveness"))
    return _left(a["level"], world.tick - a["tick"], half)


def wronged(world, agent, by: str, why: str, weight: float) -> None:
    """Somebody has done something to it. Whoever is proud takes it worse."""
    if agent.human or not world.cfg["character"]["enabled"] or by == agent.id:
        return
    much = weight * (0.25 + 1.1 * trait(agent, "temper") + 0.4 * trait(agent, "pride")) * (1.3 if alert(world, agent) < 1 else 1.0)  # whoever is tired is easily upset
    if hearts.feels(world, agent) and hearts.hurt(world, agent, by, weight):  # from them it hurts more
        much, why = 1.3 * much, f"{why}, and you were fond of {by}"
    agent.anger[by] = {"level": round(min(1.0, anger_at(world, agent, by) + much), 3), "tick": world.tick, "why": why}


def made_up(world, agent, by: str) -> None:
    """Somebody it may be angry with has done something good for it."""
    if by in agent.anger:
        agent.anger[by] = {**agent.anger[by], "level": round(anger_at(world, agent, by) * 0.4, 3), "tick": world.tick}


def fear(world, agent) -> float:
    return _left(agent.fright["level"], world.tick - agent.fright["tick"], world.cfg["character"]["fear_lasts"]) if agent.fright else 0.0


def frightened(world, agent, why: str, weight: float) -> None:
    if agent.human or not world.cfg["character"]["enabled"]:
        return
    agent.fright = {"level": round(min(1.0, fear(world, agent) + weight * (1.35 - 1.2 * trait(agent, "courage"))), 3), "tick": world.tick, "why": why}


def _near(world, agent) -> int:
    return sum(
        1 for o in world.agents.values()
        if o is not agent and o.alive and steps(*wrap_delta(world, agent.x, agent.y, o.x, o.y)) <= int(world.cfg["agents"]["hearing"])
    )


def in_company(world, agent) -> int:
    """How many others are close enough to talk to. Remembers when there was somebody."""
    near = _near(world, agent)
    if near or agent.company is None:
        agent.company = world.tick
    return near


def get_to_know(world, agent, ticks: int) -> None:
    """How long it has been near each of the others by now, both of them awake. Asked every so many ticks."""
    if agent.is_sleeping(world.tick):
        return
    enough = int(world.cfg["character"]["strange_for"])
    for o in world.agents.values():
        if (
            o is not agent and o.alive and agent.known.get(o.id, 0) < enough and not o.is_sleeping(world.tick)
            and steps(*wrap_delta(world, agent.x, agent.y, o.x, o.y)) <= int(world.cfg["agents"]["hearing"])
        ):
            agent.known[o.id] = agent.known.get(o.id, 0) + ticks


def strangers(world, agent) -> list[str]:
    """Who is close, awake, in sight, no small child, and unknown to it: they have neither spent time near each other nor done anything
    for or to each other. The nearest first."""
    out = []
    for o in world.agents.values():
        if o is agent or not o.alive or o.is_sleeping(world.tick) or o.id in agent.children or o.id in agent.parents or maturity(world, o) < 0.5:
            continue
        away = steps(*wrap_delta(world, agent.x, agent.y, o.x, o.y))
        if away <= STRANGER_NEAR and not agent.bonds.get(o.id) and agent.known.get(o.id, 0) < world.cfg["character"]["strange_for"] and sight.sees(world, agent, o.x, o.y):
            out.append((away, o.id))
    return [i for _, i in sorted(out)]


def lonely(world, agent) -> int:
    """For how many ticks it has had nobody to talk to, once that is so long that it feels lonely; else 0. Loners never do.
    Only looks: whoever watches asks for it all the time, and must not change anything."""
    if agent.company is None:
        return 0
    sociable, alone = trait(agent, "sociability"), world.tick - agent.company
    long = sociable > 0.25 and alone > world.cfg["character"]["lonely_after"] * 6.0 ** (1.0 - 2.0 * sociable)
    return alone if long and not _near(world, agent) else 0


def feelings(world, agent, dark: bool = False) -> list[tuple[str, str]]:
    """What it feels now: [(mood, in words)], the strongest first."""
    cc = world.cfg["character"]
    if agent.human or not cc["enabled"]:
        return []
    out = []
    scared = fear(world, agent)
    if scared >= SCARED:
        out.append((scared, "scared", f"you are {'terrified' if scared >= TERRIFIED else 'scared'}: {agent.fright['why']}"))
    for other, a in agent.anger.items():
        them, level = world.agents.get(other), anger_at(world, agent, other)
        if level >= ANGRY and them is not None and them.alive:
            out.append((level, "angry", f"you are {'furious' if level >= FURIOUS else 'angry'} with {other}: {a['why']}"))
    if trait(agent, "trust") <= 0.25 and (new := strangers(world, agent)):
        who = new[0] if len(new) == 1 else f"{', '.join(new[:-1])} and {new[-1]}" if len(new) <= 3 else f"{len(new)} others"
        out.append((0.32, "uneasy", f"you are uneasy: {who} {'is' if len(new) == 1 else 'are'} close to you, and you hardly know {who if len(new) == 1 else 'them'}"))
    near = in_company(world, agent)
    if near >= CROWD and trait(agent, "sociability") <= 0.25:
        out.append((0.3, "annoyed", f"{near} others are around you, and they get on your nerves"))
    if not near:
        if alone := lonely(world, agent):
            out.append((0.3, "lonely", f"you feel lonely: you have had nobody to talk to for {in_days(world, alone)} days"))
        if dark and trait(agent, "courage") <= 0.25 and scared < SCARED:
            out.append((0.35, "scared", "you are alone in the dark, and it frightens you"))
    if (same := _all_the_same(agent)) and trait(agent, "curiosity") > 0.5:
        out.append((0.2, "bored", f"you are bored: for a long time you have done hardly anything but {same}"))
    out += hearts.feelings(world, agent)
    return [(mood, words) for _, mood, words in sorted(out, key=lambda f: -f[0])][:3]


LATELY = 12  # decisions


def _all_the_same(agent) -> str:
    """Whether one action makes up nearly all it has done lately; which."""
    did = [e["decision"].get("action") for e in list(agent.log) if e["kind"] == "decision"][-LATELY:]
    if len(did) < LATELY:
        return ""
    most = max(set(did), key=did.count)
    return {"move_to": "walk around", "take": "gather", "say": "talk"}.get(most, most) if did.count(most) >= 0.75 * LATELY and most not in ("sleep", "teach") else ""


def mood(world, agent) -> str:
    """The strongest feeling that shows in a face; "" if none does. "lonely" is whoever misses somebody or has nobody to talk to:
    that lasts for days, so everything else comes first."""
    if not agent.alive or agent.human or not world.cfg["character"]["enabled"]:
        return ""
    angry = max((anger_at(world, agent, o) for o in agent.anger if (t := world.agents.get(o)) and t.alive), default=0.0)
    scared = fear(world, agent)
    if max(angry, scared) >= min(ANGRY, SCARED):
        return "angry" if angry > scared else "scared"
    if not hearts.feels(world, agent):
        return "lonely" if lonely(world, agent) else ""
    glad, sad = hearts.joy(world, agent), max((hearts.grief(world, agent, i) for i in agent.mourned), default=0.0)
    shaken = hearts.shaken(world, agent)
    if max(glad / hearts.HAPPY, sad / hearts.GRIEVES, shaken / hearts.SHAKEN) < 1:
        return "lonely" if lonely(world, agent) or hearts.misses_somebody(world, agent) else ""
    return "happy" if glad > max(sad, shaken) else "sad"

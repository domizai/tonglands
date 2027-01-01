"""Affection, grief and happiness: the other side of anger and fear (character.py).

What happens is only the occasion. How much it moves somebody depends on who they are: the warm-hearted grow fond of others
soon and the reserved hardly ever; to learn something makes the curious happy, to finish something the proud, company the
sociable, and to give the generous. As with anger, a being is told what it feels and why, never what to do about it, and nobody
is told what another feels: affection may well be one-sided. It changes nothing in the rules of the world.

Affection is kept for each other being, from 0 to 1. It grows slowly by what they do for one and by time spent together, fades
over many days, and breaks when one is wronged. Whoever hasn't seen somebody they are fond of for long misses them, dead or not,
for as long as they don't know. Grief begins when they see it. Others who see somebody die, or find them dead, are shaken: the
warm-hearted even by a stranger, the reserved only by somebody they knew well, if at all.
"""

from .body import felt_temperature, in_days, signs_of_death, steps, wrap_delta

FOND, LOVES = 0.35, 0.75
HAPPY, OVERJOYED = 0.3, 0.7
GRIEVES = 0.25
MINDS = 0.5  # to have given up a goal
SHAKEN, DEEPLY = 0.3, 0.75
HUNGRY = 2500.0  # energy below which food from another is more than a gift
STARVED = 1500.0  # and below which the first bite is a joy

# What somebody has done for or with one: how much it counts, and why one is fond of them because of it; {who} is their name.
DEEDS = {
    "gave": (0.12, "{who} gave you something"),
    "fed": (0.35, "{who} gave you food when you were starving"),
    "helped": (0.3, "{who} helped you when you called"),
    "put_out": (0.45, "{who} put out the fire on you"),
    "taught": (0.15, "{who} taught you something"),
    "helped_build": (0.15, "{who} worked on your shelter"),
    "watered": (0.08, "{who} watered your crops"),
    "fed_fire": (0.04, "{who} kept the fire going for you"),
    "traded": (0.05, "you traded with each other"),
    "hunted": (0.08, "you hunted together"),
    "fought_wolf": (0.2, "you fought Snarls together"),
    "fought_huge": (0.4, "you fought something huge together"),
    # One also grows fond of those one has done something for.
    "i_gave": (0.04, "you looked after {who}"),
    "i_taught": (0.06, "you taught {who}"),
    "i_put_out": (0.15, "you put out the fire on {who}"),
    "together": (0.012, "you have spent much time together"),  # for each 5 hours
    "had_child": (0.25, "you have a child together"),
}


def feels(world, agent) -> bool:
    return not agent.human and bool(world.cfg["character"]["enabled"]) and bool(world.cfg["character"]["affection"])


def _left(level: float, ticks: float, half: float) -> float:
    return level * 0.5 ** (ticks / max(1.0, half))


def _leaning(agent, trait: str | None) -> float:
    """How much something moves somebody of this kind: once for the average, from about a third to nearly twice."""
    return 1.0 if trait is None else 0.3 + 1.4 * agent.traits.get(trait, 0.5)


# ---------- affection ----------

def fondness(world, agent, other: str) -> float:
    f = agent.fond.get(other)
    return _left(f["level"], world.tick - f["tick"], world.cfg["character"]["fond_lasts"]) if f else 0.0


def _set(world, agent, other: str, level: float, why: str, weight: float) -> None:
    f = agent.fond.get(other)
    # The reason that is told is the one that counted most.
    keep = f is not None and f["weight"] > weight
    agent.fond[other] = {
        "level": round(min(1.0, level), 4), "tick": world.tick, "why": f["why"] if keep else why, "weight": f["weight"] if keep else weight,
        "seen": f["seen"] if f else world.tick,
    }


def good(world, agent, other: str, deed: str, times: float = 1.0) -> None:
    """Something that makes `agent` fonder of the other. The mistrustful wonder what is behind it, and the angry aren't moved."""
    if not feels(world, agent) or other == agent.id:
        return
    from .character import anger_at

    weight, why = DEEDS[deed]
    why = why.format(who=other)
    much = min(0.9, weight * times * _leaning(agent, "warmth") * (0.7 + 0.6 * agent.traits.get("trust", 0.5)))
    now = fondness(world, agent, other)
    _set(world, agent, other, now + (1.0 - now) * much * (1.0 - anger_at(world, agent, other)), why, weight)


def family(world, agent, other: str, is_: str) -> None:
    """Between parents and children it is there from the start, though not equally strong in everybody."""
    if feels(world, agent):
        _set(world, agent, other, max(fondness(world, agent, other), 0.55 * (0.5 + agent.traits.get("warmth", 0.5))), f"{other} is your {is_}", 0.5)


def hurt(world, agent, other: str, weight: float) -> bool:
    """Being wronged takes much of it away at once. Whether one was fond of them until then."""
    now = fondness(world, agent, other)
    if other in agent.fond:
        agent.fond[other] = {**agent.fond[other], "level": round(now * max(0.0, 1.0 - 0.8 * weight), 4), "tick": world.tick}
    return now >= FOND


# ---------- grief ----------

def grief(world, agent, other: str) -> float:
    m = agent.mourned.get(other)
    return _left(m["level"], world.tick - m["tick"], world.cfg["character"]["grief_lasts"]) if m else 0.0


def loses(world, agent, other: str) -> None:
    """It sees that somebody is dead."""
    if feels(world, agent) and other not in agent.mourned and (level := fondness(world, agent, other)) >= FOND:
        agent.mourned[other] = {"level": round(min(1.0, 0.3 + level), 3), "tick": world.tick, "loved": level >= LOVES}
        agent.joy = None


# ---------- a death ----------

def shaken(world, agent) -> float:
    return _left(agent.shaken["level"], world.tick - agent.shaken["tick"], world.cfg["character"]["shaken_lasts"]) if agent.shaken else 0.0


def _knew(world, agent, other: str) -> float:
    """From 0, a stranger, to 1: they have spent much time near each other, or are family."""
    if other in agent.parents or other in agent.children:
        return 1.0
    return min(1.0, agent.known.get(other, 0) / max(1, world.cfg["character"]["strange_for"]))


def _who_they_were(agent, other: str) -> str:
    """What the dead were to it, as facts."""
    from .relations import history

    kin = f" {other} was your parent." if other in agent.parents else f" {other} was your child." if other in agent.children else ""
    past = history(agent, other).replace("has a child with you", "had a child with you").replace("; ", ", ")
    return kin + (f" {other} {past}." if past else "")


def learns_of_death(world, agent, dead, found: bool = False) -> None:
    """It sees somebody die, or finds the body later: what it is told, once, and what that does to it."""
    if agent.seen_dead is None:
        look_for_dead(world, agent)  # it knows of all others by now
    if dead.id in agent.seen_dead:
        return
    agent.seen_dead.append(dead.id)
    happened = f"you find {dead.id} dead" if found else f"you see {dead.id} die"
    who = _who_they_were(agent, dead.id)
    agent.remember(world.tick, f"{happened} ({signs_of_death(dead.cause)}); {dead.id} lived {in_days(world, dead.age(world))} days" + (f".{who}" if who else ""))
    agent.wake_up(f"you have found {dead.id} dead" if found else f"{dead.id} has died near you")
    if not feels(world, agent):
        return
    from .character import anger_at, fear, frightened

    loses(world, agent, dead.id)
    if dead.id not in agent.mourned:
        knew = _knew(world, agent, dead.id)
        much = (0.2 + 0.35 * knew + 0.6 * fondness(world, agent, dead.id)) * _leaning(agent, "warmth") * (1.0 - anger_at(world, agent, dead.id)) * (0.8 if found else 1.0)
        if much >= max(SHAKEN, shaken(world, agent)):
            whom = f"{dead.id}, whom you knew," if knew >= 1 else dead.id
            agent.shaken = {"level": round(min(1.0, much), 3), "tick": world.tick, "why": f"you have found {whom} dead" if found else f"{whom} died in front of you"}
            agent.joy = None
    # Whoever has seen the attack is afraid because of that already.
    if not found and dead.cause.startswith("killed by") and not (agent.fright and world.tick - agent.fright["tick"] <= 20 and fear(world, agent) > 0.1):
        frightened(world, agent, f"{dead.id} was killed in front of you", 0.5)


def look_for_dead(world, agent) -> None:
    """Asked every so many ticks: whether somebody lies there whose death it hasn't seen, because it slept or was away. Those who
    were dead before it came into the world are nothing new."""
    dead = [o for o in world.agents.values() if not o.alive and o is not agent]
    if agent.seen_dead is None:
        agent.seen_dead = [o.id for o in dead if o.died < world.tick]
    if agent.is_sleeping(world.tick):
        return
    from .relations import sees

    for o in dead:
        if o.id not in agent.seen_dead and o.died < world.tick and sees(world, agent, o.x, o.y):
            learns_of_death(world, agent, o, found=True)


# ---------- happiness ----------

def joy(world, agent) -> float:
    return _left(agent.joy["level"], world.tick - agent.joy["tick"], world.cfg["character"]["joy_lasts"]) if agent.joy else 0.0


def cheered(world, agent, why: str, weight: float, trait: str | None = None) -> None:
    """Something good has happened. `trait`: whom it makes happy above all."""
    if not feels(world, agent):
        return
    much, now = min(1.0, weight * _leaning(agent, trait)), joy(world, agent)
    agent.joy = {"level": round(now + (1.0 - now) * much, 3), "tick": world.tick, "why": why if agent.joy is None or much >= 0.7 * now else agent.joy["why"]}


def first(world, agent, what: str, why: str) -> None:
    """The first time it manages something."""
    if what not in agent.firsts:
        agent.firsts.append(what)
        cheered(world, agent, why, 0.5, "pride")


def given(world, agent, other, kind: str, food: bool) -> None:
    """`agent` has handed something to `other`."""
    hungry = food and other.energy < HUNGRY
    good(world, other, agent.id, "fed" if hungry else "gave")
    good(world, agent, other.id, "i_gave")
    cheered(world, other, f"{agent.id} gave you {kind}" + (" when you were starving" if hungry else ""), 0.6 if hungry else 0.2)
    cheered(world, agent, f"you gave {kind} to {other.id}", 0.3, "generosity")


# ---------- as time goes by ----------

def live(world, agent, ticks: int) -> None:
    """Asked every so many ticks: whom it sees, who is with it, and whether it has got warm again."""
    if not feels(world, agent):
        return
    from .relations import sees

    if agent.is_sleeping(world.tick):
        return
    cc = world.cfg["character"]
    near = [
        o for o in world.agents.values()
        if o is not agent and o.alive and not o.is_sleeping(world.tick) and steps(*wrap_delta(world, agent.x, agent.y, o.x, o.y)) <= int(world.cfg["agents"]["hearing"])
    ]
    for o in near:
        good(world, agent, o.id, "together", ticks / (5 * world.cfg["time"]["ticks_per_hour"]))
    for i in list(agent.fond):
        o = world.agents.get(i)
        if o is None or not sees(world, agent, o.x, o.y):
            continue
        if not o.alive:
            loses(world, agent, i)
            continue
        away = world.tick - agent.fond[i]["seen"]
        if away >= cc["misses_after"] and (level := fondness(world, agent, i)) >= FOND:
            cheered(world, agent, f"you see {i} again after {in_days(world, away)} days", 0.4 + 0.4 * level)
        agent.fond[i]["seen"] = world.tick
    # Only for those who love it: it doesn't add up, or a long talk would be bliss.
    if near and world.tick - agent.talked <= 20 and joy(world, agent) < (much := 0.25 * _leaning(agent, "sociability")) and much >= HAPPY:
        agent.joy = {"level": round(much, 3), "tick": world.tick, "why": "you are in good company"}
    felt = felt_temperature(world, agent)
    if felt < 0:
        agent.froze += ticks
    elif felt >= 10:
        if agent.froze >= 2 * world.cfg["time"]["ticks_per_hour"]:  # two hours
            cheered(world, agent, "you are warm again after freezing", 0.5)
        agent.froze = 0


def _misses(world, agent, other: str) -> int:
    """For how many ticks it hasn't seen somebody it is fond of, once that is so long that it misses them; else 0. The sociable
    do so sooner."""
    if other in agent.mourned or fondness(world, agent, other) < FOND:
        return 0
    away = world.tick - agent.fond[other]["seen"]
    return away if away >= world.cfg["character"]["misses_after"] * 3.0 ** (1.0 - 2.0 * agent.traits.get("sociability", 0.5)) else 0


def misses_somebody(world, agent) -> bool:
    return feels(world, agent) and any(_misses(world, agent, i) for i in agent.fond)


def feelings(world, agent) -> list[tuple[float, str, str]]:
    """[(how strong, mood, in words)]."""
    if not feels(world, agent):
        return []
    out = []
    if (j := joy(world, agent)) >= HAPPY:
        out.append((j, "happy", f"you are {'overjoyed' if j >= OVERJOYED else 'happy'}: {agent.joy['why']}"))
    for i, m in agent.mourned.items():
        if (g := grief(world, agent, i)) >= GRIEVES:
            out.append((g, "sad", f"you are grieving: {i}, whom you {'loved' if m['loved'] else 'were fond of'}, is dead"))
    if (s := shaken(world, agent)) >= SHAKEN:
        out.append((s, "sad", f"you are {'deeply shaken' if s >= DEEPLY else 'shaken'}: {agent.shaken['why']}"))
    if agent.gave_up and (g := _left(agent.gave_up["level"], world.tick - agent.gave_up["tick"], world.cfg["character"]["shaken_lasts"])) >= 0.5 * MINDS:
        out.append((0.8 * g, "sad", f"it bothers you that you have given up your goal: {agent.gave_up['text']}"))
    here, gone = [], []
    for i, f in agent.fond.items():
        level = fondness(world, agent, i)
        if level < FOND or i in agent.mourned:
            continue
        away = world.tick - f["seen"]
        if away <= 10:
            here.append((0.5 * level, "fond", f"you {'love' if level >= LOVES else 'are fond of'} {i}: {f['why']}"))
        elif _misses(world, agent, i):
            gone.append((0.25 + 0.3 * level, "sad", f"you miss {i}: you haven't seen {i} for {in_days(world, away)} days"))
    return out + sorted(here, reverse=True)[:2] + sorted(gone, reverse=True)[:1]


def words(world, agent, other: str) -> str:
    """For whoever watches: "loves", "fond", or ""."""
    level = fondness(world, agent, other) if feels(world, agent) else 0.0
    return "loves" if level >= LOVES else "fond" if level >= FOND else ""

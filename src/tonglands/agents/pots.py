"""Clay pots, and food that goes bad.

Food spoils: a part of it is lost all the time, so berries are half gone within days and grain hardly at all, the slower the
colder it is. In a pot it keeps several times as long. A pot is made of clay beside a burning campfire, which takes a while;
a beginner's often cracks. Somebody carries one at most, so pots are put down, and stand there for whoever comes by. Whoever
put one down gets angry if they see somebody else help themselves.

A pot is {"id", "holds": [{"kind", "food"}], "quality", "by"}: in agent.pots while it is carried, otherwise in world.lying,
where it also has a place and an "owner".
"""

import re

from . import hearts
from .body import food_room, steps, wrap_delta
from .skills import practise, skill

FOODS = {"berries": "berries", "fruit": "fruit", "grain": "grain", "roots": "roots", "fish": "fish", "meat": "meat", "pink mushrooms": "mushrooms", "white mushrooms": "mushrooms"}
CRUMB = 0.03  # less food than this isn't worth keeping
NAMED = re.compile(r"\b(?:pots?|jars?|jugs?|urns?|pottery|vessels?)\b", re.IGNORECASE)


# ---------- food that goes bad ----------

def lost(world, kind: str, t: float, ticks: float, longer: float = 1.0) -> float:
    """The share of it that goes bad in so many ticks at a temperature. `longer`: so many times as long it keeps."""
    sc = world.cfg["spoiling"]
    half = float(sc.get(FOODS.get(kind, ""), 0.0)) * world.cfg["time"]["day_ticks"] * longer
    if not sc["enabled"] or half <= 0:
        return 0.0
    pace = 2.0 ** ((t - 18.0) / sc["per_degrees"]) if t > 0 else sc["frozen"]
    return 1.0 - 0.5 ** (ticks * min(4.0, pace) / half)


MUSHROOMS = tuple(kind for kind, group in FOODS.items() if group == "mushrooms")


def meal_of(items: list[dict], knows: bool) -> tuple[str, float, bool] | None:
    """What somebody who is hungry would eat of this: which food, how much there is of it, and whether it is sure to be good for it. That is what
    there is most of, but mushrooms only if there is nothing else, for whoever doesn't know them; and never the poisonous ones for whoever does."""
    from ..materials import POISONOUS

    much: dict[str, float] = {}
    for i in items:
        if not (knows and i["kind"] == POISONOUS):
            much[i["kind"]] = much.get(i["kind"], 0.0) + i["food"]
    sure = [k for k in much if knows or k not in MUSHROOMS]
    if not much:
        return None
    kind = max(sure or much, key=much.get)
    return kind, much[kind], bool(sure)


def _less(items: list[dict], share) -> list[str]:
    """Takes away what has gone bad. Returns the kinds of which nothing is left."""
    before = {i["kind"] for i in items}
    for i in items:
        i["food"] *= 1.0 - share(i["kind"])
    items[:] = [i for i in items if i["food"] >= CRUMB]
    return sorted(before - {i["kind"] for i in items})


def keeps(world, pot: dict) -> float:
    """How many times as long food keeps in it."""
    pc = world.cfg["pot"]
    return pc["keeps"] * (1.0 + pc["quality_keeps"] * pot["quality"])


def spoil(world) -> None:
    """Every so many ticks, for all food that is carried, stands in pots or lies on the ground."""
    sc = world.cfg["spoiling"]
    every = int(sc["every"])
    if not sc["enabled"] or world.tick % every:
        return
    from ..systems.lying import in_water

    warm = lambda x, y: float(world.temperature[y % world.h, x % world.w])
    for a in world.agents.values():
        if not a.alive:
            continue
        t = warm(a.x, a.y)
        for kind in _less(a.carrying, lambda k: lost(world, k, t, every)):
            a.remember(world.tick, f"the last of your {kind} has gone bad")
        for pot in a.pots:
            for kind in _less(pot["holds"], lambda k: lost(world, k, t, every, keeps(world, pot))):
                a.remember(world.tick, f"the last {kind} in your pot has gone bad")
    for thing in world.lying.values():
        t = warm(thing["x"], thing["y"])
        if thing["kind"] == "pot":
            _less(thing["holds"], lambda k: lost(world, k, t, every, keeps(world, thing)))
        elif thing["kind"] in FOODS:
            thing["amount"] *= 1.0 - lost(world, thing["kind"], t, every, 1.0 / max(1.0, world.cfg["belongings"]["wet_food"]) if in_water(world, thing) else 1.0)
    from . import stores

    stores.spoil(world, every)


# ---------- what is in a pot ----------

def inside(pot: dict) -> float:
    return sum(i["food"] for i in pot["holds"])


def room(world, pot: dict) -> float:
    return max(0.0, world.cfg["pot"]["room"] - inside(pot))


def holds_words(pot: dict) -> str:
    return " and ".join(f"{i['food']:.1f} {i['kind']}" for i in pot["holds"]) or "nothing"


def state_words(world, pot: dict) -> str:
    """What is in it and how much more goes in: with only "nothing" in it, small models took it for full."""
    left = room(world, pot)
    more = f"room for {left:.1f} food" if left >= 0.05 else "full"
    return f"{holds_words(pot)}; {more}" if pot["holds"] else f"empty; {more}"


def _add(items: list[dict], kind: str, food: float) -> None:
    item = next((i for i in items if i["kind"] == kind), None)
    if item:
        item["food"] += food
    else:
        items.append({"kind": kind, "food": food})


def _draw(items: list[dict], kind: str, most: float) -> float:
    """Takes up to so much of one kind out, from all pieces of it."""
    got = 0.0
    for i in [i for i in items if i["kind"] == kind]:
        part = min(i["food"], most - got)
        i["food"] -= part
        got += part
        if i["food"] < CRUMB:
            items.remove(i)
    return got


def within_reach(world, agent) -> list[dict]:
    """The pots it carries, and those that stand within a step, its own first."""
    near = [t for t in world.lying.values() if t["kind"] == "pot" and steps(*wrap_delta(world, agent.x, agent.y, t["x"], t["y"])) <= 1]
    return [*agent.pots, *sorted(near, key=lambda t: t.get("owner") != agent.id)]


def meant(world, agent, words: str) -> dict | None:
    """The pot somebody means by "pot3", or just by "the pot": one within reach, or else the nearest it sees."""
    w = words.strip().lower().replace(" ", "")
    carried = next((p for p in agent.pots if p["id"] == w), None)
    if carried or w in world.lying and world.lying[w]["kind"] == "pot":
        return carried or world.lying[w]
    if not NAMED.search(words):
        return None
    if near := within_reach(world, agent):
        return near[0]
    seen = [world.lying[t[3]] for t in agent.targets.values() if t[0] == "lying" and t[3] in world.lying and world.lying[t[3]]["kind"] == "pot"]
    return min(seen, key=lambda t: steps(*wrap_delta(world, agent.x, agent.y, t["x"], t["y"])), default=None)


def _helps_itself(world, agent, pot: dict) -> None:
    """Whoever put the pot down doesn't like it, if they see it and it isn't their family."""
    from . import character, relations

    owner = world.agents.get(pot.get("owner") or "")
    if owner is None or owner is agent or owner.id in agent.parents or owner.id in agent.children or not relations.sees(world, owner, agent.x, agent.y):
        return
    relations.note(owner, agent.id, "took_pot")
    character.wronged(world, owner, agent.id, f"{agent.id} took what was in your pot", 0.45)
    owner.remember(world.tick, f"{agent.id} takes what is in your pot")
    owner.wake_up("someone takes from your pot")


def _kind(words: str, items: list[dict]) -> str | None:
    """Which of these foods the words mean: the one named, or what there is most of."""
    from .goods import kind_named

    has = {i["kind"] for i in items}
    named = kind_named(words) if words.strip() else None
    if named in has:
        return named
    if named is not None:
        return None
    return max(has, key=lambda k: sum(i["food"] for i in items if i["kind"] == k), default=None)


def take(world, engine, agent, pot: dict, words: str = "") -> str:
    """Pick up a pot with all that is in it; or take food out of it, if that is named or one carries a pot already."""
    from .goods import kind_named

    i, carried = pot["id"], pot in agent.pots
    out = carried or len(agent.pots) >= int(world.cfg["pot"]["carry"]) or kind_named(words) in FOODS or bool(re.search(r"\bfood\b|\bout\b", words, re.IGNORECASE))
    if not out:
        del world.lying[i]
        _helps_itself(world, agent, pot)
        agent.pots.append({k: pot[k] for k in ("id", "holds", "quality", "by")})
        engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what="pot", amount=1, **({"of": pot["owner"]} if pot.get("owner") not in (None, agent.id) else {}))
        return f"you pick up {i}; it holds {holds_words(pot)}"
    kind = _kind(words, pot["holds"])
    if kind is None:
        return f"take {i}: there is no {kind_named(words) or 'food'} in it" + (f"; it holds {holds_words(pot)}" if pot["holds"] else "")
    free = food_room(world, agent)
    if free < CRUMB:
        return f"take {i}: your hands are full"
    got = _draw(pot["holds"], kind, free)
    _add(agent.carrying, kind, got)
    if not carried:
        _helps_itself(world, agent, pot)
    engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what=kind, amount=round(got, 2), out_of="pot")
    return f"you take {got:.2f} {kind} out of {i}; it holds {holds_words(pot)} now"


def bite(world, agent, pot: dict, kind: str, most: float) -> float:
    """Eats straight out of it."""
    if pot not in agent.pots:
        _helps_itself(world, agent, pot)
    return _draw(pot["holds"], kind, most)


# ---------- putting down ----------

def put(world, engine, agent, target: str, words: str) -> str | tuple:
    """Food into a pot, or anything it carries onto the ground. Returns the outcome; or the pot it has to walk to first."""
    from .goods import kind_named

    pot = meant(world, agent, target)
    if pot is None and target.strip() and kind_named(target) in FOODS and NAMED.search(re.sub(r"\d+", "", words)):
        target, words = words, target  # what and where to, the wrong way round
        pot = meant(world, agent, target)
    if pot is None and re.fullmatch(r"\s*pots? ?\d+\s*", target, re.IGNORECASE):
        return f"put: you see no {target.strip()}"
    if pot is None and not words.strip():
        words = target
    pot_itself = pot is not None and pot in agent.pots and (bool(NAMED.search(words)) or not words.strip() and not agent.carrying)
    if pot is None and NAMED.search(words) and agent.pots:
        pot, pot_itself = next((p for p in agent.pots if p["id"] in words.lower().replace(" ", "")), agent.pots[0]), True
    if pot_itself:
        return _stand(world, engine, agent, pot)
    if pot is not None:
        if pot not in agent.pots and steps(*wrap_delta(world, agent.x, agent.y, pot["x"], pot["y"])) > 1:
            return ("walk", pot)
        return _fill(world, engine, agent, pot, words)
    kind = kind_named(words)
    if kind is None and re.search(r"\bfood\b", words, re.IGNORECASE):
        kind = _kind("", agent.carrying)
    if kind is None:
        return "put: name what you put down, as text; to put food into a pot, name the pot as target"
    return _down(world, engine, agent, kind)


def _fill(world, engine, agent, pot: dict, words: str) -> str:
    from .goods import kind_named

    from .goods import FOOD

    i, w = pot["id"], words.lower()
    several = [k for k, stems in FOOD.items() if any(s in w for s in stems) and any(f["kind"] == k for f in agent.carrying)]  # "grain, fish"
    named = several[0] if several else kind_named(words)
    if named is not None and named not in FOODS:
        return f"put: only food goes into a pot, no {named}"
    from ..materials import POISONOUS

    kinds = several or [named] if named else [k for k in dict.fromkeys(f["kind"] for f in agent.carrying) if k != POISONOUS]
    if not any(f["kind"] in kinds for f in agent.carrying):
        return f"put: you have no {named or 'food'} in your hands"
    done = []
    for kind in kinds:
        got = _draw(agent.carrying, kind, room(world, pot))
        if got >= CRUMB:
            _add(pot["holds"], kind, got)
            done.append(f"{got:.2f} {kind}")
    if not done:
        return f"put: {i} is full"
    engine.emit("put", agent=agent.id, x=agent.x, y=agent.y, what=", ".join(done), into=i)
    left = room(world, pot)
    return f"you put {' and '.join(done)} into {i}; it holds {holds_words(pot)}" + (f", with room for {left:.1f} more" if left >= 0.05 else " and is full")


def _place(world, agent) -> tuple[int, int]:
    """A free spot beside it, one with a roof if there is any."""
    from ..systems.shelters import protection
    from .belongings import _spots

    return max(_spots(world, agent.x, agent.y, 6) or [(agent.x, agent.y)], key=lambda s: (steps(*wrap_delta(world, agent.x, agent.y, *s)) <= 1, protection(world, *s)))


def stand(world, pot: dict, x: int, y: int, owner: str | None) -> None:
    world.lying[pot["id"]] = {**pot, "kind": "pot", "amount": 1, "x": int(x % world.w), "y": int(y % world.h), "tick": world.tick, "owner": owner}


def put_at(world, engine, agent, words: str, x: int, y: int) -> str:
    """Anything it carries, onto the very cell a person has pointed at."""
    from .goods import kind_named

    if (kind := kind_named(words)) == "pot" and agent.pots:
        return _stand(world, engine, agent, agent.pots[0], (x, y))
    return _down(world, engine, agent, kind, (x, y)) if kind else "put: name what you put down, as text"


def _stand(world, engine, agent, pot: dict, at: tuple[int, int] | None = None) -> str:
    agent.pots.remove(pot)
    stand(world, pot, *(at or _place(world, agent)), agent.id)
    engine.emit("put", agent=agent.id, x=agent.x, y=agent.y, what="pot", holds=round(inside(pot), 2))
    return f"you put {pot['id']} down {'there' if at else 'beside you'}; it holds {holds_words(pot)}"


def _down(world, engine, agent, kind: str, at: tuple[int, int] | None = None) -> str:
    from .belongings import put as lay, unload
    from .body import WEARS
    from .perception import lot_words

    x, y = at or _place(world, agent)
    n, more = unload(agent, kind)
    if n and kind == "spear":
        world.spears[f"spear{world.next_spear}"] = {"id": f"spear{world.next_spear}", "x": x, "y": y, "by": agent.id, "tick": world.tick, "left": True}
        world.next_spear += 1
    elif n:
        lay(world, kind, n, x, y, of=agent.id, **more)
        n = 1 if kind in WEARS else n
    if not n:
        return f"put: you carry no {kind}"
    engine.emit("put", agent=agent.id, x=agent.x, y=agent.y, what=lot_words(n, kind))
    return f"you put {lot_words(n, kind)} on the ground {'there' if at else 'beside you'}"


# ---------- making one ----------

def fires_near(world, agent) -> list[tuple[int, int]]:
    return [((agent.x + dx) % world.w, (agent.y + dy) % world.h) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if world.campfire[(agent.y + dy) % world.h, (agent.x + dx) % world.w] > 0]


def begin(world, agent) -> str | None:
    """Sits down at the fire with the clay. Returns why not, or None. ("walk", x, y) isn't decided here."""
    from .materials import take_up, within

    pc = world.cfg["pot"]
    if within(world, agent, "clay") < pc["clay"]:
        there = " (k1 is the nearest)" if "k1" in agent.targets else ""
        return f"build pot: you need {pc['clay']} clay, in your hands or within a step, and have {within(world, agent, 'clay')}; dig for it where the ground is clay{there}"
    fires = fires_near(world, agent)
    if not fires:
        return "build pot: it takes a burning campfire beside you; build one with wood first"
    left = float(max(world.campfire[y, x] for x, y in fires))
    if left < pc["ticks"]:
        return f"build pot: the fire beside you burns for only about {int(left)} more ticks, and a pot takes {int(pc['ticks'])}; put more wood on it first (you have {agent.wood})"
    take_up(world, agent, "clay", int(pc["clay"]))
    fires.sort(key=lambda f: -world.campfire[f[1], f[0]])
    agent.plan = {"kind": "pottery", "x": fires[0][0], "y": fires[0][1], "started": world.tick}
    agent.remember(world.tick, f"you shape a pot out of {pc['clay']} clay and put it to the fire; it takes about {int(pc['ticks'])} ticks")
    return None


def chance(world, agent) -> float:
    sc = world.cfg["skills"]
    return min(1.0, sc["pot_chance"] + sc["pot_bonus"] * skill(agent, "pottery"))


def bake(world, engine, agent) -> str | None:
    """A tick at the fire. Returns the outcome once there is one."""
    plan, pc = agent.plan, world.cfg["pot"]
    if world.campfire[plan["y"], plan["x"]] <= 0:
        agent.plan = None
        agent.clay = max(0, agent.clay - int(pc["clay"]))
        return "the fire has gone out too soon: your pot falls apart, and the clay is lost"
    if world.tick - plan["started"] < pc["ticks"]:
        return None
    agent.plan = None
    agent.clay = max(0, agent.clay - int(pc["clay"]))
    worked = bool(world.rng.random() < chance(world, agent))
    level = skill(agent, "pottery")
    practise(world, agent, "pottery")
    if not worked:
        engine.emit("cracked", agent=agent.id, x=agent.x, y=agent.y)
        return f"your pot cracks in the fire, and the clay is lost; about {round(10 * chance(world, agent))} of 10 of your pots hold"
    pot = {"id": f"pot{world.next_lying}", "holds": [], "quality": round(level, 3), "by": agent.id}
    world.next_lying += 1
    engine.emit("made", agent=agent.id, x=agent.x, y=agent.y, what="pot")
    hearts.first(world, agent, "pot", "you have made your first pot")
    text = f"your pot is done: {pot['id']} has room for {pc['room']:.0f} food, which keeps about {keeps(world, pot):.0f} times as long in it. It is still empty: put, with {pot['id']} as target, puts your food into it"
    if len(agent.pots) < int(pc["carry"]):
        agent.pots.append(pot)
        return text + ". You carry it"
    stand(world, pot, *_place(world, agent), agent.id)
    return text + ". It stands beside you, as you carry one already"


def takes_clay(world, agent, n: int, at: tuple[int, int]) -> str:
    """Takes up the clay that was dug out; what is too much stays there. In words, to follow what was dug."""
    from .belongings import put as lay

    if not n:
        return ""
    got = max(0, min(n, int(world.cfg["pot"]["carry_clay"]) - agent.clay))
    agent.clay += got
    if n > got:
        lay(world, "clay", n - got, *at)
    return (f" and get {got} clay; you carry {agent.clay} clay" if got else " and get clay") + ("; you can't carry more, the rest lies there" if n > got else "")


# ---------- facts ----------

def facts(world, agent, seen: list[dict], young: set) -> list[str]:
    """What is at hand for making or filling a pot, for those who know what one is good for."""
    from .materials import within

    from .knowledge import known

    if "pottery" not in known(world.cfg, agent):
        return []
    pc, out = world.cfg["pot"], []
    if within(world, agent, "clay") >= pc["clay"] and "build" not in young and not agent.plan:
        fire = next((s for s in seen if s["id"] == "c1" and s["kind"] == "campfire"), None)
        near = "one burns beside you" if fires_near(world, agent) else f"the nearest is {fire['dist']} steps away (c1)" if fire else f"you see none (you have {agent.wood} wood)"
        out.append(f"you have clay enough for a pot; it takes a burning campfire beside you: {near}")
    food = sum(i["food"] for i in agent.carrying)
    if food >= 0.3 and (pot := next((p for p in within_reach(world, agent) if room(world, p) >= 0.3 and p.get("owner", agent.id) == agent.id), None)):
        out.append(f"{pot['id']} within your reach is {'empty' if not pot['holds'] else 'not full'}: put, with {pot['id']} as target, puts the food in your hands into it, where it keeps")
    return out

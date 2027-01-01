"""What is kept in a shelter: food, wood, seeds and tools.

Anybody within a step of a shelter or a house can put things into it and take things out of it. It is dry in there, so food keeps longer than
in the hands, though not as long as in a pot, and nothing rots away as it would on the ground. Whoever built the shelter, or put
some of it there, gets angry if they see somebody else help themselves. When the shelter falls apart, everything lies on the ground.

world.stores: (x, y) of the shelter -> a list of {"kind", "amount", "by": who put some of it there}, seeds with "species" and "genome",
an axe or a pickaxe with how long it still lasts as its amount.
"""

import re

from ..systems.houses import FINISHED, called, dry
from . import belongings, pots
from .body import WEARS, appetite, steps, wrap_delta
from .goods import FOOD, kind_named
from .perception import kinds_carried, lot_words
from .places import _plain

HERE = r"(?:shelter|hut|house|store|storage|s ?\d+)"
IS_ONE = re.compile(rf"\s*(?:(?:in|into|inside|from|out of|at)\s+)?(?:(?:the|my|our|a|this)\s+)?{HERE}\s*", re.IGNORECASE)
IN_ONE = re.compile(rf"\b(?:in|into|inside|from|out of)\s+((?:(?:the|my|our|a|this)\s+)?{HERE})\b", re.IGNORECASE)
ID = re.compile(r"s ?\d+", re.IGNORECASE)


# ---------- which one ----------

def _around(world, x: int, y: int) -> list[tuple[int, int]]:
    """The shelters within a step, the best first."""
    cells = [((x + dx) % world.w, (y + dy) % world.h) for dx in (0, -1, 1) for dy in (0, -1, 1)]
    return sorted((c for c in dict.fromkeys(cells) if world.shelter[c[1], c[0]] > 0), key=lambda c: -world.shelter[c[1], c[0]])


def _meant(world, agent, words: str) -> tuple[int, int] | None:
    """The shelter somebody means by "s1", "my shelter" or "the shelter": that one, or one within a step, or the nearest it sees."""
    w = words.strip()
    if where := agent.targets.get(w) or agent.targets.get(w.lower().replace(" ", "")):
        return (int(where[1]), int(where[2])) if where[0] == "cell" and world.shelter[where[2], where[1]] > 0 else None
    if ID.fullmatch(w):
        return None
    place = next((p for p in agent.places if p["kind"] == "shelter" and _plain(p["name"]) == _plain(w)), None)
    there = _around(world, place["x"], place["y"]) if place else []
    near = _around(world, agent.x, agent.y) if IS_ONE.fullmatch(w) else []
    for sites in (there, near) if re.match(r"(?:my|our)\b", w, re.IGNORECASE) else (near, there):
        if sites:
            return sites[0]
    if not IS_ONE.fullmatch(w):
        return None
    seen = [(int(t[1]), int(t[2])) for i, t in agent.targets.items() if ID.fullmatch(i) and t[0] == "cell" and world.shelter[t[2], t[1]] > 0]
    return min(seen, key=lambda c: steps(*wrap_delta(world, agent.x, agent.y, *c)), default=None)


def asked(world, agent, target: str, words: str) -> tuple[tuple[int, int], str] | None:
    """The shelter meant, and what one wants to put there or take from it. Also if both stand in one, or the wrong way round."""
    if target.strip() and (site := _meant(world, agent, target)):
        return site, words
    if target.strip() in agent.targets or ID.fullmatch(target.strip()):
        return None
    if words.strip() and target.strip() and kind_named(target) and (site := _meant(world, agent, words)):
        return site, target
    for one, other in ((target, words), (words, target)):
        if (m := IN_ONE.search(one)) and (site := _meant(world, agent, m[1])):
            return site, one[: m.start()].strip() or other
    return None


# ---------- what is in it ----------

def _pieces(item: dict) -> float:
    return 1 if item["kind"] in WEARS else item["amount"]


def _part(kind: str) -> str:
    return "food" if kind in FOOD else "wood" if kind == "wood" else "seeds" if kind.endswith("seeds") else "other"


def _setting(world, site: tuple[int, int], key: str) -> float:
    """That of a house for a finished one, if it has one of its own, otherwise that of a shelter."""
    house = world.cfg["house"] if world.house[site[1], site[0]] == FINISHED else {}
    return house.get(key, world.cfg["shelter"][key])


def fills(world, site: tuple[int, int]) -> float:
    """How full of food it is, 0 to 1."""
    return min(1.0, food_in(world, site) / max(1e-6, _setting(world, site, "store_food")))


def room(world, site: tuple[int, int], part: str) -> float:
    """How much more goes in of food, wood, or "other": tools, metal, clay and stone. Seeds are small."""
    if part == "seeds":
        return float("inf")
    return max(0.0, _setting(world, site, f"store_{part}") - sum(_pieces(i) for i in world.stores.get(site, []) if _part(i["kind"]) == part))


def food_in(world, site: tuple[int, int]) -> float:
    return sum(i["amount"] for i in world.stores.get(site, []) if i["kind"] in FOOD)


def holds_words(world, site: tuple[int, int]) -> str:
    items = world.stores.get(site, [])
    return ", ".join(f"{i['amount']:.1f} {i['kind']}" if i["kind"] in FOOD else lot_words(_pieces(i), i["kind"]) for i in items) or "nothing"


def state_words(world, site: tuple[int, int]) -> str:
    """With how much more goes in."""
    left = f"room for {room(world, site, 'food'):.1f} food and {int(room(world, site, 'wood'))} wood"
    return f"{holds_words(world, site)}; {left}" if world.stores.get(site) else f"empty; {left}"


def keeps(world, site: tuple[int, int]) -> float:
    """How many times as long food keeps in it: the better it is closed, and the less water stands in it."""
    return 1.0 + (max(1.0, _setting(world, site, "store_keeps")) - 1.0) * float(world.shelter[site[1], site[0]]) * float(dry(world, (site[1], site[0])))


def spoil(world, every: int) -> None:
    """Every so many ticks, together with all other food (pots.py)."""
    for site, items in list(world.stores.items()):
        t, longer = float(world.temperature[site[1], site[0]]), keeps(world, site)
        for i in items:
            if i["kind"] in FOOD:
                i["amount"] *= 1.0 - pots.lost(world, i["kind"], t, every, longer)
        _tidy(world, site)


def _tidy(world, site: tuple[int, int]) -> None:
    left = [i for i in world.stores.get(site, []) if i["amount"] >= (pots.CRUMB if i["kind"] in FOOD else 0.05)]
    if left:
        world.stores[site] = left
    else:
        world.stores.pop(site, None)


def spill(world, site: tuple[int, int]) -> None:
    """The shelter is gone: all of it lies there for anyone to take."""
    items = world.stores.pop(site, [])
    for item, spot in zip(items, belongings._spots(world, *site, len(items))):
        more = {k: item[k] for k in ("species", "genome") if k in item}
        if item["kind"] == "spear":
            for _ in range(int(item["amount"])):
                world.spears[f"spear{world.next_spear}"] = {"id": f"spear{world.next_spear}", "x": spot[0], "y": spot[1], "by": item["by"][0], "tick": world.tick, "left": True}
                world.next_spear += 1
        else:
            belongings.put(world, item["kind"], item["amount"], *spot, of=item["by"][0], **more)


# ---------- putting in ----------

def put(world, engine, agent, site: tuple[int, int], words: str) -> str:
    from ..materials import POISONOUS

    w = words.lower()
    has = [f["kind"] for f in agent.carrying]
    foods = [k for k in dict.fromkeys(has) if any(s in w for s in FOOD[k])] if "seed" not in w else []
    named = foods or ([kind_named(words)] if kind_named(words) else [])
    if "pot" in named:
        return pots.put(world, engine, agent, "", words)  # it stands there as it is
    if not named and w.strip() and not re.search(r"\bfood\b|\ball\b|everything", w):
        return "put: name what you put into the shelter, as text"
    kinds = named or [k for k in dict.fromkeys(has) if k != POISONOUS]
    done, full, mine = [], False, set(kinds_carried(agent))
    for kind in kinds:
        left = room(world, site, _part(kind))
        n, more = belongings.unload(agent, kind, left)
        if n:
            _add(world, site, kind, n, agent.id, more)
            done.append(lot_words(1 if kind in WEARS else n, kind))
        elif kind in mine:
            full = True
    if not done:
        return f"put: there is no room for more {' and '.join(kinds)} in the {called(world, *site)}" if full else f"put: you carry no {' and no '.join(kinds) or 'food'}"
    what = " and ".join(done)
    engine.emit("put", agent=agent.id, x=agent.x, y=agent.y, what=what, into=called(world, *site))
    for owner in _owners(world, agent, site, []):
        owner.remember(world.tick, f"{agent.id} puts {what} into your {called(world, *site)}")
    return f"you put {what} into the {called(world, *site)}; it holds {state_words(world, site)}"


def _add(world, site: tuple[int, int], kind: str, n: float, who: str, more: dict) -> None:
    items = world.stores.setdefault(site, [])
    item = next((i for i in items if i["kind"] == kind), None) if kind not in WEARS else None  # each is as worn as it is
    if item is None:
        items.append({"kind": kind, "amount": n, "by": [who], **more})
        return
    if "genome" in item:  # they blend by amount, as in a bag
        item["genome"] = {k: (v * item["amount"] + more["genome"][k] * n) / (item["amount"] + n) for k, v in item["genome"].items()}
    item["amount"] += n
    if who not in item["by"]:
        item["by"].append(who)


# ---------- taking out ----------

def _pick(world, agent, site: tuple[int, int], words: str, only_food: bool = False) -> dict | None:
    """The thing meant: the one named, or the food there is most of, or whatever there is."""
    from ..materials import POISONOUS
    from .knowledge import known

    items = [i for i in world.stores.get(site, []) if not only_food or i["kind"] in FOOD]
    if (kind := kind_named(words)) is not None:
        return next((i for i in items if i["kind"] == kind), None)
    safe = "mushrooms" in known(world.cfg, agent)
    food = [i for i in items if i["kind"] in FOOD and not (safe and i["kind"] == POISONOUS)]
    return max(food, key=lambda i: i["amount"], default=None if only_food or re.search(r"\bfood\b", words, re.IGNORECASE) else next(iter(items), None))


def take(world, engine, agent, site: tuple[int, int], words: str) -> str:
    if not world.stores.get(site):
        return "take: there is nothing in the shelter to take"
    item = _pick(world, agent, site, words)
    if item is None:
        return f"take: there is no {kind_named(words) or 'food'} in the {called(world, *site)}; it holds {holds_words(world, site)}"
    got, why = belongings.pocket(world, agent, item)
    if why:
        return f"take: {why}"
    others = _helps_itself(world, agent, site, item)
    _tidy(world, site)
    engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what=item["kind"], amount=round(got, 2), out_of=called(world, *site), **({"of": others} if others else {}))
    return f"you take {lot_words(got, item['kind'])} out of the {called(world, *site)}; it holds {holds_words(world, site)} now"


def to_eat_from(world, agent, target: str) -> tuple[int, int] | str | None:
    """The shelter whose food is meant: one that is named, or one within a step with food of its own in it. A sentence if there is none."""
    if meant := asked(world, agent, target, ""):
        return meant[0] if _pick(world, agent, meant[0], meant[1] or target, only_food=True) else f"eat {target}: there is no such food in the shelter"
    if target.strip() in agent.targets or target.strip() and target.strip().lower() != "food" and kind_named(target) not in FOOD:
        return None
    own = lambda s, i: agent.id in (*i["by"], *world.makers.get(s, []))
    return next((s for s in _around(world, agent.x, agent.y) if (i := _pick(world, agent, s, target, only_food=True)) and own(s, i)), None)


def bite(world, agent, site: tuple[int, int], target: str, most: float) -> tuple[float, str]:
    """Eats straight out of it. How much, and what."""
    item = _pick(world, agent, site, target, only_food=True)
    got = min(item["amount"], most, appetite(world, agent, item["kind"]))
    item["amount"] -= got
    _helps_itself(world, agent, site, item)
    _tidy(world, site)
    return got, item["kind"]


# ---------- whose it is ----------

def _owners(world, doer, site: tuple[int, int], put_there: list[str]) -> list:
    """Those who built the shelter or put this there, and see what the doer does. None if it is partly the doer's own, or their family's."""
    from . import relations

    if doer.id in put_there or doer.id in world.makers.get(site, []):
        return []
    ids = dict.fromkeys([*world.makers.get(site, []), *put_there])
    return [a for i in ids if (a := world.agents.get(i)) and a.id not in doer.parents and a.id not in doer.children and relations.sees(world, a, doer.x, doer.y)]


def _helps_itself(world, agent, site: tuple[int, int], item: dict) -> str | None:
    """They don't like it. Returns whose it was, for whoever watches, seen or not."""
    from . import character, relations

    for owner in _owners(world, agent, site, item["by"]):
        relations.note(owner, agent.id, "took_store")
        character.wronged(world, owner, agent.id, f"{agent.id} took what was in your shelter", 0.45)
        owner.remember(world.tick, f"{agent.id} takes {item['kind']} out of your {called(world, *site)}")
        owner.wake_up("someone takes from your shelter")
    whose = [*item["by"], *world.makers.get(site, [])]
    return None if agent.id in whose else whose[0]

"""What lies on the ground: the belongings of the dead, and metal nobody could carry.

When somebody dies, all it had comes down around it, every kind on its own, for anyone to take. Spears go to
those that were thrown (spears.py). Axes, pickaxes, bows, arrows, spears, metal, clay, stone and pots stay, the rest goes bad after a while.
Pots that somebody has put down stand here as well (pots.py).
world.lying holds everything: {"id", "kind", "x", "y", "tick", "amount"}, seeds with their "genome".
"""

from . import pots
from .body import WEARS, carries_most, food_room, most_wood, walkable
from .perception import SEED_NAMES, lot_words

NAMES = {k: k for k in (*WEARS, "metal", "wood", "clay", "stone", "arrows")}


def put(world, kind: str, amount: float, x: int, y: int, **more) -> dict:
    name = "seeds" if kind.endswith("seeds") else NAMES.get(kind, "food")
    thing = {"id": f"{name}{world.next_lying}", "kind": kind, "x": int(x % world.w), "y": int(y % world.h), "tick": world.tick, "amount": amount, **more}
    world.next_lying += 1
    world.lying[thing["id"]] = thing
    return thing


def _all_of_it(agent) -> tuple[list, list[str]]:
    """Everything it has but spears and pots, as [(kind, amount, more)], and all of it in words."""
    food: dict[str, float] = {}
    for item in agent.carrying:
        food[item["kind"]] = food.get(item["kind"], 0.0) + item["food"]
    things = [(kind, n, {}) for kind in WEARS if (n := getattr(agent, kind))]
    things += [(kind, n, {}) for kind, n in (("metal", agent.metal), ("clay", agent.clay), ("stone", agent.stone), ("arrows", agent.arrows), ("wood", agent.wood)) if n]
    things += [(kind, n, {}) for kind, n in food.items() if n >= 0.05]
    things += [(SEED_NAMES[s], bag["amount"], {"species": s, "genome": bag["genome"]}) for s, bag in agent.seeds.items() if agent.seed_count(s)]
    words = [lot_words(1 if kind in WEARS else amount, kind) for kind, amount, _ in things] + ([lot_words(agent.spears, "spear")] if agent.spears else []) + [f"a pot with {pots.holds_words(p)}" for p in agent.pots]
    return things, words


def in_words(words: list[str]) -> str:
    return " and ".join(filter(None, (", ".join(words[:-1]), words[-1]))) if words else ""


def all_in_words(agent) -> str:
    """Everything it has; empty if that is nothing."""
    return in_words(_all_of_it(agent)[1])


def lose_all(agent) -> str:
    """Everything it has is gone for good. Returns what, in words."""
    words = all_in_words(agent)
    _empty_handed(agent)
    agent.water = 0.0
    return words


def drop_all(world, agent) -> list[str]:
    """Everything it has comes down around it. Returns what, in words."""
    things, words = _all_of_it(agent)
    spots = _spots(world, agent.x, agent.y, len(things) + agent.spears + len(agent.pots))
    for (kind, amount, more), spot in zip(things, spots):
        put(world, kind, amount, *spot, of=agent.id, **more)
    for pot, spot in zip(agent.pots, spots[len(things) + agent.spears:]):
        pots.stand(world, pot, *spot, None)
    for spot in spots[len(things) : len(things) + agent.spears]:
        world.spears[f"spear{world.next_spear}"] = {"id": f"spear{world.next_spear}", "x": spot[0], "y": spot[1], "by": agent.id, "tick": world.tick, "left": True}
        world.next_spear += 1
    _empty_handed(agent)
    return words


def _empty_handed(agent) -> None:
    agent.carrying.clear()
    agent.pots.clear()
    agent.seeds.clear()
    agent.axe = agent.pickaxe = agent.bow = agent.arrows = agent.metal = agent.clay = agent.stone = agent.wood = agent.spears = 0


def _spots(world, x: int, y: int, n: int) -> list[tuple[int, int]]:
    """Free, dry places around it, the nearest first and where it stood only after those next to it."""
    if not n:
        return []
    wet, taken = world.cfg["water"]["wet_depth"], {(t["x"], t["y"]) for t in (*world.lying.values(), *world.spears.values())}
    free, damp = [], []
    for r in (1, 0, 2, 3, 4, 5, 6):
        ring = [((x + sx) % world.w, (y + sy) % world.h) for sx in range(-r, r + 1) for sy in range(-r, r + 1) if max(abs(sx), abs(sy)) == r]
        for i in world.rng.permutation(len(ring)):
            spot = ring[i]
            if walkable(world, *spot) and spot not in taken:
                (free if world.water[spot[1], spot[0]] <= wet else damp).append(spot)
        if len(free) >= n:
            break
    spots = free + damp or [(x % world.w, y % world.h)]
    return [spots[i % len(spots)] for i in range(n)]


def pick_up(world, engine, agent, thing: dict) -> str:
    """Take what lies within reach, as much of it as one can carry. Returns the outcome."""
    kind, i = thing["kind"], thing["id"]
    got, why = pocket(world, agent, thing)
    if why:
        return f"take {i}: {why}"
    if thing["amount"] < 0.05:
        del world.lying[i]
    engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what=kind, amount=round(got, 2), **({"of": thing["of"]} if thing.get("of") else {}))
    good_for = f"; it is good for about {agent.axe} more trees" if kind == "axe" else f"; it is good for breaking stone about {agent.pickaxe} more times" if kind == "pickaxe" else ""
    return f"you pick up {lot_words(got, kind)}{good_for}" + ("; more of it lies there" if i in world.lying else "")


def pocket(world, agent, thing: dict) -> tuple[float, str]:
    """As much of a thing as one can carry, which it then has less of. How much, or why not."""
    kind, amount = thing["kind"], thing["amount"]
    if kind in WEARS:
        if getattr(agent, kind):
            return 0, f"you have {'an' if kind == 'axe' else 'a'} {kind}, and can't carry another"
        setattr(agent, kind, int(amount))
        got, amount = 1, 0
    elif kind in ("metal", "clay", "stone", "arrows", "wood"):
        room = (most_wood(world, agent) if kind == "wood" else carries_most(world, kind)) - getattr(agent, kind)
        got = int(min(room, amount))
        if got <= 0:
            return 0, f"you can't carry more {kind}"
        setattr(agent, kind, getattr(agent, kind) + got)
        amount -= got
    elif kind == "spear":
        got = int(min(world.cfg["spear"]["max"] - agent.spears, amount))
        if got <= 0:
            return 0, "you can't carry more spears"
        agent.spears += got
        amount -= got
    elif kind.endswith("seeds"):
        agent.add_seeds(thing["species"], amount, thing["genome"])
        got, amount = amount, 0
    else:
        got = min(food_room(world, agent), amount)
        if got < 0.05:
            return 0, "your hands are full"
        agent.carrying.append({"kind": kind, "food": got})
        amount -= got
    thing["amount"] = amount
    return got, ""


def unload(agent, kind: str, most: float = float("inf")) -> tuple[float, dict]:
    """Out of its hands, up to so much of a kind. How much, of a tool how long it still lasts, and what else belongs to it."""
    if kind in ("wood", "metal", "clay", "stone", "arrows"):
        n = int(min(getattr(agent, kind), most))
        setattr(agent, kind, getattr(agent, kind) - n)
        return n, {}
    if kind in WEARS:
        n = getattr(agent, kind) if most >= 1 else 0
        setattr(agent, kind, getattr(agent, kind) - n)
        return n, {}
    if kind == "spear":
        n = int(min(1, agent.spears, most))
        agent.spears -= n
        return n, {}
    if kind.endswith("seeds"):
        species = next(s for s, name in SEED_NAMES.items() if name == kind)
        if not agent.seed_count(species):
            return 0, {}
        bag = agent.seeds.pop(species)
        return bag["amount"], {"species": species, "genome": bag["genome"]}
    return pots._draw(agent.carrying, kind, most), {}


def lasts(world, kind: str) -> int:
    """Ticks until it is gone if nobody takes it; 0: it stays."""
    bc = world.cfg["belongings"]
    return 0 if kind in (*WEARS, "metal", "clay", "stone", "arrows", "pot") else int(bc["wood_lasts"] if kind == "wood" else bc["seeds_last"] if kind.endswith("seeds") else bc["food_lasts"])


def rot(world) -> None:
    for t in [t for t in world.lying.values() if (n := lasts(world, t["kind"])) and world.tick - t["tick"] > n]:
        del world.lying[t["id"]]

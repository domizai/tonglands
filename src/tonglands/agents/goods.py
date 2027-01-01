"""Goods changing hands: trades both sides agree to, and thefts only one side wants.

Goods move in lots: one portion of food, up to two pieces of wood, metal, clay or stone, up to three seeds or arrows, one spear, an axe, a pickaxe, a bow, or
a pot with all that is in it.

A trade works like having a child: one offers, the other agrees by offering the matching trade
back, or makes a counter-offer. A theft can fail. Then the victim and everyone who sees it know
who tried; if it works, the victim only finds its things gone. Practice helps, and so does a
sleeping victim.
"""

import re

from .body import WEARS, carries_most, food_room, most_wood
from . import hearts, relations
from .character import wronged
from .perception import SEED_NAMES, kinds_carried, lot_words
from .sight import sees
from .skills import practise, steal_chance, stealth

FOOD = {"berries": ("berr",), "fruit": ("fruit", "apple"), "grain": ("grain", "wheat"), "roots": ("root",), "fish": ("fish",), "meat": ("meat", "mellow", "deer", "venison"), "white mushrooms": ("white", "dotted", "toadstool"), "pink mushrooms": ("mushroom",)}
SEED_LOT, WOOD_LOT = 3, 2
PIECES = ("metal", "clay", "stone", "arrows")
PIECES_LOT, ARROW_LOT = 2, 3
TOGETHER = re.compile(r"\b(help|hunt\w*|together|effort|company|cooperation|assistance|protection|join\w*)\b", re.IGNORECASE)


def kind_named(words: str) -> str | None:
    """The good that words like "some berries" or "grain seeds" mean."""
    w = words.lower()
    if "spear" in w:
        return "spear"
    if re.search(r"\bbows?\b", w):  # also "a bow and arrows"
        return "bow"
    if re.search(r"\barrows?\b|\bquiver", w):
        return "arrows"
    if re.search(r"\bpick[- ]?axes?\b", w):  # before the axe: some write it in two words
        return "pickaxe"
    if re.search(r"\baxes?\b|\bhatchet", w):
        return "axe"
    if re.search(r"\bmetal|\bore\b", w):
        return "metal"
    if "wood" in w:
        return "wood"
    if re.search(r"\bpots?\b|\bjars?\b|\bpottery", w):
        return "pot"
    if re.search(r"\bclay", w):
        return "clay"
    if re.search(r"\bstones?\b", w):
        return "stone"
    food = next((k for k, stems in FOOD.items() if any(s in w for s in stems)), None)
    if "seed" in w:
        return {"berries": "berry seeds", "fruit": "fruit seeds", "roots": "root seeds"}.get(food, "grain seeds")
    return food


def _species(kind: str) -> str:
    return next(s for s, name in SEED_NAMES.items() if name == kind)


def lot(being, kind: str) -> float:
    """How much of a good one lot is, out of what a being carries; 0 if it has none."""
    if kind == "wood":
        return min(WOOD_LOT, being.wood)
    if kind == "spear":
        return min(1, being.spears)
    if kind in WEARS:
        return min(1, getattr(being, kind))
    if kind in PIECES:
        return min(ARROW_LOT if kind == "arrows" else PIECES_LOT, getattr(being, kind))
    if kind == "pot":
        return min(1, len(being.pots))
    if kind.endswith("seeds"):
        return min(SEED_LOT, being.seed_count(_species(kind)))
    item = next((i for i in being.carrying if i["kind"] == kind), None)
    return item["food"] if item else 0


def _has_room(world, being, gets: str, amount: float, loses: str | None = None, lost: float = 0) -> bool:
    def share(kind, unit):
        return kind is not None and ((kind == "wood") if unit == "wood" else (kind in FOOD))

    if gets == "spear":
        return being.spears < world.cfg["spear"]["max"]
    if gets in WEARS:
        return not getattr(being, gets)
    if gets in PIECES:
        return getattr(being, gets) + amount <= carries_most(world, gets)
    if gets == "pot":
        return len(being.pots) < world.cfg["pot"]["carry"]
    if share(gets, "wood"):
        return being.wood + amount - (lost if share(loses, "wood") else 0) <= most_wood(world, being)
    if share(gets, "food"):
        return amount - (lost if share(loses, "food") else 0) <= food_room(world, being) + 1e-6
    return True


def _move(giver, taker, kind: str, amount: float) -> None:
    if kind == "wood":
        giver.wood -= int(amount)
        taker.wood += int(amount)
    elif kind == "spear":
        giver.spears -= 1
        taker.spears += 1
    elif kind in WEARS:  # as worn as it is
        setattr(taker, kind, getattr(giver, kind))
        setattr(giver, kind, 0)
    elif kind in PIECES:
        setattr(giver, kind, getattr(giver, kind) - int(amount))
        setattr(taker, kind, getattr(taker, kind) + int(amount))
    elif kind == "pot":  # with all that is in it
        taker.pots.append(giver.pots.pop(0))
    elif kind.endswith("seeds"):
        bag = giver.seeds[_species(kind)]
        taker.add_seeds(_species(kind), amount, bag["genome"])
        bag["amount"] -= amount
        if bag["amount"] < 1e-6:
            del giver.seeds[_species(kind)]
    else:
        item = next(i for i in giver.carrying if i["kind"] == kind)
        giver.carrying.remove(item)
        taker.carrying.append(item)


# ---------- trade ----------

def no_goods(other, give: str, want: str) -> str | None:
    """Small models take "let's hunt together" for an offer and want to trade their help."""
    if not TOGETHER.search(f"{give} {want}"):
        return None
    return f"trade {other.id}: only goods can be traded, and {other.id} hears nothing of this; to do something together, do it, or say so to {other.id}"


def trade(world, engine, agent, other, give: str, want: str) -> str:
    """Offer a trade to a being within reach, or agree to its offer. Returns the outcome."""
    who = f"trade {other.id}"
    if not other.alive:
        return f"{who}: {other.id} is dead"
    gives, wants = kind_named(give), kind_named(want)
    offer = open_offer(world, other, agent)
    if offer and agent_means_yes(agent, offer, gives, wants):
        return _deal(world, engine, agent, other, offer)
    if gives is None or wants is None:
        return f"{who}: name what you give and what you want: berries, fruit, grain, roots, mushrooms, fish, meat, wood, metal, clay, stone, a pot, seeds, a spear, a bow, arrows, an axe or a pickaxe"
    if gives == wants:
        return f"{who}: that would change nothing"
    if not lot(agent, gives):
        return f"{who}: you carry no {gives}"
    if not lot(other, wants):
        return f"{who}: {other.id} carries no {wants}"
    # Offers that can't be carried out would only be repeated for ever.
    pay, get = lot(agent, gives), lot(other, wants)
    if not _has_room(world, other, gives, pay, wants, get):
        return f"{who}: {other.id} can't carry more {gives}, so {other.id} can't accept"
    if not _has_room(world, agent, wants, get, gives, pay):
        return f"{who}: you can't carry more {wants}"
    agent.trades[other.id] = {"give": gives, "want": wants, "tick": world.tick}
    mine, theirs = lot_words(lot(agent, gives), gives), lot_words(lot(other, wants), wants)
    other.remember(world.tick, f"{agent.id} offers you {mine} for {theirs}")
    other.wake_up("someone offers you a trade")
    engine.emit("offer", agent=agent.id, to=other.id, x=agent.x, y=agent.y, give=mine, want=theirs)
    return f"you offer {other.id} {mine} for {theirs}; {other.id} has not agreed (yet)"


def open_offer(world, who, to) -> dict | None:
    offer = who.trades.get(to.id)
    return offer if offer and world.tick - offer["tick"] <= world.cfg["life"]["offer_ticks"] else None


def agent_means_yes(agent, offer: dict, gives: str | None, wants: str | None) -> bool:
    """The matching trade back, or the offer simply repeated by one who can only be agreeing."""
    if gives in (offer["want"], None) and wants in (offer["give"], None):
        return True
    return (gives, wants) == (offer["give"], offer["want"]) and not lot(agent, gives)


def _deal(world, engine, agent, other, offer: dict) -> str:
    get, pay = offer["give"], offer["want"]
    got, paid = lot(other, get), lot(agent, pay)
    del other.trades[agent.id]
    agent.trades.pop(other.id, None)
    if not got:
        return f"trade {other.id}: {other.id} no longer carries {get}"
    if not paid:
        return f"trade {other.id}: you carry no {pay}"
    if not _has_room(world, agent, get, got, pay, paid):
        return f"trade {other.id}: you can't carry that much"
    if not _has_room(world, other, pay, paid, get, got):
        return f"trade {other.id}: {other.id} can't carry that much"
    _move(other, agent, get, got)
    _move(agent, other, pay, paid)
    mine, theirs = lot_words(paid, pay), lot_words(got, get)
    engine.emit("traded", agent=agent.id, to=other.id, x=agent.x, y=agent.y, give=mine, get=theirs)
    other.remember(world.tick, f"{agent.id} agrees: you get {mine} for {theirs}")
    relations.note(other, agent.id, "traded")
    relations.note(agent, other.id, "traded")
    hearts.good(world, other, agent.id, "traded")
    hearts.good(world, agent, other.id, "traded")
    other.wake_up("your trade is agreed")
    return f"you and {other.id} trade: you get {theirs} for {mine}"


# ---------- theft ----------

def steal(world, engine, agent, other, words: str) -> str:
    """Try to take something from a living being without its consent. Returns the outcome."""
    if not other.alive:
        return f"steal from {other.id}: {other.id} is dead; you can simply take what is left"
    has = kinds_carried(other)
    kind = kind_named(words)
    if kind not in has:
        kind = has[0] if has and kind is None else None
    if kind is None:
        return f"steal from {other.id}: {other.id} carries no{'thing' if not has else ' ' + (kind_named(words) or 'such thing')}"
    amount = lot(other, kind)
    if not _has_room(world, agent, kind, amount):
        return f"steal from {other.id}: you can't carry more"
    worked = bool(world.rng.random() < steal_chance(world, agent, other))
    seen_by = [
        w for w in world.agents.values()
        if w.id not in (agent.id, other.id) and w.alive and not w.is_sleeping(world.tick)
        and sees(world, w, other.x, other.y)
        and (not worked or world.rng.random() > stealth(world, agent))
    ]
    practise(world, agent, "steal", watched=not worked)
    what = lot_words(amount, kind)
    engine.emit("stole", agent=agent.id, of=other.id, x=other.x, y=other.y, what=what, landed=worked)
    if worked:
        relations.note(agent, other.id, "i_stole")
    for w in seen_by:
        relations.note(w, agent.id, "saw_steal")
        w.remember(world.tick, f"you see {agent.id} {'steal ' + what + ' from' if worked else 'try to steal from'} {other.id}")
        w.wake_up("someone steals near you")
    if worked:
        _move(other, agent, kind, amount)
        other.remember(world.tick, f"{what} you carried {'is' if kind in FOOD or amount == 1 else 'are'} gone")
        return f"you steal {what} from {other.id}, who did not notice that it was you"
    if other.is_sleeping(world.tick):
        other.sleeping_until = world.tick
    other.remember(world.tick, f"{agent.id} tries to steal {kind} from you")
    relations.note(other, agent.id, "stole")
    wronged(world, other, agent.id, f"{agent.id} tried to steal {kind} from you", 0.65)
    other.wake_up("someone tries to steal from you")
    return f"you try to steal {kind} from {other.id}, who notices"

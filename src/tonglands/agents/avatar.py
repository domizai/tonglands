"""The avatar: a Tongling that a person steers instead of a mind.

That is the only difference. It has a founder's body and knows a founder's share of the manual, gets hungry and old,
can be attacked, struck or eaten, has children with whoever agrees, and dies for good. What a mind pays for its thoughts,
the person pays for what they decide: each deed and each setting out costs `agents.deed_cost`. They have one deed a tick, as the others have one
thought; what they choose meanwhile is done in the next. Nobody tells the others who it is.

Four things follow from there being a person: the world runs no faster than one can follow (`agents.person_pace`), it does
nothing while the world is paused, as nobody does (host.py), and it leaves when nobody watches any more. Whoever leaves
can come back as the same one, but gets older meanwhile. And its own sight limits nothing it does, as the person sees the whole
world. It walks as fast as the others: with the ticks.

It changes the experiment, so its visits are marked: events it causes carry `visitor`, calls made while it is there name
it, its children are born with `of_visitor`, and the chronicle reports it.
"""

import re
from collections import deque

import numpy as np

from . import boats, bows, choices, swimming
from .actions import apply_decision, deed_price, person_does, person_pays, step_plan
from .body import WEARS, Agent, in_days, looks, occupied_cells, steps, walkable, wrap_delta
from .genome import INTEGER_GENES, founder
from .goods import open_offer
from .knowledge import BOWS, all_of, deal_one
from .names import RESERVED, everybody
from .perception import kinds_carried, perceive
from .tiredness import word
from ..systems.seasons import ICE_CARRIES

OF_A_MIND = {"temperature", "memory", "patience"}  # genes that do nothing for a being with a person instead of a mind
IMMORTAL = 10**9  # the lifespan of avatars in saves from when they had no body to care for


def avatar_of(world) -> Agent | None:
    return next((a for a in world.agents.values() if a.human and a.alive), None)


# ---------- coming and going ----------

def enter(world, engine, name: str, x: int, y: int) -> str | None:
    """Step into the world near a cell, or come back to where one left. Returns what went wrong, or None."""
    if avatar_of(world) is not None:
        return "you are already in the world"
    name = name.strip()
    me = next((a for a in world.away.values() if a.id.lower() == name.lower() and not _outlived(world, a)), None)
    if me is None and (not re.fullmatch(r"[A-Za-zÀ-ÿ]{2,12}", name) or name.lower() in RESERVED or name.lower() in {n.lower() for n in everybody(world)}):
        return "choose a name of 2 to 12 letters that nobody has or had"
    if me is not None:
        x, y = me.x, me.y
    spot = _free_spot(world, x, y)
    if spot is None:
        return "there is no dry land to stand on"
    if me is None:
        if wrong := wrong_with(world.cfg):
            return wrong
        me = Agent(id=name, x=0, y=0, energy=0.0, human=True, wake=False, wake_reasons=[], lineage=name)
        give_body(world, me)
        world.names.append(name)
    else:
        del world.away[me.id]
    me.x, me.y = spot
    me.idle_since = world.tick
    world.agents[me.id] = me
    engine.emit("entered", agent=me.id, x=me.x, y=me.y)
    return None


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def wrong_with(cfg: dict) -> str | None:
    """What can't be meant in the section [avatar] of the config, in words; None if all is well."""
    genes = {k: g for k, g in cfg["genes"].items() if k not in OF_A_MIND}
    for key, value in cfg.get("avatar", {}).items():
        here = f"in the config, under [avatar], {key}"
        if key in genes and genes[key].get("look"):
            low, high = genes[key]["min"], genes[key]["max"]
            if not _is_number(value) or not low <= value <= high:
                return f"{here} has to be a number from {low:g} to {high:g}"
        elif key in genes or key == "start_energy":
            if not _is_number(value) or not 0 < value < float("inf") or key in INTEGER_GENES and value < 1:
                return f"{here} has to be a number above 0"
        elif key == "max_energy":
            if not _is_number(value) or not 0 <= value < float("inf"):
                return f"{here} has to be a number, or 0 for no limit"
        elif key in WEARS:
            if not isinstance(value, bool):
                return f"{here} has to be true or false"
        elif key == "knows":
            there = all_of(cfg)
            if not isinstance(value, list) or any(c not in there for c in value):
                return f"{here} has to be a list of some of these: {', '.join(there)}"
        else:
            return f"{here} means nothing. There are: {', '.join([*genes, 'start_energy', 'max_energy', *WEARS, 'knows'])}"
    return None


def give_body(world, me) -> None:
    """The body of a founder who has just grown up: what it is good at is a matter of luck, except for what the person has
    set for it ([avatar] in the config)."""

    dice = np.random.default_rng([int(world.cfg["world"]["seed"]), 6151, world.tick, *me.id.encode()])  # its own: the world's fall as they would have
    own = world.cfg.get("avatar", {})
    me.genome = founder(world.cfg, dice)
    me.genome.update({k: round(v) if k in INTEGER_GENES else round(float(v), 4) for k, v in own.items() if k in me.genome})
    me.energy = float(own.get("start_energy", world.cfg["agents"]["start_energy"]))
    me.born = world.tick - int(world.cfg["life"]["adult_share"] * me.genome["lifespan"]) - 1
    me.results = deque(me.results, maxlen=int(me.genome["memory"]))
    if dice.random() < world.cfg["axe"]["founders"]:
        me.axe = int(world.cfg["axe"]["lasts"])
    if np.random.default_rng([int(world.cfg["world"]["seed"]), 6163, world.tick, *me.id.encode()]).random() < world.cfg["pickaxe"]["founders"]:
        me.pickaxe = int(world.cfg["pickaxe"]["lasts"])
    for tool in WEARS:
        if tool in own and tool != "bow":
            setattr(me, tool, int(world.cfg[tool]["lasts"]) if own[tool] else 0)
    deal_one(world, me, dice)
    if "knows" in own:
        me.knows = list(own["knows"])
    if own.get("bow", BOWS in me.knows):
        bows.equip(world, me)
    deed_price(world, me)


def make_mortal(world) -> None:
    """Avatars in saves from before they had a body."""
    for a in world.agents.values():
        if a.human and a.genome.get("lifespan", 0) >= IMMORTAL:
            give_body(world, a)


def _free_spot(world, x: int, y: int) -> tuple[int, int] | None:
    taken = occupied_cells(world)
    return next(
        (((x + sx) % world.w, (y + sy) % world.h)
        for r in range(max(world.w, world.h)) for sx in range(-r, r + 1) for sy in range(-r, r + 1)
        if max(abs(sx), abs(sy)) == r and walkable(world, x + sx, y + sy) and not world.burning[(y + sy) % world.h, (x + sx) % world.w]
        and ((x + sx) % world.w, (y + sy) % world.h) not in taken),
        None,
    )


def _outlived(world, me) -> bool:
    """Whether its life has come to an end while it was out of the world."""
    return me.age(world) >= me.gene(world, "lifespan")


def leave(world, engine) -> None:
    """Out of the world, with all it carries, until it comes back. It gets older there too, and whoever left asleep comes back
    asleep, unless the night is over."""
    me = avatar_of(world)
    if me is None:
        return
    asleep = (me.plan, me.sleeping_until) if me.is_sleeping(world.tick) else (None, -1)
    apply_decision(world, engine, me, {"thought": "", "action": "wait"})  # ends what it is doing, a lesson for example
    me.swims = me.treads = False
    boats.get_out(world, me)
    me.next_deed = me.next_words = None
    me.call, me.ablaze, me.idle_since = None, None, world.tick
    me.plan, me.sleeping_until = asleep
    me.offers.clear()
    me.trades.clear()
    engine.emit("left", agent=me.id, x=me.x, y=me.y)
    del world.agents[me.id]
    world.away[me.id] = me


# ---------- what it does ----------

def advance(world, engine) -> bool:
    """Between two ticks it does what it has walked up to, a moment after it has arrived. It gets no further: it walks with
    the ticks, as everybody does. Returns whether anything changed."""
    me = avatar_of(world)
    if me is None or not walks(me) or not me.plan.get("then"):
        return False
    spot = me.plan if "x" in me.plan else world.agents.get(me.plan["agent"]) if "agent" in me.plan else world.animal(me.plan["animal"])
    if spot is None:
        return False
    x, y = (spot["x"], spot["y"]) if isinstance(spot, dict) else (spot.x, spot.y)
    if steps(*wrap_delta(world, me.x, me.y, x, y)) > me.plan["near"]:
        return False
    before = (me.x, me.y, me.acted, id(me.plan))
    step_plan(world, engine, me)
    return before != (me.x, me.y, me.acted, id(me.plan))


def _pointed(world, me) -> dict:
    """What the ids stand for. Its own sight doesn't limit it, as the person sees the whole world: to fetch water it goes to the nearest there is."""
    _, targets = perceive(world, me)
    if "w1" not in targets:
        ys, xs = np.nonzero((world.water > world.cfg["water"]["wet_depth"]) & (world.ice < ICE_CARRIES))
        if len(xs):
            dx, dy = (np.abs((to - at + size // 2) % size - size // 2) for to, at, size in ((xs, me.x, world.w), (ys, me.y, world.h)))
            i = int(np.argmin(np.maximum(dx, dy)))
            targets["w1"] = ("cell", int(xs[i]), int(ys[i]))
    return targets


DEEDS = {"act", "say", "take", "give", "pour", "accept"}
WALKS = {"take", "eat", "put", "build", "dig", "pour", "fish", "plant", "sleep"}  # to these one walks first, if it is further than a step


def waits(world, me) -> bool:
    """Whether it has had its deed for this tick. It can still set out for somewhere."""
    return me.acted == world.tick


def walks(me) -> bool:
    return me.plan is not None and me.plan["kind"] == "move"


def _has_to_walk(world, me, data: dict) -> bool:
    """Whether what was chosen begins with a walk: it can set out for that at once."""
    if data.get("do") != "act" or data.get("action") not in WALKS:
        return False
    who = str(data.get("id") or "")
    if who:
        thing = world.spears.get(who) or world.lying.get(who)
        body = world.agents.get(who) or world.animal(who)
        spot = (thing["x"], thing["y"]) if thing else (body.x, body.y) if body else None
    else:
        spot = (int(data["x"]), int(data["y"])) if "x" in data else None
    return spot is not None and steps(*wrap_delta(world, me.x, me.y, *spot)) > (0 if data.get("go") else 1)


def _label(data: dict | None) -> str:
    return " ".join(str((data or {}).get("label") or "").split())[:80]


def comes_next(me) -> str:
    """What it is about to do, in the words of the menu."""
    return ", then ".join(filter(None, (_label(me.next_words), _label(me.next_deed) or (me.plan or {}).get("wish", ""))))


def take_turn(world, engine) -> tuple[bool, str | None]:
    """What was chosen while it had to wait or the world was paused, one thing a tick and the words first. Whether there was
    something, and what went wrong."""
    me = avatar_of(world)
    if me is None or not (me.next_words or me.next_deed) or waits(world, me):
        return False, None
    if me.next_words:
        data, me.next_words = me.next_words, None
        return True, command(world, engine, data)
    data, me.next_deed = me.next_deed, None
    if data["do"] == "act" and not choices.offered(world, me, data):
        return True, f"{_label(data) or 'what you chose'}: that can't be done any more"
    return True, command(world, engine, data)


def decline(world, engine, me, who: str, what: str, quiet: bool) -> None:
    """Say no to a wish for a child or to a trade: that is no deed and needs no turn. The other learns it if it is close enough to hear it.
    `quiet`: leave it unanswered; then it learns nothing, as if the time for an answer had passed."""
    other = world.agents.get(who)
    if other is None:
        return
    asked = choices.wishes(world, other, me) if what == "child" else open_offer(world, other, me) is not None
    (other.offers if what == "child" else other.trades).pop(me.id, None)
    said_yes = {"reproduce"} if what == "child" else {"trade"}
    if (d := me.next_deed) and (d.get("action") in said_yes and d.get("id") == who or what != "child" and d.get("do") == "accept" and d.get("from") == who):
        me.next_deed = None  # one has thought better of it
    if quiet or not asked or not other.alive or steps(*wrap_delta(world, me.x, me.y, other.x, other.y)) > int(world.cfg["agents"]["hearing"]):
        return
    other.remember(world.tick, f"{me.id} says no: {me.id} doesn't want {'a child with you' if what == 'child' else 'to trade that with you'}")
    other.wake_up("someone says no to you")
    engine.emit("declined", agent=me.id, partner=other.id, what=what, x=me.x, y=me.y)


def command(world, engine, data: dict, paused: bool = False) -> str | None:
    """Carry out what the person asks for, or keep it for later: until the next tick, or until the world goes on if it is
    `paused`. Returns what went wrong, or None."""
    me, do = avatar_of(world), data.get("do")
    if do == "enter":
        return enter(world, engine, str(data.get("name") or ""), int(data.get("x", 0)), int(data.get("y", 0)))
    if me is None:
        return "you are not in the world"
    if do == "leave":
        leave(world, engine)
        return None
    if do == "forget":  # what it was about to do, or else where it was going
        if me.next_deed or me.next_words:
            me.next_deed = me.next_words = None
        elif walks(me):
            me.plan = None
        return None
    if me.is_sleeping(world.tick):  # like everybody, until it is rested or something wakes it
        return "you are asleep"
    if do == "decline":
        decline(world, engine, me, str(data.get("from") or ""), str(data.get("what") or ""), bool(data.get("quiet")))
        return None
    if do == "say" and (paused or waits(world, me)):
        me.next_words = dict(data)  # the last ones count
        return None
    if swimming.crosses(me) and do in DEEDS - {"say"} and data.get("action") != "swim":
        return "you are swimming; wait until you are ashore"
    if paused and do in (*DEEDS, "walk") or do in DEEDS and waits(world, me) and not _has_to_walk(world, me, data):
        if me.plan and me.plan.get("then"):
            me.plan = None  # it was to do something else
        me.next_deed = dict(data)
        return None
    if do == "say":
        me.next_words = None
    else:
        me.next_deed = None
    me.targets = _pointed(world, me)
    if do == "walk":
        me.targets["there"] = ("cell", int(data["x"]) % world.w, int(data["y"]) % world.h)
        on_its_way = walks(me)
        apply_decision(world, engine, me, {"thought": "", "action": "swim" if swimming.helpless(me) else "move_to", "target": "there"})
        if walks(me) and not on_its_way:
            person_pays(world, me)  # for setting out, not for every step, nor for a turn on the way
        return None
    if do == "act":
        decision = choices.decide(world, me, data)
        if decision is None:
            return "that is no longer there"
        if data.get("go"):
            _go_and_do(world, engine, me, decision, int(data["x"]) % world.w, int(data["y"]) % world.h)
            return _on_its_way(me, data)
    elif do == "say":
        decision = {"action": "say", "text": " ".join(str(data.get("text") or "").split())[:240]}
    elif do == "take":
        wanted = {"food": "f1", "wood": "t1", "water": "w1"}.get(str(data.get("what")))
        if wanted not in me.targets:
            return f"there is no {data.get('what')} in sight"
        decision = {"action": "take", "target": wanted}
    elif do == "give":
        decision = {"action": "give", "target": str(data.get("to")), "text": str(data.get("what"))}
    elif do == "pour":
        # On a fire or a crop close by, else on the ground here.
        close = [t for t in ("x1", "p1", "f1") if t in me.targets and steps(*wrap_delta(world, me.x, me.y, *me.targets[t][1:])) <= 4]
        close = [t for t in close if t != "f1" or world.tended[me.targets[t][2], me.targets[t][1]] > 0]
        decision = {"action": "pour", "target": close[0] if close else ""}
    elif do == "accept":
        other = world.agents.get(str(data.get("from")))
        offer = open_offer(world, other, me) if other else None
        if offer is None:
            return "that offer is no longer open"
        decision = {"action": "trade", "target": other.id, "give": offer["want"], "want": offer["give"]}
    else:
        return f"unknown: {do}"
    person_does(world, engine, me, {"thought": "", **decision})
    return _on_its_way(me, data)


def _on_its_way(me, data: dict) -> None:
    if me.plan and me.plan.get("then"):
        me.plan["wish"] = _label(data)  # for the person to see, should it have to wait there


def _go_and_do(world, engine, me, decision: dict, x: int, y: int) -> None:
    """Something done at a certain spot: walk there first."""
    me.targets["there"] = ("cell", x, y)
    apply_decision(world, engine, me, {"thought": "", "action": "move_to", "target": "there"})
    if me.plan is not None:
        me.plan["then"] = {"thought": "", **decision}
        me.plan["paid"] = True
        person_pays(world, me)
        if (x, y) != (me.x, me.y) and (x, y) in occupied_cells(world):
            me.plan["near"] = 1


# ---------- what the person sees of it ----------

def options(world, data: dict) -> dict:
    """What one can do with the thing or being that was clicked on."""
    me, x, y, who = avatar_of(world), int(data.get("x") or 0), int(data.get("y") or 0), str(data.get("id") or "")
    asked = {"type": "avatar_options", "x": x, "y": y, "id": who, "n": data.get("n")}
    if me is None:
        return {**asked, "title": "", "options": [], "plain": False}
    me.targets = _pointed(world, me) if me.plan is None else me.targets  # on its way, it needs those it set out with
    return {**asked, **choices.at(world, me, x, y, who)}


_SPOKEN = re.compile(r'^t\d+: (?:[^" ]+ says?|you say) "')


def state(world, awaited=()) -> dict:
    """What the viewer shows a person about their own being. `awaited`: those the world waits for."""
    me = avatar_of(world)
    if me is None:
        return {
            "type": "avatar",
            "here": False,
            "away": [{"id": a.id, "days": in_days(world, a.age(world))} for a in world.away.values() if not _outlived(world, a)],
            **({"died": died} if (died := _last_death(world)) else {}),
        }
    others = sorted((steps(*wrap_delta(world, me.x, me.y, a.x, a.y)), a.id) for a in world.agents.values() if a is not me and a.alive)
    hearing, cost = int(world.cfg["agents"]["hearing"]), float(world.cfg["agents"]["deed_cost"])
    return {
        "type": "avatar",
        "here": True,
        "id": me.id,
        "energy": round(me.energy),
        **({"deeds": max(0, int(me.energy / cost))} if cost > 0 else {}),
        "looks": looks(world, me),
        "tired": word(world, me),
        "days": in_days(world, me.age(world)),
        "doing": me.state(world.tick),
        "waits": waits(world, me) or walks(me) or me.is_sleeping(world.tick),
        **({"asleep": max(1, round((me.sleeping_until - world.tick) * 24 / world.cfg["time"]["day_ticks"]))} if me.is_sleeping(world.tick) else {}),
        "walks": walks(me),
        **({"awaited": sorted(awaited)} if waits(world, me) or walks(me) else {}),
        "next": comes_next(me),
        "carrying": kinds_carried(me) + (["water"] if me.water >= 0.02 else []),
        "bag": choices.bag(me),
        "near": [i for d, i in others if d <= hearing],
        "hearing": hearing,
        "nearest": others[0][1] if others else None,
        "offers": [
            {"from": a.id, "give": o["give"], "want": o["want"]}
            for a in world.agents.values() if a is not me and a.alive and (o := open_offer(world, a, me))
        ],
        "wishes": [a.id for a in world.agents.values() if a is not me and choices.wishes(world, a, me)],
        "happened": [r for r in me.results if not _SPOKEN.match(r)][-6:],
    }


def _last_death(world) -> dict | None:
    """The person's last being, as long as its body lies there. Of one that has died out of the world, for as long."""
    ended = [(a.died, a.age(world), a.cause, a) for a in world.agents.values() if a.human and not a.alive]
    for a in world.away.values():
        span = int(a.gene(world, "lifespan"))
        if _outlived(world, a) and world.tick - (a.born + span) <= world.cfg["life"]["corpse_ticks"]:
            ended.append((a.born + span, span, "old age", a))
    if not ended:
        return None
    _, age, cause, dead = max(ended, key=lambda e: e[0])
    return {"id": dead.id, "cause": cause, "days": in_days(world, age), "children": [i for i in dead.children if (c := world.agents.get(i)) and c.alive]}


__all__ = ["advance", "avatar_of", "command", "enter", "leave", "make_mortal", "options", "state"]

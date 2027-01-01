"""What a person can do with the thing they click on: the actions every Tongling has, less what can't work right now.

A mind is told what it sees and names what it wants. A person points at something. `at` lists what comes into question for
it, and `decide` turns the chosen one into the same decision a mind would answer with. Whether it really works shows when it
is tried, as it does for everybody.
"""

import math

from ..materials import FUNGI, Veg
from ..systems.fish import far_out
from ..systems.seasons import too_thick
from ..systems.campfires import sides_in_water, too_wet
from ..systems.ground import has_clay, has_metal, has_stone, why_not_dig
from ..systems.plants import can_sow
from ..systems import houses
from ..systems.shelters import can_build, is_free
from ..systems.structures import BRIDGE, NAMES, WALL, kind_at
from . import axes, boats, calls, goods, pots, stores, swimming
from .actions import can_plant, in_the_way
from .body import WEARS, appetite, carries_most, food_room, looks, most_wood, not_ready_because, occupied_cells, steps, walkable, wrap_delta
from .knowledge import known
from .materials import within
from .perception import FOOD_NAMES, SEED_NAMES, kinds_carried, lot_words
from .skills import per_wood

A_BITE = 0.02  # less food than this isn't worth a hand
FULL = "you are full"
STEEP = "it is too steep here"
WET = "it is too wet here to light a fire"
BY_WATER = "it is right beside the water"
NO_WOOD = "you have no wood, in your hands or close by"
POT_FULL = "the pot is full"


def _has(world, me, kind: str, x: int, y: int) -> int:
    """How much it could use at a place: what lies around itself only counts if it needn't walk there first."""
    near = steps(*wrap_delta(world, me.x, me.y, x, y)) <= 1
    return within(world, me, kind, (x, y), *(((me.x, me.y),) if near else ()))


def _entry(label: str, act: dict, why: str | None = None) -> dict:
    """What one can do, or in its place why one can't: an entry that just vanishes leaves one wondering."""
    return {"label": label, "why": why} if why else {"label": label, "act": act}


def no_room(world, being, kind: str, i: str = "you", at_least: float = A_BITE) -> str | None:
    """Why somebody can't carry any more of something, in words; None if they can. `i`: who that is."""
    carry, have = ("carry", "have") if i == "you" else ("carries", "has")
    can = "you can" if i == "you" else "possible"
    if kind in WEARS:
        return f"{i} {have} {'an' if kind == 'axe' else 'a'} {kind} already" if getattr(being, kind) else None
    if kind == "pot":
        return f"{i} {carry} a pot already" if len(being.pots) >= world.cfg["pot"]["carry"] else None
    if kind == "water":
        return f"{i} {carry} as much water as {can}" if being.water >= world.cfg["agents"]["max_water"] - 0.05 else None
    if kind == "spear":
        return f"{i} {carry} {being.spears} spears, as many as {can}" if being.spears >= world.cfg["spear"]["max"] else None
    if kind == "wood" or kind in goods.PIECES:
        n = getattr(being, kind)
        return f"{i} {carry} {n} {kind}, as much as {can}" if n >= (most_wood(world, being) if kind == "wood" else carries_most(world, kind)) else None
    if kind.endswith("seeds"):
        return None  # they weigh nothing
    return f"{i} {carry} {being.carried_food():.1f} food, as much as {can}" if food_room(world, being) <= at_least else None


def bag(a) -> list[str]:
    """What it carries, with how much of it."""
    kinds = kinds_carried(a)
    food = {k: sum(i["food"] for i in a.carrying if i["kind"] == k) for k in kinds}
    many = {"wood": a.wood, "spear": a.spears, "bow": a.bow, "arrows": a.arrows, "metal": a.metal, "clay": a.clay, "stone": a.stone, **{SEED_NAMES[s]: a.seed_count(s) for s in a.seeds}}
    out = [f"a pot with {pots.holds_words(a.pots[0])}" if k == "pot" else "a bow" if k == "bow" else f"an axe, good for {a.axe} tree{'s' if a.axe > 1 else ''}" if k == "axe" else f"a pickaxe, good for {a.pickaxe} more stroke{'s' if a.pickaxe > 1 else ''}" if k == "pickaxe" else lot_words(many.get(k) or food[k], k) for k in kinds]
    return out + ([f"{a.water:.1f} water"] if a.water >= 0.02 else [])


def wishes(world, who, me) -> bool:
    """Whether somebody waits for an answer to: a child together?"""
    asked = who.offers.get(me.id)
    return who.alive and asked is not None and world.tick - asked <= world.cfg["life"]["offer_ticks"]


def at(world, me, x: int, y: int, who: str = "") -> dict:
    """What one can do there from where one is; see _at."""
    found = _at(world, me, x, y, who)
    return {**found, "options": _from_here(world, me, found["options"])}


def _at(world, me, x: int, y: int, who: str = "") -> dict:
    """{"title", "options", "plain"}. An option has a label and one of: `act`, to be sent back as it is; `options`, a choice to
    be made first; `talk`, somebody to speak to; or `why`, the reason it can't be done. `ask`: what the person has to write
    for it, and the field it goes into. `plain`: there is nothing but the ground."""
    x, y = x % world.w, y % world.h
    if who == me.id:
        here = "house" if world.house[me.y, me.x] else "shelter"
        around = _shelter(world, me, me.x, me.y, f"the {here}", f"Keep in the {here}") if world.shelter[me.y, me.x] > 0 else []
        return {"title": me.id, "options": around + _oneself(world, me), "plain": False}
    if other := world.agents.get(who):
        # Whoever is in a shelter hides it: a click on it finds them.
        within = _shelter(world, me, other.x, other.y) if world.shelter[other.y, other.x] > 0 else []
        return {"title": other.id if other.alive else f"{other.id}, dead", "options": _being(world, me, other) + ([{"label": "The house" if world.house[other.y, other.x] else "The shelter", "options": within}] if within else []), "plain": False}
    if animal := world.animal(who) if who else None:
        return {"title": animal.id if animal.alive else f"{animal.id}, dead", "options": _animal(world, me, animal), "plain": False}
    title, options = _things(world, me, x, y)
    if title is None:
        return {"title": "Ground", "options": _ground(world, me, x, y) + _swim(world, me, x, y) + _lay_down(world, me, x, y), "plain": True}
    return {"title": title, "options": options + _lay_down(world, me, x, y) + _walk(world, me, x, y) + _swim(world, me, x, y), "plain": False}


def decide(world, me, data: dict) -> dict | None:
    """The decision behind an option, and in `me.targets` what it is aimed at. None if that is gone."""
    who, action = str(data.get("id") or ""), str(data.get("action") or "")
    target = str(data.get("target") or "")[:40]
    if who:
        animal = world.animal(who)
        if who in world.agents:
            target = who
        elif animal is not None:
            me.targets[who], target = ("animal", animal.x, animal.y, who), who
        elif who in world.spears or who in world.lying:
            kind, thing = ("spear", world.spears[who]) if who in world.spears else ("lying", world.lying[who])
            me.targets[who], target = (kind, thing["x"], thing["y"], who), who
        else:
            return None
    elif target and "x" in data and not data.get("go"):
        x, y = int(data["x"]) % world.w, int(data["y"]) % world.h
        plant = action in ("take", "eat") and world.veg[y, x] not in (Veg.NONE, Veg.GRASS) and not kind_at(world, x, y)
        me.targets[target] = ("plant" if plant else "cell", x, y)
    words = {k: " ".join(str(data[k]).split())[:240] for k in ("text", "what", "give", "want", "child") if data.get(k)}
    return {"action": action, "target": target, **words}


def _acts(options: list[dict]):
    for o in options:
        yield from _acts(o["options"]) if "options" in o else [o["act"]] if "act" in o else []


def offered(world, me, data: dict) -> bool:
    """Whether what the person chose a while ago could still be chosen now."""
    who = str(data.get("id") or "")
    if thing := world.spears.get(who) or world.lying.get(who):
        x, y, who = thing["x"], thing["y"], ""
    elif who or "x" in data:
        x, y = int(data.get("x") or 0), int(data.get("y") or 0)
    else:
        x, y, who = me.x, me.y, me.id
    return any(all(data.get(k) == v for k, v in act.items()) for act in _acts(at(world, me, x, y, who)["options"]))


# ---------- beings and animals ----------

def _choice(label: str, options: list[dict]) -> list[dict]:
    """Nothing to choose from, no choice; with only one it is said in one go."""
    if len(options) < 2:
        return [{**o, "label": f"{label} {o['label'][0].lower()}{o['label'][1:]}"} for o in options]
    return [{"label": label, "options": options}]


def _being(world, me, other) -> list[dict]:
    act = lambda action, **more: {"action": action, "id": other.id, **more}
    if not other.alive:
        has = other.carrying or other.wood or other.spears or any(other.seed_count(s) for s in other.seeds)
        return [{"label": f"Take what {other.id} carried", "act": act("take")}] if has else []
    ac, mine, theirs = world.cfg["agents"], kinds_carried(me), kinds_carried(other)
    out = [{"label": f"Pour water on {other.id}", "act": act("pour")}] if other.ablaze and (me.water >= 0.02 or "w1" in me.targets) else []
    out.append({"label": "Talk", "talk": other.id})
    if offer := goods.open_offer(world, other, me):
        out.append({"label": f"Agree: your {offer['want']} for {offer['give']}", "act": act("trade", give=offer["want"], want=offer["give"])})
    out += _choice("Give", [_entry(_some(me, k), act("give", text=k), None if _takes(world, other, me, k) else no_room(world, other, k, other.id) or f"{other.id} can't carry that much more") for k in [*mine, *(["water"] if me.water >= 0.02 else [])]])
    deals = [
        {"label": f"Get {_some(other, want)}", "options": [
            {"label": f"for {_some(me, give)}", "act": act("trade", give=give, want=want)}
            for give in mine if give != want and goods._has_room(world, other, give, goods.lot(me, give), want, goods.lot(other, want)) and goods._has_room(world, me, want, goods.lot(other, want), give, goods.lot(me, give))
        ]}
        for want in theirs
    ]
    deals = [d if d["options"] else _entry(d["label"], {}, no_room(world, me, want)) for d, want in zip(deals, theirs)]
    if deals := [d for d in deals if d.get("options") or "why" in d]:
        out.append({"label": "Offer a trade", "options": deals})
    if ac["knowledge"]:
        theirs_to_learn = [c for c in known(world.cfg, me) if c not in known(world.cfg, other)]
        out += _choice("Teach", [{"label": f"About {c}", "act": act("teach", text=c)} for c in theirs_to_learn])
    if looks(world, other) != "young":
        out.append(_child(world, me, other, act))
    if ac["steal"]:
        out += _choice("Steal", [_entry(_some(other, k), act("steal", text=k), None if goods._has_room(world, me, k, goods.lot(other, k)) else no_room(world, me, k) or "you can't carry that much more") for k in theirs])
    if ac["attack"]:
        out.append({"label": "Attack", "act": act("attack")})
    return out


def _child(world, me, other, act) -> dict:
    agrees = wishes(world, other, me)
    label = "Agree to have a child" if agrees else "Have a child together"
    if why := not_ready_because(world, me):
        return {"label": label, "why": why}
    if not agrees:
        return {"label": label, "act": act("reproduce")}
    return {"label": label, "act": act("reproduce"), **({"ask": {"field": "child", "hint": "Name of the child"}} if world.cfg["agents"]["names"] else {})}


def _some(being, kind: str) -> str:
    """One lot of what somebody carries."""
    if kind == "water":
        return f"{being.water:.1f} water"
    return f"the {kind}" if kind in WEARS else "the pot" if kind == "pot" else "a spear" if kind == "spear" else lot_words(goods.lot(being, kind), kind)


def _takes(world, other, me, kind: str) -> bool:
    """Whether they have room for what one gives them."""
    if kind == "water":
        return other.water < world.cfg["agents"]["max_water"] - 0.02
    if kind == "wood":
        return other.wood < most_wood(world, other)
    if kind in goods.PIECES:
        return getattr(other, kind) < carries_most(world, kind)
    return goods._has_room(world, other, kind, goods.lot(me, kind))


def _animal(world, me, animal) -> list[dict]:
    act = lambda action: {"action": action, "id": animal.id}
    if animal.alive:  # however far away: the person sees it, even if its being doesn't
        return [{"label": "Hunt" if animal.kind == "deer" else "Attack", "act": act("attack")}, *_walk(world, me, animal.x, animal.y)]
    if animal.food < 0.05:
        return []
    return [_entry("Eat from it", act("eat"), None if appetite(world, me) > 0 else FULL), _entry("Take meat", act("take"), no_room(world, me, "meat"))]


# ---------- oneself ----------

def _oneself(world, me) -> list[dict]:
    act = lambda action, **more: {"action": action, **more}
    food = [k for k in kinds_carried(me) if any(i["kind"] == k for i in me.carrying)]
    full = appetite(world, me) <= 0
    out = [{"label": "Eat", "why": FULL}] if full and food else _choice("Eat", [{"label": k[0].upper() + k[1:], "act": act("eat", target=k)} for k in food])
    if me.pots and food and pots.room(world, me.pots[0]) < pots.CRUMB:
        out.append({"label": "Into the pot", "why": POT_FULL})
    elif me.pots:
        out += _choice("Into the pot:" if len(food) < 2 else "Into the pot", [{"label": _much(me, k), "act": act("put", target=me.pots[0]["id"], text=k)} for k in food])
    if me.boat:
        out.insert(0, _get_out(world, me))
    out += _choice("Put down", [{"label": _much(me, k), "act": act("put", text=k)} for k in kinds_carried(me)])
    out += _choice("Make", _tools(world, me, act))
    if me.water >= 0.02:
        out.append({"label": "Pour out the water", "act": act("pour")})
    out.append({"label": "Sleep", "act": act("sleep")})
    if calls.standing(world, me):
        out.append({"label": "Call no longer for help", "act": act("call_for_help", text="fine")})
    else:
        out.append({"label": "Call for help", "act": act("call_for_help"), "ask": {"field": "text", "hint": "What you need"}})
    return out


def _much(being, kind: str) -> str:
    """All it has of something."""
    if kind in ("pot", *WEARS, "spear"):
        return _some(being, kind)
    food = sum(i["food"] for i in being.carrying if i["kind"] == kind)
    return f"{food:.1f} {kind}" if food else f"{getattr(being, kind, None) or _some(being, kind).split()[0]} {kind}"


def _tools(world, me, act) -> list[dict]:
    """All that can be made by hand, also what something is still missing for: so one learns what it takes."""
    ax, sp, bc, pick, pot = world.cfg["axe"], world.cfg["spear"], world.cfg["bow"], world.cfg["pickaxe"], world.cfg["pot"]
    no_fire = None if pots.fires_near(world, me) else "you have to be right beside a burning campfire"
    make = lambda label, what, **takes: _entry(label, act("build", what=what), no_room(world, me, what) or _missing(world, me, **takes))
    return [
        make("An axe", "axe", metal=ax["metal"], wood=ax["wood"]),
        make("A pickaxe", "pickaxe", metal=pick["metal"], wood=pick["wood"]),
        make("A spear", "spear", wood=sp["wood"]),
        make("A bow", "bow", wood=bc["wood"]),
        make(f"{bc['arrows']} arrows", "arrows", wood=bc["arrow_wood"]),
        _entry("A rowboat", act("build", what="rowboat"), _missing(world, me, wood=world.cfg["boat"]["wood"]) or boats.why_not(world, me)[1] or None),
        _entry("A clay pot", act("build", what="pot"), no_room(world, me, "pot") or _missing(world, me, clay=pot["clay"]) or no_fire),
    ]


def _missing(world, me, **takes) -> str | None:
    """What it takes, and what of it somebody doesn't have, in their hands or within a step; None if they have it all."""
    if not (short := [k for k, n in takes.items() if within(world, me, k) < n]):
        return None
    return f"it takes {' and '.join(f'{int(n)} {k}' for k, n in takes.items())}; you have {' and '.join(f'{within(world, me, k) or "no"} {k}' for k in short)}, in your hands or right beside you"


# ---------- things and the ground ----------

def _swim(world, me, x: int, y: int) -> list[dict]:
    """Where deep water lies in between: there, or if the water itself was meant, into it or to the shore behind it."""
    if me.swims or me.boat:
        return []
    into = swimming.deep(world, x, y)
    to = swimming.shore_beyond(world, me, *wrap_delta(world, me.x, me.y, x, y)) if swimming.deep(world, x, y) else (x, y) if walkable(world, x, y) and (x, y) not in occupied_cells(world) else None
    left = " (you put down all you carry)" if kinds_carried(me) or me.water >= 0.02 else ""
    goes = lambda way: bool(way) and any(swimming.deep(world, *cell) for cell in way)
    act = {"action": "swim", "x": x, "y": y, "target": "there"}
    out = [{"label": "Swim here" + left, "act": act}] if goes(swimming.route(world, me, x, y) if into else to and swimming.route(world, me, *to)) else []
    if into and to and goes(swimming.route(world, me, *to)):
        out.append({"label": "Swim across" + left, "act": {**act, "what": "across"}})
    return out


def _boat(world, me, x: int, y: int) -> list[dict]:
    """The rowboat in a cell."""
    boat = boats.at(world, x, y)
    if boat is None:
        return []
    if boat["in"] == me.id:
        return [_get_out(world, me)]
    go = {"x": x, "y": y, "go": True}
    if boat["in"]:
        return [{"label": "Get in", "why": f"{boat['in']} sits in it, and there is room for only one"}]
    out = [_entry("Get in", {"action": "row", **go}, None if boats.floats(world, x, y) else "it lies aground; it needs more water")]
    if boat["state"] < 0.9:
        out.append(_entry("Mend it with wood", {"action": "build", "what": "rowboat", "x": x, "y": y, "target": "there"}, _missing(world, me, wood=1)))
    n = boats.yields(world, boat)
    out.append(_entry(f"Take it apart for {n} wood", {"action": "take", "x": x, "y": y, "target": "there", "text": "boat"}, boats.why_whole(world, boat)))
    return out


def _get_out(world, me) -> dict:
    return _entry("Get out", {"action": "row", "target": "out"}, None if boats.stand(world, me) else "it is too deep to stand beside it here")


def _new_boat(world, me, x: int, y: int) -> list[dict]:
    """For a click on water that carries one."""
    if boats.at(world, x, y) or not boats.floats(world, x, y):
        return []
    why = "it is built from the shore or from shallow water, and nobody can stand beside this" if far_out(world, x, y) else None if boats.leads_to_deep(world, x, y) else boats.TOO_SMALL
    return [_entry("Build a rowboat here", {"action": "build", "what": "rowboat", "x": x, "y": y, "target": "there"}, why or _missing(world, me, wood=world.cfg["boat"]["wood"]))]


def _from_here(world, me, options: list[dict]) -> list[dict]:
    """Out on the water, what one can only do ashore says so."""
    if not boats.afloat(me):
        return options
    cannot = boats.not_here(world, me) - {"row"}
    out = []
    for o in options:
        if "options" in o:
            o = {**o, "options": _from_here(world, me, o["options"])}
        elif "act" in o and o["act"].get("action") in cannot:
            o = {"label": o["label"], "why": "not in a rowboat; go ashore first" if me.boat else "not in deep water; go ashore first"}
        out.append(o)
    return out


def _walk(world, me, x: int, y: int) -> list[dict]:
    by_water = boats.afloat(me)
    out = [{"label": "Get out here", "act": {"action": "row", "x": x, "y": y, "target": "there"}}] if me.boat and steps(*wrap_delta(world, me.x, me.y, x, y)) == 1 and walkable(world, x, y) and (x, y) not in occupied_cells(world) and not world.burning[y, x] else []
    wet = boats.floats(world, x, y) if me.boat else swimming.deep(world, x, y)
    label = ("Row" if me.boat else "Swim") + (" here" if wet else " ashore here") if by_water else "Walk here"
    return out + [{"label": label, "walk": [x, y]}] if (walkable(world, x, y) or by_water and wet) and (x, y) not in occupied_cells(world) and not world.burning[y, x] else []


def _house(world, me, x: int, y: int, label: str, act: dict, why: str | None = None) -> dict:
    """An entry for building on a house, or beginning one. It says what that still takes if one has none of it."""
    takes = houses.needs(world, x, y)
    if not any(_has(world, me, k, x, y) for k in takes):
        why = why or f"it takes {houses.listed(takes)}; you have none of that, in your hands or close by"
    return _entry(label, act, why)


def _shelter(world, me, x: int, y: int, it: str = "it", keep: str = "Keep here") -> list[dict]:
    """What one can do with a shelter or a house, apart from sleeping in it. `it`: what it is called there."""
    act = lambda action, **more: {"action": action, "x": x, "y": y, "target": "shelter", **more}
    out, kept = [], world.stores.get((x, y), [])
    if world.house[y, x] == houses.BEGUN:
        out.append(_house(world, me, x, y, f"Build on {it}", act("build", what="house")))
    elif world.house[y, x]:
        if world.shelter[y, x] < 0.98:
            some = any(_has(world, me, k, x, y) for k in houses.PIECES)
            out.append(_entry(f"Repair {it}", act("build", what="house"), None if some else "it takes wood, clay or stone; you have none of that, in your hands or close by"))
    if not world.house[y, x] and world.shelter[y, x] < 0.98:  # always there, or one wonders where it has gone once the wood is used up
        n = math.ceil((1.0 - float(world.shelter[y, x])) / per_wood(world, me) - 1e-6)
        out.append({"label": f"Build on {it} with your wood", **({"act": act("build", what="shelter")} if _has(world, me, "wood", x, y) else {"why": f"{NO_WOOD}, and it takes {n} more"})})
    if any(i["kind"] in goods.FOOD for i in kept):
        out.append(_entry(f"Eat from {it}", act("eat"), None if appetite(world, me) > 0 else FULL))
    out += _choice("Take out" if it == "it" else f"Take out of {it}", [_entry(lot_words(1 if i["kind"] in WEARS else i["amount"], i["kind"]), act("take", text=i["kind"]), no_room(world, me, i["kind"])) for i in kept])
    out += _choice(keep, [_entry(_much(me, k), act("put", text=k), None if k == "pot" or stores.room(world, (x, y), stores._part(k)) >= (A_BITE if k in goods.FOOD else 1) else f"there is no room for more in the {houses.called(world, x, y)}") for k in kinds_carried(me)])
    return out if world.house[y, x] else [*out, _house(world, me, x, y, f"Make a house of {it}", act("build", what="house"), houses.no_way_in(world, x, y))]


def _lay_down(world, me, x: int, y: int) -> list[dict]:
    """What it carries can be put onto dry ground, on that very cell: it walks up to it first."""
    if not walkable(world, x, y) or world.water[y, x] > world.cfg["water"]["wet_depth"] or world.shelter[y, x] > 0 or world.fireplace[y, x] or world.burning[y, x] or world.veg[y, x] in (Veg.TREE, Veg.FRUIT_TREE):
        return []
    return _choice("Put down here", [{"label": _much(me, k), "act": {"action": "put", "x": x, "y": y, "target": "there", "text": k}} for k in kinds_carried(me)])


def _things(world, me, x: int, y: int) -> tuple[str | None, list[dict]]:
    """What stands or lies in a cell, by the first of its names, and what one can do with all of it."""
    names, out = [], []
    wet = world.water[y, x] > world.cfg["water"]["wet_depth"]
    veg, built = Veg(int(world.veg[y, x])), kind_at(world, x, y)
    act = lambda action, target, **more: {"action": action, "x": x, "y": y, "target": target, **more}
    pour = lambda label: [{"label": label, "act": act("pour", names[-1].lower())}] if me.water >= 0.02 or "w1" in me.targets else []

    for i, t in [*world.spears.items(), *world.lying.items()]:
        if (t["x"], t["y"]) != (x, y):
            continue
        kind = t.get("kind", "spear")
        if kind == "pot":
            names.append("Pot")
            out.append(_entry("Pick up the pot", {"action": "take", "id": i}, no_room(world, me, "pot")))
            if t["holds"]:
                out.append(_entry("Eat from it", {"action": "eat", "id": i}, None if appetite(world, me) > 0 else FULL))
            out += [_entry(f"Take out {f['food']:.1f} {f['kind']}", {"action": "take", "id": i, "text": f["kind"]}, no_room(world, me, f["kind"])) for f in t["holds"]]
            full = None if pots.room(world, t) >= pots.CRUMB else POT_FULL
            out += [_entry(f"Put in {_much(me, k)}", {"action": "put", "id": i, "text": k}, full) for k in dict.fromkeys(c["kind"] for c in me.carrying)]
            continue
        what = f"the {kind}" if kind in WEARS else "the spear" if kind == "spear" else lot_words(t["amount"], kind)
        names.append(kind[0].upper() + kind[1:])
        out.append(_entry(f"Pick up {what}", {"action": "take", "id": i}, no_room(world, me, kind)))
    if world.burning[y, x]:
        names.append("Wildfire")
        out += pour("Pour water on it")
        return names[0], out
    if world.shelter[y, x] > 0:
        names.append(houses.called(world, x, y).capitalize())
        out += _shelter(world, me, x, y)
        out.append({"label": "Sleep here", "act": {"action": "sleep", "x": x, "y": y, "go": True}})
    if world.fireplace[y, x]:
        burns = world.campfire[y, x] > 0
        names.append("Campfire" if burns else "Cold fireplace")
        if burns:
            out.append({"label": "Put wood on it", **({"act": act("build", "campfire", what="campfire")} if _has(world, me, "wood", x, y) else {"why": NO_WOOD})})
        else:  # there is still wood in it
            out.append({"label": "Light it again", **({"why": WET} if too_wet(world, x, y) else {"act": act("build", "cold fireplace", what="campfire")})})
        if burns:
            out += pour("Put it out")
    if built:
        names.append(NAMES[built].capitalize())
        out.append(_entry("Take a piece apart", act("take", NAMES[built]), no_room(world, me, "wood")))
    if veg == Veg.TREE:
        names.append("Tree")
        why = no_room(world, me, "wood") if axes.pieces(world, x, y, me.axe) > 0 else "you need an axe to get more wood from this tree" if axes.pieces(world, x, y, 1) > 0 else "it is too small to give any wood"
        out.append(_entry("Cut wood with the axe" if me.axe else "Break off wood", act("take", "tree"), why))
    elif veg not in (Veg.NONE, Veg.GRASS):
        names.append(FOOD_NAMES.get(veg, veg.name.lower().replace("_", " ")).capitalize())
        if world.food[y, x] > A_BITE:
            out.append({"label": "Eat", **({"act": act("eat", names[-1].lower())} if appetite(world, me) > 0 else {"why": FULL})})
            out.append(_entry("Take some" if veg in FUNGI else "Pick some", act("take", names[-1].lower()), no_room(world, me, "food")))
        if veg == Veg.FRUIT_TREE and (left := axes.pieces(world, x, y, 1)):
            by_hand = no_room(world, me, "wood") if left > 1 else "only the trunk is left, which takes an axe"
            out.append(_entry("Break off wood", act("take", "fruit tree", text="1 wood"), by_hand))
            if me.axe:
                out.append(_entry("Fell it with the axe", act("take", "fruit tree", text="wood"), no_room(world, me, "wood")))
        if world.tended[y, x] > 0:
            out += pour("Water it")
    if has_clay(world, x, y) and not why_not_dig(world, x, y):
        names.append("Clay")
        out.append(_entry("Dig up clay", act("dig", "clay"), no_room(world, me, "clay")))
    if has_metal(world, x, y) and not why_not_dig(world, x, y):
        names.append("Rock with metal")
        out.append(_entry("Dig out metal", act("dig", "rock with metal"), no_room(world, me, "metal")))
    if has_stone(world, x, y) and not why_not_dig(world, x, y, rock=True):
        names.append("Bare rock")
        out.append(_entry("Break out stone", act("dig", "bare rock"), no_room(world, me, "stone") if me.pickaxe else "you need a pickaxe to break stone"))
    if boats.at(world, x, y):
        names.append("Rowboat")
        out += _boat(world, me, x, y)
    if wet and built != BRIDGE:
        names.append("Ditch" if world.top[y, x] > 0 else "Water")
        if not too_thick(world, x, y):
            out.append(_entry("Take water", act("take", "water"), no_room(world, me, "water")))
            if world.water[y, x] >= world.cfg["fish"]["min_depth"]:
                out.append(_entry("Fish", act("fish", "water"), no_room(world, me, "fish", at_least=0.3)))
        out += _new_boat(world, me, x, y)
    return (names[0] if names else None), out


def _blocked(what: str) -> str:
    return f"{what[0].upper()}{what[1:]} is in the way"


def _ground(world, me, x: int, y: int) -> list[dict]:
    """What needs nothing but a place."""
    out, here = _walk(world, me, x, y), (x, y) == (me.x, me.y)
    there = lambda action, **more: {"action": action, "x": x, "y": y, "go": True, **more}  # walks onto it
    beside = lambda action, **more: {"action": action, "x": x, "y": y, "target": "there", **more}  # walks up to it
    if can_sow(world, x, y, clear_grass=True):
        out += _choice("Plant", [
            {"label": SEED_NAMES[s].capitalize() if food is None else f"{food.capitalize()}, instead of eating it", "act": there("plant", target=food or SEED_NAMES[s])}
            for s, food, _ in can_plant(world, me) if food is None or not me.seed_count(s)
        ])
    wood = None if _has(world, me, "wood", x, y) else NO_WOOD
    if is_free(world, x, y):
        steep = None if can_build(world, x, y) else STEEP
        out.append(_entry("Build a shelter here", there("build", what="shelter", target="there"), steep or wood))
        out.append(_house(world, me, x, y, "Build a house here", there("build", what="house", target="there"), steep or houses.no_way_in(world, x, y)))
        fire = there("build", what="campfire") if here else beside("build", what="campfire")  # not under its own feet
        out.append(_entry("Light a campfire here", fire, steep or (BY_WATER if sides_in_water(world, x, y) else WET if too_wet(world, x, y) else wood)))
    if not here:
        stopped = in_the_way(world, x, y, occupied_cells(world))
        out.append(_entry("Build a wall here", beside("build", what="wall"), _blocked(stopped) if stopped else wood))
        stopped = why_not_dig(world, x, y)
        out.append({"label": "Dig a ditch here", **({"why": _blocked(stopped)} if stopped else {"act": beside("dig")})})
    if me.water >= 0.02:
        out.append({"label": "Pour water here", "act": beside("pour")})
    return out

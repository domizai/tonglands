"""What stands in a cell, in words for the viewer: deer, wolf, spear, shelter, campfire, wall, bridge, ditch or crop.

For the person watching, so it says everything: exact state, how long it will last, who made it
and whom it serves right now. Agents never see this.
"""

import numpy as np

from .agents import pots, stores
from .agents.body import WEARS, in_days, steps, wrap_delta
from .agents.belongings import lasts
from .agents.perception import lot_words, shelter_state, soil_at
from .systems import houses
from .materials import Mat, Veg
from .systems.seasons import gives_way, on_ice, too_thick
from .systems.campfires import _watched, dry_in, kept_off, too_wet
from .systems.deer import YOUNG, meat, size
from .systems.ground import has_clay, has_metal, has_stone
from .systems.plants import WOOD_SHARE
from .systems.structures import NAMES, WALL
from .systems.monster import AFTER, LEAVING, WAITING, WALKING
from .systems.wolves import COMING, distance, find_prey

CROPS = {Veg.GRAIN: "Grain", Veg.BERRY: "Berry bush", Veg.FRUIT_TREE: "Fruit tree", Veg.ROOTS: "Roots"}


def describe(world, x: int, y: int) -> list[dict]:
    """Deer and everything made by agents in a cell: [{"title", "facts", "bars"}]. Bars are what can be shown as
    a share: [{"name", "share"}]."""
    out = []
    makers = world.makers.get((x, y), [])
    by = lambda word: [f"{word} by {_names(makers)}"] if makers else []
    near = lambda reach: [a.id for a in world.agents.values() if a.alive and steps(*wrap_delta(world, a.x, a.y, x, y)) <= reach]

    for d in world.deer.values():
        if (d.x, d.y) == (x, y):
            out.append(_deer(world, d))
    for w in world.wolves.values():
        if (w.x, w.y) == (x, y):
            out.append(_wolf(world, w))
    for m in world.monsters.values():
        if (m.x, m.y) == (x, y):
            out.append(_monster(world, m))
    for s in world.spears.values():
        if (s["x"], s["y"]) == (x, y):
            out.append({"title": "Spear", "facts": [f"{'Left' if s.get('left') else 'Thrown'} by {s['by']}", f"Gone in about {_days(world, world.cfg['spear']['lasts'] - (world.tick - s['tick']))} if nobody takes it" if world.cfg['spear']['lasts'] else "Stays until somebody takes it"]})
    for b in world.boats.values():
        if (b["x"], b["y"]) == (x, y):
            left = b["state"] * world.cfg["boat"]["lasts"] * world.cfg["time"]["day_ticks"]
            out.append({"title": "Rowboat", "facts": [f"{b['in']} sits in it" if b["in"] else "Empty: anyone can take it", "Holds one Tongling with all it carries", f"Falls apart in about {_days(world, left)}, if nobody mends it", *([f"Built by {_names(b['by'])}"] if b["by"] else [])], "bars": [_bar("Condition", b["state"])]})
    for t in world.lying.values():
        if (t["x"], t["y"]) == (x, y) and t["kind"] == "pot":
            most = world.cfg["pot"]["room"]
            out.append({"title": "Clay pot", "facts": [
                f"Holds {pots.holds_words(t)}" if t["holds"] else "Empty",
                f"Put down by {t['owner']}" if t.get("owner") else "Belongs to nobody",
                f"Made by {t['by']}",
                f"Food keeps about {pots.keeps(world, t):.0f} times as long in it",
                "Anyone can take from it",
            ], "bars": [_bar("Full", pots.inside(t) / most)]})
        elif (t["x"], t["y"]) == (x, y):
            n, stays = lot_words(1 if t["kind"] in WEARS else t["amount"], t["kind"]), lasts(world, t["kind"])
            out.append({"title": t["kind"].capitalize(), "facts": [
                f"Good for about {t['amount']} more trees" if t["kind"] == "axe" else f"Good for about {t['amount']} more strokes" if t["kind"] == "pickaxe" else n[0].upper() + n[1:],
                *([f"Left by {t['of']}"] if t.get("of") else ["Left of a tree the monster has broken" if t.get("broken") else "Dug out of the ground"]),
                f"Gone in about {_days(world, stays - (world.tick - t['tick']))} if nobody takes it" if stays else "Stays until somebody takes it",
            ]})
    if has_metal(world, x, y):
        left = int((world.under[world.top[y, x] : world.cfg["ground"]["max_depth"], y, x] == Mat.ORE).sum())
        out.append({"title": "Rock with metal", "facts": [f"Gives {left} metal to whoever digs here", "Metal and wood make an axe or a pickaxe"]})
    if has_clay(world, x, y) and world.water[y, x] <= world.cfg["agents"]["deep_water"]:
        out.append({"title": "Clay", "facts": ["Whoever digs here gets clay", "Clay and a fire make a pot"]})
    if has_stone(world, x, y) and world.water[y, x] <= world.cfg["agents"]["deep_water"]:
        left = int((world.under[world.top[y, x] : world.cfg["ground"]["max_depth"], y, x] == Mat.STONE).sum())
        gives = left * int(world.cfg["pickaxe"]["stone_per_layer"])
        out.append({"title": "Bare rock", "facts": [f"Gives {gives} stone to whoever has a pickaxe" if gives else "Nobody can get deeper into it"]})
    if world.house[y, x]:
        out.append(_house(world, x, y, near(1), by))
    elif world.shelter[y, x] > 0:
        state, sc = float(world.shelter[y, x]), world.cfg["shelter"]
        wear = sc["wear"] / (1.0 + sc["quality_lasts"] * float(world.shelter_quality[y, x]))
        inside = near(1)
        out.append({"title": "Shelter", "facts": [
            f"{state:.0%} complete: {shelter_state(state)}",
            *_flood(world, x, y),
            f"Holds {stores.holds_words(world, (x, y))}" if (x, y) in world.stores else "Nothing is kept in it",
            f"Food keeps about {stores.keeps(world, (x, y)):.1f} times as long in it, and anyone can take from it",
            f"Adds {sc['warmth'] * state * float(houses.dry(world, (y, x))):.0f} °C and keeps off {state:.0%} of the rain, within 1 step",
            f"Protects {_names(inside)} right now" if inside else "Nobody is in it right now",
            f"Gone in about {_days(world, state / wear)} without repairs" if wear > 0 else "Doesn't wear out",
            *by("Built"),
        ], "bars": [_bar("Condition", state), *([_bar("Food in it", stores.fills(world, (x, y)))] if (x, y) in world.stores else [])]})
    if world.campfire[y, x] > 0:
        left, cc = float(world.campfire[y, x]), world.cfg["campfire"]
        around = near(int(cc["reach"]))
        out.append({"title": "Campfire", "facts": [
            f"Burns for about {left:.0f} more ticks",
            *(["Getting wet in the rain: soaked, it goes out"] if world.rain[y, x] > 0 and kept_off(world, x, y) < 1 else []),
            *([f"A shelter keeps off {kept_off(world, x, y):.0%} of the rain"] if kept_off(world, x, y) > 0 else []),
            f"Adds up to {cc['warmth']:.0f} °C, within {cc['reach']} steps",
            f"Warms {_names(around)} right now" if around else "Nobody is sitting by it",
            *([] if _watched(world, x, y) else ["Unwatched: a spark could start a wildfire"]),
            *by("Lit and fed"),
        ], "bars": [_bar("Wood left", left / cc["max_ticks"]), _bar("Wetness", float(world.damp[y, x]))]})
    if world.cold_fire[y, x] > 0:
        left, cc = float(world.cold_fire[y, x]), world.cfg["campfire"]
        out.append({"title": "Cold fireplace", "facts": [
            "Put out by rain or water",
            f"Has wood for about {left:.0f} ticks",
            f"Too wet to light for about {dry_in(world, x, y)} ticks without rain" if too_wet(world, x, y) else "Dry enough to be lit again",
            *by("Lit and fed"),
        ], "bars": [_bar("Wood left", left / cc["max_ticks"]), _bar("Wetness", float(world.damp[y, x]))]})
    if world.broken[y, x] > 0:
        out.append({"title": "Stump", "facts": ["Broken by the monster", "Part of its wood lay beside it", f"Gone in about {_days(world, float(world.broken[y, x]) * world.cfg['monster']['stumps_last'])}"]})
    if world.felled[y, x] > 0 and world.veg[y, x] not in (Veg.TREE, Veg.FRUIT_TREE):
        out.append({"title": "Stump", "facts": [f"{world.fellers.get((x, y), 'Somebody')} has felled the tree with an axe", *([f"About {round(10 * share)} of 10 sprout again, if nothing is made there"] if (share := world.cfg["plants"]["stump_sprouts"]) >= 0.05 else []), "New trees come up only slowly, near others", f"Gone in about {_days(world, float(world.felled[y, x]) * world.cfg['plants']['stumps_last'])}"]})
    if world.structure[y, x]:
        kind, state, wear = int(world.structure[y, x]), float(world.structure_state[y, x]), world.cfg["structures"]["wear"]
        out.append({"title": NAMES[kind].capitalize(), "facts": [
            "Nobody can walk through it" if kind == WALL else "Makes deep water passable",
            f"{state:.0%} left" + (f", gone in about {_days(world, state / wear)}" if wear > 0 else ""),
            "Anyone can take it apart for a piece of wood",
            *by("Built"),
        ], "bars": [_bar("Condition", state)]})
    if world.top[y, x] > 0:
        depth, water = int(world.top[y, x]), float(world.water[y, x])
        full = water > world.cfg["water"]["wet_depth"]
        out.append({"title": "Ditch", "facts": [
            f"{depth} layer{'s' if depth > 1 else ''} deep, " + (f"{water:.2f} layers of water in it" if full else "dry"),
            *(["Too deep to walk through"] if water > world.cfg["agents"]["deep_water"] else []),
            *by("Dug"),
        ]})
    if world.tended[y, x] > 0:
        growth, food = float(world.growth[y, x]), float(world.food[y, x])
        out.append({"title": f"{CROPS.get(Veg(int(world.veg[y, x])), 'Crop')}, planted", "facts": [
            f"{growth:.0%} grown" + (f", bears {food:.2f} food" if food >= 0.05 else ", bears nothing yet"),
            f"Soil is {soil_at(world, x, y)}",
            *by("Sown"),
        ], "bars": [_bar("Growth", growth), _bar("Moisture", float(world.moisture[y, x]))]})
    return out


WILD = {Veg.BUSH: "Bush", Veg.TREE: "Tree", Veg.GRAIN: "Wild grain", Veg.BERRY: "Berry bush", Veg.FRUIT_TREE: "Fruit tree", Veg.ROOTS: "Wild roots", Veg.MUSHROOM: "Pink mushrooms", Veg.TOADSTOOL: "White mushrooms"}


def _crossing(world, x: int, y: int, deep: bool, room: bool) -> str:
    """Whether one gets across the water, and what the ice has to do with it. Thin ice is drawn too, long before it carries."""
    if on_ice(world, x, y):
        if gives_way(world, x, y):
            return "frozen over, but the ice is melting and will soon give way"
        return "frozen over: one can walk on the ice" + (", which is too thick to fish through" if too_thick(world, x, y) else " and fish through it" if room else "")
    walk = "too thin to walk on" if deep else "shallow enough to walk through"
    if world.ice[y, x] < 0.05:
        return "too deep to walk through" if deep else walk
    if world.temperature[y, x] > 0:
        return "the last ice is melting" + (f": {walk}" if deep else f", {walk}")
    return "freezing over" + (f": the ice is still {walk}" if deep else f", {walk}")


def nature(world, x: int, y: int) -> list[dict]:
    """The wild plant or the water in a cell, in the same form."""
    out = []
    veg, water = Veg(int(world.veg[y, x])), float(world.water[y, x])
    if water > world.cfg["water"]["wet_depth"] and world.top[y, x] == 0:
        deep, room = water > world.cfg["agents"]["deep_water"], water >= world.cfg["fish"]["min_depth"]
        fish = float(world.fish[y, x])
        out.append({"title": "River" if world.river[y, x] else "Lake", "facts": [
            f"{water:.1f} layers deep here, {_crossing(world, x, y, deep, room)}",
            ("Many fish" if fish > 0.6 else "Some fish" if fish > 0.25 else "Few fish" if fish > 0.02 else "No fish left") if room else "Too shallow for fish",
            *(["Rises from a spring here"] if world.springs[y, x] else []),
        ], "bars": [_bar("Fish", fish)] if room else []})
    elif veg in WILD and world.tended[y, x] <= 0:
        growth, food, days = float(world.growth[y, x]), float(world.food[y, x]), float(world.age[y, x]) / world.cfg["time"]["day_ticks"]
        if veg == Veg.TREE:
            wood = int(growth / WOOD_SHARE + 1e-6)
            gives = [f"Gives {wood} piece{'s' if wood != 1 else ''} of wood" if wood else "Still too small for wood"]
        else:
            gives = ["Good to eat"] if veg == Veg.MUSHROOM else [f"Poisonous: a whole patch costs {food * world.cfg['agents']['poison']:.0f} energy"] if veg == Veg.TOADSTOOL else []
            gives += [] if veg == Veg.BUSH else [f"Bears {food:.2f} food" if food >= 0.05 else "Bears nothing right now"]
            gives += [f"Gives {wood} piece{'s' if wood != 1 else ''} of wood, but then bears nothing until it has grown back"] if veg == Veg.FRUIT_TREE and (wood := int(growth / WOOD_SHARE + 1e-6)) else []
        out.append({"title": WILD[veg], "facts": [
            *(["On fire"] if world.burning[y, x] else []),
            *gives,
            f"{growth:.0%} grown" + (f", {days:.1f} days old" if days >= 0.1 else ""),
            f"Soil is {soil_at(world, x, y)}",
            *(["Withering"] if world.vigor[y, x] < 0.3 else []),
        ], "bars": [_bar("Growth", growth), _bar("Moisture", float(world.moisture[y, x]))]})
    return out


def _bar(name: str, share: float) -> dict:
    return {"name": name, "share": round(max(0.0, min(1.0, share)), 3)}


def remains(world, animal) -> list[str]:
    """Of a dead Mellow or Snarl: what it died of, and what is left of it."""
    cause = f"Killed by {_names(animal.hunters)}" if animal.cause == "hunted" else {"burned": "Burned", "starved": "Starved", "drowned": "Drowned", "killed by Snarls": "Killed by Snarls", "killed by the monster": "Killed by the monster"}.get(animal.cause, "Died of old age")
    left = max(0, world.cfg["monster" if animal.kind == "monster" else "deer"]["rots_after"] - (world.tick - animal.died))
    return [cause, f"{animal.food:.1f} meat on it, rotten in {_days(world, left)}"]


def _flood(world, x: int, y: int) -> list[str]:
    """Whether water stands in it. If not, but close by, how far below its floor: on steep ground a house looks as if it stood in the water beside it."""
    wet, water = world.cfg["water"]["wet_depth"], float(world.water[y, x])
    if water > wet:
        lost = 1.0 - float(houses.dry(world, (y, x)))
        return [f"Flooded, {water:.2f} layers deep" + (f": {lost:.0%} of its warmth is lost, and it wears faster, until the water is gone" if lost > 0.05 else ", but hardly any of its warmth is lost")]
    near = np.ix_(np.arange(y - 1, y + 2) % world.h, np.arange(x - 1, x + 2) % world.w)
    beside = world.water[near] > wet
    if not beside.any():
        return []
    below = float(world.elev[y, x]) - float((world.elev[near] + world.water[near])[beside].max())
    return [f"Dry inside: the water beside it is {below:.1f} layers lower than its floor" if below >= 0.05 else "Dry inside, but the water beside it is as high as its floor"]


def _house(world, x: int, y: int, inside: list, by) -> dict:
    state, hc, quality = float(world.shelter[y, x]), world.cfg["house"], float(world.shelter_quality[y, x])
    begun, part = world.house[y, x] == houses.BEGUN, houses.progress(world, x, y)
    better = houses.better(world, quality)
    wear = world.cfg["shelter"]["wear"] / (1.0 + world.cfg["shelter"]["quality_lasts"] * quality) / max(1e-6, hc["lasts"])
    kept = [f"Holds {stores.holds_words(world, (x, y))}" if (x, y) in world.stores else "Nothing is kept in it"]
    facts = [
        f"{part:.0%} built: it still takes {houses.listed(houses.needs(world, x, y))}",
        *_flood(world, x, y),
        *kept,
        "Until it is finished, it protects no better than a shelter",
        f"Falls apart in about {_days(world, state / world.cfg['shelter']['wear'])} if nobody goes on building" if world.cfg["shelter"]["wear"] > 0 else "Doesn't fall apart",
    ] if begun else [
        f"{state:.0%} in order: {shelter_state(state)}",
        *_flood(world, x, y),
        *kept,
        f"Has room for {hc['store_food']:.0f} food, which keeps about {stores.keeps(world, (x, y)):.1f} times as long in it, and anyone can take from it",
        f"Adds {hc['warmth'] * better * state * float(houses.dry(world, (y, x))):.0f} °C and keeps off {state:.0%} of the rain, within 1 step",
        f"Whoever sleeps in it is rested after {hc['sleep'] / better:.1f} hours and gains {hc['night'] * better:.0f} energy" if state > 0.95 and houses.dry(world, (y, x)) > 0.95 else "Nobody sleeps as well in it while it is wet" if state > 0.95 else "Would do more good if it were repaired",
        "Built by a master" if quality > 0.75 else "Well built" if quality > 0.4 else "Simply built",
        f"Protects {_names(inside)} right now" if inside else "Nobody is in it right now",
        f"Gone in about {_days(world, state / wear)} without repairs" if wear > 0 else "Doesn't wear out",
    ]
    if joined := len(houses.beside(world, x, y)):
        facts.append(f"Stands beside {joined} other house{'s' if joined > 1 else ''}")
    return {"title": "House being built" if begun else "House", "facts": [*facts, *by("Built")], "bars": [_bar("Built", part) if begun else _bar("Condition", state), *([_bar("Food in it", stores.fills(world, (x, y)))] if (x, y) in world.stores else [])]}


def _deer(world, d) -> dict:
    dc = world.cfg["deer"]
    if not d.alive:
        return {"title": f"{d.id}, dead", "facts": remains(world, d)}
    herd = sum(o.alive and o.herd == d.herd for o in world.deer.values())
    return {"title": f"{d.id}, {'young Mellow' if size(world, d) < YOUNG else 'Mellow'}", "facts": [
        f"{d.doing.capitalize()}, in a herd of {herd}" if herd > 1 else f"{d.doing.capitalize()}, alone",
        f"{in_days(world, world.tick - d.born)} days old, would give {meat(world, d):.1f} meat",
        f"Health {d.health:.0%}, breath {d.breath:.0%}, stomach {d.fed:.0%} full",
        *([f"Hit by {_names(d.hunters)}"] if d.hunters else []),
    ]}


def snarl_doing(world, w) -> str:
    """What a Snarl does, for whoever watches: while it is after somebody, whom, and whether it has got there."""
    prey = find_prey(world, world.packs[w.pack]["prey"]) if w.alive and w.doing == COMING else None
    if prey is None:
        return "hunting" if w.doing == COMING else w.doing
    return f"{'attacking' if distance(world, w.x, w.y, prey.x, prey.y) <= 1 else 'hunting'} {prey.id}"


def _wolf(world, w) -> dict:
    if not w.alive:
        return {"title": f"{w.id}, dead", "facts": remains(world, w)}
    doing = snarl_doing(world, w)
    pack, n = world.packs[w.pack], sum(o.alive and o.pack == w.pack for o in world.wolves.values())
    return {"title": f"{w.id}, Snarl", "facts": [
        f"{doing[0].upper()}{doing[1:]}, {f'in a pack of {n}' if n > 1 else 'alone'}",
        f"After {pack['prey']}" if pack["prey"] and pack["prey"] not in doing else "Hungry: hunts from dusk to dawn" if w.fed < world.cfg["wolves"]["hungry"] else "Not hungry",
        f"{in_days(world, world.tick - w.born)} days old",
        f"Health {w.health:.0%}, breath {w.breath:.0%}, stomach {w.fed:.0%} full",
        *([f"Hit by {_names(w.hunters)}"] if w.hunters else []),
    ]}


def monster_doing(world, m) -> str:
    """What the monster does, for whoever watches."""
    if m.doing == AFTER:
        return f"going after {m.after}" if m.after else WALKING
    return {WALKING: f"crossing the land to the {m.side}", LEAVING: "making off", WAITING: "held up by fire"}.get(m.doing, m.doing)


def _monster(world, m) -> dict:
    if not m.alive:
        return {"title": "The monster, dead", "facts": remains(world, m)}
    doing = monster_doing(world, m)
    return {"title": "The monster", "facts": [
        f"{doing[0].upper()}{doing[1:]}",
        f"Has been here for {_days(world, world.tick - m.came)}",
        f"Health {m.health:.0%}" + ("; badly wounded, it only wants to get away" if m.leaving and m.health < world.cfg["monster"]["gives_up"] else ""),
        *([f"Hit by {_names(m.hunters)}"] if m.hunters else []),
    ]}


def _names(ids: list) -> str:
    return ids[0] if len(ids) == 1 else ", ".join(ids[:-1]) + " and " + ids[-1]


def _days(world, ticks: float) -> str:
    days = in_days(world, ticks)
    return f"{days} days" if days >= 0.1 else f"{ticks:.0f} ticks"

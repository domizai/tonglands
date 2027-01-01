"""What an agent perceives, as compact JSON for its prompt.

Things it can act on get short ids (f1 food, w1 water, x1 fire, or another being's id),
so the model can name a target without coordinates. Directions are compass points from
the agent, distances in steps, both measured the short way around the wrapping map.
The body's situation is stated plainly ("you are in deep water"); internal states are not.
"""

import math

import numpy as np

from ..materials import FUNGI, POISONOUS, Mat, Veg
from ..noise import blur
from ..systems.campfires import cold_fires, dry_in, fire_warmth, too_wet, visible_fires
from ..systems.deer import YOUNG, meat, size
from ..systems.monster import AFTER, LOOKS, LEAVING, WAITING, WALKING, in_sight as sees_it
from ..systems.wolves import pack_living
from ..systems.fish import density
from ..systems.plants import WOOD_SHARE, can_sow
from ..systems.houses import BEGUN, around, called, dry, flooded, listed, needs
from ..systems.shelters import protection
from ..systems.structures import BRIDGE, NAMES, kind_at
from .body import WEARS, appetite, ability, cold_drain, compass, felt_temperature, figure, fills, in_days, looks, maturity, not_ready_because, not_yet, signs_of_death, steps, water_at, wrap_delta
from ..systems.seasons import ICE_CARRIES, gives_way, ice_opens, on_ice, season, snow_share, snows, thin, too_thick, until_winter
from . import ablaze, boats, calls, goals, pots, swimming, tiredness, ways
from .axes import pieces
from .character import feelings, in_words
from .condense import condense
from .horizon import far_away
from .knowledge import MONSTER, in_hours, known, lesson_facts, meals, to_pass_on
from .sight import by_day, lit, now
from .materials import within
from .names import everybody
from .notes import in_mind, notebook_facts
from .places import seen_places
from .relations import history

FOOD_NAMES = {
    Veg.BERRY: "berry bush",
    Veg.FRUIT_TREE: "fruit tree",
    Veg.GRAIN: "wild grain",
    Veg.ROOTS: "roots",
    Veg.MUSHROOM: "pink mushrooms",
    Veg.TOADSTOOL: "white mushrooms with red dots",
}

FROM_PLANTS = {"grain": "grain", "berries": "berry", "fruit": "fruit_tree", "roots": "roots"}  # food that can be planted, and what grows from it
SEED_NAMES = {"grain": "grain seeds", "berry": "berry seeds", "fruit_tree": "fruit seeds", "roots": "root seeds"}


def shelter_state(s: float) -> str:
    if s < 0.35:
        return "weak, lets in most cold and rain"
    if s < 0.7:
        return "half closed"
    return "mostly closed" if s < 0.95 else "solid"


def _goods(being) -> list[dict]:
    """Seeds, wood, metal and tools."""
    wood = [{"kind": "wood", "amount": being.wood}] if being.wood else []
    wood += [{"kind": "spear", "amount": being.spears}] if being.spears else []
    wood += [{"kind": "axe", "amount": 1, "good_for": f"about {being.axe} tree{'s' if being.axe > 1 else ''}"}] if being.axe else []
    wood += [{"kind": "pickaxe", "amount": 1, "good_for": f"breaking stone about {being.pickaxe} time{'s' if being.pickaxe > 1 else ''}"}] if being.pickaxe else []
    wood += [{"kind": "bow", "amount": 1}] if being.bow else []
    wood += [{"kind": "arrows", "amount": being.arrows}] if being.arrows else []
    wood += [{"kind": "metal", "amount": being.metal}] if being.metal else []
    wood += [{"kind": "clay", "amount": being.clay}] if being.clay else []
    wood += [{"kind": "stone", "amount": being.stone}] if being.stone else []
    wood += [{"kind": "pot", "id": p["id"], "holds": pots.holds_words(p)} for p in being.pots]
    return wood + [{"kind": SEED_NAMES[s], "amount": being.seed_count(s)} for s in being.seeds if being.seed_count(s)]


def kinds_carried(being) -> list[str]:
    return list(dict.fromkeys(i["kind"] for i in being.carrying + _goods(being)))


def lot_words(amount: float, kind: str) -> str:
    if kind == "arrows" and int(amount) == 1:
        return "1 arrow"
    return f"{int(amount)} {kind}" if kind in ("wood", "spear", *WEARS, "metal", "clay", "stone", "arrows", "pot") or kind.endswith("seeds") else f"{amount:.2f} {kind}"


def fish_words(density: float) -> str:
    return "none" if density < 0.05 else "few" if density < 0.35 else "some" if density < 0.65 else "many"


def soil_words(moisture: float) -> str:
    return "dry" if moisture < 0.2 else "moist" if moisture < 0.6 else "wet"


POOR, RICH = 0.35, 0.8  # most soil has 0.6 to 0.8. A field gets poor if it is harvested every day; rich is up to a quarter of the land, and what has just burnt


def soil_at(world, x: int, y: int) -> str:
    """What one sees of the soil in a cell. That it is as good as usual isn't worth a word; why it is not, one has to know (farming)."""
    fertility = float(world.fertility[y % world.h, x % world.w])
    return soil_words(float(world.moisture[y % world.h, x % world.w])) + (", poor" if fertility < POOR else ", rich" if fertility > RICH else "")


def _growth(g: float) -> str:
    if g < 0.33:
        return "sprouting"
    if g < 0.75:
        return "half grown"
    return "almost grown" if g < 1.0 else "grown, no food on it yet"


def _amount(food: float) -> str:
    if food < 0.2:
        return "a little"
    if food < 0.6:
        return "some"
    return "plenty"


def _time_words(t: float) -> str:
    hour = t * 24
    if hour < 5 or hour >= 21:
        return "night"
    if hour < 8:
        return "dawn"
    if hour < 12:
        return "morning"
    if hour < 17:
        return "afternoon"
    return "evening"


def _temperature_words(c: float) -> str:
    if c < 0:
        return "freezing"
    if c < 8:
        return "cold"
    if c < 18:
        return "mild"
    if c < 26:
        return "warm"
    return "hot"


def _enough_for(world, agent) -> dict:
    """What the energy number is worth, as a plain fact: thoughts left after the current one,
    going by the size of the last. Without it a small model calls any number "high"."""
    cost = agent.last_tokens * world.cfg["agents"]["energy_per_token"]
    if cost <= 0:
        return {}  # thinking is free
    left = int(agent.energy / cost) - 1
    if left < 1:
        return {"energy_lasts_for": "no more thoughts after this one"}
    return {"energy_lasts_for": f"about {left} more thought{'s' if left > 1 else ''}"}


def in_sight(world, agent) -> set[str]:
    """What is around, roughly: beings by name, everything else by kind. For noticing something new on a walk."""
    out = set()
    for s in perceive(world, agent)[0]["seen"]:
        kind = s["kind"].split(",")[0].removeprefix("planted ")
        out.add(s["id"] if kind == "being" else "water" if kind.endswith("water") else kind)
    return out


def _hungry_children(world, agent, visible) -> list[str]:
    """What a parent can see of its own: a child that will soon have nothing left. What it does about it is up to it."""
    warning, out = world.cfg["agents"]["child_hunger"], []
    for i in agent.children:
        child = world.agents.get(i)
        if child is None or not child.alive or not child.calls or maturity(world, child) >= 1 or not visible(child.x, child.y):
            continue
        cost = child.last_tokens * world.cfg["agents"]["energy_per_token"]
        left = int(child.energy / cost) if cost > 0 else warning
        if left < warning:
            out.append(f"your child {i} has energy for only about {max(1, left)} more thought{'s' if left > 1 else ''}")
    return out


def thoughts_left(world, agent) -> int | None:
    """How many more thoughts its energy pays for, if they are so few that it is told; None if there are enough."""
    ac = world.cfg["agents"]
    cost = agent.last_tokens * ac["energy_per_token"]
    left = int(agent.energy / cost) - 1 if cost > 0 else ac["hunger_warning"]
    return left if left < ac["hunger_warning"] else None


def _hunger(world, agent) -> list[str]:
    """Close to starving, the plain facts: how near death is, and what the food at hand would change.
    A number among many others is overlooked: agents starved with fruit in their hands."""
    left = thoughts_left(world, agent)
    if left is None:
        return []
    return ["you are starving: you die after this thought unless you eat now" if left < 1 else f"you are starving: you die in {left + 1} thoughts unless you eat"] + _own_food(world, agent)


def _hungry(world, agent) -> list[str]:
    """Before that: what its stomach tells it. With fifteen thoughts left they ate no more often than with fifty, and those who had no food with them
    had too little time to find some."""
    ac = world.cfg["agents"]
    cost = agent.last_tokens * ac["energy_per_token"]
    left = int(agent.energy / cost) - 1 if cost > 0 else ac["hungry"]
    return [f"you are hungry: your energy lasts for about {left} more thoughts"] + _own_food(world, agent) if left < ac["hungry"] else []


LARDER = 12  # steps to a shelter of which one is reminded what it held


def _own_food(world, agent) -> list[str]:
    """To one who is hungry: what it has to eat, in its hands, in its own pots at hand and in a shelter near by, and what a meal of it gives.
    Whoever doesn't know mushrooms only hears that they can be eaten, of either kind: neither that they give energy, which was a lie about the
    poisonous ones, nor that there is anything to know. Whoever does know them isn't told of the poisonous ones at all."""
    ac, knows = world.cfg["agents"], "mushrooms" in known(world.cfg, agent)
    cost = agent.last_tokens * ac["energy_per_token"]

    def meal(items: list[dict]) -> str | None:
        if (best := pots.meal_of(items, knows)) is None:
            return None
        kind, much, sure = best
        if not sure:
            return f"{much:.2f} {kind}, which you can eat"
        gives = min(ac["meal"], much) * fills(world.cfg, kind)
        return f"{min(ac['meal'], much):.2f} {kind}: eating it gives you {round(gives)} energy, enough for {max(1, int(gives / cost))} more thoughts"

    out = [f"you carry {what}"] if (what := meal(agent.carrying)) else []
    for pot in pots.within_reach(world, agent):
        mine = pot in agent.pots
        if (mine or pot.get("owner") == agent.id) and (what := meal(pot["holds"])):
            out.append(f"{pot['id']}, {'which you carry' if mine else 'your pot beside you'}, holds {what}")
    larders = []
    for p in agent.places:
        d = wrap_delta(world, agent.x, agent.y, p["x"], p["y"])
        held = [part for part in (p.get("held") or "").split(", ") if any(part.endswith(k) for k in pots.FOODS) and not (knows and part.endswith(POISONOUS))]
        if held and steps(*d) <= LARDER:
            where = "where you are" if steps(*d) <= 1 else f"{steps(*d)} steps {compass(*d)}"
            larders.append((steps(*d), f"{p['name']}, {where}, held {' and '.join(held)} when you were last there"))
    return out + [words for _, words in sorted(larders)[:1]]


def _well_fed(world, agent) -> list[str]:
    """The opposite, just as plain. Without it, whoever has plenty goes on eating as if they were starving."""
    ac = world.cfg["agents"]
    cost = agent.last_tokens * ac["energy_per_token"]
    left = int(agent.energy / cost) - 1 if cost > 0 else 0
    if appetite(world, agent) <= 0:
        return ["you are full: you can't eat anything now" + (f", and your energy lasts for about {left} more thoughts" if left > 0 else "")]
    return [f"you are well fed and not hungry: even if you eat nothing, your energy lasts for about {left} more thoughts"] if 0 < ac["well_fed"] <= left else []


def _lie_of_the_land(world) -> np.ndarray:
    """How much higher each cell is than the land around it, in layers; below 0 it is lower."""
    return world.elev - blur(world.elev, 4)


HOLLOW, HIGH = -0.1, 0.25  # in layers
HOLLOW_NEAR = 12           # steps to one that is worth naming


def _where_to_sow(world, agent, visible) -> tuple[str, tuple | None]:
    """What one sees before sowing: how moist and how good the soil is here and how the land lies, and the deepest hollow near by, if this is none.
    What that is good for, one has to know (farming)."""
    lie = _lie_of_the_land(world)
    here = float(lie[agent.y, agent.x])
    soil = soil_at(world, agent.x, agent.y).replace(", ", " and ")
    fact = f"the soil here is {soil}" + ("," if " and " in soil and not HOLLOW <= here <= HIGH else "") + (" and you stand in a hollow" if here < HOLLOW else " and you stand higher than the land around" if here > HIGH else "")
    if here < HOLLOW:
        return fact, None
    ys, xs = np.nonzero(lie < HOLLOW)
    away = lambda x, y: steps(*wrap_delta(world, agent.x, agent.y, x, y))
    # The deeper the better, but a step further has to be worth it.
    best = sorted((float(lie[y, x]) + 0.02 * away(x, y), x, y) for y, x in zip(ys.tolist(), xs.tolist()) if away(x, y) <= HOLLOW_NEAR)
    return fact, next(((x, y) for _, x, y in best if visible(x, y) and can_sow(world, x, y, clear_grass=True)), None)


def _food_of_others(world, agent, visible) -> list[str]:
    """To one who starves: who in sight carries food. It stands among all they carry too, where it is overlooked."""
    poison = {POISONOUS} if "mushrooms" in known(world.cfg, agent) else set()
    near = []
    for other in world.agents.values():
        if other is agent or not other.alive or not visible(other.x, other.y):
            continue
        food = list(dict.fromkeys(i["kind"] for i in other.carrying if i["kind"] not in poison))
        if food:
            d = steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y))
            near.append((d, other.id, f"{other.id}, {d} step{'s' if d != 1 else ''} away, carries {' and '.join(food)}"))
    return [words for _, _, words in sorted(near)[:3]]


CARRION = 10  # steps


def _carcasses(seen: list[dict]) -> list[str]:
    """To one who starves: the nearest dead animal with meat on it, if it isn't within reach. In the list it is one thing among many."""
    near = min((s for s in seen if s.get("meat", 0) >= 0.3 and 1 < s["dist"] <= CARRION), key=lambda s: s["dist"], default=None)
    return [f"{near['id']}, {near['dist']} steps away, is a {near['kind']} with {near['meat']} meat on it{_way(near)}"] if near else []


def _way(s: dict) -> str:
    """Behind what is said of something it sees: the way there, if it isn't simply as far as it looks."""
    return f"; {s['way']}" if "way" in s else ""


def _food_at_hand(world, agent, seen: list[dict], targets: dict, starving: bool) -> str:
    """What there is to eat within a step. With bare ids, some starved on crumbs of roots with a dead Snarl beside them: so it says
    what each is, and to those who starve what one meal of it gives them."""
    ac, out = world.cfg["agents"], []
    for s in seen:
        if s["dist"] > 1 or not (s["id"].startswith("f") or s.get("meat", 0) >= 0.05):
            continue
        what, much, kind = s["kind"].split(",")[0], None, ""
        if "meat" in s:
            what, much = f"meat of a {what}", s["meat"]
        elif targets[s["id"]][0] == "lying":  # food3
            thing = world.lying[s["id"]]
            much, kind = None if "mushrooms" in thing["kind"] else thing["amount"], thing["kind"]
        else:
            _, x, y = targets[s["id"]]
            species = world.veg[y, x]
            kind = "grain" if species == Veg.GRAIN else ""
            if species not in FUNGI:  # what those do to one, one has to know
                ys, xs = np.arange(agent.y - 1, agent.y + 2) % world.h, np.arange(agent.x - 1, agent.x + 2) % world.w
                around = np.ix_(ys, xs)
                much = float(world.food[around][world.veg[around] == species].sum())  # one bite takes from all of a kind
        gives = min(ac["meal"], much) * fills(world.cfg, kind) if starving and much is not None else 0
        out.append(f"{s['id']} ({what}" + (f", one meal of it gives you about {max(50, round(gives / 50) * 50)} energy" if gives > 0 else "") + ")")
    return f"food within reach: {', '.join(out)}" if out else ""


def _of_its_life(world, agent) -> list[str]:
    """How much of a life is behind it, as facts: what to make of the rest is up to it. It hears how long beings live, not how long it will.
    That it has no children comes later: said from the start, in every thought, it would sound like being told to have some."""
    lc, usual, age = world.cfg["life"], world.cfg["genes"]["lifespan"]["mean"], agent.age(world)
    if "lifespan" not in agent.genome or maturity(world, agent) < 1:
        return []
    out = [f"you are {in_days(world, age):g} days old; beings live for about {in_hours(world.cfg, usual)}"] if lc["lifespan_fact"] else []
    if lc["childless_fact"] and age >= lc["childless_fact"] * usual and not agent.children:
        out.append("you have no children")
    return out


def perceive(world, agent) -> tuple[dict, dict]:
    """Returns (perception for the prompt, targets: id -> what it points at)."""
    ac = world.cfg["agents"]
    r = by_day(world, agent)
    offs = np.arange(-r, r + 1)
    ys = (agent.y + offs) % world.h
    xs = (agent.x + offs) % world.w
    oy, ox = np.meshgrid(offs, offs, indexing="ij")
    dist = np.maximum(np.abs(oy), np.abs(ox))
    window = np.ix_(ys, xs)
    # In the dark, only what is close or lit by a fire. Fires themselves show from as far as by day, and further.
    dim = now(world, agent)
    view = (dist <= dim) | lit(world, ys, xs) if dim < r else dist <= r

    def visible(x: int, y: int) -> bool:
        dx, dy = wrap_delta(world, agent.x, agent.y, x, y)
        return steps(dx, dy) <= r and bool(view[dy + r, dx + r])

    # Among things equally far away, a fixed scatter over the map decides which comes first. Going
    # row by row would always name the north-west first, and small models take what comes first.
    near = dist + ((ys[:, None] * 19349663) ^ (xs[None, :] * 73856093)) % 997 / 1000.0
    targets: dict = {}
    seen = []

    # Food: the nearest plants bearing food.
    food = world.food[window]
    veg = world.veg[window]
    tended = world.tended[window]
    is_food = (food > ac["min_food"]) & np.isin(veg, list(FOOD_NAMES)) & view
    knows_fungi = "mushrooms" in known(world.cfg, agent)
    order = np.argsort(near[is_food])[: int(ac["max_seen"])]
    fy, fx = np.nonzero(is_food)
    for n, i in enumerate(order, start=1):
        dy, dx = int(oy[fy[i], fx[i]]), int(ox[fy[i], fx[i]])
        tid = f"f{n}"
        targets[tid] = ("plant", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        seen.append({
            "id": tid,
            "kind": FOOD_NAMES[v := Veg(int(veg[fy[i], fx[i]]))] + ((", poisonous" if v == Veg.TOADSTOOL else ", good to eat") if knows_fungi and v in FUNGI else ""),
            "dir": compass(dx, dy),
            "dist": steps(dx, dy),
            "food": _amount(float(food[fy[i], fx[i]])),
            **({"planted": True, "soil": soil_at(world, agent.x + dx, agent.y + dy)} if tended[fy[i], fx[i]] > 0 else {}),
        })

    # Sown plants that bear nothing yet: the nearest few, so a planter can see its work grow.
    sown = (tended > 0) & ~is_food & np.isin(veg, list(FOOD_NAMES)) & view
    py, px = np.nonzero(sown)
    for n, i in enumerate(np.argsort(near[sown])[:2], start=1):
        dy, dx = int(oy[py[i], px[i]]), int(ox[py[i], px[i]])
        targets[f"p{n}"] = ("plant", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        seen.append({
            "id": f"p{n}",
            "kind": f"planted {FOOD_NAMES[Veg(int(veg[py[i], px[i]]))].removeprefix('wild ')}",
            "dir": compass(dx, dy),
            "dist": steps(dx, dy),
            "growth": _growth(float(world.growth[window][py[i], px[i]])),
            "soil": soil_at(world, agent.x + dx, agent.y + dy),
        })

    # The nearest tree with wood on it, and the nearest shelters.
    grown = (world.growth[window] >= (WOOD_SHARE if agent.axe else 2 * WOOD_SHARE)) & (dist > 0) & view  # by hand the last piece stays on it
    trees, bare = (veg == Veg.TREE) & grown, ""
    if not trees.any():  # then a fruit tree that bears nothing: they would not know of it, as only food is shown above
        trees, bare = (veg == Veg.FRUIT_TREE) & grown & ~is_food & (tended <= 0), "fruit "
    if trees.any():
        ty, tx = np.nonzero(trees)
        i = int(np.argmin(near[trees]))
        dy, dx = int(oy[ty[i], tx[i]]), int(ox[ty[i], tx[i]])
        targets["t1"] = ("plant", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        seen.append({"id": "t1", "kind": f"{bare}tree, gives wood", "dir": compass(dx, dy), "dist": steps(dx, dy), "wood": pieces(world, *targets["t1"][1:], agent.axe)})
    built = world.shelter[window] * view
    hy, hx = np.nonzero(built > 0)
    for n, i in enumerate(np.argsort(near[built > 0])[:2], start=1):
        dy, dx = int(oy[hy[i], hx[i]]), int(ox[hy[i], hx[i]])
        targets[f"s{n}"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        from . import stores  # it needs this file

        site = tuple(int(c) for c in targets[f"s{n}"][1:])
        inside = {} if steps(dx, dy) > 2 else {"holds": stores.state_words(world, site)} if "shelters" in known(world.cfg, agent) or world.stores.get(site) else {}
        begun = world.house[site[1], site[0]] == BEGUN
        state = f"it still takes {listed(needs(world, *site))}" if begun else shelter_state(float(built[hy[i], hx[i]])) + (", water stands in it" if float(dry(world, site[::-1])) < 0.95 else "")
        seen.append({"id": f"s{n}", "kind": called(world, *site), "dir": compass(dx, dy), "dist": steps(dx, dy), "state": state, **inside})

    built = world.structure[window] * view
    if built.any():
        by, bx = np.nonzero(built)
        i = int(np.argmin(near[built > 0]))
        dy, dx = int(oy[by[i], bx[i]]), int(ox[by[i], bx[i]])
        targets["b1"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        seen.append({"id": "b1", "kind": NAMES[int(built[by[i], bx[i]])], "dir": compass(dx, dy), "dist": steps(dx, dy)})

    ditch = (world.top[window] > 0) & view
    if ditch.any():
        gy, gx = np.nonzero(ditch)
        i = int(np.argmin(near[ditch]))
        dy, dx = int(oy[gy[i], gx[i]]), int(ox[gy[i], gx[i]])
        targets["d1"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        full = world.water[window][gy[i], gx[i]] > world.cfg["water"]["wet_depth"]
        seen.append({"id": "d1", "kind": "ditch", "dir": compass(dx, dy), "dist": steps(dx, dy), "state": "with water" if full else "dry"})

    # Water: the nearest standing water.
    water = world.water[window]
    frozen = world.ice[window] >= ICE_CARRIES
    wet = (water > world.cfg["water"]["wet_depth"]) & (dist > 0) & view
    if (wet & ~frozen).any():  # open water, if there is any
        wet &= ~frozen
    if wet.any():
        wy, wx = np.nonzero(wet)
        i = int(np.argmin(near[wy, wx]))
        dy, dx = int(oy[wy[i], wx[i]]), int(ox[wy[i], wx[i]])
        targets["w1"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        deep = water[wy[i], wx[i]] > ac["deep_water"]
        iced = bool(frozen[wy[i], wx[i]])
        w1 = {"id": "w1", "kind": "frozen water" if iced else "deep water" if deep else "shallow water", "dir": compass(dx, dy), "dist": steps(dx, dy)}
        if iced:
            w1["ice"] = ("it is melting and thin; " if gives_way(world, agent.x + dx, agent.y + dy) else "") + "you can walk on it; " + ("too thick to fish through it or to take water" if too_thick(world, agent.x + dx, agent.y + dy) else "thin enough to fish through it and to take water")
        seen.append(w1)
        # Fish: in that water, or in the nearest that is deep enough.
        fishy = (water >= world.cfg["fish"]["min_depth"]) & (dist > 0) & view & (world.ice[window] < ice_opens(world))
        if fishy.any():
            fy2, fx2 = np.nonzero(fishy)
            j = int(np.argmin(near[fishy]))
            dy, dx = int(oy[fy2[j], fx2[j]]), int(ox[fy2[j], fx2[j]])
            x, y = (agent.x + dx) % world.w, (agent.y + dy) % world.h
            amount = fish_words(density(world, x, y))
            if targets["w1"] == ("cell", x, y):
                w1["fish"] = amount
            else:
                targets["w2"] = ("cell", x, y)
                seen.append({"id": "w2", "kind": "deeper water under thin ice" if on_ice(world, x, y) else "deeper water", "dir": compass(dx, dy), "dist": steps(dx, dy), "fish": amount})

    # The nearest campfire; at night they can be seen from far away.
    for d, x, y in visible_fires(world, agent.x, agent.y, r)[:1]:
        targets["c1"] = ("cell", x, y)
        left = float(world.campfire[y, x])
        burns = "goes out soon" if left < 60 else "burns low" if left < 200 else "burns well"
        if d <= r and world.damp[y, x] >= 0.5:
            burns += "; wet, and may soon go out" if world.rain[y, x] > 0 else "; wet, but drying"
        seen.append({"id": "c1", "kind": "campfire", "dir": compass(*wrap_delta(world, agent.x, agent.y, x, y)), "dist": d, "state": burns})
    # And the nearest that the rain has put out, with wood left in it.
    for d, x, y in [f for f in cold_fires(world, agent.x, agent.y, r) if visible(f[1], f[2])][:1]:
        targets["c2"] = ("cell", x, y)
        wet = f"too wet to light, for about {dry_in(world, x, y)} ticks without rain" if too_wet(world, x, y) else "dry enough to be lit again"
        seen.append({"id": "c2", "kind": "cold fireplace", "dir": compass(*wrap_delta(world, agent.x, agent.y, x, y)), "dist": d, "state": wet})

    # Fire: the nearest burning ground.
    burning = world.burning[window] & (dist > 0)
    if burning.any():
        by, bx = np.nonzero(burning)
        i = int(np.argmin(near[by, bx]))
        dy, dx = int(oy[by[i], bx[i]]), int(ox[by[i], bx[i]])
        targets["x1"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        seen.append({"id": "x1", "kind": "wildfire", "dir": compass(dx, dy), "dist": steps(dx, dy), "size": int(burning.sum())})

    # Deer: the nearest living ones, and dead ones with meat on them.
    herd = sorted((d for d in ((steps(*wrap_delta(world, agent.x, agent.y, o.x, o.y)), o.number, o) for o in world.deer.values()) if visible(d[2].x, d[2].y)))
    alive = [d for d in herd if d[2].alive]
    for d, _, deer in alive[: int(ac["max_deer"])] + [d for d in herd if not d[2].alive][:2]:
        targets[deer.id] = ("animal", deer.x, deer.y, deer.id)
        seen.append({
            "id": deer.id,
            "kind": "Mellow" if deer.alive else "dead Mellow",
            "dir": compass(*wrap_delta(world, agent.x, agent.y, deer.x, deer.y)),
            "dist": d,
            **({"doing": _deer_doing(deer)} if deer.alive else {"meat": round(deer.food, 1)}),
            **({"looks": looks_like} if deer.alive and (looks_like := _of_a_mellow(world, deer)) else {}),
            **({"herd": f"{len(alive)} in sight"} if deer.alive and deer is alive[0][2] and len(alive) > 1 else {}),
        })

    # Wolves the same way.
    pack = sorted((d for d in ((steps(*wrap_delta(world, agent.x, agent.y, o.x, o.y)), o.number, o) for o in world.wolves.values()) if visible(d[2].x, d[2].y)))
    awake = [d for d in pack if d[2].alive]
    for d, _, wolf in awake[: int(ac["max_wolves"])] + [d for d in pack if not d[2].alive][:1]:
        targets[wolf.id] = ("animal", wolf.x, wolf.y, wolf.id)
        seen.append({
            "id": wolf.id,
            "kind": "Snarl" if wolf.alive else "dead Snarl",
            "dir": compass(*wrap_delta(world, agent.x, agent.y, wolf.x, wolf.y)),
            "dist": d,
            **({"doing": _wolf_doing(world, wolf, agent)} if wolf.alive else {"meat": round(wolf.food, 1)}),
            **({"pack": f"{len(awake)} in sight"} if wolf.alive and wolf is awake[0][2] and len(awake) > 1 else {}),
        })

    # Something huge. Whoever has heard of the monster knows what it is.
    for huge in world.monsters.values():
        if not (sees_it(world, agent, huge) if huge.alive else visible(huge.x, huge.y)):
            continue
        targets[huge.id] = ("animal", huge.x, huge.y, huge.id)
        kind = f"the monster, {LOOKS}" if MONSTER in known(world.cfg, agent) else LOOKS
        seen.append({
            "id": huge.id,
            "kind": kind if huge.alive else f"dead: {kind}",
            "dir": compass(*(way := wrap_delta(world, agent.x, agent.y, huge.x, huge.y))),
            "dist": steps(*way),
            **({"doing": _huge_doing(huge, agent)} if huge.alive else {"meat": round(huge.food, 1)}),
        })

    # Rowboats: the nearest two, but for its own.
    near_boats = sorted((steps(*wrap_delta(world, agent.x, agent.y, b["x"], b["y"])), i) for i, b in world.boats.items() if i != agent.boat and visible(b["x"], b["y"]))
    for d, i in near_boats[:2]:
        b = world.boats[i]
        targets[i] = ("cell", b["x"], b["y"])
        seen.append({"id": i, "kind": "rowboat", "dir": compass(*wrap_delta(world, agent.x, agent.y, b["x"], b["y"])), "dist": d, "state": f"{b['in']} sits in it" if b["in"] else f"empty, {boats.words(b)}" + ("" if boats.floats(world, b["x"], b["y"]) else ", aground"), **({"whose": "yours"} if agent.id in b["by"] else {"whose": f"{b['by'][0]}'s"} if b["by"] else {})})

    # Spears on the ground: the nearest two.
    lying = sorted((steps(*wrap_delta(world, agent.x, agent.y, s["x"], s["y"])), s["id"]) for s in world.spears.values())
    for d, sid in [s for s in lying if visible(world.spears[s[1]]["x"], world.spears[s[1]]["y"])][:2]:
        s = world.spears[sid]
        targets[sid] = ("spear", s["x"], s["y"], sid)
        seen.append({"id": sid, "kind": "spear on the ground", "dir": compass(*wrap_delta(world, agent.x, agent.y, s["x"], s["y"])), "dist": d})

    # What the dead have left, and metal: tools first, or a heap of food would hide an axe, then what is nearest.
    lying = sorted((t["kind"] not in (*WEARS, "metal", "pot"), steps(*wrap_delta(world, agent.x, agent.y, t["x"], t["y"])), i) for i, t in world.lying.items() if visible(t["x"], t["y"]))
    for _, d, i in lying[:5]:
        t = world.lying[i]
        targets[i] = ("lying", t["x"], t["y"], i)
        if t["kind"] == "pot":
            whose = "yours" if t.get("owner") == agent.id else f"{t['owner']}'s" if t.get("owner") else "nobody's"
            seen.append({"id": i, "kind": "clay pot", "dir": compass(*wrap_delta(world, agent.x, agent.y, t["x"], t["y"])), "dist": d, "whose": whose, **({"holds": pots.state_words(world, t)} if d <= 2 else {})})
            continue
        seen.append({"id": i, "kind": f"{t['kind']} on the ground", "dir": compass(*wrap_delta(world, agent.x, agent.y, t["x"], t["y"])), "dist": d, **({} if t["kind"] in WEARS else {"amount": round(t["amount"], 1)})})

    # The nearest rock with metal in it. What it is good for, one has to know.
    deep = np.minimum(world.top[window], world.depth - 1).astype(np.intp)
    rock = (np.take_along_axis(world.under[:, window[0], window[1]], deep[None], axis=0)[0] == Mat.ORE) & (world.top[window] < world.cfg["ground"]["max_depth"]) & (world.water[window] <= ac["deep_water"]) & view
    if rock.any():
        ry, rx = np.nonzero(rock)
        i = int(np.argmin(near[rock]))
        dy, dx = int(oy[ry[i], rx[i]]), int(ox[ry[i], rx[i]])
        targets["m1"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        knows = "metal and axes" in known(world.cfg, agent)
        seen.append({"id": "m1", "kind": "reddish rock with metal in it" if knows else "reddish rock", "dir": compass(dx, dy), "dist": steps(dx, dy)})

    # And the nearest clay.
    clay = (np.take_along_axis(world.under[:, window[0], window[1]], deep[None], axis=0)[0] == Mat.CLAY) & (world.top[window] < world.cfg["ground"]["max_depth"]) & (world.water[window] <= ac["deep_water"]) & (world.tended[window] <= 0) & (dist > 0) & view
    if clay.any():
        cy, cx = np.nonzero(clay)
        i = int(np.argmin(near[clay]))
        dy, dx = int(oy[cy[i], cx[i]]), int(ox[cy[i], cx[i]])
        targets["k1"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        seen.append({"id": "k1", "kind": "patch of clay", "dir": compass(dx, dy), "dist": steps(dx, dy)})

    # And the nearest bare rock. That it takes a pickaxe, one has to know or to try.
    bare = (np.take_along_axis(world.under[:, window[0], window[1]], deep[None], axis=0)[0] == Mat.STONE) & (world.top[window] < world.cfg["ground"]["max_depth"]) & (world.water[window] <= ac["deep_water"]) & (dist > 0) & view
    if bare.any():
        by, bx = np.nonzero(bare)
        i = int(np.argmin(near[bare]))
        dy, dx = int(oy[by[i], bx[i]]), int(ox[by[i], bx[i]])
        targets["r1"] = ("cell", (agent.x + dx) % world.w, (agent.y + dy) % world.h)
        seen.append({"id": "r1", "kind": "bare rock", "dir": compass(dx, dy), "dist": steps(dx, dy)})

    # Other beings, alive or not, in another order for every thought: small models take what comes first,
    # and by birth that would always be the oldest. The dice are its own, so that looking changes nothing in the world.
    others = [a for a in world.agents.values() if a.id != agent.id]
    dice = np.random.default_rng([world.cfg["world"]["seed"], world.tick, *agent.id.encode()])
    for other in (others[i] for i in dice.permutation(len(others))):
        dx, dy = wrap_delta(world, agent.x, agent.y, other.x, other.y)
        if not visible(other.x, other.y):
            continue
        targets[other.id] = ("agent", other.id)
        seen.append({
            "id": other.id,
            "kind": "being",
            "dir": compass(dx, dy),
            "dist": steps(dx, dy),
            "doing": _doing(world, other),
            **({"calls_for_help": c["need"]} if (c := calls.standing(world, other)) else {}),
            **({"looks": ", ".join([looks(world, other), *(figure(world, other) if ac["see_looks"] else [])])} if other.alive else {}),
            **({"carries": kinds_carried(other)} if kinds_carried(other) else {}),
            **({"family": "your parent"} if other.id in agent.parents else {}),
            **({"family": "your child"} if other.id in agent.children else {}),
            **({"history": past} if (past := history(agent, other.id)) else {}),
        })

    land = ways.look(world, agent)
    ways.mark(land, seen, targets)

    # The body's situation, stated plainly. No hints at what it is too young for.
    young = not_yet(world, agent)
    situation = _hunger(world, agent)
    starving = bool(situation)
    if starving:
        situation += _food_of_others(world, agent, visible) + _carcasses(seen)
    else:
        situation += _hungry(world, agent) or _well_fed(world, agent)
    situation += tiredness.facts(world, agent)
    if mine_call := calls.standing(world, agent):
        situation.append(f'you have called for help: "{mine_call["need"]}"; everybody who sees you sees that')
    bridge = kind_at(world, agent.x, agent.y) == BRIDGE
    here_water = water_at(world, agent.x, agent.y)
    if bridge:
        situation.append("you stand on a bridge")
    elif on_ice(world, agent.x, agent.y):
        situation.append("you stand on the ice of frozen water" + ("; it is melting and thin" if gives_way(world, agent.x, agent.y) else ""))
    if boats.afloat(agent):
        situation.append(boats.out_there(world, agent, fish_words(density(world, agent.x, agent.y))))
    elif here_water > ac["deep_water"]:
        situation.append("you are in deep water")
    elif here_water > world.cfg["water"]["wet_depth"]:
        situation.append("you stand in shallow water")
    if not agent.boat and not agent.ablaze and (boat := boats.next_to(world, agent)):
        situation.append(boats.offer(world, agent, boat))
    if here_water <= ac["deep_water"] and not agent.boat and not agent.ablaze and swimming.beside(world, agent):
        situation.append(swimming.words(world, agent))
    if world.burning[agent.y, agent.x] or agent.ablaze:
        situation.append("you are on fire")
    sheltered = protection(world, agent.x, agent.y)
    if sheltered > 0:
        lost = flooded(world, agent.x, agent.y)
        wet = "" if lost < 0.05 else f", but water stands in it: it {'hardly keeps you warm any more' if lost > 0.8 else 'keeps you less warm'}, and food in it goes bad sooner"
        situation.append(f"you are in a {around(world, agent.x, agent.y)}: {shelter_state(sheltered)}{wet}")
    if fire_warmth(world, agent.x, agent.y) > 0:
        situation.append("a campfire warms you")
    hunted_by = [w for w in pack_living(world) if world.packs[w.pack]["prey"] == agent.id and visible(w.x, w.y)]
    if hunted_by:
        d, w = min(((steps(*wrap_delta(world, agent.x, agent.y, w.x, w.y)), w) for w in hunted_by), key=lambda x: x[0])
        n = len(hunted_by)
        situation.append(f"{n} {'Snarls are' if n > 1 else 'Snarl is'} after you, the nearest {d} step{'s' if d != 1 else ''} away ({w.id}); nobody is with you")
        if ac["wolf_fact"] and "Snarls" in known(world.cfg, agent):
            situation += wolf_facts(world, agent, seen)
    for huge in world.monsters.values():
        if huge.alive and huge.id in targets:
            situation += _huge_facts(world, agent, huge, seen)
    if world.rain[agent.y, agent.x] > 0 and sheltered < 0.7:
        situation.append("it is snowing on you" if _snowing(world, agent.x, agent.y) else "it is raining on you")
    cold = cold_drain(world, agent)
    if cold >= 0.05:  # with the amount: without it small models panic at any cold
        situation.append(f"the cold costs you {round(cold * 100)} energy per 100 ticks")
    if world.cfg["life"]["readiness_fact"] and not_ready_because(world, agent) is None:
        situation.append("your body is ready to have a child")
    situation += _of_its_life(world, agent)
    seeds = sum(agent.seed_count(s) for s in agent.seeds)
    if ac["planting_fact"] and "plant" not in young and seeds and any(
        can_sow(world, agent.x + sx, agent.y + sy, clear_grass=True) for sx in (-1, 0, 1) for sy in (-1, 0, 1)
    ):
        situation.append(f"you carry {seeds} seed{'s' if seeds > 1 else ''} and there is free ground around you")
        fact, hollow = _where_to_sow(world, agent, visible)
        situation.append(fact)
        if hollow:
            targets["l1"] = ("cell", *hollow)
            way = wrap_delta(world, agent.x, agent.y, *hollow)
            seen.append({"id": "l1", "kind": "hollow in the land", "dir": compass(*way), "dist": steps(*way), "soil": soil_at(world, *hollow)})
            ways.mark(land, seen[-1:], targets)
    for other in world.agents.values():  # trades still open: they need an answer
        offer = other.trades.get(agent.id)
        if offer and "trade" not in young and other.alive and other.id in targets and world.tick - offer["tick"] <= world.cfg["life"]["offer_ticks"]:
            situation.append(f"{other.id} offers you {offer['give']} for your {offer['want']}")
    situation += notebook_facts(world, agent)
    if int(ac["knowledge"]):
        situation += lesson_facts(world, agent)
    if int(ac["knowledge"]) and (untaught := to_pass_on(world, agent)):
        situation.append(untaught)
    situation += _hungry_children(world, agent, visible)
    situation += [f"there are {s['fish']} fish in {s['id']}, close enough to fish" for s in seen if s.get("fish") in ("some", "many") and s["dist"] <= 3 and "fish" not in young]
    if alive and ac["deer_fact"] and "attack" not in young:  # small models know berries are food; what a deer is worth they overlook
        most = max(meat(world, d[2]) for d in alive)
        near = alive[0]
        situation.append(f"a Mellow is {near[0]} steps away ({near[2].id}); killed, one gives meat for up to {meals(world.cfg, most)}{_way(next(s for s in seen if s['id'] == near[2].id))}")
    # Only to those who could make one now: others took it as a reason not to hunt at all.
    if not agent.axe and within(world, agent, "metal") >= world.cfg["axe"]["metal"] and "build" not in young and "metal and axes" in known(world.cfg, agent):
        situation.append(f"you have metal enough for an axe; it also takes {world.cfg['axe']['wood']} wood (you have {within(world, agent, 'wood')})")
    if not agent.pickaxe and within(world, agent, "metal") >= world.cfg["pickaxe"]["metal"] and "build" not in young and "stone and pickaxes" in known(world.cfg, agent):
        situation.append(f"you have metal enough for a pickaxe; it also takes {world.cfg['pickaxe']['wood']} wood (you have {within(world, agent, 'wood')})")
    situation += pots.facts(world, agent, seen, young)
    if alive and ac["spear_fact"] and not {"attack", "build"} & young and not agent.spears and not (agent.bow and agent.arrows) and agent.wood >= world.cfg["spear"]["wood"] and not _hunger(world, agent) and "spears" in known(world.cfg, agent):
        situation.append(spear_fact(world, agent))
    if at_hand := _food_at_hand(world, agent, seen, targets, starving):
        situation.append(at_hand)

    notes = in_mind(world, agent, seen)
    far, far_targets = far_away(world, agent, r, dim)
    targets.update(far_targets)
    if not any(s["id"].startswith("f") or "meat" in s for s in seen):
        # The list alone is overlooked: without this sentence, no agent ever set out for the horizon.
        there = " and ".join(f"{f['kind']} in the {f['dir']} ({f['id']})" for f in far)
        situation.append("there is no food in sight" + (" except the Mellows" if alive and "attack" not in young else "") + (f"; further away you can make out {there}" if far else ""))
    perception = {
        "self": {
            "you_are": agent.id,
            **({"you_are_like": like} if (like := in_words(world.cfg, agent)) else {}),
            **({"you_feel": [words for _, words in felt]} if (felt := feelings(world, agent, dark=dim < 0.8 * r)) else {}),
            "energy": int(agent.energy),
            **_enough_for(world, agent),
            "age_days": in_days(world, agent.age(world)),
            # Not how old it looks. How long beings live, it is told once it is grown up (_of_its_life).
            **({"you_look": ", ".join(mine)} if ac["see_looks"] and (mine := figure(world, agent)) else {}),
            "carrying": [{"kind": i["kind"], "amount": round(i["food"], 2)} for i in agent.carrying] + [{**g, "holds": pots.state_words(world, agent.pots[0])} if g["kind"] == "pot" else g for g in _goods(agent)]
            + ([{"kind": "water", "amount": round(agent.water, 2)}] if agent.water >= 0.02 else []),
            **({"notebook_entries": len(agent.notebook)} if len(agent.notebook) > len(notes) else {}),
            "situation": situation,
        },
        "world": {
            "time": _time_words(world.time_of_day) + (f"; in the dark you see {dim} steps far, further only what a fire lights" if dim < r else ""),
            **({"season": now_is} if (now_is := _season_words(world)) else {}),
            **({"winter": _winter_words(world)} if now_is and "winter" in known(world.cfg, agent) else {}),
            "weather": _weather(world, agent, *_rain_in_sight(world, window, oy, ox, view)),
            "temperature": f"{_temperature_words(feels := felt_temperature(world, agent))}, it feels like {round(feels)} degrees",
            **({"ground": lies} if (lies := _snow_words(float(snow_share(world)[agent.y, agent.x]) * (1.0 - sheltered))) else {}),
        },
        "seen": seen,
        **({"far_away": far} if far else {}),
        "heard": list(agent.heard),
        **({"calls_from_afar": afar} if (afar := calls.from_afar(world, agent, {s["id"] for s in seen})) else {}),
        **({"your_places": seen_places(world, agent, land)} if agent.places else {}),
        **({"notebook": notes} if notes else {}),
        **({"you_read": list(agent.reading)} if agent.reading else {}),
        "recent": condense(agent.results, everybody(world)),
        **({"your_goal": goal} if (goal := goals.in_words(world, agent)) else {}),
        "why_now": list(agent.wake_reasons),
    }
    return perception, targets


def spear_fact(world, agent) -> str:
    """What a spear changes, in blows and steps. That it takes wood stands in the rules, but nobody made one for that."""
    ac, sc = world.cfg["agents"], world.cfg["spear"]
    blows = lambda force: math.ceil(world.cfg["deer"]["health"] / (ac["attack_damage"] * force) - 1e-6)
    hits = lambda n: f"{n} hit{'s' if n > 1 else ''}"
    return f"you have no spear: a Mellow takes {hits(blows(1.0))} with bare hands, {hits(blows(sc['damage']))} with a spear, from up to {int(sc['range'])} steps away; your {agent.wood} wood is enough to build one"


def wolf_facts(world, agent, seen: list) -> list[str]:
    """What holds for wolves, and what of it is at hand. Told only that they come, agents ran, and wolves are
    twice as fast; told that as well, they still ran."""
    young = not_yet(world, agent)
    faster = world.cfg["wolves"]["run"] > 1.2 * ability(world, agent, "speed")
    near = [f"{s['id']} is {s['dist']} steps to the {s['dir']}" for s in seen if s["kind"] in ("campfire", "shelter", "house") or (s["kind"] == "being" and not s["doing"].startswith("dead"))][:2]
    return [
        ("Snarls run faster than you, so running away doesn't help; " if faster else "")
        + ("" if "attack" in young else ("a blow with your spear" if agent.spears else "a blow") + " drives a Snarl off (attack), and ") + "they leave you alone next to a campfire, in a good shelter or beside another being"
        + (f": {', '.join(near)}" if near else f": your {agent.wood} wood is enough for a campfire" if agent.wood and "build" not in young else "")
    ]


def _huge_doing(m, agent) -> str:
    """What one sees it do."""
    doing = m.doing
    if doing == AFTER:
        doing = f"coming after {'you' if m.after == agent.id else m.after}"
    elif doing in (WALKING, LEAVING):
        doing = f"{'walking' if doing == WALKING else 'making off'} to the {m.side}"
    elif doing == WAITING:
        doing = "standing still and looking at the fire"
    return doing + (", badly wounded" if m.health < 0.6 else ", wounded" if m.health < 0.98 else "")


def _huge_facts(world, agent, m, seen: list) -> list[str]:
    """Whether it is after one, and for those who have heard of it what of that is at hand. What to do about it is up to them."""
    d = steps(*wrap_delta(world, agent.x, agent.y, m.x, m.y))
    out = [f"{m.id} comes after you; it is {d} step{'s' if d != 1 else ''} away"] if m.after == agent.id else []
    if MONSTER not in known(world.cfg, agent):
        return out
    fires = [f"{s['id']} burns {s['dist']} step{'s' if s['dist'] != 1 else ''} to the {s['dir']}" if s["dist"] else f"{s['id']} burns right here" for s in seen if s["kind"] == "campfire"][:1]
    out.append(
        f"{m.id} is the monster you know about: it keeps away from fire"
        + (f"; {fires[0]}" if fires else f"; your {agent.wood} wood is enough for a campfire" if agent.wood and "build" not in not_yet(world, agent) else "")
        + (f"; your spear could hurt it from {int(world.cfg['spear']['range'])} steps away" if agent.spears and "attack" not in not_yet(world, agent) else "")
    )
    return out


def _wolf_doing(world, wolf, agent) -> str:
    prey = world.packs[wolf.pack]["prey"]
    doing = {"resting": "lying down", "coming closer": "coming towards you" if prey == agent.id else f"hunting {prey}"}.get(wolf.doing, wolf.doing)
    return doing + (", wounded" if wolf.health < 0.95 else "")


def _deer_doing(deer) -> str:
    doing = {"resting": "lying down"}.get(deer.doing, deer.doing)
    if deer.breath <= 0.1:
        doing = "out of breath"
    return doing + (", wounded" if deer.health < 0.95 else "")


def _rain_in_sight(world, window, oy, ox, view) -> tuple[np.ndarray, np.ndarray]:
    once = view & (np.abs(oy) <= world.h // 2) & (np.abs(ox) <= world.w // 2)  # a small world comes round again
    cells, falls = np.stack([oy, ox], axis=-1), world.rain[window] > 0
    return cells[once & falls], cells[once & ~falls]


def _snowing(world, x: int, y: int) -> bool:
    """Whether what falls there, or would, is snow."""
    return bool(snows(world, world.temperature)[y % world.h, x % world.w])


def _season_words(world) -> str:
    """The time of the year, and which way it goes: what everybody notices from day to day."""
    name = season(world)
    return name and name + {"autumn": ", the days get colder", "winter": ", the coldest time of the year", "spring": ", the days get warmer", "summer": ", the warmest time of the year"}[name]


def _of_a_mellow(world, deer) -> str:
    """What one sees of it from afar."""
    return " and ".join(w for w, so in (("young", size(world, deer) < YOUNG), ("thin", thin(world) * world.cfg["deer"]["thin_in_winter"] >= 0.2)) if so)


def _winter_words(world) -> str:
    """For those who know the year."""
    now, days = until_winter(world)
    left = f"about {round(days)} day{'s' if round(days) > 1 else ''}" if days >= 0.75 else f"about {max(1, round(24 * days))} hours"
    return f"it is winter, for {left} more" if now else f"begins in {left}"


def _snow_words(share: float) -> str:
    return "" if share < 0.1 else "a little snow lies here" if share < 0.5 else "deep snow lies here"


def _weather(world, agent, rain: np.ndarray, dry: np.ndarray) -> str:
    """Where it stands, and in sight. `rain`, `dry`: offsets (dy, dx) of the cells on which it is seen to rain, or not.
    Rain mostly stays where it began, so nothing is said about where it goes; what announces it are thick clouds."""
    nearest = lambda cells: cells[int(np.argmin(np.abs(cells).max(axis=1) * 1000 + np.abs(cells).sum(axis=1)))]  # straight on rather than askew
    where = lambda c: f"{(n := steps(int(c[1]), int(c[0])))} step{'s' if n > 1 else ''} to the {compass(int(c[1]), int(c[0]))}"
    if world.rain[agent.y, agent.x] > 0:
        return ("snowing" if _snowing(world, agent.x, agent.y) else "raining") + (f"; it is dry {where(nearest(dry))}" if len(dry) else ", as far as you can see")
    thick = float(world.cloud[agent.y, agent.x]) / world.cfg["climate"]["rain_threshold"]
    here = f"dark clouds above, it may {'snow' if _snowing(world, agent.x, agent.y) else 'rain'} soon" if thick > 0.7 else "cloudy" if thick > 0.3 else "clear"
    if not len(rain):
        return here
    near = nearest(rain)
    return here + f"; it {'snows' if _snowing(world, agent.x + int(near[1]), agent.y + int(near[0])) else 'rains'} {where(near)}"


def _doing(world, other) -> str:
    state = other.state(world.tick)
    if state == "dead":
        return f"dead ({signs_of_death(other.cause)}), lived {in_days(world, other.age(world))} days"
    if other.ablaze:
        return ablaze.words(other)
    if other.boat:
        return "fishing from a rowboat" if state == "fishing" else "sleeping in a rowboat" if state == "sleeping" else "rowing" if state == "moving" else "sitting in a rowboat"
    if state == "swimming" and other.treads:
        return "swimming in deep water"
    if state == "swimming":
        return "swimming across the water" if swimming.crosses(other) else "in deep water, swimming to the shore"
    if state == "sleeping":
        return "sleeping"
    if state == "moving":
        return "walking"
    if state in ("fishing", "teaching"):
        return state
    if other.plan and other.plan["kind"] == "pottery":
        return "making a pot at the fire"
    return "standing"

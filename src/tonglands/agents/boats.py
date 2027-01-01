"""Rowboats: built of wood beside water that leads to deep water, where they then lie. Each holds one being, with all it carries.

A boat is a thing in the world (world.boats), alone in its cell. It floats in shallow water too, as long as that is a little deep; whoever gets
out steps onto dry land and leaves it in the last cell of water. If that dries up, it lies aground until the water comes back. Anyone can take
it, or take it apart for its wood where one can stand beside it in the shallows. In a boat, and also in the water once somebody has swum somewhere and stays there (agent.treads), `move_to` goes on by water: to any
place on it, or ashore, and from there on foot. They think out there as on land, but most of what one does on land can't be done.
"""

import heapq

from . import swimming
from .body import BRIDGE, WALL, DIRS, compass, kind_at, most_wood, occupied_cells, steps, to_shore, walkable, water_at, wrap_delta
from .materials import lay_ready, use, within
from .swimming import FAR, deep

CHAPTER = "rowboats"
# What can't be done there. What takes a walk first can: they go ashore for it. And where one can stand beside the boat, one gets out for it.
_ON_LAND = {"build", "dig", "plant", "put", "pour", "sleep", "reproduce", "teach", "steal", "search", "swim", "name"}
NOT_IN_BOAT = _ON_LAND | {"row"}
NOT_IN_WATER = _ON_LAND | {"fish", "eat", "take", "give", "trade", "attack", "write", "read"}


def of(world, agent) -> dict | None:
    """The one it sits in."""
    return world.boats.get(agent.boat) if agent.boat else None


def afloat(agent) -> bool:
    """In a boat, or in the water of its own will and not on its way."""
    return bool(agent.boat or agent.treads)


def at(world, x: int, y: int) -> dict | None:
    return next((b for b in world.boats.values() if (b["x"], b["y"]) == (x % world.w, y % world.h)), None)


def floats(world, x: int, y: int) -> bool:
    """Whether the water there carries a boat: also where one can still stand in it."""
    x, y = x % world.w, y % world.h
    return water_at(world, x, y) > min(float(world.cfg["boat"]["min_depth"]), world.cfg["agents"]["deep_water"]) and kind_at(world, x, y) not in (WALL, BRIDGE) and not world.fireplace[y, x]


def leads_to_deep(world, x: int, y: int) -> bool:
    """Whether one can row from there to so much deep water (deep_cells), at this moment."""
    wanted = int(world.cfg["boat"]["deep_cells"])
    start = (x % world.w, y % world.h)
    seen, queue, found = {start}, [start], int(deep(world, *start))
    while queue and found < wanted:
        cx, cy = queue.pop()
        for sx, sy in DIRS.values():
            c = (cx + sx) % world.w, (cy + sy) % world.h
            if c not in seen and floats(world, *c):
                seen.add(c)
                queue.append(c)
                found += deep(world, *c)
    return found >= wanted


def next_to(world, agent) -> dict | None:
    """The nearest empty one within a step, wherever it lies; first one that floats."""
    if agent.boat:
        return None
    near = [(steps(*wrap_delta(world, agent.x, agent.y, b["x"], b["y"])), not floats(world, b["x"], b["y"]), b["id"]) for b in world.boats.values() if not b["in"]]
    return next((world.boats[i] for d, _, i in sorted(near, key=lambda n: (n[1], n[0], n[2])) if d <= 1), None)


def beside(world, agent) -> dict | None:
    """The same, if one can row it."""
    boat = next_to(world, agent)
    return boat if boat and floats(world, boat["x"], boat["y"]) else None


def not_here(world, agent) -> set[str]:
    """What it can't do where it is, on land or out on the water."""
    if agent.boat:
        return NOT_IN_BOAT if stand(world, agent) is None else {"swim", "row"}
    out = NOT_IN_WATER if agent.treads else set() if swimming.beside(world, agent) else {"swim"}
    return out | (set() if beside(world, agent) else {"row"})


# ---------- building ----------

def _launch(world, x: int, y: int, by: list[str]) -> dict:
    boat = {"id": f"boat{world.next_boat}", "x": int(x % world.w), "y": int(y % world.h), "state": 1.0, "by": by, "in": None}
    world.next_boat += 1
    world.boats[boat["id"]] = boat
    return boat


def berths(world, agent, cell: tuple[int, int] | None = None) -> list[tuple[int, int]]:
    """Where around it one would float, the deepest first; or that very cell."""
    taken = occupied_cells(world)
    around = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx, sy in DIRS.values()]
    free = [c for c in around if floats(world, *c) and c not in taken]
    return [cell] if cell in free else sorted(free, key=lambda c: -world.water[c[1], c[0]])


NO_WATER, TOO_SMALL = "it needs water beside you that is deep enough for it to float in", "it needs water that leads to deep water; here there is none"


def why_not(world, agent, cell: tuple[int, int] | None = None) -> tuple[tuple[int, int] | None, str]:
    """Where a new one would lie, or why there can't be one."""
    free = berths(world, agent, cell)
    spot = next((c for c in free if leads_to_deep(world, *c)), None)
    return spot, "" if spot else TOO_SMALL if free else NO_WATER


def make(world, engine, agent, cell: tuple[int, int] | None = None) -> str:
    """A new one, or an old one beside it gets mended. `cell`: where, if that was said."""
    needs = int(world.cfg["boat"]["wood"])
    has = within(world, agent, "wood")
    old = next_to(world, agent)
    if cell and (there := at(world, *cell)):
        old = there if not there["in"] and steps(*wrap_delta(world, agent.x, agent.y, *cell)) <= 1 else old
    elif cell and floats(world, *cell) and agent.human:  # a person has pointed at another cell
        old = None
    if old and old["state"] < 0.9:
        if not has:
            return "build rowboat: you have no wood to mend this one, in your hands or within a step"
        n = min(has, max(1, round((1.0 - old["state"]) * needs)))
        used = use(world, agent, "wood", n)
        old["state"] = min(1.0, old["state"] + n / needs)
        if agent.id not in old["by"]:
            old["by"].append(agent.id)
        engine.emit("made", agent=agent.id, x=old["x"], y=old["y"], what="rowboat", mended=True)
        return f"you mend the rowboat with {n} wood; it is {words(old)} now" + lay_ready([used])
    spot, why = why_not(world, agent, cell)
    if spot is None:
        return f"build rowboat: {why}"
    if has < needs:
        return f"build rowboat: you need {needs} wood, in your hands or within a step; you have {has}"
    used = use(world, agent, "wood", needs)
    boat = _launch(world, *spot, [agent.id])
    engine.emit("made", agent=agent.id, x=boat["x"], y=boat["y"], what="rowboat")
    from . import hearts

    hearts.first(world, agent, "rowboat", "you have built your first rowboat")
    return f"you build a rowboat ({boat['id']}); it lies in the water beside you" + lay_ready([used])


def yields(world, boat: dict) -> int:
    """How many pieces of wood are left of it if it is taken apart: fewer, the more worn it is."""
    return int(world.cfg["boat"]["wood"] * world.cfg["boat"]["wood_back"] * boat["state"] + 0.5)


def why_whole(world, boat: dict) -> str | None:
    """Why it can't be taken apart, or None."""
    if boat["in"]:
        return f"{boat['in']} sits in it"
    return "it lies in deep water, where nobody can stand" if deep(world, boat["x"], boat["y"]) else None


def take_apart(world, engine, agent, boat: dict) -> str:
    from . import belongings

    if why := why_whole(world, boat):
        return f"take {boat['id']}: you can't take it apart: {why}"
    n = yields(world, boat)
    del world.boats[boat["id"]]
    _upset(world, agent, boat, "broke_boat", "took your rowboat apart", "takes your rowboat apart", 0.5)
    others = [i for i in boat["by"] if i != agent.id] if agent.id not in boat["by"] else []
    engine.emit("boat_apart", agent=agent.id, x=boat["x"], y=boat["y"], amount=n, **({"of": others[0]} if others else {}))
    if not n:
        return "you take the rowboat apart; its wood is rotten and good for nothing"
    keeps = max(0, min(n, most_wood(world, agent) - agent.wood))
    agent.wood += keeps
    if n > keeps:
        belongings.put(world, "wood", n - keeps, agent.x, agent.y, by=[agent.id])
    return f"you take the rowboat apart and get {n} wood" + (f"; {n - keeps} of it you can't carry, it lies beside you" if n > keeps else "") + f"; you carry {agent.wood} wood"


def _upset(world, agent, boat: dict, deed: str, did: str, does: str, how: float) -> None:
    """Whoever has built it and sees what somebody else does with it."""
    from . import character, relations

    if agent.id in boat["by"]:
        return
    for owner in (world.agents.get(i) for i in boat["by"]):
        if owner is None or not owner.alive or owner.id in agent.parents or owner.id in agent.children or not relations.sees(world, owner, agent.x, agent.y):
            continue
        relations.note(owner, agent.id, deed)
        character.wronged(world, owner, agent.id, f"{agent.id} {did}", how)
        owner.remember(world.tick, f"{agent.id} {does}")
        owner.wake_up(f"someone {does}")


def equip(world) -> None:
    """One of the founders who know about boats has one to begin with, at the shore closest to it, if there is one not too far away."""
    who = [a for a in world.agents.values() if CHAPTER in (a.knows or [])]
    if not who or not world.cfg["boat"]["at_start"]:
        return
    import numpy as np

    ys, xs = np.nonzero(world.water > world.cfg["agents"]["deep_water"])
    best = None
    for a in who:
        for x, y in zip(xs.tolist(), ys.tolist()):
            d = steps(*wrap_delta(world, a.x, a.y, x, y))
            if d <= FAR // 2 and (best is None or d < best[0]) and deep(world, x, y) and any(walkable(world, x + sx, y + sy) for sx, sy in DIRS.values()):
                best = (d, x, y, a)
    if best:
        _launch(world, best[1], best[2], [best[3].id])


def words(boat: dict) -> str:
    """How it is kept."""
    return "in good repair" if boat["state"] >= 0.6 else "worn" if boat["state"] >= 0.25 else "leaking, and won't last much longer"


def wear(world, engine) -> None:
    """They rot. Whoever sits in one that falls apart falls into the water."""
    a_tick = 1.0 / max(1.0, world.cfg["boat"]["lasts"] * world.cfg["time"]["day_ticks"])
    for boat in list(world.boats.values()):
        boat["state"] -= a_tick
        if boat["state"] > 0:
            continue
        del world.boats[boat["id"]]
        engine.emit("boat_gone", x=boat["x"], y=boat["y"], **({"agent": boat["in"]} if boat["in"] else {}))
        if agent := world.agents.get(boat["in"]):
            agent.boat, agent.plan = "", None
            agent.remember(world.tick, "the rowboat falls apart under you")


# ---------- getting in and out ----------

def get_in(world, engine, agent, boat: dict) -> None:
    agent.x, agent.y, agent.boat, boat["in"] = boat["x"], boat["y"], boat["id"], agent.id
    agent.swims = agent.treads = False
    agent.move_acc = 0.0
    others = boat["by"] if agent.id not in boat["by"] else []
    _upset(world, agent, boat, "took_boat", "took your rowboat", "gets into your rowboat", 0.35)
    engine.emit("rowed", agent=agent.id, x=agent.x, y=agent.y, **({"of": others[0]} if others else {}))


def stand(world, agent) -> tuple[int, int] | None:
    """Where one gets out of the boat right here, on land or in water one can stand in: where it is driest."""
    taken = occupied_cells(world, except_id=agent.id)
    around = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx, sy in DIRS.values()]
    free = [c for c in around if walkable(world, *c) and c not in taken and not world.burning[c[1], c[0]]]
    return min(free, key=lambda c: round(water_at(world, *c), 1), default=None)


def step_out(world, agent, cell: tuple[int, int] | None = None) -> bool:
    """Out of the boat, which stays where it is. `cell`: onto that one, if that is possible."""
    spot = stand(world, agent)
    if not agent.boat or spot is None:
        return False
    if cell and steps(*wrap_delta(world, agent.x, agent.y, *cell)) == 1 and walkable(world, *cell) and cell not in occupied_cells(world, except_id=agent.id) and not world.burning[cell[1], cell[0]]:
        spot = cell
    name = agent.boat
    get_out(world, agent)
    agent.x, agent.y = spot
    agent.plan, agent.move_acc = None, 0.0
    wet = water_at(world, *spot) > world.cfg["water"]["wet_depth"]
    agent.remember(world.tick, f"you get out of the rowboat ({name})" + (" and stand in shallow water" if wet else "") + "; it stays beside you")
    return True


def get_out(world, agent) -> None:
    """The boat stays where it is."""
    if boat := of(world, agent):
        boat["in"] = None
    agent.boat = ""


# ---------- on the way ----------

def pace(world, agent) -> float:
    """How fast it gets on, compared with walking."""
    return float(world.cfg["boat"]["speed"] if agent.boat else world.cfg["agents"]["swim_speed"])


def _way(world, agent, tx: int, ty: int, near: int, ashore: bool = False, boat: dict | None = None) -> list | None:
    """The quickest way there by water, and on foot from where it goes ashore: from then on there is no way back into the water. `ashore`: it has
    to end on land. `boat`: as if it sat in that one."""
    taken = occupied_cells(world, except_id=agent.id)
    carries = floats if boat or agent.boat else deep
    slow, left = 1.0 / max(0.01, float(world.cfg["boat"]["speed"]) if boat else pace(world, agent)), lambda c: steps(*wrap_delta(world, c[0], c[1], tx, ty))
    start = (boat["x"], boat["y"], True) if boat else (agent.x, agent.y, True)
    cost, came, queue, done = {start: 0.0}, {start: None}, [(float(left(start)), 0, start)], set()
    while queue:
        _, _, here = heapq.heappop(queue)
        if here in done:
            continue
        done.add(here)
        if left(here) <= near and not (ashore and here[2]):
            path = []
            while here != start:
                path.append(here[:2])
                here = came[here]
            return path[::-1]
        for sx, sy in DIRS.values():
            x, y = (here[0] + sx) % world.w, (here[1] + sy) % world.h
            wet = here[2] and carries(world, x, y)
            if (x, y) in taken or world.burning[y, x] or not wet and not walkable(world, x, y) or steps(*wrap_delta(world, agent.x, agent.y, x, y)) > FAR:
                continue
            to = (x, y, wet)
            so_far = cost[here] + (slow if wet else 1.0) + (0.001 if sx and sy else 0.0)
            if so_far < cost.get(to, float("inf")):
                cost[to], came[to] = so_far, here
                heapq.heappush(queue, (so_far + left(to), len(cost), to))
    return None


def next_cell(world, agent, tx: int, ty: int) -> tuple[int, int] | None:
    """The next one on the way by water, or None if there is no way."""
    plan = agent.plan
    way = plan.get("path") if plan.get("path_to") == (tx, ty) else None
    carries = floats if agent.boat else deep
    free = lambda c: c not in occupied_cells(world, except_id=agent.id) and not world.burning[c[1], c[0]] and (carries(world, *c) or walkable(world, *c))
    if not way or not free(tuple(way[0])):
        way = _way(world, agent, tx, ty, plan["near"], plan.get("ashore", False))
        plan["path"], plan["path_to"] = way, (tx, ty)
    return tuple(way.pop(0)) if way else None


def _on_foot(world, agent, boat: dict, most: int) -> list | None:
    """The shortest walk to a cell beside it, of no more than so many steps."""
    start, taken = (agent.x, agent.y), occupied_cells(world, except_id=agent.id)
    came, queue = {start: None}, [start]
    for _ in range(most + 1):
        after = []
        for here in queue:
            if steps(*wrap_delta(world, *here, boat["x"], boat["y"])) <= 1:
                path = []
                while here != start:
                    path.append(here)
                    here = came[here]
                return path[::-1]
            for sx, sy in DIRS.values():
                to = (here[0] + sx) % world.w, (here[1] + sy) % world.h
                if to not in came and to not in taken and walkable(world, *to) and not world.burning[to[1], to[0]]:
                    came[to] = here
                    after.append(to)
        queue = after
    return None


def fetch(world, agent, tx: int, ty: int) -> bool:
    """Water has stopped it on its way: if one it has built itself lies empty close by, and it gets there with that, it goes and takes it,
    without having to think of it. Once on a way. The boats of others it has to take on purpose."""
    plan, most = agent.plan, int(world.cfg["boat"]["fetch"])
    if most <= 0 or plan.get("fetched") or "animal" in plan:
        return False
    ashore = not floats(world, tx, ty)
    for boat in sorted(world.boats.values(), key=lambda b: steps(*wrap_delta(world, agent.x, agent.y, b["x"], b["y"]))):
        if agent.id not in boat["by"] or boat["in"] or not floats(world, boat["x"], boat["y"]):
            continue
        walk = _on_foot(world, agent, boat, most)
        if walk is not None and _way(world, agent, tx, ty, plan["near"], ashore, boat):
            plan["fetch"], plan["walk"], plan["fetched"], plan["ashore"] = boat["id"], walk, True, ashore
            agent.remember(world.tick, f"water is in the way to {plan['label']}; you take your rowboat ({boat['id']})")
            return True
    return False


def step_to_it(world, engine, agent) -> tuple[int, int] | None:
    """The next cell on the walk to its boat. None: it sits in it now, or something has come in between (then it no longer fetches it)."""
    plan, boat = agent.plan, world.boats.get(agent.plan["fetch"])
    if boat and not boat["in"] and floats(world, boat["x"], boat["y"]):
        if steps(*wrap_delta(world, agent.x, agent.y, boat["x"], boat["y"])) <= 1:
            get_in(world, engine, agent, boat)
        elif plan["walk"] and walkable(world, *plan["walk"][0]) and tuple(plan["walk"][0]) not in occupied_cells(world, except_id=agent.id) and not world.burning[plan["walk"][0][1], plan["walk"][0][0]]:
            return tuple(plan["walk"].pop(0))
    plan.pop("fetch")
    return None


def moved(world, agent) -> None:
    """After every cell: the boat comes along, or stays behind when it goes ashore."""
    boat = of(world, agent)
    wet = floats(world, agent.x, agent.y) if boat else deep(world, agent.x, agent.y)
    if boat and wet:
        boat["x"], boat["y"] = agent.x, agent.y
        agent.energy -= float(world.cfg["boat"]["cost"])
    elif boat:
        get_out(world, agent)
        agent.remember(world.tick, f"you get out of the rowboat ({boat['id']}); it stays at the shore")
    elif wet:
        agent.energy -= float(world.cfg["agents"]["swim_cost"])
    else:
        agent.treads = agent.swims = False
        agent.remember(world.tick, "you are out of the water")


def ahead(world, agent, dx: int, dy: int, most: int) -> tuple[int, int]:
    """Where one gets to in a direction on the water: as far as one goes at a time, or where one reaches land."""
    carries, (x, y) = floats if agent.boat else deep, (agent.x, agent.y)
    for n in range(1, most + 1):
        to = (agent.x + dx * n) % world.w, (agent.y + dy * n) % world.h
        if not carries(world, *to):
            return to if walkable(world, *to) else (x, y)
        x, y = to
    return x, y


# ---------- what they are told ----------

def out_there(world, agent, fish: str) -> str:
    """For whoever is on the water: where the shore is, and how one gets there."""
    boat = of(world, agent)
    if boat:
        way = _dry(world, agent.x, agent.y)
        shore = (None, way, steps(*way)) if way else None
    else:
        shore = to_shore(world, agent.x, agent.y, occupied_cells(world, except_id=agent.id))
    out = " You can stand beside the boat here: you get out for whatever can't be done in it, such as building." if boat and stand(world, agent) else ""
    where = f"; the nearest shore is {shore[2]} step{'s' if shore[2] > 1 else ''} to the {compass(*shore[1])}" if shore and shore[2] else ""
    if boat and not floats(world, agent.x, agent.y):
        return f"you sit in a rowboat that lies aground: there is too little water to row{where}. With move_to you get out and walk.{out} The boat is {words(boat)}"
    if boat:
        return f"you sit in a rowboat on the water{where}. With move_to you row there, or anywhere on the water; where you reach land you get out.{out} The boat is {words(boat)}. There are {fish} fish here"
    return f"you are in deep water and swim{where}. With move_to you swim there, or anywhere in the water. It takes {world.cfg['agents']['swim_cost']:.0f} energy a step, and {world.cfg['agents']['tread_cost']:.0f} a tick to stay where you are"


def _dry(world, x: int, y: int) -> tuple[int, int] | None:
    """The way to the nearest place where one gets out."""
    import numpy as np

    ys, xs = np.nonzero((world.water <= min(float(world.cfg["boat"]["min_depth"]), world.cfg["agents"]["deep_water"])) & (world.structure != WALL) & ~world.fireplace)
    if not len(ys):
        return None
    dx, dy = (xs - x + world.w // 2) % world.w - world.w // 2, (ys - y + world.h // 2) % world.h - world.h // 2
    i = np.lexsort((dx * dx + dy * dy, np.maximum(abs(dx), abs(dy))))[0]
    return int(dx[i]), int(dy[i])


def offer(world, agent, boat: dict) -> str:
    """For whoever stands beside an empty one."""
    bc = world.cfg["boat"]
    apart = "" if why_whole(world, boat) else f". With take and target {boat['id']} you take it apart for {yields(world, boat)} wood"
    if not floats(world, boat["x"], boat["y"]):
        return f"an empty rowboat ({boat['id']}), {words(boat)}, lies aground right beside you; nobody can row it before the water comes back{apart}"
    return (
        f"an empty rowboat ({boat['id']}), {words(boat)}, lies right beside you: with the action row you get in, target as for move_to is where you row. "
        f"You keep all you carry, it is {'half as fast as' if abs(bc['speed'] - 0.5) < 0.01 else f'{1 / bc["speed"]:.1f} times slower than'} walking and takes {bc['cost']:.0f} energy a step{apart}"
    )


def lies_ready(world, agent) -> str:
    """For whoever comes to deep water on foot: the nearest empty one it sees."""
    from .relations import sees

    near = [(steps(*(way := wrap_delta(world, agent.x, agent.y, b["x"], b["y"]))), b["id"], way) for b in world.boats.values() if not b["in"] and floats(world, b["x"], b["y"]) and sees(world, agent, b["x"], b["y"])]
    if not near:
        return ""
    d, name, way = min(near)
    where = "right beside you: with row you get in" if d <= 1 else f"{d} steps to the {compass(*way)}: beside it, you get in with row"
    return f"; an empty rowboat ({name}) lies {where}, and keep what you carry"


def instead(world, agent) -> str:
    """For whoever comes to deep water with full hands and knows how to build one."""
    from .knowledge import known

    if CHAPTER not in known(world.cfg, agent):
        return ""
    needs, has = int(world.cfg["boat"]["wood"]), within(world, agent, "wood")
    return f"; {f'your {has} wood is enough' if has >= needs else f'{needs} wood is enough'} for a rowboat, in which you keep what you carry"

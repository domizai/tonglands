"""Swimming across deep water, through which nobody can walk. Everybody can do it from birth, but only with empty hands: what somebody
carries it puts down where it goes in. It is slower than walking and costs energy.

This is for whoever sets out to swim. Whoever falls in, as through ice that melts, is brought to the nearest shore by its body (system.py).
"""

import heapq

from . import belongings
from .body import DIRS, ability, compass, occupied_cells, steps, walkable, water_at, wrap_delta
from ..systems.structures import WALL, kind_at

FAR = 60  # steps: further away nobody looks for a shore, or for a way


def deep(world, x: int, y: int) -> bool:
    """Water one has to swim in: not under a bridge or ice that carries, and with no wall in it."""
    x, y = x % world.w, y % world.h
    return water_at(world, x, y) > world.cfg["agents"]["deep_water"] and kind_at(world, x, y) != WALL and not world.fireplace[y, x]


def beside(world, agent) -> list[str]:
    """On which sides of it there is deep water."""
    return [compass(sx, sy) for sx, sy in DIRS.values() if deep(world, agent.x + sx, agent.y + sy)]


def words(world, agent) -> str:
    """For whoever stands beside deep water: that it can swim, and what that means."""
    ac, sides = world.cfg["agents"], beside(world, agent)
    return (
        f"there is deep water right beside you ({', '.join(sides)}), which you can't walk through, but you can swim: action swim, with a target as for move_to. "
        f"It is {1 / max(0.01, ac['swim_speed']):.0f} times slower than walking and takes {ac['swim_cost']:.0f} energy a step, and you put down all you carry first; it stays behind"
    )


def shore_beyond(world, agent, dx: int, dy: int) -> tuple[int, int] | None:
    """Where one gets out again on a straight line in a direction, once there has been deep water on it."""
    long, been_in = max(abs(dx), abs(dy)), deep(world, agent.x, agent.y)
    if not long:
        return None
    for n in range(1, min(FAR, (min(world.w, world.h) - 1) // 2 if min(world.w, world.h) < 2 * FAR else FAR) + 1):
        x, y = (agent.x + round(dx * n / long)) % world.w, (agent.y + round(dy * n / long)) % world.h
        if deep(world, x, y):
            been_in = True
        elif been_in and walkable(world, x, y):
            return x, y
    return None


def route(world, agent, tx: int, ty: int, near: int = 0) -> list[tuple[int, int]] | None:
    """The quickest way there, on foot and through water, cell by cell. None if there is none."""
    taken = occupied_cells(world, except_id=agent.id)
    slow = 1.0 / max(0.01, float(world.cfg["agents"]["swim_speed"]))
    start, left = (agent.x, agent.y), lambda x, y: steps(*wrap_delta(world, x, y, tx, ty))
    cost, came_from, queue, done = {start: 0.0}, {start: None}, [(float(left(*start)), 0, start)], set()
    while queue:
        _, _, cell = heapq.heappop(queue)
        if cell in done:
            continue
        done.add(cell)
        if left(*cell) <= near and (not deep(world, *cell) or cell == (tx, ty) or deep(world, tx, ty)):
            path = []
            while cell != start:
                path.append(cell)
                cell = came_from[cell]
            return path[::-1]
        for sx, sy in DIRS.values():
            to = ((cell[0] + sx) % world.w, (cell[1] + sy) % world.h)
            if to in done or to in taken or world.burning[to[1], to[0]] or steps(*wrap_delta(world, *start, *to)) > FAR:
                continue
            wet = deep(world, *to)
            if not wet and not walkable(world, *to):
                continue
            # Straight ahead rather than in zigzag, where both take as long.
            so_far = cost[cell] + (slow if wet else 1.0) + (0.001 if sx and sy else 0.0)
            if so_far < cost.get(to, float("inf")):
                cost[to], came_from[to] = so_far, cell
                heapq.heappush(queue, (so_far + left(*to), len(cost), to))
    return None


def begin(world, agent, target: str, where, heading: bool) -> str | None:
    """Sets out. `where`: what is meant by the target, a cell at least; `heading`: it is only a direction. Returns why not, or None."""
    x, y = where
    label, near = target, 0
    if heading:  # across the water, to where one can stand
        shore = shore_beyond(world, agent, *wrap_delta(world, agent.x, agent.y, x, y))
        if shore is None:
            return f"swim {target}: that way there is no deep water with a shore behind it, as far as {FAR} steps"
        (x, y), label = shore, "the other shore"
    if not (walkable(world, x, y) or deep(world, x, y)) or (x, y) in occupied_cells(world, except_id=agent.id):
        near = 1
    way = route(world, agent, x, y, near)
    if way is None:
        return f"swim {target}: there is no way there, not even through the water"
    if not way:
        return f"swim {target}: you are there already"
    if not agent.swims and not any(deep(world, *cell) for cell in way):
        agent.plan = {"kind": "move", "x": x, "y": y, "near": near, "label": label, "started": world.tick, "path": way}
        agent.remember(world.tick, f"there is a way to {label} on foot that is quicker than swimming; you walk, and keep what you carry")
        agent.plan["detour"], agent.plan["detour_to"] = way, (x, y)
        return None
    agent.treads = False
    agent.plan = {"kind": "swim", "x": x, "y": y, "near": near, "label": label, "started": world.tick, "path": way, "swum": 0}
    return None


def would_take(world, agent, tx: int, ty: int, near: int) -> str:
    """For whoever has come to deep water on foot: what it would mean to swim. Empty if that is no way either."""
    way = route(world, agent, tx, ty, near) or []
    wet = sum(deep(world, *cell) for cell in way)
    if not wet:
        return ""
    has = belongings.all_in_words(agent)
    from .boats import instead, lies_ready

    return f"; to swim across is {wet} step{'s' if wet > 1 else ''} and takes {round(wet * world.cfg['agents']['swim_cost'])} energy" + (f", and you would have to put down {has} first" if has else "") + (lies_ready(world, agent) or (instead(world, agent) if has else ""))


def helpless(agent) -> bool:
    """In the water, and its body or a plan sees to it that it gets out: so long it doesn't think."""
    return agent.swims and not agent.treads


def crosses(agent) -> bool:
    """Whether it is in the water because it wants to be."""
    return bool(agent.swims and agent.plan and agent.plan["kind"] == "swim")


def step(world, engine, agent) -> str | None:
    """One tick of it. Returns the outcome once it is over."""
    plan = agent.plan
    way = plan["path"]
    pace = ability(world, agent, "speed")
    if way and deep(world, *way[0]):
        pace *= float(world.cfg["agents"]["swim_speed"])
        agent.energy -= pace * float(world.cfg["agents"]["swim_cost"])
    agent.move_acc += pace
    while agent.move_acc >= 1.0 and way:
        agent.move_acc -= 1.0
        nxt = tuple(way[0])
        wet = deep(world, *nxt)
        if nxt in occupied_cells(world, except_id=agent.id) or world.burning[nxt[1], nxt[0]] or not wet and not walkable(world, *nxt):
            way = plan["path"] = route(world, agent, plan["x"], plan["y"], max(1, plan["near"]))
            if way is None:
                agent.plan, agent.move_acc = None, 0.0
                return f"swim {plan['label']}: the way is blocked"  # whoever is in the water is brought ashore (system.py)
            continue
        if wet and not agent.swims:
            _goes_in(world, engine, agent)
        way.pop(0)
        agent.x, agent.y = nxt
        plan["swum"] += wet
        agent.swims = wet
        if way and wet != deep(world, *way[0]):
            break  # from here on it is quicker or slower
    if way:
        return None
    agent.plan, agent.move_acc = None, 0.0
    agent.treads = agent.swims  # it stays in the water
    return f"you have swum {plan['swum']} steps and are at {plan['label']}, after {world.tick - plan['started']} ticks"


def _goes_in(world, engine, agent) -> None:
    words = belongings.in_words(belongings.drop_all(world, agent))
    if agent.water > 0:  # back to where it came from
        x, y = agent.plan["path"][0]
        world.water[y, x] += agent.water
        agent.water = 0.0
    agent.swims = True
    agent.remember(world.tick, f"you put down {words} at the edge of the water and swim" if words else "you go into the deep water and swim")
    engine.emit("swam", agent=agent.id, x=agent.x, y=agent.y, **({"left": words} if words else {}))

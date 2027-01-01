"""The monster: something huge that crosses the world now and then, from one edge to the opposite one, and is gone.

It is on a journey and after nobody. Whatever stands in its way breaks: trees, walls, shelters; and whoever comes within its
reach is struck, Tonglings, Mellows and Snarls alike. Whoever wounds it, it goes after for a while. It keeps away from every
fire and leaves alone who stands right beside one. It can be attacked and killed, but it is strong: bare hands do nothing to it, and
with a weapon it still takes many hits. Badly wounded, it takes the shortest way out.

It comes at dusk, once a year in summer, but not in the first one ([monster] first_day, every, spread).

Beings know nothing of all this but what they see, unless they know the chapter about it (agents/knowledge.py). What they
see is always told in the same words (LOOKS), so that whoever has heard of the monster knows it when it comes.

The world runs into itself, and everybody else can walk out over its edge and comes in on the other side. The monster comes
from outside: for it the edge is an edge (block.py), it leaves over it for good, and nobody is within its reach across it.
"""

import heapq
import math
from dataclasses import dataclass, field

import numpy as np

from ..materials import Veg
from .arrivals import SIDES
from .block import as_block, as_world, in_block, in_world
from .clock import days
from .deer import delta, die, living
from .houses import FINISHED
from .houses import gone as nothing_left
from .plants import WOOD_SHARE, _clear_cell
from .seasons import ICE_CARRIES, year_days
from .structures import BRIDGE, WALL, take_down

LOOKS = "something huge with antlers and a skull for a head"
CAUSE = "killed by the monster"
OPPOSITE = {"north": "south", "south": "north", "west": "east", "east": "west"}
WALKING, STRIKING, ROARING, AFTER, WAITING, LEAVING, DEAD = "walking", "striking", "roaring", "going after", "waiting", "leaving", "dead"
TREES = (Veg.TREE, Veg.FRUIT_TREE)
TRAMPLED = (Veg.BUSH, Veg.BERRY, Veg.GRAIN, Veg.ROOTS, Veg.MUSHROOM, Veg.TOADSTOOL)


@dataclass
class Monster:
    number: int
    x: int
    y: int
    side: str                   # the edge it makes for
    came: int                   # the tick it came
    health: float = 1.0
    doing: str = WALKING
    path: list = field(default_factory=list)   # the cells still ahead of it
    move_acc: float = 0.0
    next_strike: int = 0
    busy_until: int = -1        # it stands while it strikes or roars
    strike: dict | None = None  # the last one, for whoever watches: {"how", "tick", "at"}
    roared: int = -10**9
    after: str | None = None    # who has wounded it, and how long it goes after them
    after_until: int = -1
    held_since: int | None = None  # no way on because of fire
    leaving: bool = False       # it takes the shortest way out
    by_hand: bool = False       # somebody at the screen has let it in
    seen: dict = field(default_factory=dict)   # id -> [when last seen, the nearest it was told of]
    died: int | None = None
    cause: str | None = None
    food: float = 0.0
    hunters: list = field(default_factory=list)
    kind = "monster"
    called = "huge being with antlers"
    breath = 1.0

    @property
    def id(self) -> str:
        return f"huge{self.number}"

    @property
    def alive(self) -> bool:
        return self.died is None


def here(world) -> Monster | None:
    """One that is on its way through, if there is one."""
    return next((m for m in world.monsters.values() if m.alive), None)


def tonglings(world) -> int:
    """How many live here, without a person's own."""
    return sum(a.alive and not a.human for a in world.agents.values())


LATE = 1  # days: if it couldn't get in on its day, or that evening was skipped


def day_of_visit(world, n: int) -> int:
    """On which day it comes for the n-th time, counted from 0. The first day of the world is 1."""
    mc = world.cfg["monster"]
    spread = max(0, int(mc["spread"]))
    by_chance = np.random.default_rng([int(world.cfg["world"]["seed"]), 613, n]).integers(-spread, spread + 1)  # always the same, whenever one asks
    return max(1, int(mc["first_day"]) + n * int(mc["every"]) + int(by_chance))


def due(world) -> int | None:
    """Which visit it is time for this evening, if any."""
    mc = world.cfg["monster"]
    if not mc["hour"] <= world.time_of_day * 24 < mc["hour"] + 2:
        return None
    long = year_days(world)  # if somebody has turned to another day of the year, it goes along, the shorter way round
    today = math.floor(days(world) + ((world.year_shift + long / 2) % long - long / 2 if long else 0.0) + 1e-9) + 1
    every, around = int(mc["every"]), today - int(mc["first_day"]) + int(mc["spread"])
    latest = max(0, around // every) if every > 0 else 0
    n = next((n for n in range(latest, world.last_visit, -1) if day_of_visit(world, n) <= today), None)
    return n if n is not None and today - day_of_visit(world, n) <= LATE else None


def monster_passes(world, engine) -> None:
    mc, tick = world.cfg["monster"], world.tick
    if world.broken.any():
        world.broken = np.maximum(0.0, world.broken - 1.0 / max(1, mc["stumps_last"])).astype(np.float32)
    for m in [m for m in world.monsters.values() if not m.alive and (tick - m.died > mc["rots_after"] or m.food < 0.05)]:
        del world.monsters[m.id]
    there = [m for m in world.monsters.values() if m.alive]
    if mc["enabled"] and all(m.by_hand for m in there) and tonglings(world) and (n := due(world)) is not None and _come(world, engine):
        world.last_visit = n
    for m in there:
        _show(world, m)  # first one sees it, and then what it does
        _live(world, engine, m)


MOST = 10  # monsters at a time


def summon(world, engine, many: int) -> int:
    """Lets some in at once, whatever day it is. Returns how many have found a way in."""
    room = MOST - sum(m.alive for m in world.monsters.values())
    came = 0
    for _ in range(max(0, min(many, room))):
        # Where it is crowded or cut up by water, they come in closer to somebody rather than not at all.
        came += any(_come(world, engine, by_hand=True, apart=apart) for apart in (None, None, None, 4, 4, 4))
    return came


def _around(world, m, itself: bool = False) -> list[tuple[int, int]]:
    """The cells next to it, but none across the edge."""
    u, v = in_block(world, m.x, m.y)
    return [in_world(world, u + sx, v + sy) for sx in (-1, 0, 1) for sy in (-1, 0, 1) if (itself or sx or sy) and 0 <= u + sx < world.w and 0 <= v + sy < world.h]


# ---------- where it can go ----------

def _around_fires(world, reach: int) -> np.ndarray:
    """All cells closer to a fire than `reach`, without looking across the edge."""
    fire = np.pad(as_block(world, (world.campfire > 0) | world.burning), reach - 1)
    out = np.zeros((world.h, world.w), bool)
    if fire.any():
        n = 2 * reach - 1
        for dy in range(n):
            for dx in range(n):
                out |= fire[dy : dy + world.h, dx : dx + world.w]
    return as_world(world, out)


def passable(world, deep: bool = False) -> np.ndarray:
    """Where it can walk: through water up to its hips, over ice that carries and bridges, and not close to a fire."""
    mc = world.cfg["monster"]
    ground = (world.water <= mc["wades"]) | (world.ice >= ICE_CARRIES) | (world.structure == BRIDGE)
    return (ground | deep) & ~_around_fires(world, int(mc["fire_reach"]))


def _to_edge(world, side: str, x: int, y: int) -> int:
    u, v = in_block(world, x, y)
    return {"north": v, "south": world.h - 1 - v, "west": u, "east": world.w - 1 - u}[side]


def route(world, x: int, y: int, sides: list[str], ok: np.ndarray | None = None) -> tuple[list, str] | None:
    """The easiest way from a cell to one of these edges, without that cell: (cells, which edge). None if there is none.
    Uphill and downhill cost it something, and trees a little: it goes around a thicket, but not around every tree."""
    mc, ok = world.cfg["monster"], passable(world) if ok is None else ok
    to = {"north": lambda u, v: v, "south": lambda u, v: world.h - 1 - v, "west": lambda u, v: u, "east": lambda u, v: world.w - 1 - u}
    left = lambda u, v: min(to[s](u, v) for s in sides)
    ok, trees, elev = as_block(world, ok), as_block(world, np.isin(world.veg, TREES)), as_block(world, world.elev)
    x, y = in_block(world, x, y)
    best, before, open_ = {(x, y): 0.0}, {}, [(float(left(x, y)), 0.0, (x, y))]
    while open_:
        _, cost, cell = heapq.heappop(open_)
        if cost > best[cell]:
            continue
        cx, cy = cell
        if left(cx, cy) == 0:
            way = [cell]
            while way[-1] in before:
                way.append(before[way[-1]])
            return [in_world(world, *c) for c in way[-2::-1]], next(s for s in sides if to[s](cx, cy) == 0)
        for sx in (-1, 0, 1):
            for sy in (-1, 0, 1):
                nx, ny = cx + sx, cy + sy
                if not (sx or sy) or not (0 <= nx < world.w and 0 <= ny < world.h) or not ok[ny, nx]:
                    continue
                c = cost + math.hypot(sx, sy) + mc["climbs"] * abs(float(elev[ny, nx] - elev[cy, cx])) + (mc["avoids_trees"] if trees[ny, nx] else 0.0)
                if c < best.get((nx, ny), math.inf):
                    best[nx, ny] = c
                    before[nx, ny] = cell
                    heapq.heappush(open_, (c + left(nx, ny), c, (nx, ny)))
    return None


def _come(world, engine, by_hand: bool = False, apart: float | None = None) -> bool:
    """In over an edge, not right beside anybody. Now and then no place will do: then it tries again in the next tick."""
    mc, rng, ok = world.cfg["monster"], world.monster_rng, passable(world)
    apart = min(mc["apart"] if apart is None else apart, 0.25 * min(world.w, world.h))
    folk = [(a.x, a.y) for a in (*world.agents.values(), *world.monsters.values()) if a.alive]
    for _ in range(6):
        side = str(rng.choice(list(SIDES)))
        i = int(rng.integers(world.w if side in ("north", "south") else world.h))
        x, y = in_world(world, *{"north": (i, 0), "south": (i, world.h - 1), "west": (0, i), "east": (world.w - 1, i)}[side])
        if not ok[y, x] or world.water[y, x] > world.cfg["water"]["wet_depth"] or any(apart_from(world, x, y, a, b) < apart for a, b in folk):
            continue
        found = route(world, x, y, [OPPOSITE[side]], ok)
        if found is None:
            continue
        m = Monster(world.next_monster, x, y, OPPOSITE[side], world.tick, path=found[0], by_hand=by_hand)
        world.next_monster += 1
        world.monsters[m.id] = m
        engine.emit("monster_came", monster=m.id, x=x, y=y, side=side, **({"by_hand": True} if by_hand else {}))
        _tread(world, engine, m)
        roar(world, engine, m, "it comes")
        return True
    return False


def _gone(world, engine, m: Monster) -> None:
    del world.monsters[m.id]
    engine.emit("monster_left", monster=m.id, x=m.x, y=m.y, side=m.side, wounded=m.health < 0.95)


# ---------- every tick ----------

def apart_from(world, x0: int, y0: int, x1: int, y1: int) -> int:
    (u0, v0), (u1, v1) = in_block(world, x0, y0), in_block(world, x1, y1)
    return max(abs(u0 - u1), abs(v0 - v1))


def by_a_fire(world, x: int, y: int) -> bool:
    """Whether somebody there is safe from it: within a step of something that burns."""
    ys, xs = np.arange(y - 1, y + 2) % world.h, np.arange(x - 1, x + 2) % world.w
    cells = np.ix_(ys, xs)
    return bool((world.campfire[cells] > 0).any() or world.burning[cells].any())


def _live(world, engine, m: Monster) -> None:
    mc, tick = world.cfg["monster"], world.tick
    if world.burning[m.y, m.x]:
        m.health -= 0.02
        if m.health <= 0:
            return _dies(world, engine, m, "burned")
    if tick < m.busy_until:
        return
    fires = _around_fires(world, int(mc["fire_reach"]))
    if fires[m.y, m.x]:
        return _back_off(world, engine, m, fires)

    hated = world.agents.get(m.after) if m.after else None
    if hated is None or not hated.alive or tick >= m.after_until or m.leaving or apart_from(world, m.x, m.y, hated.x, hated.y) > mc["loses_sight"] or by_a_fire(world, hated.x, hated.y):
        m.after = hated = None
    within = [o for o in (*world.agents.values(), *living(world), *(w for w in world.wolves.values() if w.alive)) if o.alive and apart_from(world, m.x, m.y, o.x, o.y) <= mc["reach"] and not by_a_fire(world, o.x, o.y)]
    if within and tick >= m.next_strike:
        return _strike(world, engine, m, within, hated)
    if hated is not None:
        m.doing = AFTER
        if apart_from(world, m.x, m.y, hated.x, hated.y) > mc["reach"]:
            m.path = []  # from wherever it gets to, it looks for a new way on
            _walk(world, engine, m, mc["charge"], lambda: _towards(world, m, (hated.x, hated.y), fires))
        return
    if not _find_way(world, engine, m, fires):
        return
    m.doing = LEAVING if m.leaving else WALKING
    _walk(world, engine, m, mc["charge" if m.leaving else "walk"], lambda: _next(world, m))


def _find_way(world, engine, m: Monster, fires: np.ndarray) -> bool:
    """Whether there is a way on. A new one is looked for when something burns on the old one, or there is none yet."""
    if _to_edge(world, m.side, m.x, m.y) == 0 and not m.path:
        _gone(world, engine, m)
        return False
    if m.path and not any(fires[y, x] for x, y in m.path[:12]):
        return True
    if m.held_since is not None and (world.tick - m.held_since) % 5:
        return False
    waited = 0 if m.held_since is None else world.tick - m.held_since
    patience = world.cfg["monster"]["waits"]
    turned = m.leaving or waited > patience
    found = route(world, m.x, m.y, list(SIDES) if turned else [m.side], passable(world, deep=waited > 2 * patience))
    if found is None:
        m.path, m.doing = [], WAITING
        if m.held_since is None:
            m.held_since = world.tick
            roar(world, engine, m, "fire")
        return False
    if turned and not m.leaving:
        m.leaving = True
        engine.emit("monster_turned", monster=m.id, x=m.x, y=m.y, why="fire")
    m.path, m.side = found
    m.held_since = None
    return True


def _walk(world, engine, m: Monster, speed: float, where) -> None:
    m.move_acc += speed
    while m.move_acc >= 1.0 and m.id in world.monsters:
        m.move_acc -= 1.0
        cell = where()
        if cell is None or _crowded(world, m, cell):
            m.move_acc = 0.0  # it doesn't step on the living: they are within its reach
            return
        m.x, m.y = cell
        if m.path and m.path[0] == cell:
            m.path.pop(0)
        _tread(world, engine, m)


def _crowded(world, m: Monster, cell: tuple[int, int]) -> bool:
    """Whether somebody it strikes stands in a cell or right beside it, and it would come closer to them: it is as wide as that."""
    for o in (*world.agents.values(), *world.deer.values(), *world.wolves.values()):
        if o.alive and (d := apart_from(world, *cell, o.x, o.y)) <= 1 and (d == 0 or d < apart_from(world, m.x, m.y, o.x, o.y)) and not by_a_fire(world, o.x, o.y):
            return True
    return False


def _next(world, m: Monster) -> tuple[int, int] | None:
    return m.path[0] if m.path else None


def _beside(world, m: Monster, bad: np.ndarray) -> list:
    ok = passable(world)
    return [(x, y) for x, y in _around(world, m) if ok[y, x] and not bad[y, x]]


def _towards(world, m: Monster, goal: tuple[int, int], fires: np.ndarray) -> tuple[int, int] | None:
    far = lambda c: math.hypot(*delta(world, *c, *goal))
    nearer = [c for c in _beside(world, m, fires) if far(c) < far((m.x, m.y))]
    return min(nearer, key=far, default=None)


def _back_off(world, engine, m: Monster, fires: np.ndarray) -> None:
    """Somebody has lit a fire right in front of it, or one is spreading: away from it, whatever it was about to do."""
    burning = [(int(x), int(y)) for y, x in np.argwhere((world.campfire > 0) | world.burning)]
    near = lambda c: min((max(map(abs, d)), math.hypot(*d)) for d in (delta(world, *c, x, y) for x, y in burning))
    deep = world.cfg["monster"]["wades"]
    free = [c for c in _around(world, m, itself=True) if world.water[c[1], c[0]] <= deep and not world.burning[c[1], c[0]] and world.campfire[c[1], c[0]] <= 0]
    m.doing, m.path, m.after = WALKING, [], None
    if world.tick - m.roared > world.cfg["monster"]["roars_apart"]:
        roar(world, engine, m, "fire")
    best = max(free, key=near, default=None)
    if best is not None and best != (m.x, m.y):
        _walk(world, engine, m, world.cfg["monster"]["charge"], lambda: best)


# ---------- what it breaks ----------

def _tread(world, engine, m: Monster) -> None:
    """What happens to the cell it steps on, and to the trees beside it."""
    mc, x, y = world.cfg["monster"], m.x, m.y
    if world.shelter[y, x] > 0:
        from ..agents.stores import spill

        what = "house" if world.house[y, x] else "shelter"
        # A finished house stands it once if it is in good order, though not without damage.
        left = float(world.shelter[y, x]) - world.cfg["house"]["monster_damage"] if world.house[y, x] == FINISHED else 0.0
        if left > 0.02:
            world.shelter[y, x] = left
        else:
            world.shelter[y, x] = world.shelter_quality[y, x] = 0.0
            nothing_left(world, x, y)
            spill(world, (x, y))
            world.makers.pop((x, y), None)
        _broke(world, engine, m, what, x, y, whole=left <= 0.02)
    if world.structure[y, x] == WALL:
        take_down(world, x, y)
        world.makers.pop((x, y), None)
        _broke(world, engine, m, "wall", x, y)
    world.cold_fire[y, x] = 0.0
    for cx, cy in _around(world, m, itself=True):
        if world.veg[cy, cx] in TREES and not world.burning[cy, cx] and ((cx, cy) == (x, y) or world.monster_rng.random() < mc["beside"]):
            fell(world, cx, cy)
            engine.emit("monster_felled", monster=m.id, x=cx, y=cy)
    if world.veg[y, x] in TRAMPLED:
        _clear_cell(world, x, y)


def fell(world, x: int, y: int) -> None:
    """A tree breaks. A stump is left, and part of its wood, for anyone to take."""
    from ..agents.belongings import put

    pieces = max(1, int(world.growth[y, x] / WOOD_SHARE * world.cfg["monster"]["wood_left"] + 0.5))
    grown = float(world.growth[y, x])
    _clear_cell(world, x, y)
    world.broken[y, x] = 1.0 if grown > 0.3 else 0.0  # of a sapling nothing is left to see
    put(world, "wood", pieces, x, y, broken=True)


def _broke(world, engine, m: Monster, what: str, x: int, y: int, whole: bool = True) -> None:
    from ..agents.character import frightened
    from ..agents.sight import sees

    m.strike = {"how": "slam", "tick": world.tick, "at": [x, y]}
    m.busy_until, m.doing = world.tick + int(world.cfg["monster"]["blow_takes"]), STRIKING
    engine.emit("monster_broke", monster=m.id, what=what, x=x, y=y, **({} if whole else {"stands": True}))
    for a in world.agents.values():
        if a.alive and not a.is_sleeping(world.tick) and sees(world, a, x, y):
            mine = any(p["kind"] == ("shelter" if what == "house" else what) and not p["from"] and (p["x"], p["y"]) == (x, y) for p in a.places)
            a.remember(world.tick, f"{m.id} breaks {'your' if mine else 'a'} {what} to pieces" if whole else f"{m.id} breaks through {'your' if mine else 'a'} {what}; it still stands, but badly damaged")
            a.wake_up(f"{m.id} breaks a {what}")
            frightened(world, a, f"{m.id} broke a {what}", 0.3)


# ---------- whom it strikes ----------

def _strike(world, engine, m: Monster, within: list, hated) -> None:
    """Its claws for several at once, both fists for whoever has wounded it, otherwise fist after fist."""
    from ..agents.character import frightened
    from ..agents.sight import sees

    mc, rng, tick = world.cfg["monster"], world.monster_rng, world.tick
    nearest = min(within, key=lambda o: (o is not hated, apart_from(world, m.x, m.y, o.x, o.y), o.id))
    how = "claws" if len(within) > 1 else "slam" if nearest is hated else "fists"
    m.strike = {"how": how, "tick": tick, "at": [nearest.x, nearest.y]}
    m.next_strike, m.busy_until, m.doing = tick + int(mc["strikes_every"]), tick + int(mc["blow_takes"]), STRIKING
    struck = []
    for o in within if how == "claws" else [nearest]:
        blows = {"claws": [mc["claws"]], "slam": [mc["slam"]], "fists": [mc["fist"], mc["fist"]]}[how]
        lost = sum(b for b in blows if rng.random() < mc["lands"])
        if o.id not in world.agents:
            if lost:
                _strike_animal(world, engine, o, lost)
            continue
        if o.is_sleeping(tick):
            o.sleeping_until = tick
        o.energy -= lost
        if lost:
            o.hurt_by = CAUSE
        struck.append(o)
        engine.emit("monster_struck", agent=o.id, monster=m.id, how=how, x=o.x, y=o.y, landed=bool(lost), lost=round(lost))
        it = m.id if o.id in m.seen else f"{LOOKS} ({m.id})"  # whoever slept hasn't seen it coming
        o.remember(tick, f"{it} strikes you: you lose {round(lost)} energy" if lost else f"{it} strikes at you and misses")
        o.wake_up(f"{m.id} strikes at you")
        frightened(world, o, f"{m.id} struck at you", 1.0 if lost else 0.8)
    for a in world.agents.values():
        if struck and a.alive and a not in struck and not a.is_sleeping(tick) and sees(world, a, struck[0].x, struck[0].y):
            a.remember(tick, f"you see {m.id} strike at {' and '.join(o.id for o in struck)}")
            a.wake_up(f"{m.id} strikes someone near you")
            frightened(world, a, f"{m.id} struck {struck[0].id}", 0.5)


def _strike_animal(world, engine, o, lost: float) -> None:
    from .wolves import scare, wolf_dies

    if o.kind == "deer":
        o.health -= lost / world.cfg["deer"]["health"]
        if o.health <= 0:
            die(world, engine, o, CAUSE)
    else:
        o.health -= lost / world.cfg["wolves"]["health"]
        scare(world, o)
        if o.health <= 0:
            wolf_dies(world, engine, o, CAUSE)


# ---------- what one notices of it ----------

def roar(world, engine, m: Monster, why: str) -> None:
    """Heard from afar, and nobody sleeps through it."""
    from ..agents.body import compass
    from ..agents.character import frightened
    from ..agents.knowledge import MONSTER, learn
    from ..agents.sight import sees

    tick = world.tick
    m.roared, m.doing = tick, ROARING
    m.busy_until = tick + int(world.cfg["monster"]["roar_takes"])
    engine.emit("monster_roared", monster=m.id, x=m.x, y=m.y, why=why)
    for a in world.agents.values():
        if not a.alive or not _hears(world, m, a):
            continue
        asleep = a.is_sleeping(tick)
        if asleep:
            a.sleeping_until = tick
        dx, dy = delta(world, a.x, a.y, m.x, m.y)
        if sees(world, a, m.x, m.y) and not asleep:
            a.remember(tick, f"{m.id} roars")
        else:
            a.remember(tick, ("a terrible roar wakes you" if asleep else "you hear a terrible roar") + f"; it comes from the {compass(dx, dy)}")
            frightened(world, a, "you heard a terrible roar", 0.4)
        a.wake_up("a terrible roar")
        if why == "fire" and not asleep and in_sight(world, a, m):
            learn(world, engine, a, MONSTER, f"you have seen how fire holds {m.id} back")


def _hears(world, m: Monster, a) -> bool:
    return max(map(abs, delta(world, a.x, a.y, m.x, m.y))) <= world.cfg["monster"]["roar_reach"]


def in_sight(world, a, m: Monster) -> bool:
    """Its eyes glow: in the dark it is seen from as far as by day."""
    from ..agents.sight import by_day

    return not a.is_sleeping(world.tick) and max(map(abs, delta(world, a.x, a.y, m.x, m.y))) <= by_day(world, a)


NEAR = 4  # steps from which it is told once more


def _show(world, m: Monster) -> None:
    """Whoever sees it for the first time is told what it sees, and once more when it is close. No more than that."""
    from ..agents.body import compass
    from ..agents.character import frightened

    tick = world.tick
    for a in world.agents.values():
        if not a.alive or not in_sight(world, a, m):
            continue
        dx, dy = delta(world, a.x, a.y, m.x, m.y)
        d = max(abs(dx), abs(dy))
        last, nearest = m.seen.get(a.id, (-(10**9), 10**9))
        new = tick - last > 60
        if new:
            nearest = 10**9
        if new or (d <= NEAR < nearest):
            nearest = d
            steps = f"{d} step{'s' if d != 1 else ''} to the {compass(dx, dy)}"
            a.remember(tick, f"{LOOKS} is there, {steps} of you ({m.id})" if new else f"{m.id} is only {steps} of you now")
            a.wake_up(f"you see {LOOKS}" if new else f"{m.id} is close to you")
            frightened(world, a, f"you saw {LOOKS}" if new else f"{m.id} came close to you", 0.7 if new else 0.5)
        m.seen[a.id] = [tick, min(nearest, d) if d <= NEAR else nearest]


# ---------- fighting it ----------

def wound(world, engine, m: Monster, damage: float, by: str) -> bool:
    """A spear hits. It roars, goes after whoever did that, and from a certain point on only wants to get away.
    Returns whether it dies."""
    mc = world.cfg["monster"]
    if by not in m.hunters:
        m.hunters.append(by)
    m.health -= damage / mc["health"]
    if m.health <= 1e-6:
        _dies(world, engine, m, "hunted")
        return True
    if m.health < mc["gives_up"] and not m.leaving:
        m.leaving, m.after, m.path = True, None, []
        engine.emit("monster_turned", monster=m.id, x=m.x, y=m.y, why="wounds")
    elif not m.leaving:
        m.after, m.after_until = by, world.tick + int(mc["anger"])
    if world.tick - m.roared > mc["roars_apart"]:
        roar(world, engine, m, "wounded")
    return False


def _dies(world, engine, m: Monster, cause: str) -> None:
    m.health, m.food, m.died, m.cause, m.doing = 0.0, float(world.cfg["monster"]["food"]), world.tick, cause, DEAD
    m.path, m.after = [], None
    engine.emit("monster_died", monster=m.id, x=m.x, y=m.y, cause=cause, by=list(m.hunters))
    if cause != "hunted":  # otherwise those who see it are told who did it (agents/actions.py)
        for a in world.agents.values():
            if a.alive and in_sight(world, a, m):
                a.remember(world.tick, f"{m.id} falls down and dies")
                a.wake_up(f"{m.id} has died")

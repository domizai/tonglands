"""Deer: herds that graze by day, rest by night, flee from beings, wolves and fire, breed, and can be hunted out.

They follow simple rules, no model thinks for them. A deer runs faster than an agent walks, but
only for as long as its breath lasts; then it is slower. Water, walls and other hunters are in its
way as they are in everybody's. A dead deer lies where it fell and is meat until it rots.

They eat grass, and crops as well if nobody is near. Once the last pair is gone, so are
the deer, until others come from elsewhere.
"""

import math
from dataclasses import dataclass, field

import numpy as np

from ..beasts import MELLOW
from ..materials import Veg
from . import arrivals
from .seasons import thin

SIDES = [(sx, sy) for sx in (-1, 0, 1) for sy in (-1, 0, 1) if sx or sy]
YOUNG = 0.8  # of full size: below this others see a young deer
LOOK = 3  # steps a grazing deer looks around for something better to eat


@dataclass
class Deer:
    number: int
    x: int
    y: int
    herd: int
    born: int
    lifespan: int
    health: float = 1.0          # share left; at 0 it dies
    fed: float = 0.8             # 0 starved .. 1 full
    breath: float = 1.0          # what is left for running
    doing: str = "grazing"       # grazing, resting, running, swimming
    running_until: int = -1      # keeps running a little after the danger is out of sight
    move_acc: float = 0.0
    next_bite: int = 0
    last_birth: int = -10**9
    died: int | None = None
    cause: str | None = None
    food: float = 0.0            # meat on it, once dead
    hunters: list = field(default_factory=list)  # ids of those who hit it
    kind = "deer"
    called = MELLOW

    @property
    def id(self) -> str:
        return f"mellow{self.number}"

    @property
    def alive(self) -> bool:
        return self.died is None


def delta(world, x0: int, y0: int, x1: int, y1: int) -> tuple[int, int]:
    """Shortest offset on the wrapping map."""
    return (x1 - x0 + world.w // 2) % world.w - world.w // 2, (y1 - y0 + world.h // 2) % world.h - world.h // 2


def distance(world, x0: int, y0: int, x1: int, y1: int) -> int:
    return max(map(abs, delta(world, x0, y0, x1, y1)))


def size(world, d: Deer) -> float:
    """1 for a grown deer; a fawn starts at `fawn_size`."""
    dc = world.cfg["deer"]
    age = (world.tick if d.alive else d.died) - d.born
    return min(1.0, dc["fawn_size"] + (1.0 - dc["fawn_size"]) * age / dc["grown_after"])


def meat(world, d: Deer) -> float:
    """What is on it: less on a young one, and less the longer winter lasts."""
    dc = world.cfg["deer"]
    return dc["food"] * size(world, d) * (1.0 - dc["thin_in_winter"] * thin(world))


def living(world) -> list[Deer]:
    return [d for d in world.deer.values() if d.alive]


def is_night(world) -> bool:
    return not 5 / 24 <= world.time_of_day < 21 / 24


def grazing_land(world) -> np.ndarray:
    return np.isin(world.veg, (Veg.GRASS, Veg.GRAIN))


def room_for(world) -> float:
    """How many deer the land feeds. In a small world they stand closer together, or there would be next to none."""
    dc = world.cfg["deer"]
    small = min(1.0, min(world.w, world.h) / 256)
    return float(grazing_land(world).sum()) / (dc["land_per_deer"] * small ** dc["closer"])


# ---------- the beginning ----------

def init_deer(world) -> None:
    dc = world.cfg["deer"]
    seed = int(world.cfg["world"]["seed"])
    world.deer, world.herds, world.next_deer = {}, {}, 1
    world.deer_rng = rng = np.random.default_rng(seed + 178)  # their own, so everything else in known worlds stays as it is
    if not dc["enabled"]:
        return
    count = round(room_for(world) * dc["start_share"])
    if count < 2 and room_for(world) >= 1.2:
        count = 2  # a small world that feeds nearly two has a pair
    green = np.argwhere(grazing_land(world) & (world.water <= world.cfg["water"]["wet_depth"]))
    if count < 2 or not len(green):
        return
    for herd in range(1, max(1, round(count / dc["herd_size"])) + 1):
        spots = [tuple(map(int, green[rng.integers(len(green))])) for _ in range(20)]
        # Good grazing, and away from the other herds.
        apart = lambda s: min((distance(world, s[1], s[0], h["x"], h["y"]) for h in world.herds.values()), default=40)
        y, x = max(spots, key=lambda s: min(40, apart(s)) / 40 + _green(world, s[1], s[0]))
        world.herds[herd] = {"x": x, "y": y, "until": int(rng.integers(200, 600))}
        n = count // max(1, round(count / dc["herd_size"]))
        near = sorted((c for c in green if distance(world, x, y, int(c[1]), int(c[0])) <= 4), key=lambda c: rng.random())
        for cy, cx in near[:n]:
            life = _lifespan(world)
            _add(world, int(cx), int(cy), herd, born=world.tick - int(rng.uniform(0.15, 0.7) * life), lifespan=life)


def _lifespan(world) -> int:
    differs = world.cfg["deer"]["lifespan_differs"]
    return int(world.cfg["deer"]["lifespan"] * world.deer_rng.uniform(1.0 - differs, 1.0 + differs))


def _add(world, x: int, y: int, herd: int, born: int, lifespan: int) -> Deer:
    d = Deer(world.next_deer, x, y, herd, born, lifespan)
    world.next_deer += 1
    world.deer[d.id] = d
    return d


def _green(world, x: int, y: int, r: int = 4) -> float:
    """Share of the ground around a cell that is good to graze."""
    around = np.ix_(np.arange(y - r, y + r + 1) % world.h, np.arange(x - r, x + r + 1) % world.w)
    return float(np.isin(world.veg[around], (Veg.GRASS, Veg.GRAIN)).mean())


# ---------- every tick ----------

def _come_back(world, engine) -> None:
    """Where there is grazing and hardly a deer left, a few walk in sooner or later, far from everybody (arrivals.py)."""
    dc, rng = world.cfg["deer"], world.deer_rng
    if dc["come_back_after"] <= 0 or len(living(world)) >= 2 or room_for(world) < 1 or rng.random() > 50 / dc["come_back_after"]:
        return
    if any(h.get("coming") for h in world.herds.values()):
        return
    others = [(o.x, o.y) for o in (*world.agents.values(), *world.wolves.values(), *living(world)) if o.alive]
    free = lambda x, y: _free(world, x, y, set(others)) and world.water[y, x] <= world.cfg["water"]["wet_depth"]
    if (at := arrivals.gate(world, rng, others, free)) is None:
        return
    x, y = arrivals.inland(world, rng, at, free, lambda x, y: _green(world, x, y))
    n = max(2, min(int(dc["come_back"]), int(room_for(world))))
    world.herds[max(world.herds, default=0) + 1] = {"x": x, "y": y, "until": world.tick + 400, "coming": arrivals.announce(world, engine, "Mellows", n, at)}


def _walk_in(world) -> None:
    """The next of those who are on their way in."""
    dc, rng = world.cfg["deer"], world.deer_rng
    for h, herd in world.herds.items():
        if herd.get("coming"):
            there = {(o.x, o.y) for o in (*world.agents.values(), *world.wolves.values(), *living(world)) if o.alive}
            if cell := arrivals.next_in(world, herd, lambda x, y: _free(world, x, y, there)):
                _add(world, *cell, h, born=world.tick - int(dc["grown_after"] * rng.uniform(1.0, 1.5)), lifespan=_lifespan(world))


def deer_herds(world, engine) -> None:
    if world.tick % 50 == 0 and world.cfg["deer"]["enabled"]:
        _come_back(world, engine)
    _walk_in(world)
    if not world.deer:
        return
    dc, tick = world.cfg["deer"], world.tick
    for d in [d for d in world.deer.values() if not d.alive and (tick - d.died > dc["rots_after"] or d.food < 0.05)]:
        del world.deer[d.id]
    herd = living(world)
    if not herd:
        return
    taken = {(d.x, d.y) for d in herd} | {(a.x, a.y) for a in (*world.agents.values(), *world.wolves.values()) if a.alive}
    fires = [(int(x), int(y)) for y, x in np.argwhere(world.campfire > 0)]
    burning = bool(world.burning.any())
    night = is_night(world)
    _move_herds(world, herd)

    alarmed: list = []  # (herd, x, y, what it runs from)
    for d in herd:
        threats = _threats(world, d, fires, burning, night)
        if not threats:  # one that runs takes the others with it
            threats = next((t for h, x, y, t in alarmed if h == d.herd and distance(world, d.x, d.y, x, y) <= dc["alarm"]), [])
        else:
            alarmed.append((d.herd, d.x, d.y, threats))
        _live(world, engine, d, threats, taken, night)
    if tick % 50 == 0:
        _breed(world, [d for d in herd if d.alive], taken)


def bold(d: Deer) -> float:
    """How close it lets others come, 1 as usual: a hungry one must graze, whoever is about."""
    return min(1.0, max(0.3, d.fed / 0.5))


def _threats(world, d: Deer, fires: list, burning: bool, night: bool) -> list[tuple[int, int]]:
    """What a deer runs from: beings and wolves that are too close, more so if it already runs, and fire."""
    dc = world.cfg["deer"]
    running = d.running_until > world.tick
    # In a small world nobody is ever 18 steps away: it would run until it starves.
    safe = min(dc["safe"], 0.3 * min(world.w, world.h)) * bold(d)
    out = []
    for a in world.agents.values():
        if not a.alive:
            continue
        reach = safe if running else min(safe, noticed_from(world, a, resting=night) * bold(d))
        if a.is_sleeping(world.tick):
            reach = min(reach, 2)
        if distance(world, d.x, d.y, a.x, a.y) <= reach:
            out.append((a.x, a.y))
    for w in world.wolves.values():
        if w.alive and distance(world, d.x, d.y, w.x, w.y) <= (safe if running else min(safe, dc["notice"] * (0.5 if night else 1.0) * bold(d))):
            out.append((w.x, w.y))
    for m in world.monsters.values():
        if m.alive and distance(world, d.x, d.y, m.x, m.y) <= min(safe, 8):
            out.append((m.x, m.y))
    out += [f for f in fires if distance(world, d.x, d.y, *f) <= 5]
    if burning:
        offs = np.arange(-5, 6)
        near = np.argwhere(world.burning[np.ix_((d.y + offs) % world.h, (d.x + offs) % world.w)])
        out += [((d.x + int(x) - 5) % world.w, (d.y + int(y) - 5) % world.h) for y, x in near[:12]]
    return out


def noticed_from(world, agent, resting: bool = False) -> float:
    """Steps from which a deer notices a being. A good hunter gets closer, and so does everybody to one that rests."""
    dc = world.cfg["deer"]
    far = dc["notice"] - (dc["notice"] - dc["notice_hunter"]) * agent.skills.get("hunt", 0.0)
    return far * (0.5 if resting else 1.0)


def _live(world, engine, d: Deer, threats: list, taken: set, night: bool) -> None:
    dc, tick = world.cfg["deer"], world.tick
    d.fed -= 1.0 / dc["starves_after"]
    d.health = min(1.0, d.health + 1.0 / dc["heals_in"])
    if world.burning[d.y, d.x]:
        d.health -= 0.05
    if d.health <= 0 or d.fed <= 0 or tick - d.born > d.lifespan:
        return die(world, engine, d, "burned" if d.health <= 0 else "starved" if d.fed <= 0 else "old age")

    if in_deep_water(world, d):
        return swim(world, d, taken, lambda: die(world, engine, d, "drowned"))
    if threats:
        d.running_until = tick + 5
    was_running, d.doing = d.doing == "running", "running" if d.running_until > tick else "resting" if night else "grazing"
    if d.doing == "running":
        if threats and not was_running:
            _leave(world, d, threats)
        # Out of breath, or badly hurt, it is slower than those who follow it.
        fast = dc["walk"] + (dc["run"] - dc["walk"]) * (0.4 + 0.6 * max(0.0, d.health))
        d.move_acc += fast if d.breath > 0 else dc["walk"]
        while d.move_acc >= 1.0:
            d.move_acc -= 1.0
            d.breath = max(0.0, d.breath - _sides(world, d, threats) / dc["breath"])
            _go(world, d, _away(world, d, threats, taken) if threats else None, taken)
        return
    d.breath = min(1.0, d.breath + 1.0 / dc["breath_back"])
    herd = world.herds[d.herd]
    far = distance(world, d.x, d.y, herd["x"], herd["y"])
    if night and far <= 8:
        return
    d.move_acc += dc["walk"]
    if tick >= d.next_bite and not night:
        d.next_bite = tick + int(dc["bite_every"])
        if d.fed < 0.98:
            _graze(world, engine, d)
    if d.move_acc >= 1.0:
        d.move_acc = 0.0
        goal = (herd["x"], herd["y"]) if far > 5 else _tastiest(world, d)
        _go(world, d, _towards(world, d, goal, taken), taken)


def die(world, engine, d: Deer, cause: str) -> None:
    d.food = meat(world, d)
    d.died, d.cause, d.doing = world.tick, cause, "dead"
    if cause != "hunted":
        engine.emit("deer_died", deer=d.id, x=d.x, y=d.y, cause=cause)


# ---------- moving ----------

def _free(world, x: int, y: int, taken: set) -> bool:
    from ..agents.body import walkable  # the same ground carries them; imported here, agents import the systems

    return (x, y) not in taken and not world.burning[y, x] and world.shelter[y, x] == 0 and walkable(world, x, y)


def in_deep_water(world, animal) -> bool:
    from ..agents.body import water_at

    return water_at(world, animal.x, animal.y) > world.cfg["agents"]["deep_water"]


def swim(world, animal, taken: set, drowns) -> None:
    """A Mellow or a Snarl that has fallen in swims to the nearest place where it can stand, as a being does, and gets weaker."""
    from ..agents.body import to_shore

    ac = world.cfg["agents"]
    animal.doing = "swimming"
    animal.health -= ac["drown_cost"] / 10_000
    if animal.health <= 0:
        return drowns()
    animal.move_acc += ac["swim"]
    if animal.move_acc >= 1.0:
        animal.move_acc = 0.0
        if way := to_shore(world, animal.x, animal.y, taken - {(animal.x, animal.y)}):
            _go(world, animal, way[0], taken)


def _around(world, d: Deer) -> list[tuple[int, int]]:
    return [((d.x + sx) % world.w, (d.y + sy) % world.h) for sx, sy in SIDES]


def _go(world, d: Deer, cell, taken: set) -> None:
    if cell is not None:
        taken.discard((d.x, d.y))
        d.x, d.y = cell
        taken.add(cell)


def _away(world, d: Deer, threats: list, taken: set):
    """The free cell next to it furthest from what it runs from, or None if it is cornered."""
    def danger(x, y):  # near ones count most
        return sum(1.0 / max(0.5, math.hypot(*delta(world, x, y, *t))) ** 2 for t in threats)

    free = [c for c in _around(world, d) if _free(world, *c, taken)]
    best = min(free, key=lambda c: (danger(*c), world.deer_rng.random()), default=None)
    return best if best is not None and danger(*best) < danger(d.x, d.y) else None


def _sides(world, d: Deer, threats: list) -> int:
    """From how many sides it is pressed, at least 60 degrees apart. Having to turn, it tires that much faster."""
    sides: list = []
    for t in threats:
        dx, dy = delta(world, d.x, d.y, *t)
        angle = math.atan2(dy, dx)
        if all(abs((angle - s + math.pi) % (2 * math.pi) - math.pi) >= math.pi / 3 for s in sides):
            sides.append(angle)
    return max(1, len(sides))


def _towards(world, d: Deer, goal, taken: set):
    if goal is None or goal == (d.x, d.y):
        return None
    here = math.hypot(*delta(world, d.x, d.y, *goal))
    free = [c for c in _around(world, d) if _free(world, *c, taken)]
    ahead = [c for c in free if math.hypot(*delta(world, *c, *goal)) < here]
    if ahead:
        return min(ahead, key=lambda c: math.hypot(*delta(world, *c, *goal)))
    return free[int(world.deer_rng.integers(len(free)))] if free else None  # something is in the way: wander


# ---------- herds ----------

def _move_herds(world, deer_alive: list) -> None:
    """Each herd grazes around a spot, and moves on to another after a while."""
    dc = world.cfg["deer"]
    members: dict = {}
    for d in deer_alive:
        members.setdefault(d.herd, []).append(d)
    for h in [h for h in world.herds if h not in members]:  # nobody else comes in after the last one
        del world.herds[h]
    for h, ds in members.items():
        if len(ds) == 1 and len(members) > 1 and ds[0].doing != "running" and not world.herds[h].get("coming"):  # the last of its herd joins the nearest other
            d = ds[0]
            d.herd = min((o for o in world.herds if o != h), key=lambda o: distance(world, d.x, d.y, world.herds[o]["x"], world.herds[o]["y"]))
            del world.herds[h]
            return
        if len(ds) > 2 * dc["herd_size"]:  # too many for one: half of them go their own way
            new = max(world.herds) + 1
            world.herds[new] = {**{k: v for k, v in world.herds[h].items() if k != "coming"}, "until": world.tick}
            for d in ds[::2]:
                d.herd = new
            return
        if world.tick >= world.herds[h]["until"] and not is_night(world):
            _new_spot(world, h)


def _new_spot(world, h: int, away_from: list = ()) -> None:
    rng, spot = world.deer_rng, world.herds[h]
    beings = [(a.x, a.y) for a in (*world.agents.values(), *world.wolves.values()) if a.alive]
    best = None
    for _ in range(12):
        angle, far = rng.uniform(0, 2 * math.pi), rng.uniform(12, 24)
        x, y = int(spot["x"] + far * math.cos(angle)) % world.w, int(spot["y"] + far * math.sin(angle)) % world.h
        if not _free(world, x, y, set()):
            continue
        near = min((distance(world, x, y, *b) for b in [*beings, *away_from]), default=99)
        value = _green(world, x, y) + min(near, 20) / 20 + 0.2 * rng.random()
        if best is None or value > best[0]:
            best = (value, x, y)
    if best:
        spot["x"], spot["y"] = best[1:]
    spot["until"] = world.tick + int(rng.integers(300, 900))


def _leave(world, d: Deer, threats: list) -> None:
    """Scared off, the herd grazes somewhere else afterwards. Once per scare is enough."""
    herd = world.herds[d.herd]
    if world.tick - herd.get("scared", -10**9) > 60:
        herd["scared"] = world.tick
        _new_spot(world, d.herd, away_from=threats)


# ---------- eating and breeding ----------

def _taste(world, x: int, y: int) -> float:
    """How good what grows here is to a deer. It doesn't tell a field from wild grain."""
    x, y = x % world.w, y % world.h
    v, growth, food = int(world.veg[y, x]), float(world.growth[y, x]), float(world.food[y, x])
    if v == Veg.GRASS:
        return growth if growth > 0.2 else 0.0
    if v in (Veg.GRAIN, Veg.ROOTS):
        return growth + food
    if v == Veg.BERRY:
        return 2.0 * food
    return 1.0 if v == Veg.FRUIT_TREE and growth < 0.3 else 0.0  # a sapling; grown trees are out of reach


def _tastiest(world, d: Deer) -> tuple[int, int]:
    cells = [(d.x + sx, d.y + sy) for sx in range(-LOOK, LOOK + 1) for sy in range(-LOOK, LOOK + 1)]
    x, y = max(cells, key=lambda c: _taste(world, *c) - 0.1 * max(abs(c[0] - d.x), abs(c[1] - d.y)) + 0.5 * world.deer_rng.random())
    return x % world.w, y % world.h


def _graze(world, engine, d: Deer) -> None:
    """One bite of what grows where it stands: first the food on it, then the plant itself."""
    x, y, dc = d.x, d.y, world.cfg["deer"]
    if _taste(world, x, y) <= 0:
        return
    planted = world.tended[y, x] > 0
    bite = dc["bite"]
    if world.food[y, x] > 0.05:
        eaten = min(bite, float(world.food[y, x]))
        world.food[y, x] -= eaten
    else:
        eaten = min(bite, float(world.growth[y, x]) + 0.05)
        world.growth[y, x] = max(0.0, float(world.growth[y, x]) - bite)
        if world.growth[y, x] <= 0.0 and world.veg[y, x] != Veg.GRASS:
            from .plants import _clear_cell

            _clear_cell(world, x, y)
    d.fed = min(1.0, d.fed + dc["bite_feeds"] * eaten / bite)
    if planted:
        _tell_farmers(world, engine, d)


def _tell_farmers(world, engine, d: Deer) -> None:
    """Whoever sowed here and sees it, learns of it; once in a while, not with every bite."""
    from ..agents.relations import sees

    herd = world.herds[d.herd]
    if world.tick - herd.get("raid", -10**9) < 100:
        return
    herd["raid"] = world.tick
    engine.emit("grazed", deer=d.id, x=d.x, y=d.y)
    for a in world.agents.values():
        if sees(world, a, d.x, d.y) and any(p["kind"] == "field" and not p["from"] and distance(world, p["x"], p["y"], d.x, d.y) <= 2 for p in a.places):
            a.remember(world.tick, f"{d.id} eats from your field")
            a.wake_up("a Mellow eats from your field")


def _breed(world, herd: list, taken: set) -> None:
    """A well-fed doe has a fawn now and then, the less often the fuller the land is."""
    dc, rng = world.cfg["deer"], world.deer_rng
    room, count = max(1.0, room_for(world)), len(herd)
    grown = [d for d in herd if size(world, d) >= 1.0]
    for d in grown:
        space = 1.0 - count / room
        if space <= 0:
            return
        if d.fed < 0.5 or world.tick - d.last_birth < dc["fawn_every"] or rng.random() > dc["breed"] * 50 * space:
            continue
        if not any(o is not d and distance(world, d.x, d.y, o.x, o.y) <= 12 for o in grown):
            continue
        cell = next((c for c in _around(world, d) if _free(world, *c, taken)), None)
        if cell is not None:
            fawn = _add(world, *cell, d.herd, born=world.tick, lifespan=_lifespan(world))
            taken.add(cell)
            count += 1
            d.last_birth, fawn.fed = world.tick, 0.8


# ---------- hunting (for agents) ----------

def startle(world, d: Deer) -> None:
    """A blow or a spear out of nowhere: it runs, even if it had noticed nobody."""
    d.running_until = world.tick + 5


def wound(world, engine, d: Deer, share: float, by: str) -> bool:
    """A blow lands. `share` is how much of a grown deer's health it takes. Returns whether it dies."""
    startle(world, d)
    if by not in d.hunters:
        d.hunters.append(by)
    d.health -= share / size(world, d)
    d.breath = min(1.0, d.breath + world.cfg["deer"]["fright"])  # it bolts
    if d.health > 1e-6:
        return False
    die(world, engine, d, "hunted")
    return True

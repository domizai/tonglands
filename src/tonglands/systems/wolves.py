"""Wolves: small packs that live on deer, and at night go for a being that is alone.

Like deer they follow simple rules. They rest by day and hunt from dusk to dawn once they are
hungry; close to starving they also hunt by day. They run a little slower than deer but for longer,
and several of them tire a deer faster (systems/deer.py). What a pack kills lies there, and they eat
from any dead animal they find, also from one that beings have killed.

They keep away from campfires, and from beings who stay together. Somebody in a good shelter is safe
from them too. A wolf that is hit runs off for a while, and if one of them dies the pack leaves.
"""

import math
from dataclasses import dataclass, field

import numpy as np

from ..beasts import SNARL
from . import arrivals
from .deer import _away, _free, _green, _towards, die, distance, in_deep_water, living, swim

COMING, EATING, RESTING, ROAMING, RUNNING = "coming closer", "eating", "resting", "roaming", "running away"


@dataclass
class Wolf:
    number: int
    x: int
    y: int
    pack: int
    born: int
    lifespan: int
    health: float = 1.0
    fed: float = 0.7
    breath: float = 1.0
    doing: str = ROAMING
    afraid_until: int = -1       # it was hit and keeps running
    move_acc: float = 0.0
    next_bite: int = 0
    bit: list | None = None      # [tick, whether it landed, x, y of its prey]: its last bite, so that whoever watches sees it once
    last_birth: int = -10**9
    died: int | None = None
    cause: str | None = None
    food: float = 0.0
    hunters: list = field(default_factory=list)
    kind = "wolf"
    called = SNARL

    @property
    def id(self) -> str:
        return f"snarl{self.number}"

    @property
    def alive(self) -> bool:
        return self.died is None


def pack_living(world) -> list[Wolf]:
    return [w for w in world.wolves.values() if w.alive]


def room_for_wolves(world) -> float:
    """How many wolves the deer can feed."""
    return len(living(world)) / world.cfg["wolves"]["deer_per_wolf"]


def init_wolves(world) -> None:
    wc = world.cfg["wolves"]
    world.wolves, world.packs, world.next_wolf = {}, {}, 1
    world.wolf_rng = rng = np.random.default_rng(int(world.cfg["world"]["seed"]) + 291)
    count = round(room_for_wolves(world))
    if not wc["enabled"] or count < 1:
        return
    count = max(2, count)
    dry = np.argwhere((world.water <= world.cfg["water"]["wet_depth"]) & (world.veg > 0))
    for pack in range(1, max(1, round(count / wc["pack_size"])) + 1):
        # Away from the herds, or the first night ends them.
        spots = [tuple(map(int, dry[rng.integers(len(dry))])) for _ in range(20)]
        y, x = max(spots, key=lambda s: min((distance(world, s[1], s[0], d.x, d.y) for d in living(world)), default=0))
        world.packs[pack] = {"x": x, "y": y, "until": int(rng.integers(200, 600)), "prey": None, "since": 0, "calm": 0}
        near = sorted((c for c in dry if distance(world, x, y, int(c[1]), int(c[0])) <= 3), key=lambda c: rng.random())
        for cy, cx in near[: max(2, count // max(1, round(count / wc["pack_size"])))]:
            life = _lifespan(world)
            w = _add(world, int(cx), int(cy), pack, born=world.tick - int(rng.uniform(0.15, 0.6) * life), lifespan=life)
            w.fed = float(rng.uniform(0.6, 0.9))


def _lifespan(world) -> int:
    differs = world.cfg["wolves"]["lifespan_differs"]
    return int(world.cfg["wolves"]["lifespan"] * world.wolf_rng.uniform(1.0 - differs, 1.0 + differs))


def _add(world, x: int, y: int, pack: int, born: int, lifespan: int) -> Wolf:
    w = Wolf(world.next_wolf, x, y, pack, born, lifespan)
    world.next_wolf += 1
    world.wolves[w.id] = w
    return w


# ---------- every tick ----------

def wolf_packs(world, engine) -> None:
    if world.tick % 50 == 0 and world.cfg["wolves"]["enabled"]:
        _come_back(world, engine)
    _walk_in(world)
    if not world.wolves:
        return
    wc, tick = world.cfg["wolves"], world.tick
    for w in [w for w in world.wolves.values() if not w.alive and (tick - w.died > world.cfg["deer"]["rots_after"] or w.food < 0.05)]:
        del world.wolves[w.id]
    alive = pack_living(world)
    if not alive:
        return
    taken = {(o.x, o.y) for o in (*alive, *living(world), *(a for a in world.agents.values() if a.alive))}
    fires = [(int(x), int(y)) for y, x in np.argwhere(world.campfire > 0)]
    beings = [a for a in world.agents.values() if a.alive]
    together = {a.id for a in beings if any(b is not a and distance(world, a.x, a.y, b.x, b.y) <= wc["company"] for b in beings)}

    packs: dict = {}
    for w in alive:
        packs.setdefault(w.pack, []).append(w)
    for p in [p for p in world.packs if p not in packs]:
        del world.packs[p]
    for p, members in packs.items():
        _lead(world, engine, world.packs[p], members, together, fires)
    for w in alive:
        _live(world, engine, w, world.packs[w.pack], _fears(world, w, beings, together, fires), taken)
    if tick % 50 == 0:
        _breed(world, [w for w in alive if w.alive], taken)


def hunting_time(world) -> bool:
    return not 7 / 24 <= world.time_of_day < 19 / 24


def why_safe(world, a, together: set, fires: list) -> str | None:
    """What keeps wolves off a being, in words it understands; None if nothing does."""
    if a.id in together:
        return "you are not alone"
    if any(distance(world, a.x, a.y, *f) <= world.cfg["wolves"]["fire_reach"] for f in fires):
        return "there is a campfire next to you"
    from .houses import around
    from .shelters import protection

    return f"you are in a {around(world, a.x, a.y)}" if protection(world, a.x, a.y) >= 0.7 else None


# ---------- the pack ----------

def _lead(world, engine, pack: dict, members: list, together: set, fires: list) -> None:
    """What the pack is after: a dead animal, prey, or another place."""
    wc, tick = world.cfg["wolves"], world.tick
    fed = sum(w.fed for w in members) / len(members)
    brave = [w for w in members if w.afraid_until <= tick]
    near = lambda o: min(distance(world, w.x, w.y, o.x, o.y) for w in members)

    prey = find_prey(world, pack["prey"])
    if pack["prey"]:
        safe = prey is not None and pack["prey"] in world.agents and why_safe(world, prey, together, fires)
        if prey is None or not prey.alive:
            pack["prey"] = None
        elif safe or not brave or near(prey) > wc["sees"] + 10 or tick - pack["since"] > wc["gives_up"]:
            if safe and near(prey) <= wc["sees"]:
                prey.remember(tick, f"the Snarls turn away from you: {safe}")
                prey.wake_up("the Snarls turn away")
            pack["prey"], pack["calm"] = None, tick + int(wc["calm_ticks"])
            _new_spot(world, pack, away_from=(prey.x, prey.y))
    hungry = fed < wc["hungry"]
    pack["carcass"] = None
    if fed < 0.95 and not pack["prey"]:
        dead = [o for o in (*world.deer.values(), *world.wolves.values()) if not o.alive and o.food >= 0.05 and o.kind == "deer" and near(o) <= wc["smells"]]
        if dead:
            d = min(dead, key=near)
            pack["carcass"] = d.id
    if pack["prey"] is None and pack["carcass"] is None and brave and hungry and tick >= pack["calm"] and (hunting_time(world) or fed < wc["starving"]):
        found = _choose(world, near, fed, together, fires)
        if found is not None:
            pack["prey"], pack["since"], pack["noticed"] = found.id, tick, False
            if found.id in world.agents:
                engine.emit("stalked", agent=found.id, wolves=len(members), x=found.x, y=found.y)
        elif scent := _herd_scent(world, members[0]):
            pack["x"], pack["y"] = scent  # nothing in sight: they follow their noses
            pack["until"] = tick + 100
    if tick >= pack["until"] and not pack["prey"]:
        _new_spot(world, pack)
    if not pack.get("noticed", True) and (a := world.agents.get(pack["prey"])) is not None:
        pack["noticed"] = _warn(world, a, min(members, key=lambda w: distance(world, w.x, w.y, a.x, a.y)), len(members))


def _warn(world, a, w: Wolf, n: int) -> bool:
    """Whoever is awake sees them coming, in the dark only when they are close. A sleeper finds out by the first bite."""
    from ..agents.body import compass
    from ..agents.character import frightened
    from ..agents.sight import sees
    from .deer import delta

    d = distance(world, a.x, a.y, w.x, w.y)
    if a.is_sleeping(world.tick) or not sees(world, a, w.x, w.y):
        return False
    who = f"{n} Snarls come" if n > 1 else "a Snarl comes"
    a.remember(world.tick, f"{who} towards you from the {compass(*delta(world, a.x, a.y, w.x, w.y))}, {d} steps away")
    a.wake_up("Snarls are after you" if n > 1 else "a Snarl is after you")
    frightened(world, a, "Snarls came after you" if n > 1 else "a Snarl came after you", 0.6)
    return True


def find_prey(world, prey_id):
    return (world.agents.get(prey_id) or world.deer.get(prey_id)) if prey_id else None


def _choose(world, near, fed: float, together: set, fires: list):
    """The nearest deer, or a lone being that is much nearer. Beings only at night, or when starving."""
    wc = world.cfg["wolves"]
    deer = min((d for d in living(world) if near(d) <= wc["sees"]), key=near, default=None)
    if not wc["on_beings"] or not (hunting_time(world) or fed < wc["starving"]):
        return deer
    lone = min((a for a in world.agents.values() if a.alive and near(a) <= wc["sees"] and why_safe(world, a, together, fires) is None), key=near, default=None)
    if lone is None or (deer is not None and near(deer) < 2 * near(lone)):
        return deer
    return lone


def _herd_scent(world, w: Wolf):
    """Where the nearest deer is, from as far as wolves can smell it."""
    d = min(living(world), key=lambda d: distance(world, w.x, w.y, d.x, d.y), default=None)
    return (d.x, d.y) if d and distance(world, w.x, w.y, d.x, d.y) <= world.cfg["wolves"]["smells_herd"] else None


def _new_spot(world, pack: dict, away_from=None) -> None:
    rng, best = world.wolf_rng, None
    beings = [(a.x, a.y) for a in world.agents.values() if a.alive]
    for _ in range(12):
        angle, far = rng.uniform(0, 2 * math.pi), rng.uniform(12, 28)
        x, y = int(pack["x"] + far * math.cos(angle)) % world.w, int(pack["y"] + far * math.sin(angle)) % world.h
        if not _free(world, x, y, set()):
            continue
        value = min(min((distance(world, x, y, *b) for b in beings), default=99), 12) / 12 + 0.3 * rng.random() - 0.3 * _green(world, x, y)
        if away_from:
            value += min(distance(world, x, y, *away_from), 25) / 12
        if best is None or value > best[0]:
            best = (value, x, y)
    if best:
        pack["x"], pack["y"] = best[1:]
    pack["until"] = world.tick + int(rng.integers(300, 800))


# ---------- one wolf ----------

def _fears(world, w: Wolf, beings: list, together: set, fires: list) -> list:
    """What it keeps away from: fires, beings who are together, by day any being, and once it is hit everybody."""
    wc, prey = world.cfg["wolves"], world.packs[w.pack]["prey"]
    hit = w.afraid_until > world.tick
    out = [f for f in fires if distance(world, w.x, w.y, *f) <= wc["fire_reach"]]
    for a in beings:
        d = distance(world, w.x, w.y, a.x, a.y)
        if (hit and d <= 15) or (a.id in together and d <= wc["shy"]) or (a.id != prey and not hunting_time(world) and not a.is_sleeping(world.tick) and d <= wc["shy"]):
            out.append((a.x, a.y))
    out += [(m.x, m.y) for m in world.monsters.values() if m.alive and distance(world, w.x, w.y, m.x, m.y) <= 5]
    if world.burning.any():
        offs = np.arange(-5, 6)
        near = np.argwhere(world.burning[np.ix_((w.y + offs) % world.h, (w.x + offs) % world.w)])
        out += [((w.x + int(x) - 5) % world.w, (w.y + int(y) - 5) % world.h) for y, x in near[:12]]
    return out


def _live(world, engine, w: Wolf, pack: dict, fears: list, taken: set) -> None:
    wc, tick = world.cfg["wolves"], world.tick
    w.fed -= 1.0 / wc["starves_after"]
    w.health = min(1.0, w.health + 1.0 / wc["heals_in"])
    if world.burning[w.y, w.x]:
        w.health -= 0.05
    if w.health <= 0 or w.fed <= 0 or tick - w.born > w.lifespan:
        return wolf_dies(world, engine, w, "burned" if w.health <= 0 else "starved" if w.fed <= 0 else "old age")

    if in_deep_water(world, w):
        return swim(world, w, taken, lambda: wolf_dies(world, engine, w, "drowned"))
    prey, carcass = find_prey(world, pack["prey"]), world.deer.get(pack.get("carcass"))
    if fears:
        w.doing = RUNNING
        return _run(world, w, lambda: _away(world, w, fears, taken), taken)
    if prey is not None and prey.alive:
        w.doing = COMING
        if distance(world, w.x, w.y, prey.x, prey.y) <= 1:
            if tick >= w.next_bite:
                w.next_bite = tick + int(wc["bite_every"])
                _bite(world, engine, w, prey, pack)
            return
        return _run(world, w, lambda: _towards(world, w, (prey.x, prey.y), taken), taken)
    w.breath = min(1.0, w.breath + 1.0 / wc["breath_back"])
    goal = (pack["x"], pack["y"])
    if carcass is not None and w.fed < 0.98:
        goal = (carcass.x, carcass.y)
        if distance(world, w.x, w.y, *goal) <= 1:
            w.doing = EATING
            if tick % 10 == 0:
                got = min(wc["mouthful"], carcass.food)
                carcass.food -= got
                w.fed = min(1.0, w.fed + got * wc["food_feeds"])
            return
    far = distance(world, w.x, w.y, *goal)
    if far <= 3 and carcass is None:
        w.doing = ROAMING if hunting_time(world) and w.fed < wc["hungry"] else RESTING
        return
    w.doing = ROAMING
    _step(world, w, wc["walk"], lambda: _towards(world, w, goal, taken), taken)


def _run(world, w: Wolf, where, taken: set) -> None:
    wc = world.cfg["wolves"]
    fast = wc["run"] if w.breath > 0 else wc["walk"]
    for _ in range(_step(world, w, fast, where, taken)):
        w.breath = max(0.0, w.breath - 1.0 / wc["breath"])


def _step(world, w: Wolf, speed: float, where, taken: set) -> int:
    w.move_acc += speed
    n = 0
    while w.move_acc >= 1.0:
        w.move_acc -= 1.0
        cell = where()
        if cell is not None:
            taken.discard((w.x, w.y))
            w.x, w.y = cell
            taken.add(cell)
            n += 1
    return n


def _bite(world, engine, w: Wolf, prey, pack: dict) -> None:
    from ..agents.character import frightened
    from ..agents.relations import sees

    wc = world.cfg["wolves"]
    lands = bool(world.wolf_rng.random() < wc["bite_lands"])
    w.bit = [int(world.tick), lands, int(prey.x), int(prey.y)]  # where it was: it may run on in this very tick
    if prey.id in world.deer:
        if lands:
            prey.health -= wc["bite_deer"]
            if prey.health <= 0:
                die(world, engine, prey, "killed by Snarls")
        return
    if prey.is_sleeping(world.tick):
        prey.sleeping_until = world.tick
    if lands:
        prey.energy -= wc["bite"]
        prey.hurt_by = "killed by Snarls"
        if prey.energy <= 0:  # they get their fill, and leave
            for o in pack_living(world):
                if o.pack == w.pack:
                    o.fed = min(1.0, o.fed + 0.5)
    engine.emit("bitten", agent=prey.id, wolf=w.id, x=prey.x, y=prey.y, landed=lands)
    prey.remember(world.tick, f"{w.id} bites you: you lose {round(wc['bite'])} energy" if lands else f"{w.id} snaps at you and misses")
    prey.wake_up("a Snarl attacks you")
    frightened(world, prey, f"{w.id} attacked you", 0.9 if lands else 0.7)
    for a in world.agents.values():
        if a is not prey and sees(world, a, prey.x, prey.y):
            a.remember(world.tick, f"you see {w.id} attack {prey.id}")
            a.wake_up("a Snarl attacks someone near you")


def wolf_dies(world, engine, w: Wolf, cause: str) -> None:
    w.food, w.died, w.cause, w.doing = world.cfg["wolves"]["food"], world.tick, cause, "dead"
    if cause != "hunted":
        engine.emit("wolf_died", wolf=w.id, x=w.x, y=w.y, cause=cause)


def _come_back(world, engine) -> None:
    """Where deer live and no wolves, some walk in sooner or later, far from everybody (arrivals.py)."""
    wc, rng = world.cfg["wolves"], world.wolf_rng
    if wc["come_back_after"] <= 0 or pack_living(world) or room_for_wolves(world) < 1 or rng.random() > 50 / wc["come_back_after"]:
        return
    others = [(o.x, o.y) for o in (*world.agents.values(), *living(world)) if o.alive]
    free = lambda x, y: _free(world, x, y, set(others)) and world.water[y, x] <= world.cfg["water"]["wet_depth"]
    if (at := arrivals.gate(world, rng, others, free)) is None:
        return
    x, y = arrivals.inland(world, rng, at, free, lambda x, y: min((distance(world, x, y, *o) for o in others), default=0))
    world.packs[max(world.packs, default=0) + 1] = {
        "x": x, "y": y, "until": world.tick + 200, "prey": None, "since": 0, "calm": world.tick + 100,
        "coming": arrivals.announce(world, engine, "Snarls", max(2, int(wc["come_back"])), at),
    }


def _walk_in(world) -> None:
    """The next of those who are on their way in."""
    wc, rng = world.cfg["wolves"], world.wolf_rng
    for p, pack in world.packs.items():
        if pack.get("coming"):
            there = {(o.x, o.y) for o in (*world.agents.values(), *living(world), *pack_living(world)) if o.alive}
            if cell := arrivals.next_in(world, pack, lambda x, y: _free(world, x, y, there)):
                _add(world, *cell, p, born=world.tick - int(wc["grown_after"] * rng.uniform(1.0, 1.5)), lifespan=_lifespan(world))


def _breed(world, alive: list, taken: set) -> None:
    """Well-fed wolves have pups, as long as there are deer enough for one more. Packs that grow too big part."""
    wc, rng = world.cfg["wolves"], world.wolf_rng
    count, room = len(alive), room_for_wolves(world)
    grown = [w for w in alive if world.tick - w.born >= wc["grown_after"]]
    for w in grown:
        if count + 1 > room + 1:  # one more than there is food for, so that the young grow up before the old die
            break
        if w.fed < 0.5 or world.tick - w.last_birth < wc["pup_every"] or rng.random() > wc["breed"] * 50:
            continue
        if not any(o is not w and o.pack == w.pack for o in grown):
            continue
        cell = next((c for c in _cells_around(world, w) if _free(world, *c, taken)), None)
        if cell:
            _add(world, *cell, w.pack, born=world.tick, lifespan=_lifespan(world))
            taken.add(cell)
            w.last_birth = world.tick
            count += 1
    for p in list(world.packs):
        members = [w for w in alive if w.pack == p]
        if len(members) > 2 * wc["pack_size"]:
            new = max(world.packs) + 1
            world.packs[new] = {**world.packs[p], "prey": None, "until": world.tick}
            for w in members[::2]:
                w.pack = new
        elif len(members) == 1 and len(world.packs) > 1:  # the last of its pack joins another
            others = [o for o in alive if o.pack != p]
            if others:
                members[0].pack = min(others, key=lambda o: distance(world, o.x, o.y, members[0].x, members[0].y)).pack


def _cells_around(world, w: Wolf) -> list:
    return [((w.x + sx) % world.w, (w.y + sy) % world.h) for sx in (-1, 0, 1) for sy in (-1, 0, 1) if sx or sy]


# ---------- fighting back (for agents) ----------

def scare(world, w: Wolf) -> None:
    w.afraid_until = world.tick + int(world.cfg["wolves"]["afraid_ticks"])


def wound_wolf(world, engine, w: Wolf, share: float, by: str) -> bool:
    """A blow lands. It runs off for a while; if it dies, the whole pack does. Returns whether it dies."""
    if by not in w.hunters:
        w.hunters.append(by)
    w.health -= share
    scare(world, w)
    if w.health > 1e-6:
        return False
    wolf_dies(world, engine, w, "hunted")
    pack = world.packs[w.pack]
    pack["prey"], pack["calm"] = None, world.tick + 3 * int(world.cfg["wolves"]["calm_ticks"])
    _new_spot(world, pack, away_from=(w.x, w.y))
    for o in pack_living(world):
        if o.pack == w.pack:
            scare(world, o)
    return True

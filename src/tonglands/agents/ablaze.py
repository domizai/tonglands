"""On fire.

Whoever stands on burning ground catches fire, and so does whoever survives a stroke of lightning. It goes on burning after
they have left the flames, until it has burned out or something puts it out: rain, water they get into or that somebody pours
on them, or rolling on the ground.

So long they don't think: the body acts by itself. What it does depends on their courage. The fearful run around in circles and
scream, and may set the grass alight on their way; the brave empty the water they carry over themselves, run to water if it
is close, or roll on the ground. Those in between panic first, the longer the more fearful they are. A person steers their own
being as ever; if they do nothing, it does what the brave do. Others see and hear it, and are told what they see, not what to do.
"""

import numpy as np

from ..systems.seasons import ICE_CARRIES
from .body import DIRS, ability, compass, occupied_cells, steps, walkable, water_at, wrap_delta
from . import hearts
from .character import frightened, made_up, trait
from .relations import note, sees

AROUND = [DIRS[d] for d in ("N", "NE", "E", "SE", "S", "SW", "W", "NW")]
FEARFUL, BRAVE = 0.25, 0.75  # courage up to which one panics to the end, and from which on not at all


def wet(world, agent) -> bool:
    """Rained on, or in water: nothing burns there."""
    in_water = water_at(world, agent.x, agent.y) > world.cfg["water"]["wet_depth"]
    return bool(in_water or world.rain[agent.y, agent.x] > 0)


def panics_for(world, agent) -> int:
    """How many ticks it runs around before it does something sensible."""
    if agent.human:
        return 0
    return round(world.cfg["ablaze"]["ticks"] * min(1.0, max(0.0, (BRAVE - trait(agent, "courage")) / (BRAVE - FEARFUL))))


def catch(world, engine, agent, why: str) -> None:
    """It catches fire; whoever burns already burns on for as long as at the start."""
    ticks = int(world.cfg["ablaze"]["ticks"])
    if ticks <= 0 or not agent.alive or wet(world, agent):
        return
    if agent.ablaze:
        agent.ablaze["left"] = float(ticks)
        return
    from .knowledge import stop_lesson

    if agent.plan and agent.plan["kind"] == "teach":
        stop_lesson(world, agent, agent.plan)
    if agent.is_sleeping(world.tick):
        agent.sleeping_until = world.tick
    if not (agent.human and agent.plan and agent.plan["kind"] == "move"):  # a person may be on the way to water
        agent.plan, agent.move_acc = None, 0.0
    panic = panics_for(world, agent)
    dice = _dice(world, agent)
    agent.ablaze = {"left": float(ticks), "since": world.tick, "cost": 0.0, "panic": panic, "how": "panics" if panic else "rolls", "way": int(dice.integers(8)), "turn": int(dice.choice([-1, 1]))}
    agent.remember(world.tick, f"you catch fire from {why}")
    agent.wake_up("you were on fire")
    frightened(world, agent, "you were on fire", 0.9)
    reached = _noticed(world, agent, screams=panic > 0)
    engine.emit("caught_fire", agent=agent.id, x=agent.x, y=agent.y, why=why, screams=panic > 0, heard_by=reached)


def _dice(world, agent):
    return np.random.default_rng([int(world.cfg["world"]["seed"]), 9173, world.tick, *agent.id.encode()])  # its own: the world's fall as they would have


def _noticed(world, agent, screams: bool) -> list[str]:
    """Whoever sees it, or hears it scream, knows of it. A scream carries as far as a call for help and wakes sleepers."""
    from .tiredness import fast_asleep

    reached = []
    for o in world.agents.values():
        if o is agent or not o.alive:
            continue
        dx, dy = wrap_delta(world, o.x, o.y, agent.x, agent.y)
        n, seen = steps(dx, dy), sees(world, o, agent.x, agent.y)
        if not seen and not (screams and n <= world.cfg["agents"]["call_reach"] and not fast_asleep(world, o)):
            continue
        if o.is_sleeping(world.tick):
            o.sleeping_until = world.tick
        where = f"{n} step{'s' if n != 1 else ''} to the {compass(dx, dy)}"
        o.remember(world.tick, f"you see {agent.id} on fire{f' and hear {agent.id} scream' if screams else ''}, {where}" if seen else f"you hear {agent.id} scream, {where}")
        o.wake_up("someone near you is on fire" if seen else "someone screams")
        reached.append(o.id)
    return reached


def live(world, engine, agent) -> None:
    """One tick on fire."""
    a, bc = agent.ablaze, world.cfg["ablaze"]
    if wet(world, agent):
        return go_out(world, engine, agent, "the rain puts out the fire on you" if world.rain[agent.y, agent.x] > 0 else "the water puts out the fire on you", "rain" if world.rain[agent.y, agent.x] > 0 else "water")
    agent.energy -= bc["cost"]
    a["cost"] += bc["cost"]
    agent.hurt_by = "burned"
    a["left"] -= 1.0
    if world.tick - a["since"] < a["panic"]:
        a["how"] = "panics"
        _run_around(world, agent)
    elif agent.human and agent.plan is not None:
        a["how"] = "runs"  # where the person wants
    else:
        _be_sensible(world, engine, agent)
    if agent.ablaze and a["left"] <= 0:
        go_out(world, engine, agent, "you have put out the fire on you by rolling on the ground" if a["how"] == "rolls" else "the fire on you has burned out", "rolling" if a["how"] == "rolls" else "burned out")


def go_out(world, engine, agent, words: str, by: str) -> None:
    a, agent.ablaze = agent.ablaze, None
    if not a:
        return
    agent.remember(world.tick, f"{words}; in {world.tick - a['since']} ticks it has cost you {round(a['cost'])} energy" + ("; you ran around in panic" if a["panic"] else ""))
    agent.wake_up("you were on fire")
    agent.idle_since = world.tick
    engine.emit("fire_out", agent=agent.id, x=agent.x, y=agent.y, by=by)


def douse(world, engine, helper, cells: list) -> list[str]:
    """Water is poured over these cells: whoever burns there burns no longer. Returns who."""
    saved = []
    for o in world.agents.values():
        if not o.alive or not o.ablaze or (o.x, o.y) not in cells:
            continue
        if o is helper:
            go_out(world, engine, o, "you pour your water over yourself, and the fire on you goes out", "water")
            continue
        go_out(world, engine, o, f"{helper.id} pours water on you, and the fire on you goes out", helper.id)
        note(o, helper.id, "put_out")
        note(helper, o.id, "i_put_out")
        hearts.good(world, o, helper.id, "put_out")
        hearts.good(world, helper, o.id, "i_put_out")
        made_up(world, o, helper.id)
        saved.append(o.id)
    return saved


# ---------- what the body does ----------

def _speed(world, agent) -> float:
    return min(1.0, ability(world, agent, "speed") * world.cfg["ablaze"]["run"])


def _free(world, agent):
    taken = occupied_cells(world, except_id=agent.id)
    return lambda x, y: walkable(world, x, y) and (x, y) not in taken and not world.burning[y, x]


def _strides(world, agent) -> int:
    """How many cells it runs in this tick."""
    agent.move_acc += _speed(world, agent)
    n = int(agent.move_acc)
    agent.move_acc -= n
    return n


def _run_around(world, agent) -> None:
    """In circles, not quite round ones."""
    a, dice = agent.ablaze, _dice(world, agent)
    for _ in range(_strides(world, agent)):
        free = _free(world, agent)
        a["way"] = (a["way"] + a["turn"] * int(dice.choice([0, 1, 1, 1, 2]))) % 8
        for i in range(8):  # where something stands in the way, the next direction that is free
            way = (a["way"] + a["turn"] * i) % 8
            x, y = (agent.x + AROUND[way][0]) % world.w, (agent.y + AROUND[way][1]) % world.h
            if free(x, y):
                a["way"] = way
                _leave_behind(world, agent)
                agent.x, agent.y = x, y
                break


def _leave_behind(world, agent) -> None:
    """What stands where it has just run may catch fire, if it is dry enough: fire.py decides. Never where it is or lies,
    or it would set itself on fire over and over."""
    bc = world.cfg["ablaze"]
    if world.rng.random() < bc["ignites"]:
        world.heat[agent.y, agent.x] = max(float(world.heat[agent.y, agent.x]), bc["heat"])


def _be_sensible(world, engine, agent) -> None:
    from .actions import _next_step
    from ..systems.ground import pour_out

    a = agent.ablaze
    if agent.water >= 0.02:
        amount, agent.water = agent.water, 0.0
        pour_out(world, agent.x, agent.y, amount)
        return go_out(world, engine, agent, "you pour the water you carry over yourself, and the fire on you goes out", "water")
    if (goal := _water_close_by(world, agent)) is not None:
        a["how"] = "runs"
        for _ in range(_strides(world, agent)):
            if steps(*wrap_delta(world, agent.x, agent.y, *goal)) <= 1:
                break
            kept, agent.plan = agent.plan, {"kind": "move"}  # only to look for the way
            there = _next_step(world, agent, *goal)
            agent.plan = kept
            if there is None:
                a["no_way"] = True
                break
            agent.x, agent.y = there
        if steps(*wrap_delta(world, agent.x, agent.y, *goal)) <= 1:
            if _free(world, agent)(*goal):
                agent.x, agent.y = goal
            return go_out(world, engine, agent, "you run to the water, and it puts out the fire on you", "water")
        return
    if _away_from_the_flames(world, agent):
        a["how"] = "runs"
        return
    a["how"] = "rolls"
    a["left"] -= world.cfg["ablaze"]["roll"] - 1.0


def _water_close_by(world, agent) -> tuple[int, int] | None:
    """The nearest water, if running there takes no longer than to roll until the fire is out."""
    a = agent.ablaze
    reach = min(12, world.w // 2 - 1, world.h // 2 - 1, int(a["left"] / world.cfg["ablaze"]["roll"] * _speed(world, agent)) + 1)
    if reach < 1 or a.get("no_way"):
        return None
    offs = np.arange(-reach, reach + 1)
    here = np.ix_((agent.y + offs) % world.h, (agent.x + offs) % world.w)
    ys, xs = np.nonzero((world.water[here] > world.cfg["water"]["wet_depth"]) & (world.ice[here] < ICE_CARRIES))
    if not len(ys):
        return None
    i = int(np.argmin(np.maximum(np.abs(offs[ys]), np.abs(offs[xs])) * 1000 + np.abs(offs[ys]) + np.abs(offs[xs])))
    return int((agent.x + offs[xs[i]]) % world.w), int((agent.y + offs[ys[i]]) % world.h)


def _away_from_the_flames(world, agent) -> bool:
    """Nobody lies down right beside a wildfire: a step away from it first, if there is one."""
    beside = lambda x, y: sum(bool(world.burning[(y + sy) % world.h, (x + sx) % world.w]) for sx, sy in AROUND)
    if not (now := beside(agent.x, agent.y)):
        return False
    free = _free(world, agent)
    better = [(n, c) for sx, sy in AROUND if free(*(c := ((agent.x + sx) % world.w, (agent.y + sy) % world.h))) and (n := beside(*c)) < now]
    if not better:
        return False
    if _strides(world, agent):
        agent.x, agent.y = min(better)[1]
    return True


def words(agent) -> str:
    """What others see it do."""
    return {"panics": "on fire, running around and screaming", "runs": "on fire, running", "rolls": "on fire, rolling on the ground"}[agent.ablaze["how"]]

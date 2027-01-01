"""The agents' tick: apply decisions, move bodies, burn energy, react to danger, die."""

import numpy as np

from .actions import allowed_actions, apply_decision, eat_to_live, result, step_plan
from .body import DIRS, aged, cold_drain, compass, felt_temperature, in_days, late_life, maturity, night_chill, occupied_cells, stages, to_shore, walkable, water_at, wrap_delta
from .character import frightened, get_to_know, in_company
from .genome import body_cost
from .knowledge import learn_from_deeds, live_through_winter, teacher_of
from .outcomes import carry_out
from .places import visit_places
from .sight import sees
from .skills import fade, notice
from . import ablaze, belongings, boats, goals, hearts, pots, swimming, tiredness
from .spears import regain, rot
from ..systems.seasons import gives_way, on_ice
from ..systems.houses import around, warmth
from ..systems.shelters import protection
from ..systems.structures import BRIDGE, kind_at


def agents_tick(world, engine) -> None:
    if not world.agents:
        return
    ac = world.cfg["agents"]
    tick, first = world.tick, engine.early or engine.next_event_id  # what was done between the ticks counts to this one
    engine.early = None

    # Decisions that minds sent since the last tick. Taken off the list first, so that one that
    # causes an error isn't tried again every tick.
    intents, world.intents = world.intents, []
    for agent_id, decision in intents:
        agent = world.agents.get(agent_id)
        if agent is not None and agent.alive:
            _carry_out(world, engine, agent, decision)

    rot(world)
    belongings.rot(world)
    pots.spoil(world)
    boats.wear(world, engine)
    fires = bool(world.burning.any())
    # A copy: agents who walked to their partner have their child during this loop.
    for agent in list(world.agents.values()):
        _safely(engine, agent, _live, world, engine, agent, fires)

    learn_from_deeds(world, engine, first)
    goals.follow(world, engine, first)
    live_through_winter(world, engine)
    _higher_power(world, engine)

    # Bodies lie for a while, then they are gone.
    gone = [a.id for a in world.agents.values() if not a.alive and tick - a.died > world.cfg["life"]["corpse_ticks"]]
    for agent_id in gone:
        del world.agents[agent_id]


def _carry_out(world, engine, agent, decision: dict) -> None:
    if "case" in decision:  # a verdict of the game master
        _safely(engine, agent, carry_out, world, engine, agent, decision["case"], decision["verdict"])
    elif (agent.ablaze or swimming.helpless(agent)) and not agent.human:
        agent.wake = True  # nobody thinks while on fire or in deep water: it will think again
    else:
        _safely(engine, agent, apply_decision, world, engine, agent, decision)


def act_now(world, engine, agent, decision: dict) -> None:
    """Carry out a decision while the world stands still, for those who are still to think in this tick (mind.py). It is
    the same as at the beginning of the next step, only that the others hear and see it before."""
    if agent.alive and world.agents.get(agent.id) is agent:
        engine.early = engine.early or engine.next_event_id
        _carry_out(world, engine, agent, decision)


def _safely(engine, agent, do, *args) -> None:
    """An error with one agent must not take the others' tick away. Only while the world runs by
    itself; in tests and single steps it is raised."""
    try:
        do(*args)
    except Exception as e:
        if not engine.guarded:
            raise
        engine.report(e, f"agent {agent.id}")


def _live(world, engine, agent, fires: bool) -> None:
    """One tick of one agent's life."""
    ac, tick = world.cfg["agents"], world.tick
    if not agent.alive:
        return
    if agent.human:  # a person thinks for it (avatar.py): nothing waits for its next thought
        agent.remember_heard(tick)
        agent.wake_reasons.clear()
        agent.wake = False
    before = tiredness.word(world, agent)
    tiredness.pass_tick(world, agent)
    tiredness.notice(world, agent, before)
    if tiredness.drops(world, agent) and not agent.ablaze and not agent.swims:
        agent.remember(tick, "you can't keep your eyes open any longer and fall asleep where you are")
        engine.emit("dropped", agent=agent.id, x=agent.x, y=agent.y)
        apply_decision(world, engine, agent, {"thought": "", "action": "sleep"})
    sleeping = agent.is_sleeping(tick)
    base = -tiredness.brings(world, agent) if sleeping else ac["metabolism"]
    before_it = agent.energy
    agent.energy -= base * body_cost(world.cfg, agent.genome) * _age_factor(world, agent) if agent.genome and base > 0 else base
    if sleeping and agent.plan and agent.plan["kind"] == "sleep":
        agent.plan["brought"] = agent.plan.get("brought", 0.0) + agent.energy - before_it

    agent.energy -= cold_drain(world, agent)

    # Danger: stated as plain facts, with a reflex step away.
    water = water_at(world, agent.x, agent.y)
    if agent.boat:
        pass  # it sits in the dry
    elif water > ac["deep_water"] and (swimming.crosses(agent) or agent.treads):
        if agent.plan is None:
            agent.energy -= ac["tread_cost"]
        agent.hurt_by = "drowned"  # should it run out of energy (swimming.py)
    elif water > ac["deep_water"]:
        agent.energy -= ac["drown_cost"]
        agent.hurt_by = "drowned"
        if agent.swims or not _reflex(world, agent, lambda x, y: walkable(world, x, y)):
            _swim(world, engine, agent)
        else:
            _alarm(world, agent, "you are in deep water")
    elif swimming.crosses(agent) or agent.treads:
        agent.swims = agent.treads = False  # the water has frozen or sunk under it
    elif agent.swims:
        agent.swims = False
        agent.idle_since = tick
        result(world, agent, f"you have swum to {'the ice' if on_ice(world, agent.x, agent.y) else 'the shore'} and are out of the water")
    _warn_of_ice(world, agent)
    if world.burning[agent.y, agent.x]:
        ablaze.catch(world, engine, agent, "the wildfire")
        if not agent.ablaze:
            agent.energy -= ac["burn_cost"]
        agent.hurt_by = "burned"
        _reflex(world, agent, lambda x, y: not world.burning[y, x] and walkable(world, x, y))
        if not agent.ablaze:
            _alarm(world, agent, "you are on fire")
    elif fires or agent.warned_of_fire is not None:
        _warn_of_fire(world, agent)

    if agent.ablaze:
        ablaze.live(world, engine, agent)
    step_plan(world, engine, agent)
    regain(world, engine, agent)
    _notice_growing(world, agent)
    _notice_ageing(world, agent)
    fade(world, agent)
    visit_places(world, agent)
    _notice_warmth(world, agent)
    _notice_shelter(world, agent)
    if tick % 10 == 0:
        in_company(world, agent)
        get_to_know(world, agent, 10)
        hearts.look_for_dead(world, agent)
        hearts.live(world, agent, 10)
    notice(world, agent)

    # It chose to wait and nothing has happened for as long as its patience lasts: think again.
    # Whoever is being taught is not bored.
    if not agent.human and agent.plan is None and not agent.ablaze and not swimming.helpless(agent) and not agent.thinking and not agent.wake and tick - agent.idle_since > agent.gene(world, "patience") and not teacher_of(world, agent):
        agent.remember(tick, f"you waited {tick - agent.idle_since} ticks and nothing happened")
        agent.wake_up("time passes")
        agent.idle_since = tick

    if agent.energy <= 0 and not agent.hurt_by and not agent.human and world.cfg["agents"]["eats_to_live"]:
        eat_to_live(world, engine, agent)
    if agent.energy <= 0:
        die(world, engine, agent, agent.hurt_by or "starved")
    elif agent.genome and agent.age(world) >= agent.gene(world, "lifespan"):
        die(world, engine, agent, "old age")
    agent.hurt_by = None


def _notice_shelter(world, agent) -> None:
    """Once it has got into one, or built one around itself, while the cold costs energy outside: how much warmer it is in there.
    That one feels, whether one knows anything about shelters or not. Not again and again for whoever goes in and out."""
    kept = protection(world, agent.x, agent.y)
    if kept < 0.35:
        agent.under_roof = False
        return
    if agent.under_roof or (agent.plan is not None and agent.plan["kind"] in ("move", "search")):
        return
    agent.under_roof = True
    ac, rains = world.cfg["agents"], bool(world.rain[agent.y, agent.x] > 0)
    more = warmth(world, agent.x, agent.y) + (ac["rain_chill"] if rains else 0.0) * kept
    if more < WARMER or felt_temperature(world, agent) - more >= ac["cold_below"] or world.tick - agent.felt_roof < world.cfg["time"]["day_ticks"] / 2:
        return
    agent.felt_roof = world.tick
    agent.remember(world.tick, f"in the {around(world, agent.x, agent.y)} it feels about {more:.0f} degrees warmer than outside" + (", and hardly any rain comes in" if rains and kept >= 0.7 else ""))


WARMER = 1.5  # degrees from which one notices that it is warmer or colder somewhere else


def _notice_warmth(world, agent) -> None:
    """Once it has got somewhere: whether it is colder or warmer there than where it came from. Both as they are right now, so that it is
    the place that makes the difference and not the hour; and without what a fire or a roof does. Small steps add up. Only where the
    cold costs energy, here or there: whoever is warm in both places has no reason to mind."""
    here = [agent.x, agent.y]
    if agent.warmth_of is None:
        agent.warmth_of = here
    if agent.warmth_of == here or (agent.plan is not None and agent.plan["kind"] in ("move", "search")):
        return
    x, y = agent.warmth_of
    now, then = float(world.temperature[agent.y, agent.x]), float(world.temperature[y, x])
    more = now - then
    if abs(more) < WARMER or min(now, then) - night_chill(world) >= world.cfg["agents"]["cold_below"]:
        return
    agent.warmth_of = here
    # Mostly it is the height, or that one side of the land is warmer than the other: only what is true is named.
    rises = float(world.elev[agent.y, agent.x] - world.elev[y, x])
    if -rises * world.cfg["climate"]["lapse_rate"] / more >= 0.5:
        where = "up here" if rises > 0 else "down here"
    else:
        where = f"here, further to the {compass(*wrap_delta(world, x, y, agent.x, agent.y))},"
    agent.remember(world.tick, f"it is about {abs(more):.0f} degrees {'warmer' if more > 0 else 'colder'} {where} than where you came from")


def die(world, engine, agent, cause: str) -> None:
    agent.alive = False
    agent.died = world.tick
    agent.cause = cause
    agent.plan = agent.ablaze = None
    agent.swims = agent.treads = False
    boats.get_out(world, agent)
    world.water[agent.y, agent.x] += agent.water  # what it carried runs out
    agent.water = 0.0
    left = belongings.drop_all(world, agent)
    agent.log.append({"tick": world.tick, "kind": "death", "text": cause})
    days = in_days(world, agent.age(world))
    seen_by = []
    for witness in world.agents.values():
        if not witness.alive or witness.is_sleeping(world.tick):
            continue
        if sees(world, witness, agent.x, agent.y):
            hearts.learns_of_death(world, witness, agent)
            seen_by.append(witness.id)
    engine.emit("died", agent=agent.id, x=agent.x, y=agent.y, cause=cause, generation=agent.generation, lived_days=days, seen_by=seen_by, **({"left": left} if left else {}))


def _higher_power(world, engine) -> None:
    """Above the population limit, the sky strikes a random being. Nothing about who it
    strikes can be learned; only *when* it strikes follows the number of the living."""
    limit = int(world.cfg["life"]["max_population"])
    alive = [a for a in world.agents.values() if a.alive]
    while len(alive) > limit:
        victim = alive.pop(int(world.rng.integers(len(alive))))
        engine.emit("struck", agent=victim.id, x=victim.x, y=victim.y)
        die(world, engine, victim, "struck from the sky")


def _age_factor(world, agent) -> float:
    """Metabolism grows in the second half of life."""
    return 1.0 + world.cfg["life"]["ageing"] * late_life(world, agent)


def _notice_growing(world, agent) -> None:
    """A child is told what it is big enough for from now on, when it is."""
    grown = maturity(world, agent)
    ages = stages(world.cfg)
    passed = sum(grown >= at for at, _ in ages)
    if agent.stage is None or passed < agent.stage:
        agent.stage = passed
    while agent.stage < passed:
        actions = [a for a in ages[agent.stage][1] if a in allowed_actions(world.cfg)]
        agent.stage += 1
        if actions:
            size = "you are grown up" if agent.stage == len(ages) else "you have grown"
            agent.remember(world.tick, f"{size}: from now on you can also {', '.join(actions)}")
            agent.wake_up("you have grown")


def _notice_ageing(world, agent) -> None:
    """Age takes sight and speed little by little. The agent is told what it can still do and
    what it could do before, not why; that is for it to work out (or see explain_ageing)."""
    sight, speed = int(aged(world, agent, "sight")), aged(world, agent, "speed")
    if not agent.noticed:
        agent.noticed = {"sight": sight, "speed": speed}
        return
    why = ", because of your age" if world.cfg["life"]["explain_ageing"] else ""
    if sight < agent.noticed["sight"]:
        agent.remember(world.tick, f"you see {sight} steps far now; it used to be {agent.noticed['sight']}{why}")
        agent.noticed["sight"] = sight
    if speed <= agent.noticed["speed"] - 0.1 * agent.gene(world, "speed"):
        now, before = round(10 / speed), round(10 / agent.noticed["speed"])
        agent.remember(world.tick, f"walking 10 steps takes you {now} ticks now; it used to take {before}{why}")
        agent.noticed["speed"] = speed


def _alarm(world, agent, fact: str) -> None:
    if agent.is_sleeping(world.tick):
        agent.sleeping_until = world.tick
        if agent.plan and agent.plan["kind"] == "sleep":
            agent.plan = None
    if fact not in agent.wake_reasons:
        result(world, agent, fact)


def _warn_of_fire(world, agent) -> None:
    """A fire coming close wakes an agent once, and again when it is almost there. Where it is
    is all the agent is told; what to do about it is up to the agent. It says "wildfire" because
    small models took a plain "fire" for a campfire and walked up to it for warmth, and it names the way
    out because they meant to flee but copied the only direction they had read."""
    reach = int(world.cfg["agents"]["fire_warning"])
    offs = np.arange(-reach - 2, reach + 3)
    near = world.burning[np.ix_((agent.y + offs) % world.h, (agent.x + offs) % world.w)]
    if reach <= 0 or not near.any():
        agent.warned_of_fire = None  # out of danger: the next fire is news again
        return
    ys, xs = np.nonzero(near)
    away = np.maximum(np.abs(offs[ys]), np.abs(offs[xs]))
    i = int(np.argmin(away))
    dist = int(away[i])
    if dist > reach or (agent.warned_of_fire is not None and (agent.warned_of_fire <= 2 or dist > 2)):
        return
    agent.warned_of_fire = dist
    if agent.is_sleeping(world.tick):
        agent.sleeping_until = world.tick
    dx, dy = int(offs[xs[i]]), int(offs[ys[i]])
    side, away_from_it = compass(dx, dy), compass(-dx, -dy)
    agent.remember(world.tick, f"a wildfire is spreading {dist} step{'s' if dist > 1 else ''} to the {side} of you; {away_from_it} leads away from it")
    agent.wake_up("a wildfire is close")
    frightened(world, agent, "a wildfire came close", 0.5)


def _reflex(world, agent, safe) -> bool:
    """Step to the first safe and free neighbour, without thinking. Whether there was one."""
    taken = occupied_cells(world, except_id=agent.id)
    for sx, sy in DIRS.values():
        nx, ny = (agent.x + sx) % world.w, (agent.y + sy) % world.h
        if safe(nx, ny) and (nx, ny) not in taken:
            agent.x, agent.y = nx, ny
            return True
    return False


def _swim(world, engine, agent) -> None:
    """There is no firm ground beside it: the body swims to the nearest by itself, slowly. So long it doesn't think."""
    way = to_shore(world, agent.x, agent.y, occupied_cells(world, except_id=agent.id))
    agent.plan, agent.sleeping_until = None, -1
    if not agent.swims:
        agent.swims, agent.move_acc = True, 0.0
        where = f"; you swim {way[2]} steps to the {compass(*way[1])}, to {'the ice' if on_ice(world, agent.x + way[1][0], agent.y + way[1][1]) else 'the shore'}" if way else ""
        lost = belongings.lose_all(agent)  # whoever sets out to swim puts it down first (swimming.py)
        agent.remember(world.tick, f"you are in deep water{where}" + (f". All you carried has sunk and is gone: {lost}" if lost else ""))
        frightened(world, agent, "you fell into deep water", 0.6)
        engine.emit("fell_in", agent=agent.id, x=agent.x, y=agent.y, **({"left": lost} if lost else {}))
    agent.move_acc += float(world.cfg["agents"]["swim"])
    if agent.move_acc >= 1.0:
        agent.move_acc = 0.0
        if way:
            agent.x, agent.y = way[0]


def _warn_of_ice(world, agent) -> None:
    """Once, when the ice it stands on gets thin. What to do about it is up to it."""
    if not gives_way(world, agent.x, agent.y) or kind_at(world, agent.x, agent.y) == BRIDGE:
        agent.warned_of_ice = False
    elif not agent.warned_of_ice:
        agent.warned_of_ice = True
        if agent.is_sleeping(world.tick):
            agent.sleeping_until = world.tick
        agent.remember(world.tick, "the ice under you is melting and getting thin")
        agent.wake_up("the ice under you is getting thin")

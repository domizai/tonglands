"""Calling for help: louder than talking, and it lasts.

Words are for those near by, and soon forgotten. A call carries much further and wakes whoever sleeps, and for
some hours everybody who sees the caller sees that it needs something. Nobody has to help, and nobody can tell
whether the need is real. Who does help a being that calls is remembered for it (relations.py).
"""

import re

from .body import compass, steps, wrap_delta

# "fine", "no more help needed": it takes its call back.
OVER = re.compile(r"\W*(?:(?:i am |i'm |it is |it's |all )?(?:fine|ok|okay|good|well|safe|over)(?: now| again)?|none|nothing|no(?: more| longer)?(?: help)?(?: needed)?|stop|thanks?(?: you)?.*)\W*", re.IGNORECASE)
# Words that don't say what is needed.
FILLERS = {"help", "need", "needs", "needed", "please", "some", "someone", "somebody", "anyone", "anybody", "give", "bring", "have", "with", "want", "very", "more", "must", "will", "would", "could", "from", "that", "this", "your", "soon", "here", "there", "come", "quickly", "urgently"}


def standing(world, agent) -> dict | None:
    """Its call for help, while it lasts: {"need", "tick", "x", "y", "heard"}."""
    call = agent.call
    return call if call and agent.alive and world.tick - call["tick"] < world.cfg["agents"]["call_ticks"] else None


# Many words for the same need.
ALIKE = {"food": r"food|eat|eating|hungry|hunger|starv\w+|energy|berr\w+|fruits?|meat|fish|grain|roots|mushrooms?", "danger": r"snarls?|danger|attack\w*|protect\w*|wolf|wolves|monster|huge"}


def _words(need: str) -> set[str]:
    words = set(re.findall(r"[^\W\d_]{3,}", need.lower()))
    return {next((name for name, like in ALIKE.items() if re.fullmatch(like, w)), w) for w in words if w in ALIKE or len(w) > 3 or w == "eat"} - FILLERS


def same_need(a: str, b: str) -> bool:
    """Whether `b` says nothing new after `a`: "food" and "I am starving" are the same call, and so is only "help" after either."""
    a, b = _words(a), _words(b)
    return bool(a & b) or not b


def is_new(world, agent, need: str) -> bool:
    """Whether this is a call, and not one that stands already or the end of one."""
    before = standing(world, agent)
    return not OVER.fullmatch(need) and not (before and same_need(before["need"], need))


def call(world, engine, agent, need: str) -> str:
    """Call for help. Returns what comes of it."""
    before = standing(world, agent)
    if OVER.fullmatch(need):
        agent.call = None
        return "you call no longer for help" if before else "you call for no help: say what you need"
    ac = world.cfg["agents"]
    again = before is not None and same_need(before["need"], need)
    # Who has been woken by this call, and when: the same need doesn't wake it again for as long as a call lasts.
    heard = {i: t for i, t in before["heard"].items() if world.tick - t < ac["call_ticks"]} if again else {}
    agent.call = {"need": need, "tick": world.tick, "x": agent.x, "y": agent.y, "heard": heard}
    reached, new = [], 0
    for other in world.agents.values():
        if other is agent or not other.alive:
            continue
        dx, dy = wrap_delta(world, other.x, other.y, agent.x, agent.y)
        if steps(dx, dy) > ac["call_reach"]:
            continue
        reached.append(other.id)
        if other.id in heard:
            continue
        heard[other.id] = world.tick
        new += 1
        other.log.append({"tick": world.tick, "kind": "heard", "text": f'{agent.id} calls for help: "{need}"'})
        other.heard.append({"from": agent.id, "calls": "for help", "dir": compass(dx, dy), "dist": steps(dx, dy), "text": need})
        if other.is_sleeping(world.tick):
            other.sleeping_until = world.tick
        other.wake_up(f"{agent.id} calls for help")
    if new or not again:
        engine.emit("called", agent=agent.id, x=agent.x, y=agent.y, text=need, heard_by=reached)
    if not reached:
        return f'you call for help: "{need}" (nobody is near enough to hear)'
    return f'you call for help: "{need}" (' + (f"{len(reached)} could hear it)" if new else "all who can hear it know already)")


def from_afar(world, agent, in_sight: set) -> list[dict]:
    """Calls it has heard from beings it doesn't see now: what they need, and where the call came from."""
    out = []
    for other in world.agents.values():
        c = standing(world, other) if other is not agent and other.id not in in_sight else None
        if c and agent.id in c["heard"]:
            dx, dy = wrap_delta(world, agent.x, agent.y, c["x"], c["y"])
            out.append({"id": other.id, "calls_for_help": c["need"], "came_from": compass(dx, dy), "dist": steps(dx, dy)})
    return sorted(out, key=lambda c: c["dist"])

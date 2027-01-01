"""Looking for something one doesn't see: walking around until it comes into sight.

An agent sees what is around it, but a small model that finds no tree there doesn't think of walking on to look for
one. All it came up with was to try "look around for trees", which does nothing. Where it has looked already it
doesn't go again, so that a second search goes on where the first one ended.
"""

import re

from ..systems.plants import can_sow
from ..systems.shelters import can_build
from .body import DIRS, ability, compass, steps, walkable, wrap_delta
from .names import everybody
from .perception import in_sight, perceive
from .sight import now

LEG = 7  # steps in one direction before it chooses where to go next
LOOK = 3  # steps between looks around
KEPT = 14  # places it remembers to have looked at

# What an agent may call it -> what fits of what it sees. The first that fits the words counts: "dry ground for my grain
# seeds" is about ground, "a tree with fruit" about fruit, "firewood" about wood.
GROUND = re.compile(r"\b(?:(?:free|dry|empty|open|bare|loose|fertile|good|flat|level|even)\b.*\b(?:ground|soil|spot|land|place|patch)|ground|soil)\b")
FLAT = re.compile(r"\bflat|\blevel|\beven\b|\bbuild|\bsteep")
KINDS = [
    (re.compile(r"\bfish"), lambda s: "fish" in s and s["fish"] != "no"),
    (re.compile(r"\bfruit|\bapple"), lambda s: s["kind"] == "fruit tree"),
    (re.compile(r"\bberr"), lambda s: s["kind"] == "berry bush"),
    (re.compile(r"\bgrain|\bwheat"), lambda s: s["kind"] == "wild grain"),
    (re.compile(r"\broot|\btuber"), lambda s: s["kind"] == "roots"),
    (re.compile(r"\bmushroom|\bfung|\btoadstool"), lambda s: "mushrooms" in s["kind"]),
    (re.compile(r"\btree|wood|\bforest|\blog|\bbranch|\bstick"), lambda s: s["id"] == "t1"),
    (re.compile(r"\bmellow|\bdeer|\bmeat|\bprey|\bgame\b|\bherd"), lambda s: s["kind"] in ("Mellow", "dead Mellow")),
    (re.compile(r"\bsnarl|\bwol[fv]"), lambda s: s["kind"] == "Snarl"),
    (re.compile(r"\bmonster|\bhuge|\bantler|\bskull"), lambda s: "antlers and a skull" in s["kind"]),
    (re.compile(r"\bfood|\beat|\bplants?\b"), lambda s: "food" in s or "meat" in s),
    (re.compile(r"\bwater|\blake|\briver|\bpond"), lambda s: s["kind"].endswith("water")),
    (re.compile(r"\bshelter|\bhouse|\bhut"), lambda s: s["kind"] in ("shelter", "house", "house being built")),
    (re.compile(r"\bfire|\bcampfire|\bwarm"), lambda s: s["kind"] in ("campfire", "cold fireplace")),
    (re.compile(r"\bmetal|\bore\b|\breddish"), lambda s: s["kind"].startswith(("reddish rock", "metal"))),
    (re.compile(r"\bpots?\b|\bjar"), lambda s: s["kind"] == "clay pot"),
    (re.compile(r"\bclay"), lambda s: s["kind"] == "patch of clay" or s["kind"].startswith("clay on")),
    (re.compile(r"\bpick[- ]?axe"), lambda s: s["kind"].startswith("pickaxe")),
    (re.compile(r"\bstone|\brock"), lambda s: s["kind"] == "bare rock" or s["kind"].startswith("stone")),
    (re.compile(r"\baxe"), lambda s: s["kind"].startswith("axe")),
    (re.compile(r"\bbows?\b"), lambda s: s["kind"].startswith("bow")),
    (re.compile(r"\barrow"), lambda s: s["kind"].startswith("arrow")),
    (re.compile(r"\bspear"), lambda s: s["kind"].startswith("spear")),
    (re.compile(r"\bbeing|\bsome(?:one|body)|\bany(?:one|body)|\bothers?\b|\bpartner|\bfriend"), lambda s: s["kind"] == "being"),
]


def _found(world, agent, wish: str) -> str | None:
    """The nearest thing in sight that fits, in words."""
    words = wish.lower()
    seen = perceive(world, agent)[0]["seen"]
    named = [s for s in seen if re.search(rf"\b{re.escape(s['id'].lower())}\b", words)]
    if not named and GROUND.search(words):
        return _free_ground(world, agent, bool(FLAT.search(words)))
    fits = next((test for pattern, test in KINDS if pattern.search(words)), None)
    found = min(named or ([s for s in seen if fits(s)] if fits else []), key=lambda s: s["dist"], default=None)
    if found is None:
        return None
    kind = found["id"] if found["kind"] == "being" else found["kind"].split(",")[0]
    article = "" if found["kind"] == "being" or kind.endswith(("water", "roots", "grain")) or "mushrooms" in kind else "a "
    return f"{article}{kind}, {found['dist']} steps to the {found['dir']}" if found["dist"] else f"{article}{kind}, right here"


def _free_ground(world, agent, flat: bool = False) -> str | None:
    """Where one could plant, or, if it is to be `flat`, where one could build."""
    fits, what = (can_build, "free, flat ground") if flat else (lambda w, x, y: can_sow(w, x, y, clear_grass=True), "free ground")
    for r in range(now(world, agent) + 1):
        ring = [(dx, dy) for dx in range(-r, r + 1) for dy in range(-r, r + 1) if max(abs(dx), abs(dy)) == r]
        free = [c for c in ring if fits(world, agent.x + c[0], agent.y + c[1])]
        if free:
            dx, dy = min(free, key=lambda c: c[0] ** 2 + c[1] ** 2)
            return f"{what}, {r} steps to the {compass(dx, dy)}" if r else f"{what}, right here"
    return None


def knows(world, wish: str) -> bool:
    """Whether the words are about anything it would recognise."""
    if any(re.search(rf"\b{re.escape(n.lower())}\b", wish.lower()) for n in everybody(world)):
        return True
    return bool(GROUND.search(wish.lower())) or any(p.search(wish.lower()) for p, _ in KINDS)


def begin(world, agent, wish: str) -> str | None:
    """Sets out. Returns the outcome if there is one at once."""
    wish = wish.strip()
    if not wish:
        return "search: name what you look for"
    if there := _found(world, agent, wish):
        return f"you look for {wish} and see it from where you stand: {there}"
    agent.plan = {"kind": "search", "label": wish, "started": world.tick, "steps": 0, "blocked": 0, "known": in_sight(world, agent)}
    return None


def step(world, agent, next_step) -> str | None:
    """One tick on the way. Returns the outcome once there is one. `next_step(world, agent, x, y)` finds the way."""
    plan, most = agent.plan, int(world.cfg["agents"]["search_steps"])
    agent.move_acc += ability(world, agent, "speed")
    while agent.move_acc >= 1.0:
        if "x" not in plan or steps(*wrap_delta(world, agent.x, agent.y, plan["x"], plan["y"])) == 0:
            agent.searched = [*agent.searched, [agent.x, agent.y]][-KEPT:]
            if not _choose(world, agent):
                return _end(agent, f"search {plan['label']}: there is no way on from here")
        nxt = next_step(world, agent, plan["x"], plan["y"])
        if nxt is None:  # water or somebody in the way: it is as if it had been there
            agent.searched = [*agent.searched, [plan.pop("x"), plan.pop("y")]][-KEPT:]
            plan["blocked"] += 1
            if plan["blocked"] > 6:
                return _end(agent, f"search {plan['label']}: there is no way on from here")
            continue
        agent.move_acc -= 1.0
        agent.x, agent.y = nxt
        plan["steps"] += 1
        if plan["steps"] % LOOK and plan["steps"] < most:
            continue
        if there := _found(world, agent, plan["label"]):
            return _end(agent, f"you look for {plan['label']} and find it after {plan['steps']} steps: {there}")
        # Something it doesn't know the look of: whatever is new may be it.
        if not knows(world, plan["label"]) and (new := in_sight(world, agent) - plan["known"]):
            return _end(agent, f"you look for {plan['label']} and stop after {plan['steps']} steps: you see {' and '.join(sorted(new))}")
        if plan["steps"] >= most:
            return _end(agent, f"search {plan['label']}: you see nothing like that after {plan['steps']} steps")
    return None


def _end(agent, text: str) -> str:
    agent.plan, agent.move_acc = None, 0.0
    return text


def _choose(world, agent) -> bool:
    """The direction that leads furthest away from where it has looked already."""
    far = min(LEG, (min(world.w, world.h) - 1) // 2)
    ways = [((agent.x + dx * far) % world.w, (agent.y + dy * far) % world.h) for dx, dy in DIRS.values()]
    ways = [c for c in ways if walkable(world, *c)]
    if not ways:
        return False
    away = [min(steps(*wrap_delta(world, *c, *p)) for p in agent.searched) for c in ways]
    best = [c for c, a in zip(ways, away) if a == max(away)]
    agent.plan["x"], agent.plan["y"] = best[int(world.rng.integers(len(best)))]
    return True

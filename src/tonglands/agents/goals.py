"""Goals: what a being wants to achieve in the long run, in its own words. Without one, every thought begins from scratch.

It sets them itself, says so in the answer it gives anyway, and gets the goal back with every thought until it has reached it or wants
something else. Nothing in the world holds it to that: it can change or drop it at any time, and what it does need not serve it. Whether
something that is built or made is finished, the simulation knows, and then the goal is reached; all else only the being itself can tell.
What it reads beside its goal are facts: how long it has had it, what is still missing, and that it gets tired of it (its persistence
decides how soon).
"""

import math
import re

from . import aims, hearts, labels
from .body import compass, in_days, steps, wrap_delta
from .materials import within
from .names import everybody

LONGEST = 120  # characters
WHIM = 0.1  # days
NO_GOAL = "doesn't count as a goal"
BESIDE = "doesn't replace your goal"
_KEEP = {"", "keep", "same", "the same", "same goal", "keep goal", "keep it", "unchanged"}
_DROP = {"none", "no goal", "nothing", "null", "give up", "give it up"}
_DONE = {"reached", "done", "goal reached", "achieved", "finished", "completed"}
_PLAIN = re.compile(r"[^a-z0-9 ]+")
_SMALL = {"a", "an", "the", "my", "own", "to", "of", "for", "in", "at", "by", "near", "with", "and", "i", "want", "will"}


def able(world, agent) -> bool:
    return bool(world.cfg["goals"]["enabled"]) and not agent.human


def understood(world, agent, text: str) -> dict | None:
    """What it is about (aims.py), or None if it isn't definite enough to be a goal."""
    from .knowledge import all_of

    return aims.understood(text, [i for i in everybody(world) if i != agent.id], [p["name"] for p in agent.places], all_of(world.cfg))


def _aim(world, agent, goal: dict) -> dict:
    if "aim" not in goal:  # from before there was that
        goal["aim"] = understood(world, agent, goal["text"]) or {"do": "", "what": "", "who": "", "n": None}
    return goal["aim"]


def _words(text: str) -> set[str]:
    return {w.rstrip("s") for w in _PLAIN.sub(" ", text.lower()).split() if w not in _SMALL}


def _same(world, agent, text: str, aim: dict) -> bool:
    """Whether that is only another way to put the goal it has."""
    has = _aim(world, agent, agent.goal)
    if aim["do"] or has["do"]:
        return all(aim[k] == has[k] for k in ("do", "what", "who")) or aim["do"] == has["do"] == "make" and aim["what"] == has["what"]
    old, new = _words(agent.goal["text"]), _words(text)
    return aim["who"] == has["who"] and len(old & new) / max(1, len(old | new)) >= 0.6


# ---------- setting, dropping and reaching them ----------

def decide(world, engine, agent, decision: dict) -> None:
    """What it says about its goal in an answer."""
    from .knowledge import known

    if not able(world, agent) or not agent.alive or not isinstance(decision.get("goal"), str):
        return
    # Small models copy what is said beside it: "build a house (for 2 days); it takes 6 wood".
    text = " ".join(re.split(r"\((?=for |still |since |\d)|;", decision["goal"])[0].split()).strip(" .\"'")[:LONGEST]
    plain = text.lower()
    if plain in _KEEP:
        return
    if plain in _DROP:
        return give_up(world, engine, agent)
    if plain in _DONE:
        if agent.goal and _aim(world, agent, agent.goal)["n"]:  # it isn't, or the simulation would have said so
            agent.remember(world.tick, f"your goal is not reached yet: {agent.goal['text']}")
        elif agent.goal:
            reached(world, engine, agent)
        return
    text = labels.in_words(world, agent, text).strip()
    if not text:
        return
    aim = understood(world, agent, text)
    has = ""
    if aim and aim["do"] == "learn" and all(c in known(world.cfg, agent) for c in aim["what"]):
        has = f"you know about {' and '.join(aim['what'])} already"
    elif aim and aim["do"] == "collect" and all(_has(agent, k) >= n for k, n in aim["what"].items()):
        has = "you carry that already"
    if aim is None or has:
        # It keeps the one it has, if any. Told only as long as it doesn't remember it.
        why = f"{NO_GOAL}: {has}" if has else f"{NO_GOAL}, as it names nothing to do with something, no being and no place"
        if not any(NO_GOAL in line for line in agent.results):
            agent.remember(world.tick, f'"{text}" {why}' + (f"; yours is still: {agent.goal['text']}" if agent.goal else "; you have none"))
        return
    if agent.goal and _same(world, agent, text, aim):
        if aim["do"]:
            agent.goal["text"], agent.goal["aim"] = text, aim  # a house by the lake after all
        return
    if agent.goal and aim["do"] == "food":  # hunger comes and goes: that is no reason to forget the house
        if not any(BESIDE in line for line in agent.results):
            agent.remember(world.tick, f'"{text}" {BESIDE}: {agent.goal["text"]}')
        return
    if agent.goal:
        give_up(world, engine, agent, instead=True)
    agent.goal = {"text": text, "tick": world.tick, "aim": aim, "done": 0, "moved": world.tick, "missing": None, "had": _food(agent)}


def give_up(world, engine, agent, instead: bool = False) -> None:
    goal, agent.goal = agent.goal, None
    if goal is None:
        return
    held = world.tick - goal["tick"]
    if held >= WHIM * world.cfg["time"]["day_ticks"]:  # what it wanted only for a moment isn't worth a memory
        agent.remember(world.tick, f"you give up your goal: {goal['text']}" + (" (you want something else now)" if instead else ""))
        engine.emit("gave_up", agent=agent.id, x=agent.x, y=agent.y, text=goal["text"], days=in_days(world, held))
    # Only whoever likes to finish things minds, and not for a passing whim.
    much = agent.traits.get("persistence", 0.5) * min(1.0, held / max(1.0, 0.5 * world.cfg["time"]["day_ticks"]))
    if hearts.feels(world, agent) and much >= hearts.MINDS:
        agent.gave_up = {"level": round(much, 3), "tick": world.tick, "text": goal["text"]}


def reached(world, engine, agent, how: str = "") -> None:
    """`how`: what has happened, if it was the simulation that noticed."""
    goal, agent.goal = agent.goal, None
    agent.gave_up = None
    agent.remember(world.tick, (f"{how}: " if how else "") + f"you have reached your goal: {goal['text']}")
    if how:
        agent.wake_up("you have reached your goal")
    engine.emit("reached_goal", agent=agent.id, x=agent.x, y=agent.y, text=goal["text"], days=in_days(world, world.tick - goal["tick"]))
    hearts.cheered(world, agent, f"you have reached your goal: {goal['text']}", 0.2 if goal["aim"]["do"] == "food" else 0.6, "persistence")


def _achieved(world, event: dict) -> tuple[str, object, list[str], int, str] | None:
    """What an event of this tick has achieved: what was done and with what, who has a share in it, how many, and in words."""
    who, kind = [event.get("agent")], event["kind"]
    if kind == "made" and not event.get("mended"):
        return "make", event.get("what"), who, 1, f"the {event.get('what')} is finished"
    if kind == "campfire" and event.get("new"):
        return "make", "campfire", who, 1, "the campfire burns"
    if kind == "raised":
        return "make", "wall", who, int(event.get("cells", 1)), "the wall stands"
    if kind == "built" and not event.get("repaired"):
        # A house or a shelter counts once it is finished, for everybody who has worked on it.
        what = event.get("what", "shelter")
        if event.get("state", 0) >= (1.0 if what == "house" else 0.98):
            return "make", what, world.makers.get((event["x"], event["y"]), who), 1, f"the {what} is finished"
    if kind == "fished" and event.get("amount", 0) > 0:
        return "fish", "", who, 1, "you have caught fish"
    if kind == "hunted" and event.get("killed"):
        beast = next((called for start, called in (("mellow", "Mellow"), ("snarl", "Snarl")) if str(event.get("animal")).startswith(start)), "monster")
        return "hunt", beast, who, 1, f"you have killed a {beast}"
    if kind == "ate" and not event.get("sick"):
        return "food", "", who, event.get("amount", 0), ""
    if kind == "born":
        return "child", list(event.get("parents", ())), list(event.get("parents", ())), 1, f"{event['agent']} is born"
    if kind == "learned" and event.get("of"):
        return "teach", (event["what"], event["agent"]), [event["of"]], 1, f"{event['agent']} knows about {event['what']} now"
    return None


def _fits(aim: dict, do: str, what) -> bool:
    if aim["do"] != do:
        return False
    if do == "teach":
        return aim["what"] in ("", what[0]) and aim["who"] in ("", what[1])
    if do == "child":
        return not aim["who"] or aim["who"] in what
    return aim["what"] == what or do == "hunt" and not aim["what"]


def _has(agent, kind: str) -> int:
    return int(getattr(agent, kind))


def _food(agent) -> float:
    return sum(i["food"] for i in agent.carrying)


def _found(agent, goal: dict) -> float:
    """How much food it has come by since it set the goal, whether it still carries it or has eaten it."""
    return max(0.0, _food(agent) + goal["done"] - goal.get("had", 0.0))


def follow(world, engine, since: int) -> None:
    """After a tick: whose goal has been reached by it, as far as the simulation can tell. `since`: the first event of this tick."""
    from .knowledge import known

    if not world.cfg["goals"]["enabled"] or not any(a.goal for a in world.agents.values()):
        return
    new = []
    for event in reversed(engine.events):
        if event["id"] < since:
            break
        new.append(event)
    for event in reversed(new):
        if (done := _achieved(world, event)) is None:
            continue
        do, what, who, n, words = done
        for a in (world.agents.get(i) for i in who):
            if a is None or not a.alive or not a.goal or not _fits(aim := _aim(world, a, a.goal), do, what):
                continue
            a.goal["done"] += n
            a.goal["moved"] = world.tick
            if do != "food" and aim["n"] and a.goal["done"] >= aim["n"]:
                reached(world, engine, a, words)
    for a in world.agents.values():
        if not a.goal or not a.alive:
            continue
        aim = _aim(world, a, a.goal)
        if not a.goal.get("known") and world.tick - a.goal["tick"] >= WHIM * world.cfg["time"]["day_ticks"]:
            a.goal["known"] = True  # to those who watch: only what it has wanted for a while
            engine.emit("set_goal", agent=a.id, x=a.x, y=a.y, text=a.goal["text"])
        if aim["do"] == "learn" and all(c in known(world.cfg, a) for c in aim["what"]):
            reached(world, engine, a, f"you know about {' and '.join(aim['what'])} now")
        elif aim["do"] == "collect" and all(_has(a, k) >= n for k, n in aim["what"].items()):
            reached(world, engine, a, f"you carry {_listed(aim['what'])}")
        elif aim["do"] == "food" and _found(a, a.goal) >= world.cfg["agents"]["meal"] - 0.05:
            reached(world, engine, a, "you have found enough for a meal")


# ---------- what it reads about it ----------

def begun(world, agent, kind: str) -> tuple[int, int] | None:
    """The nearest unfinished one it has worked on."""
    from ..systems import houses

    def unfinished(x, y):
        return world.house[y, x] == houses.BEGUN if kind == "house" else world.shelter[y, x] > 0 and world.house[y, x] == 0 and world.shelter[y, x] < 0.98

    mine = [c for c, who in world.makers.items() if agent.id in who and unfinished(*c)] if kind in ("house", "shelter") else []
    return min(mine, key=lambda c: steps(*wrap_delta(world, agent.x, agent.y, *c)), default=None)


def site(world, agent, kind: str) -> tuple[int, int] | None:
    """Where it goes on building if it wants to build one and doesn't say where: at the one it has begun, if that is its goal."""
    return begun(world, agent, kind) if able(world, agent) and agent.goal and (aim := _aim(world, agent, agent.goal))["do"] == "make" and aim["what"] == kind and aim["n"] == 1 else None


def takes(world, agent, kind: str, at: tuple[int, int] | None) -> dict[str, int]:
    """Pieces of what it still takes."""
    from ..systems import houses
    from .skills import per_wood

    cfg = world.cfg
    if kind == "house":
        return houses.needs(world, *at) if at else {k: int(cfg["house"][k]) for k in houses.PIECES}
    if kind == "shelter":
        return {"wood": math.ceil((1.0 - (float(world.shelter[at[1], at[0]]) if at else 0.0)) / per_wood(world, agent) - 1e-6)}
    return {
        "rowboat": {"wood": int(cfg["boat"]["wood"])}, "spear": {"wood": int(cfg["spear"]["wood"])}, "bow": {"wood": int(cfg["bow"]["wood"])},
        "axe": {"metal": int(cfg["axe"]["metal"]), "wood": int(cfg["axe"]["wood"])}, "pickaxe": {"metal": int(cfg["pickaxe"]["metal"]), "wood": int(cfg["pickaxe"]["wood"])},
        "pot": {"clay": int(cfg["pot"]["clay"])},
    }.get(kind, {})


def _listed(pieces: dict[str, int]) -> str:
    parts = [f"{n} {k}" for k, n in pieces.items()]
    return " and ".join([", ".join(parts[:-1]), parts[-1]] if len(parts) > 1 else parts)


def _still(world, agent, goal: dict) -> str:
    """What it still takes, if it knows how such a thing is made or has begun one."""
    from .knowledge import known

    aim = _aim(world, agent, goal)
    if aim["do"] == "collect":
        carried = sum(min(n, _has(agent, k)) for k, n in aim["what"].items())
        if goal["missing"] is None or -carried < goal["missing"]:
            goal["missing"], goal["moved"] = -carried, world.tick
        return "; you carry " + " and ".join(f"{min(n, _has(agent, k))} of {n} {k}" for k, n in aim["what"].items())
    if aim["do"] == "food":
        return f"; so far you have found {share:.0%} of a meal" if (share := _found(agent, goal) / world.cfg["agents"]["meal"]) >= 0.05 else ""
    kind, so_far = aim["what"] if aim["do"] == "make" else "", f"; {goal['done']} of {aim['n']} so far" if (aim["n"] or 1) > 1 else ""
    if kind == "wall":
        return so_far or f"; since then you have built {goal['done']} piece{'' if goal['done'] == 1 else 's'} of wall"
    if not kind:
        return so_far
    at = begun(world, agent, kind)
    if at is None and aims.THINGS[kind][1] not in known(world.cfg, agent):
        return so_far
    needs = takes(world, agent, kind, at)
    if not needs:
        return so_far
    has = {k: min(n, within(world, agent, k, (agent.x, agent.y), at) if at else within(world, agent, k)) for k, n in needs.items()}
    missing = {k: n - has[k] for k, n in needs.items() if n > has[k]}
    left = sum(needs.values()) + sum(missing.values())  # what is built in counts twice as much as what is only at hand
    if goal["missing"] is None or left < goal["missing"]:
        goal["missing"], goal["moved"] = left, world.tick
    if at:
        way = wrap_delta(world, agent.x, agent.y, *at)
        away = steps(*way)
        name = next((p["name"] for p in agent.places if (p["x"], p["y"]) == at), None)
        where = "beside you" if away <= 1 else f"{away} steps to the {compass(*way)}"
        what = f"the {kind} you have begun ({f'{name}, ' if name else ''}{where}) still takes {_listed(needs)}"
    else:
        what = f"it takes {_listed(needs)}"
    # What only lies there has to be told apart: some went on to the next thing without picking it up.
    carries = {k: min(n, int(getattr(agent, k))) for k, n in needs.items()}
    lies = {k: n - carries[k] for k, n in has.items() if n > carries[k]}
    carries = {k: n for k, n in carries.items() if n}
    got = [f"you carry {_listed(carries)}"] * bool(carries) + [f"{_listed(lies)} lie{'s' if sum(lies.values()) == 1 else ''} beside you, not picked up"] * bool(lies)
    return f"{so_far}; {what}; of that " + (" and ".join(got) if got else "you carry nothing") + ("; that is all it takes" if not missing else "")


def _tired(world, agent, goal: dict) -> str:
    """The longer it gets nowhere, the more one is fed up with it: the persistent sixteen times later than those who aren't at all."""
    day, stuck = world.cfg["time"]["day_ticks"], world.tick - goal["moved"]
    lasts = world.cfg["goals"]["tired_after"] * day * 4.0 ** (2.0 * agent.traits.get("persistence", 0.5) - 1.0)
    if not hearts.feels(world, agent) or stuck < lasts:
        return ""
    why = ", as you get nowhere" if _aim(world, agent, goal)["do"] else ""  # of anything else the simulation can't tell
    return ("; you have had enough of it" if stuck >= 2 * lasts else "; you are getting tired of it") + why


def in_words(world, agent) -> str | None:
    """Its goal, as it reads it with every thought."""
    if not able(world, agent):
        return None
    goal = agent.goal
    if goal is None:
        return "none"
    since = world.tick - goal["tick"]
    days = in_days(world, since)
    how_long = f" (for {days} day{'' if days == 1 else 's'})" if days >= 0.1 else ""
    facts = _still(world, agent, goal)
    return f"{goal['text']}{how_long}{facts}{_tired(world, agent, goal)}"

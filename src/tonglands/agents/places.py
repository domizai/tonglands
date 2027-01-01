"""Places an agent remembers: the way back to somewhere it can no longer see.

What it builds or sows becomes a place by itself ("my shelter", "my grain field"); anywhere
else it can give a name. Every place is shown with direction and distance in each thought and
can be walked to by name. Speaking of a place by its name tells those who hear it where it is
("A3's shelter"), so names can spread and outlive whoever gave them. A place isn't checked:
an agent finds out that a shelter is gone only when it gets there.
"""

import re

import numpy as np

from .body import compass, steps, wrap_delta
from .names import everybody
from .notes import PASSING_LABEL

NAME_LENGTH = 30
SAME_PLACE = 3  # steps; but every building is a place of its own, or a house would be taken for the shelter beside it
_BUILT = re.compile(r"my (?:shelter|house)(?: \d+)?")  # as they are called of themselves


def _dist(world, agent, place: dict) -> int:
    return steps(*wrap_delta(world, agent.x, agent.y, place["x"], place["y"]))


def _same(world, p: dict, x: int, y: int, kind) -> bool:
    """Whether a place somebody remembers is the one there."""
    return steps(*wrap_delta(world, p["x"], p["y"], x, y)) <= (0 if "shelter" in (kind, p["kind"]) else SAME_PLACE)


def seen_places(world, agent, land=None) -> list[dict]:
    """The agent's places for its perception, nearest first. `land`: what lies around it (ways.py), to tell the way to those that are no
    further than it sees by day. What lies between it and the others, it can't know from here."""
    out = []
    for p in sorted(agent.places, key=lambda p: _dist(world, agent, p)):
        out.append({
            "name": p["name"],
            "dir": compass(*wrap_delta(world, agent.x, agent.y, p["x"], p["y"])),
            "dist": _dist(world, agent, p),
            **({"way": way} if land and (way := land.words(p["x"], p["y"])) else {}),
            **({"told_by": p["from"]} if p["from"] else {}),
            **({"held_when_you_left": p["held"]} if p.get("held") and _dist(world, agent, p) > 2 else {}),
        })
    return out


def find_place(agent, words: str, exact: bool = False) -> dict | None:
    """The place meant: by its full name, alone or within more words, or (unless `exact`) by the
    only name that contains the words."""
    words = _plain(words)
    if not words:
        return None
    for p in agent.places:
        if _plain(p["name"]) == words:
            return p
    for p in agent.places:
        if re.search(rf"(?<!\w){re.escape(_plain(p['name']))}(?!\w)", words):
            return p
    if exact or len(words) < 4:
        return None
    fits = [p for p in agent.places if words in _plain(p["name"])]
    return fits[0] if len(fits) == 1 else None


def _plain(name: str) -> str:
    return re.sub(r"^(the|my|our)\s+", "", " ".join(name.lower().split()))


def made_place(world, agent, x: int, y: int, kind: str, name: str) -> None:
    """Something the agent made: remembered without having to name it."""
    for p in agent.places:
        if p["kind"] == kind and _same(world, p, x, y, kind):
            p["visited"] = world.tick
            if kind == "shelter" and name == "my house" and p["name"].startswith("my shelter"):
                p["name"] = _unused(agent, name)  # it has become one
            return
    _add(world, agent, _unused(agent, name), x, y, kind, None)


def name_place(world, agent, name: str) -> str:
    """Name where the agent stands, or rename a place it already has here. Returns the outcome."""
    name = re.sub(r"^(this (place )?is|i (will )?call (this|it)( place)?|named?:?)\s+", "", " ".join(name.split()), flags=re.IGNORECASE)
    name = name[:NAME_LENGTH].strip(" .,!?\"'")
    if not name or PASSING_LABEL.fullmatch(name) or re.fullmatch(r"A\d+|[NESW]{1,2}|here", name, re.IGNORECASE) or name.lower() in {n.lower() for n in everybody(world)}:
        return "name: that is no name for a place"
    taken = next((p for p in agent.places if _plain(p["name"]) == _plain(name)), None)
    here = min((p for p in agent.places if _dist(world, agent, p) <= SAME_PLACE), key=lambda p: _dist(world, agent, p), default=None)
    if taken is not None and taken is not here:
        return f"name: you already call another place {taken['name']}"
    if here is not None:
        old, here["name"], here["from"], here["visited"] = here["name"], name, None, world.tick
        return f"you now call {old} {name}" if old != name else f"this is {name}"
    _add(world, agent, name, agent.x, agent.y, None, None)
    return f"you call this place {name} and will find your way back to it"


def tell_places(world, speaker, listener, text: str) -> None:
    """Whoever hears a place called by its name learns where it is."""
    said = " ".join(text.lower().split())
    for p in speaker.places:
        full = p["name"].lower()
        forms = {full, re.sub(r"^my ", "our ", full)} if full.startswith("my ") else {full}
        if not any(re.search(rf"(?<!\w){re.escape(f)}(?!\w)", said) for f in forms):
            continue
        name = re.sub(r"^my ", f"{speaker.id}'s ", p["name"], flags=re.IGNORECASE)
        known = any(_plain(q["name"]) == _plain(name) or _same(world, q, p["x"], p["y"], p["kind"]) for q in listener.places)
        if not known:
            _add(world, listener, name, p["x"], p["y"], p["kind"], speaker.id)


def visit_places(world, agent) -> None:
    """Once per tick: being there keeps a place in mind, and shows when what was there is gone."""
    _tell_apart(world, agent)
    for p in list(agent.places):
        if _dist(world, agent, p) > 1:
            continue
        p["visited"] = world.tick
        if p["kind"] and not _still_there(world, p):
            agent.places.remove(p)
            agent.remember(world.tick, f"you are at {p['name']}, but there is nothing left of it")
        elif p["kind"] == "shelter":
            from .stores import holds_words

            site = (p["x"], p["y"])
            p["held"] = holds_words(world, site) if site in world.stores else ""


def _tell_apart(world, agent) -> None:
    """In worlds from before each building was a place of its own, several of them were one, under the name of the last. Back there, it sees which
    is which: what stands there gets its right name, and what it has built beside it is remembered as well."""
    from ..systems.houses import called

    for p in [p for p in agent.places if p["kind"] == "shelter" and not p["from"] and _BUILT.fullmatch(p["name"]) and _dist(world, agent, p) <= SAME_PLACE]:
        if world.shelter[p["y"], p["x"]] <= 0:
            continue
        name = "my shelter" if called(world, p["x"], p["y"]) == "shelter" else "my house"
        if not p["name"].startswith(name):
            p["name"] = ""  # so that it isn't in its own way
            p["name"] = _unused(agent, name)
        for (x, y), who in world.makers.items():
            if len(agent.places) >= int(world.cfg["agents"]["max_places"]):
                break  # it would forget another one for it, and that one for the next
            if agent.id in who and world.shelter[y, x] > 0 and steps(*wrap_delta(world, p["x"], p["y"], x, y)) <= SAME_PLACE and not any((q["x"], q["y"]) == (x, y) and q["kind"] == "shelter" for q in agent.places):
                made_place(world, agent, x, y, "shelter", "my shelter" if called(world, x, y) == "shelter" else "my house")


def _still_there(world, p: dict) -> bool:
    if p["kind"] == "shelter":
        return bool(world.shelter[p["y"], p["x"]] > 0)
    ys, xs = np.arange(p["y"] - 2, p["y"] + 3) % world.h, np.arange(p["x"] - 2, p["x"] + 3) % world.w
    field = world.fireplace if p["kind"] == "campfire" else world.tended
    return bool((field[np.ix_(ys, xs)] > 0).any())


def _unused(agent, name: str) -> str:
    names = {_plain(p["name"]) for p in agent.places}
    n, out = 2, name
    while _plain(out) in names:
        out, n = f"{name} {n}", n + 1
    return out


def _add(world, agent, name: str, x: int, y: int, kind, source) -> None:
    agent.places.append({"name": name, "x": int(x), "y": int(y), "kind": kind, "visited": world.tick, "from": source})
    limit = int(world.cfg["agents"]["max_places"])
    while len(agent.places) > limit:  # the one not visited for longest is forgotten
        agent.places.remove(min(agent.places, key=lambda p: p["visited"]))

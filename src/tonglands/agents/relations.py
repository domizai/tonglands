"""Relationships: what an agent has experienced with each other being, for life.

Working memory forgets; this doesn't. Deeds are counted per being: what they did for or to the
agent, what it did for or to them, and what it saw them do to others. When the agent sees that
being again, it reads these facts, without any verdict. An agent knows only what it noticed:
a theft nobody saw, or help given while it slept, counts for nothing.
"""

from . import character, hearts, sight
from .body import steps, wrap_delta

# Most telling first; only a few are shown.
DEEDS = {
    "child": "has a child with you",
    "attacked": "attacked you",
    "stole": "tried to steal from you",
    "took_field": "took food from your field",
    "cut_tree": "cut the tree you planted",
    "took_pot": "took from your pot",
    "took_store": "took from your shelter",
    "helped": "gave you something when you called for help",
    "put_out": "put out the fire on you with water",
    "gave": "gave you something",
    "helped_build": "worked on your shelter",
    "watered": "watered your crops",
    "fed_fire": "kept the fire going for you",
    "taught": "taught you something",
    "traded": "traded with you",
    "hunted": "killed a Mellow together with you",
    "fought_wolf": "killed a Snarl together with you",
    "fought_huge": "fought something huge together with you",
    "i_attacked": "was attacked by you",
    "i_stole": "was robbed by you",
    "i_put_out": "was on fire, and you put it out",
    "i_gave": "got something from you",
    "i_taught": "was taught by you",
    "took_boat": "took your rowboat",
    "broke_boat": "took your rowboat apart",
    "saw_attack": "was seen attacking others",
    "saw_steal": "was seen stealing from others",
    "saw_give": "was seen giving to others",
}
SHOWN = 4


def note(agent, other_id: str, deed: str) -> None:
    if other_id != agent.id:
        known = agent.bonds.setdefault(other_id, {})
        known[deed] = known.get(deed, 0) + 1


def history(agent, other_id: str) -> str:
    """What the agent has experienced with a being, as a line of facts; empty if nothing."""
    known = agent.bonds.get(other_id, {})
    parts = []
    for deed, words in DEEDS.items():
        n = known.get(deed, 0)
        if n and len(parts) < SHOWN:
            parts.append(words + ("" if n == 1 or deed == "child" else " twice" if n == 2 else f" {n} times"))
    return "; ".join(parts)


def sees(world, viewer, x: int, y: int) -> bool:
    if not viewer.alive or viewer.is_sleeping(world.tick):
        return False
    return sight.sees(world, viewer, x, y)


def onlookers(world, *involved):
    """Everyone awake who sees the first of those involved, without them."""
    ids = {a.id for a in involved}
    return [w for w in world.agents.values() if w.id not in ids and sees(world, w, involved[0].x, involved[0].y)]


def _makers(world, doer, x: int, y: int, kind: str):
    """Those who made the shelter or field here and see what the doer does. Not if it is partly the doer's own."""
    def made(a):
        return any(p["kind"] == kind and not p["from"] and steps(*wrap_delta(world, p["x"], p["y"], x, y)) <= 2 for p in a.places)

    if made(doer):
        return []
    return [a for a in world.agents.values() if a.id != doer.id and made(a) and sees(world, a, x, y)]


def helped_with_shelter(world, doer, x: int, y: int, what: str = "shelter") -> None:
    for a in _makers(world, doer, x, y, "shelter"):
        note(a, doer.id, "helped_build")
        hearts.good(world, a, doer.id, "helped_build")
        character.made_up(world, a, doer.id)
        a.remember(world.tick, f"{doer.id} works on your {what}")


def fed_fire(world, doer, x: int, y: int) -> None:
    """Everyone awake around the fire notices who brings wood."""
    for a in world.agents.values():
        if a.id != doer.id and a.alive and not a.is_sleeping(world.tick) and steps(*wrap_delta(world, a.x, a.y, x, y)) <= world.cfg["campfire"]["reach"]:
            note(a, doer.id, "fed_fire")
            hearts.good(world, a, doer.id, "fed_fire")
            a.remember(world.tick, f"{doer.id} puts wood on the fire")


def watered_field(world, doer, x: int, y: int) -> None:
    for a in _makers(world, doer, x, y, "field"):
        note(a, doer.id, "watered")
        hearts.good(world, a, doer.id, "watered")
        character.made_up(world, a, doer.id)
        a.remember(world.tick, f"{doer.id} waters your crops")


def took_from_field(world, doer, x: int, y: int) -> None:
    for a in _makers(world, doer, x, y, "field"):
        note(a, doer.id, "took_field")
        character.wronged(world, a, doer.id, f"{doer.id} took food from your field", 0.45)
        a.remember(world.tick, f"{doer.id} takes food from your field")
        a.wake_up("someone takes food from your field")


def cut_planted_tree(world, doer, x: int, y: int, felled: bool) -> None:
    did = "felled" if felled else "broke wood off"
    for a in _makers(world, doer, x, y, "field"):
        note(a, doer.id, "cut_tree")
        character.wronged(world, a, doer.id, f"{doer.id} {did} a tree you planted", 0.65 if felled else 0.45)
        a.remember(world.tick, f"{doer.id} {'fells' if felled else 'breaks wood off'} a tree you planted")
        a.wake_up("someone cuts a tree you planted")

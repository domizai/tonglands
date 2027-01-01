"""What somebody can make or build something of: what they carry, what lies within a step of them, and what is kept in a shelter
of their own within a step. So one can lay everything ready first, as nobody can carry a lot at once.

What they carry is used first, then what lies there, then what is kept.
"""

from .body import steps, wrap_delta


def _lying(world, kind: str, around) -> list[dict]:
    return [t for t in world.lying.values() if t["kind"] == kind and any(steps(*wrap_delta(world, *c, t["x"], t["y"])) <= 1 for c in around)]


def _kept(world, agent, kind: str, around) -> list[tuple[tuple[int, int], dict]]:
    """Only what is its own: it built the shelter, or put some of it there."""
    return [
        (site, i) for site, items in world.stores.items() if any(steps(*wrap_delta(world, *c, *site)) <= 1 for c in around)
        for i in items if i["kind"] == kind and (agent.id in i["by"] or agent.id in world.makers.get(site, []))
    ]


def within(world, agent, kind: str, *around: tuple[int, int]) -> int:
    """Pieces of a kind it could use. `around`: the cells from which a step counts; where it stands, if none is named."""
    around = around or ((agent.x, agent.y),)
    return int(getattr(agent, kind) + sum(int(t["amount"]) for t in _lying(world, kind, around)) + sum(int(i["amount"]) for _, i in _kept(world, agent, kind, around)))


def use(world, agent, kind: str, n: int, *around: tuple[int, int]) -> str:
    """Takes so many pieces. Returns what of it didn't come out of its hands, in words: "2 wood that lay there", or ""."""
    around = around or ((agent.x, agent.y),)
    own = min(getattr(agent, kind), n)
    setattr(agent, kind, getattr(agent, kind) - own)
    left = n - own
    for thing in _lying(world, kind, around):
        part = min(left, int(thing["amount"]))
        thing["amount"] -= part
        left -= part
        if thing["amount"] < 1:
            del world.lying[thing["id"]]
    for site, item in _kept(world, agent, kind, around):
        part = min(left, int(item["amount"]))
        item["amount"] -= part
        left -= part
        world.stores[site] = [i for i in world.stores[site] if i["amount"] >= 0.05]
        if not world.stores[site]:
            del world.stores[site]
    return f"{n - own} {kind} that lay ready" if n > own else ""


def lay_ready(used: list[str]) -> str:
    """The end of a sentence about what was made."""
    return f"; you used {' and '.join(u for u in used if u)}" if any(used) else ""


def take_up(world, agent, kind: str, n: int) -> None:
    """Into its hands, up to so many in all: for what is still being worked on."""
    missing = n - getattr(agent, kind)
    if missing > 0:
        setattr(agent, kind, 0)
        use(world, agent, kind, missing)
        setattr(agent, kind, n)

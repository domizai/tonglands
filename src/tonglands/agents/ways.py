"""The ways to what somebody sees: on foot, and through deep water where that is quicker. As far as it sees by day, as it knows the land around
it at night as well; what lies further off it finds out by going there.

On foot every step takes as long, so a breadth-first search from where it stands finds the shortest way to everything at once. In the water it
is slower, and the search goes by time (Dijkstra). What they are told beside the things they see (`mark`) and where they then walk (`path`)
comes from the same search.

Only facts are told. Of walks that had failed they were told before, but among all their memories it was overlooked, and some starved a few
steps from food on the other shore.
"""

import heapq
import re

import numpy as np

from .body import DIRS, steps, walkable, wrap_delta
from .sight import by_day
from .swimming import deep
from ..systems.seasons import ICE_CARRIES
from ..systems.structures import BRIDGE, WALL

ASIDE = 8  # steps: so far it sees at least, and so much further it goes around others who stand in its way; they may be gone soon
LONGER = 4  # so many steps more than it looks are worth a word
FREE, WATER, WALLED, CAMPFIRE, FIRE = range(5)
NAMES = {WATER: "deep water", WALLED: "a wall", CAMPFIRE: "a campfire", FIRE: "fire"}
ITSELF = re.compile(r"[wx]\d+")  # water, which one goes to and not across, and wildfires
SIDES = sorted(DIRS.values(), key=lambda d: abs(d[0]) + abs(d[1]))  # straight on rather than in zigzag, where both take as long


def sees(world, agent) -> int:
    """How far around it ways are searched."""
    return max(ASIDE, by_day(world, agent))


class Land:
    """What lies around somebody, and how to get through it. Cells are numbers here, row by row, with its own in the middle."""

    def __init__(self, world, agent):
        self.world, self.agent = world, agent
        self.far = sees(world, agent)
        self.wide = 2 * self.far + 1
        self.start = self.far * self.wide + self.far
        offs = np.arange(-self.far, self.far + 1)
        window = np.ix_((agent.y + offs) % world.h, (agent.x + offs) % world.w)
        built = world.structure[window]
        kinds = np.where((world.water[window] > world.cfg["agents"]["deep_water"]) & (world.ice[window] < ICE_CARRIES) & (built != BRIDGE), WATER, FREE)
        kinds[world.burning[window] > 0] = FIRE
        kinds[built == WALL] = WALLED
        kinds[(world.campfire[window] > 0) | (world.cold_fire[window] > 0)] = CAMPFIRE
        self.open = not kinds.any()
        self.kinds = kinds.ravel().tolist()
        self._walks = self._swims = None

    def cell(self, x: int, y: int) -> int | None:
        dx, dy = wrap_delta(self.world, self.agent.x, self.agent.y, x, y)
        return (dy + self.far) * self.wide + dx + self.far if steps(dx, dy) <= self.far else None

    def place(self, cell: int) -> tuple[int, int]:
        return (self.agent.x + cell % self.wide - self.far) % self.world.w, (self.agent.y + cell // self.wide - self.far) % self.world.h

    def beside(self, cell: int) -> list[int]:
        row, column, wide = cell // self.wide, cell % self.wide, self.wide
        return [(row + dy) * wide + column + dx for dx, dy in SIDES if 0 <= row + dy < wide and 0 <= column + dx < wide]

    def search(self, blocked=frozenset()) -> dict[int, int]:
        """Breadth first: every cell one gets to on foot, with the one before it."""
        came, queue, kinds = {self.start: self.start}, [self.start], self.kinds
        for here in queue:
            for to in self.beside(here):
                if to not in came and kinds[to] == FREE and to not in blocked:
                    came[to] = here
                    queue.append(to)
        return came

    @property
    def walks(self) -> dict[int, int]:
        if self._walks is None:
            self._walks = self.search()
        return self._walks

    @property
    def swims(self) -> dict[int, int]:
        """The same by the quickest ways, also through water."""
        if self._swims is None:
            slow = 1.0 / max(0.01, float(self.world.cfg["agents"]["swim_speed"]))
            cost, came, queue, done = {self.start: 0.0}, {self.start: self.start}, [(0.0, self.start)], set()
            while queue:
                so_far, here = heapq.heappop(queue)
                if here in done:
                    continue
                done.add(here)
                for to in self.beside(here):
                    if to in done or self.kinds[to] > WATER:
                        continue
                    takes = so_far + (slow if self.kinds[to] == WATER else 1.0)
                    if takes < cost.get(to, 1e9):
                        cost[to], came[to] = takes, here
                        heapq.heappush(queue, (takes, to))
            self._swims, self._cost = came, cost
        return self._swims

    def way(self, came: dict[int, int], cell: int) -> list[int]:
        out = []
        while cell != self.start:
            out.append(cell)
            cell = came[cell]
        return out[::-1]

    def left(self, cell: int, target: int) -> tuple[int, int]:
        """How far a cell is from another one; smaller is closer."""
        dx, dy = cell % self.wide - target % self.wide, cell // self.wide - target // self.wide
        return steps(dx, dy), dx * dx + dy * dy

    def closest(self, came: dict[int, int], target: int) -> int:
        return target if target in came else min(came, key=lambda c: self.left(c, target))

    def on_foot(self, target: int) -> int | None:
        """Steps to it, None if there is no way to a cell beside it. It counts as it does to say how far something is: up to the thing itself."""
        near = [len(self.way(self.walks, c)) + (c != target) for c in (target, *self.beside(target)) if c in self.walks]
        return min(near, default=None)

    def through_water(self, target: int) -> tuple[int, int] | None:
        """Steps on the quickest way, and how many of them one has to swim; None if that is none, or there isn't any."""
        ends = [c for c in (target, *self.beside(target)) if c in self.swims and (self.kinds[c] != WATER or self.kinds[target] == WATER)]
        if not ends:
            return None
        way = self.way(self.swims, end := min(ends, key=lambda c: self._cost[c] + (c != target)))
        wet = sum(self.kinds[c] == WATER for c in way)
        return (len(way) + (end != target), wet) if wet else None

    def between(self, target: int) -> str:
        """What keeps it from getting there on foot."""
        if self.through_water(target):
            return NAMES[WATER]
        end = self.closest(self.walks, target)
        kinds = {self.kinds[c] for c in self.beside(end) if self.left(c, target) < self.left(end, target)} - {FREE}
        return " and ".join(NAMES[k] for k in sorted(kinds)) or "something"

    def words(self, x: int, y: int) -> str | None:
        """The ways to a place, if there is more to say than how far it is."""
        target = self.cell(x, y)
        if self.open or target is None or (far := self.left(self.start, target)[0]) <= 1:
            return None
        foot = self.on_foot(target)
        if foot is not None and foot - far < LONGER:
            return None
        if foot is not None:
            out = f"on foot {foot} steps"
        else:
            closer = far - self.left(self.closest(self.walks, target), target)[0]
            out = f"no way on foot in sight, {self.between(target)} in between; " + (f"you can get {closer} step{'s' if closer > 1 else ''} closer" if closer > 0 else "you are as close as you can get")
        if swim := self.through_water(target):
            out += f"; swimming {swim[0]} steps, {swim[1]} of them in deep water"
        return out


def look(world, agent) -> Land | None:
    """The land around somebody who is on foot, if there is anything in it that one can't walk through."""
    if agent.boat or agent.swims or deep(world, agent.x, agent.y):
        return None
    land = Land(world, agent)
    return None if land.open else land


def mark(land: Land | None, seen: list[dict], targets: dict) -> None:
    """Writes the way beside each thing it sees, where it isn't simply as far as it looks."""
    for s in seen if land else ():
        if ITSELF.fullmatch(s["id"]) or (t := targets.get(s["id"])) is None:
            continue
        x, y = (land.world.agents[t[1]].x, land.world.agents[t[1]].y) if t[0] == "agent" else (t[1], t[2])
        if way := land.words(x, y):
            s["way"] = way


def straight(world, agent, tx: int, ty: int) -> bool:
    """Whether it gets there by just walking on, whoever may stand in the way. Then nothing has to be searched."""
    x, y, key = agent.x, agent.y, lambda x, y: (steps(*(d := wrap_delta(world, x, y, tx, ty))), d[0] ** 2 + d[1] ** 2)
    while key(x, y)[0] > 1:
        ahead = [(k, c) for sx, sy in DIRS.values() if (k := key(*(c := ((x + sx) % world.w, (y + sy) % world.h)))) < key(x, y) and walkable(world, *c) and not world.burning[c[1], c[0]]]
        if not ahead:
            return False
        x, y = min(ahead)[1]
    return True


def path(world, agent, tx: int, ty: int, taken: dict) -> list[tuple[int, int]]:
    """The shortest way on foot to a place, or else to the closest spot to it that one gets to; empty if it is closest where it stands.
    `taken`: cells where somebody is. Around them it goes only so far out of its way, or the wait would be shorter."""
    land = Land(world, agent)
    target = land.cell(tx, ty)
    if target is None:  # further than it sees: to the spot in sight that is closest to it
        dx, dy = wrap_delta(world, agent.x, agent.y, tx, ty)
        left = lambda c: (steps(*(d := (dx + land.far - c % land.wide, dy + land.far - c // land.wide))), d[0] ** 2 + d[1] ** 2)
    else:
        left = lambda c: land.left(c, target)

    def best(came) -> list[int]:
        end = min(came, key=left)
        return land.way(came, end) if left(end) < left(land.start) else []

    way = best(land.walks)
    others = {c for c in (land.cell(*at) for at in taken) if c is not None and land.left(c, land.start)[0] <= ASIDE}
    if others & set(way[:3]):
        around = best(land.search(others))
        way = around if len(around) <= len(way) + ASIDE else []
    return [land.place(c) for c in way]


def in_the_way(world, agent, tx: int, ty: int) -> str | None:
    """What keeps it from getting to a place on foot, though nobody stood in its way. None if nothing does, or if it is out of sight."""
    land = Land(world, agent)
    target = land.cell(tx, ty)
    return None if target is None or land.open or land.on_foot(target) is not None else land.between(target)


def long_way(world, agent, tx: int, ty: int) -> int | None:
    """Steps to a place on foot, if they are so many more than it looks that it is told of them."""
    land = Land(world, agent)
    target = land.cell(tx, ty)
    foot = None if target is None else land.on_foot(target)
    return foot if foot is not None and foot - land.left(land.start, target)[0] >= LONGER else None

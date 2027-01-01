"""Agent bodies: where they are, how much energy they have, what they carry, what they're doing."""

import math
from collections import deque
from dataclasses import dataclass, field

import numpy as np

from ..materials import Mat
from ..noise import blur
from ..systems.campfires import fire_warmth
from ..systems.seasons import on_ice
from ..systems.houses import warmth
from ..systems.shelters import protection
from ..systems.structures import BRIDGE, WALL, kind_at
from .tiredness import alert

# Compass directions as (dx, dy); y grows downwards, so north is -y.
DIRS = {"N": (0, -1), "NE": (1, -1), "E": (1, 0), "SE": (1, 1), "S": (0, 1), "SW": (-1, 1), "W": (-1, 0), "NW": (-1, -1)}


def heard_words(h: dict) -> str:
    """What it has heard, as a memory."""
    return f'{h["from"]} {"calls for help:" if h.get("calls") else "says"} "{h["text"]}"'


@dataclass
class Agent:
    id: str
    x: int
    y: int
    energy: float
    born: int = 0
    alive: bool = True
    human: bool = False                             # steered by a person (avatar.py), not by a mind
    acted: int = -1                                 # tick of the last deed of a person: they have one a tick (avatar.py)
    next_deed: dict | None = None                   # what a person has chosen meanwhile, for the next tick
    next_words: dict | None = None                  # and what they want to say: it comes first
    model: str = ""                                 # which of the listed models thinks for it (models.py); "": the local one. It isn't told
    own_model: str | None = None                    # the one it really has, while `model` only stands in for it
    carrying: list = field(default_factory=list)   # [{"kind", "food", "seeds", "genome"}]
    plan: dict | None = None                        # an action taking several ticks
    move_acc: float = 0.0
    outcome: str = ""                               # of what it has just done, until it is settled (outcomes.py)
    judged: int = -1                                # its number of thoughts when the game master last judged for it
    searched: list = field(default_factory=list)    # places from which it has looked for something: [x, y]
    knows: list | None = None                       # chapters of the manual (knowledge.py); None: all of them
    watched: dict = field(default_factory=dict)     # chapter it doesn't know -> how often it has seen others do that
    lessons: dict = field(default_factory=dict)     # chapter it has heard a part of -> ticks
    used: dict = field(default_factory=dict)        # chapter it knows -> tick it last had to do with it; what it needed least it forgets first
    forgotten: dict = field(default_factory=dict)   # chapter it knew once and doesn't any more -> tick it forgot it
    fills: float | None = None                      # how much of what its model can hold its last thought took up, 0 to 1; None: it isn't known
    sleeping_until: int = -1
    thinking: bool = False
    wake: bool = True                               # wants to think
    wake_reasons: list = field(default_factory=lambda: ["you open your eyes for the first time"])
    results: deque = field(default_factory=lambda: deque(maxlen=6))  # working memory
    told: list = field(default_factory=list)        # as its last thought has read it, piece by piece, and the last line of it (steady.py)
    told_last: str | None = None
    notebook: list = field(default_factory=list)    # what it chose to write down: [{"tick", "text"}] (notes.py)
    notebook_used: int = 0                          # tick it last wrote or read
    new_memories: int = 0                           # since it last wrote on falling asleep
    writing_at_sleep: bool = False                  # fell asleep and may still add to its notebook
    reading: list = field(default_factory=list)     # entries it has just read, for the next thought
    labels: dict = field(default_factory=dict)      # f1, w1 ... from the last perception -> what they were
    places: list = field(default_factory=list)      # where it can find its way back to (places.py)
    under_roof: bool = False                        # it was in a shelter a tick ago: see _notice_shelter
    felt_roof: int = -(10**9)                       # when it last noticed how much warmer it is in there
    warmth_of: list | None = None                   # the cell whose warmth it compares with, wherever it goes: see _notice_warmth
    heard: list = field(default_factory=list)       # speech since the last thought
    talked: int = -10**9                            # tick it last heard somebody speak, or was heard itself
    call: dict | None = None                        # its latest call for help (calls.py)
    ablaze: dict | None = None                      # while it is on fire: how long still, and what it does (ablaze.py)
    targets: dict = field(default_factory=dict)     # ids from the last perception -> what they point at
    last_thought: str = ""
    # The latest ones, for whoever watches: [{"tick", "text"}]. The agent itself doesn't get them back.
    thoughts: deque = field(default_factory=lambda: deque(maxlen=17))  # the present one and 16 before it
    last_action: dict | None = None
    last_prompt: str = ""
    last_reply: str = ""
    reasoned: str = ""  # what it reasoned before its last decision, for whoever watches: it doesn't remember it itself
    stake: str = ""  # and what was at stake then (stakes.py)
    log: deque = field(default_factory=lambda: deque(maxlen=80))
    tokens_used: int = 0
    last_tokens: int = 1000                         # size of the last thought; a typical one until there is one
    calls: int = 0
    food_eaten: float = 0.0
    idle_since: int = 0
    died: int | None = None
    cause: str | None = None
    hurt_by: str | None = None
    warned_of_ice: bool = False                     # that the ice it stands on is getting thin
    swims: bool = False                             # it is in deep water: it has fallen in, and its body swims to the shore, or it wants to (swimming.py)
    treads: bool = False                            # it is there because it wants to be, and stays or goes where it likes (boats.py)
    goal: dict | None = None                        # what it wants to achieve in the long run (goals.py)
    gave_up: dict | None = None                     # the goal it has given up last, if that bothers it (hearts.py)
    boat: str = ""                                  # the rowboat it sits in
    warned_of_fire: int | None = None              # how close the fire was at the last warning
    # Life and family. The genome is hidden from the agent's mind.
    genome: dict = field(default_factory=dict)
    generation: int = 0
    lineage: str = ""                              # the founder this agent descends from
    parents: list = field(default_factory=list)
    children: list = field(default_factory=list)
    bonds: dict = field(default_factory=dict)       # agent id -> deeds and how often (relations.py)
    traits: dict = field(default_factory=dict)      # its character, 0 to 1 each (character.py); it is told in words
    anger: dict = field(default_factory=dict)       # agent id -> {"level", "tick", "why"}
    known: dict = field(default_factory=dict)       # agent id -> ticks near each other, until they are no strangers any more (character.py)
    fright: dict | None = None                      # {"level", "tick", "why"}
    tired: float = 0.0                              # hours awake that no sleep has made up for yet (tiredness.py)
    fond: dict = field(default_factory=dict)        # agent id -> how fond it is of them, and why (hearts.py)
    mourned: dict = field(default_factory=dict)     # agent id -> its grief, for those it knows to be dead
    shaken: dict | None = None                      # {"level", "tick", "why"}: by a death
    seen_dead: list | None = None                   # whose death it knows of, having seen it or the body; None: it hasn't looked yet
    joy: dict | None = None                         # {"level", "tick", "why"}
    firsts: list = field(default_factory=list)      # what it has managed for the first time
    froze: int = 0                                  # ticks of frost it has been through since it was last warm
    company: int | None = None                      # the last tick with somebody near enough to talk to
    trades: dict = field(default_factory=dict)      # agent id -> {"give", "want", "tick"} offered to them
    offers: dict = field(default_factory=dict)      # agent id -> tick this agent offered to reproduce with them
    last_birth: int = -10**9
    # How many of the ages at which one learns to do more it has passed (0 to 2); None: not looked at yet.
    stage: int | None = None
    # Sight and speed as the agent last noticed them, to tell it when age takes some away.
    noticed: dict = field(default_factory=dict)
    # Skills grow with practice (skills.py); noticed_skills is what the agent last heard about them.
    skills: dict = field(default_factory=dict)
    noticed_skills: dict = field(default_factory=dict)
    wood: int = 0
    spears: int = 0
    axe: int = 0                                    # trees its axe is still good for, 0: it has none (axes.py)
    pickaxe: int = 0                                # times it can still strike with its pickaxe, 0: it has none (pickaxes.py)
    bow: int = 0                                    # 1 if it has one (bows.py)
    arrows: int = 0
    metal: int = 0
    clay: int = 0
    stone: int = 0
    pots: list = field(default_factory=list)       # clay pots with what is in them (pots.py); one at most
    water: float = 0.0                              # layers, scooped up with take
    seeds: dict = field(default_factory=dict)       # species -> {"amount", "genome"}

    def gene(self, world, name: str):
        """A gene's value, or the gene's mean for agents made without a genome (tests)."""
        return self.genome.get(name, world.cfg["genes"][name]["mean"])

    def age(self, world) -> int:
        """In ticks; the dead stay as old as they were."""
        return (world.tick if self.died is None else self.died) - self.born

    def is_sleeping(self, tick: int) -> bool:
        return self.sleeping_until > tick

    def seed_count(self, species: str) -> int:
        return int(self.seeds[species]["amount"] + 1e-6) if species in self.seeds else 0

    def add_seeds(self, species: str, amount: float, genome: dict | None) -> None:
        """Seeds of one species are kept together; their genomes blend by amount."""
        if amount <= 0:
            return
        genome = genome or {"yield": 1.0, "drought": 0.3, "speed": 1.0}
        have = self.seeds.get(species)
        if have is None:
            self.seeds[species] = {"amount": amount, "genome": dict(genome)}
            return
        total = have["amount"] + amount
        have["genome"] = {k: (v * have["amount"] + genome[k] * amount) / total for k, v in have["genome"].items()}
        have["amount"] = total

    def carried_food(self) -> float:
        return sum(item["food"] for item in self.carrying)

    def remember(self, tick: int, text: str) -> None:
        self.results.append(f"t{tick}: {text}")
        self.new_memories += 1
        self.log.append({"tick": tick, "kind": "result", "text": text})

    def remember_heard(self, tick: int) -> None:
        """Speech the agent has just taken in moves from `heard` to working memory, so it can
        follow a conversation. It is already in the log from when it was spoken."""
        for h in self.heard:
            self.results.append(f"t{tick}: {heard_words(h)}")
            self.new_memories += 1
        self.heard.clear()

    def wake_up(self, reason: str) -> None:
        self.wake = True
        if reason not in self.wake_reasons:
            self.wake_reasons.append(reason)

    def state(self, tick: int) -> str:
        if not self.alive:
            return "dead"
        if self.swims:
            return "swimming"
        if self.is_sleeping(tick):
            return "sleeping"
        if self.ablaze:
            return "on fire"
        if self.thinking:
            return "thinking"
        if self.plan:
            return {"fish": "fishing", "teach": "teaching", "pottery": "idle"}.get(self.plan["kind"], "moving")
        return "idle"


def maturity(world, agent) -> float:
    """How far it has grown up, 0 at birth to 1. A body made without a lifespan (tests) is grown."""
    if not world.cfg["growing"]["enabled"] or "lifespan" not in agent.genome:
        return 1.0
    return min(1.0, max(0.0, agent.age(world) / max(1e-6, world.cfg["life"]["adult_share"] * agent.genome["lifespan"])))


def stages(cfg: dict) -> list[tuple[float, list[str]]]:
    """At what share of growing up which actions are added to those one is born with."""
    gc = cfg["growing"]
    return [(gc["early"], gc["early_actions"]), (1.0, gc["late_actions"])]


def not_yet(world, agent) -> set[str]:
    """What this body is too young for."""
    grown = maturity(world, agent)
    return {action for at, actions in stages(world.cfg) if grown < at for action in actions}


def no_use(world, agent) -> set[str]:
    """What it isn't offered right now: what it is too young for, to look into a notebook in which nothing stands,
    and to teach if it knows nothing. What it can't do where it is, such as swimming on land: boats.py."""
    from .knowledge import known

    return not_yet(world, agent) | (set() if agent.notebook else {"read"}) | (set() if known(world.cfg, agent) else {"teach"})


A_BITE = 0.25  # of a unit of food: for less room than this nobody begins to eat


def most_energy(world, agent) -> float:
    """How much it can hold; 0: as much as it likes. A person may have set it for their own being."""
    usual = world.cfg["agents"]["max_energy"]
    return world.cfg.get("avatar", {}).get("max_energy", usual) if agent.human else usual


def fills(cfg: dict, kind: str) -> float:
    """Energy that a unit of a food gives."""
    return cfg["agents"]["food_energy"] * (cfg["agents"]["grain_fills"] if kind == "grain" else 1.0)


def appetite(world, agent, kind: str = "") -> float:
    """How much food it can still eat, of one kind: nobody holds more energy than `max_energy`. 0: it is full."""
    ac, most = world.cfg["agents"], most_energy(world, agent)
    if most <= 0:
        return float("inf")
    room = (most - agent.energy) / ac["food_energy"]
    return room * ac["food_energy"] / max(1e-6, fills(world.cfg, kind)) if room >= A_BITE else 0.0


WEARS = ("axe", "pickaxe", "bow")  # tools one has one of or none; the number says how long they last, a bow for ever


def carries_most(world, kind: str) -> int:
    """Pieces of metal, clay or stone one can carry."""
    return int(world.cfg[{"metal": "axe", "clay": "pot", "stone": "pickaxe", "arrows": "bow"}[kind]][f"carry_{kind}"])


def grown_share(world, agent) -> float:
    """How much of its later strength, and of what it will be able to carry, it has."""
    start = world.cfg["growing"]["newborn_strength"]
    return start + (1.0 - start) * maturity(world, agent)


def strength(world, agent) -> float:
    return agent.gene(world, "strength") * grown_share(world, agent)


def food_room(world, agent) -> float:
    """How much more food it can carry."""
    return agent.gene(world, "capacity") * grown_share(world, agent) - agent.carried_food()


def most_wood(world, agent) -> int:
    return max(1, round(world.cfg["agents"]["max_wood"] * grown_share(world, agent)))


def late_life(world, agent) -> float:
    """0 in the first half of life, then rising to 1 at the end of the lifespan."""
    return min(1.0, max(0.0, agent.age(world) / agent.gene(world, "lifespan") - 0.5) * 2.0)


def ability(world, agent, name: str) -> float:
    """Sight or speed as it is now: less what age and being tired have taken."""
    return aged(world, agent, name) * alert(world, agent)


def aged(world, agent, name: str) -> float:
    """The gene, less what age has taken: as it is when it has slept."""
    return agent.gene(world, name) * (1.0 - (1.0 - world.cfg["life"]["decline"]) * late_life(world, agent))


def looks(world, agent) -> str:
    """How old others would say this body is."""
    share = agent.age(world) / agent.gene(world, "lifespan")
    if share < world.cfg["life"]["adult_share"]:
        return "young"
    return "old" if share >= world.cfg["life"]["looks_old"] else "grown"


def stage(world, agent) -> dict:
    """What a viewer sees of its age: how far it has grown up, and how far it is into old age, each 0 to 1.
    Left out if it is grown, or not old."""
    lc, share = world.cfg["life"], agent.age(world) / agent.gene(world, "lifespan")
    grown = min(1.0, share / max(1e-6, lc["adult_share"]))
    old = min(1.0, max(0.0, (share - lc["looks_old"]) / max(1e-6, 1.0 - lc["looks_old"])))
    return {**({"grown": round(grown, 3)} if grown < 1 else {}), **({"old": round(old, 3)} if old > 0 else {})}


def build(world, agent) -> list[float]:
    """Strength, capacity and speed it was born with, 1 being the average: a viewer sees them in its shape."""
    return [round(agent.gene(world, k) / world.cfg["genes"][k]["mean"], 2) for k in ("strength", "capacity", "speed")]


# What each gene of the shape is called when it is low and when it is high. Words of geometry: "plump" or
# "slim" would bring a judgement along.
SHAPES = {
    "shape_top": ("wide at the bottom", "wide at the top"),
    "shape_waist": ("wide in the middle", "narrow in the middle"),
    "shape_corner": ("pointed", "boxy"),
    "shape_slender": ("low and wide", "tall and narrow"),
}
# Up to which part of the circle a colour has its name, as it is painted.
COLOURS = ((0.04, "red"), (0.12, "orange"), (0.19, "yellow"), (0.26, "yellow-green"), (0.43, "green"), (0.54, "turquoise"), (0.69, "blue"), (0.86, "purple"), (0.96, "pink"), (1.01, "red"))
SIZES = ((0.5, "very small"), (0.8, "small"), (1.25, ""), (1.7, "large"), (float("inf"), "very large"))


def figure(world, agent) -> list[str]:
    """What a body looks like, apart from its age: its size, which shows its strength, the one or two
    things about its shape that stand out most, and the colour of its fur."""
    out = []
    if looks(world, agent) != "young":  # children are all small
        strength = agent.gene(world, "strength") / world.cfg["genes"]["strength"]["mean"]
        out += [word for word in (next(w for limit, w in SIZES if strength < limit),) if word]
    if appearance(agent) is None:
        return out
    genes = sorted(((agent.genome[k], k) for k in SHAPES), key=lambda g: -abs(g[0]))
    out += [("very " if abs(v) >= 0.75 else "") + SHAPES[k][v > 0] for v, k in genes[:2] if abs(v) >= 0.3] or ["evenly rounded"]
    light = agent.genome["fur_light"]
    shade = "dark " if light < 0.33 else "light " if light > 0.67 else ""
    return out + [f"{shade}{next(name for limit, name in COLOURS if agent.genome['fur_hue'] < limit)} fur"]


def appearance(agent) -> list[float] | None:
    """Shape and colour for a viewer, in the order of genome.LOOKS; None for whoever has none of its own."""
    from .genome import LOOKS
    return [round(agent.genome[k], 3) for k in LOOKS] if all(k in agent.genome for k in LOOKS) else None


def in_days(world, ticks: int) -> float:
    return round(ticks / world.cfg["time"]["day_ticks"], 1)


def night_chill(world) -> float:
    """How many degrees colder it feels at this hour than it is."""
    return world.cfg["agents"]["night_chill"] * max(0.0, math.cos(2 * math.pi * world.time_of_day))


def felt_temperature(world, agent) -> float:
    """Air temperature as the body feels it: colder at night and in the rain, warmer in a shelter or a house."""
    ac = world.cfg["agents"]
    sheltered = protection(world, agent.x, agent.y)
    chill = night_chill(world)
    if world.rain[agent.y, agent.x] > 0:
        chill += ac["rain_chill"] * (1.0 - sheltered)
    warm = warmth(world, agent.x, agent.y) + fire_warmth(world, agent.x, agent.y)
    return float(world.temperature[agent.y, agent.x]) - chill + warm


def cold_drain(world, agent) -> float:
    """Energy the cold takes per tick."""
    ac = world.cfg["agents"]
    return cold_costs(ac, felt_temperature(world, agent))


def cold_costs(ac: dict, felt: float) -> float:
    """Energy per tick at this temperature: more with every degree, and steeply more in frost."""
    below = max(0.0, ac["cold_below"] - felt)
    return below * (ac["cold_cost"] + ac["cold_bites"] * below)


def signs_of_death(cause: str) -> str:
    """What a body shows. Wounds don't say who made them; only those who saw it know."""
    if cause.startswith("killed by"):
        return "wounds"
    return {"starved": "starvation", "burned": "fire", "drowned": "drowning", "poisoned by mushrooms": "poison"}.get(cause, cause)


def not_ready_because(world, agent) -> str | None:
    """Why this body can't have a child right now, in words the agent understands; None if it can."""
    lc = world.cfg["life"]
    if agent.age(world) < lc["adult_share"] * agent.gene(world, "lifespan"):
        return "your body is not ready yet"
    if agent.energy < lc["reproduce_min_energy"]:
        return "you are too weak to bear a child"
    if world.tick - agent.last_birth < lc["cooldown"]:
        return "your body needs more time since the last child"
    return None


def wrap_delta(world, x0: int, y0: int, x1: int, y1: int) -> tuple[int, int]:
    """Shortest offset from (x0, y0) to (x1, y1) on the wrapping map."""
    dx = (x1 - x0 + world.w // 2) % world.w - world.w // 2
    dy = (y1 - y0 + world.h // 2) % world.h - world.h // 2
    return dx, dy


def stride(cfg: dict) -> int:
    """How far "north" goes. Never half way around the world or further: from there on, the way back is shorter,
    and whoever set out for the north would walk south."""
    return max(1, min(int(cfg["agents"]["walk_steps"]), (min(cfg["world"]["width"], cfg["world"]["height"]) - 1) // 2))


def steps(dx: int, dy: int) -> int:
    """Distance in steps when diagonal steps are allowed."""
    return max(abs(dx), abs(dy))


def compass(dx: int, dy: int) -> str:
    if dx == 0 and dy == 0:
        return "here"
    angle = math.atan2(-dy, dx)  # north is up
    return ["E", "NE", "N", "NW", "W", "SW", "S", "SE"][round(angle / (math.pi / 4)) % 8]


def walkable(world, x: int, y: int) -> bool:
    """Not a wall or a campfire, and not deep water unless there is a bridge or ice that carries."""
    if world.campfire[y % world.h, x % world.w] > 0 or world.cold_fire[y % world.h, x % world.w] > 0:
        return False
    kind = kind_at(world, x, y)
    return kind != WALL and (kind == BRIDGE or world.water[y % world.h, x % world.w] <= world.cfg["agents"]["deep_water"] or on_ice(world, x, y))


def water_at(world, x: int, y: int) -> float:
    """How deep the water is one stands in there: none on a bridge or on ice."""
    return 0.0 if kind_at(world, x, y) == BRIDGE or on_ice(world, x, y) else float(world.water[y % world.h, x % world.w])


def to_shore(world, x: int, y: int, taken) -> tuple[tuple[int, int], tuple[int, int], int] | None:
    """For whoever is in deep water: the next cell on the way to where one can stand, be it land or ice that carries, the
    direction of that place and how many steps it is away. None if there is no way."""
    from ..systems.seasons import closed

    x, y = x % world.w, y % world.h
    deep = (world.water > world.cfg["agents"]["deep_water"]) & ~closed(world) & (world.structure != BRIDGE)
    blocked = (world.structure == WALL) | world.fireplace
    ys, xs = np.nonzero(~deep & ~blocked)
    if not len(ys):
        return None
    dx, dy = (xs - x + world.w // 2) % world.w - world.w // 2, (ys - y + world.h // 2) % world.h - world.h // 2
    order = np.lexsort((dx * dx + dy * dy, np.maximum(abs(dx), abs(dy))))
    i = next((i for i in order[:40] if (int(xs[i]), int(ys[i])) not in taken), None)
    if i is None:
        return None
    gx, gy = int(dx[i]), int(dy[i])
    left = lambda s: (max(abs(gx - s[0]), abs(gy - s[1])), (gx - s[0]) ** 2 + (gy - s[1]) ** 2)
    ways = [s for s in DIRS.values() if not blocked[(y + s[1]) % world.h, (x + s[0]) % world.w] and ((x + s[0]) % world.w, (y + s[1]) % world.h) not in taken]
    best = min(ways, key=left, default=None)
    if best is None or left(best) >= left((0, 0)):
        return None
    return ((x + best[0]) % world.w, (y + best[1]) % world.h), (gx, gy), max(abs(gx), abs(gy))


def occupied_cells(world, except_id: str | None = None) -> dict:
    """(x, y) -> agent id for every living agent, or the id of the rowboat there. One living body per cell; the dead don't block.
    `except_id`: without that one, and the boat it sits in."""
    boats = {(b["x"], b["y"]): i for i, b in world.boats.items() if except_id is None or b["in"] != except_id}
    return {**boats, **{(a.x, a.y): a.id for a in world.agents.values() if a.alive and a.id != except_id}}


def populate(world) -> None:
    """Place the starting agents on dry land near food, close enough to meet."""
    world.agents.clear()
    world.intents.clear()
    world.names, world.next_agent_number = [], 1
    ac = world.cfg["agents"]
    if not ac["enabled"] or ac["count"] <= 0:
        return
    rng = np.random.default_rng(world.cfg["world"]["seed"] + 7919)
    from .genome import founder
    from .names import next_name
    surface = world.surface_material()
    dry = (world.water <= world.cfg["water"]["wet_depth"]) & (surface != Mat.STONE)
    near_food = blur((world.food > ac["min_food"]).astype(np.float32), 4) > 0.02
    # The temperature swings around its daily mean; take that, not the cold of midnight.
    cc = world.cfg["climate"]
    now = cc["day_amplitude"] * math.cos(2 * math.pi * (world.time_of_day - 0.625))
    mild = world.temperature - now >= ac["start_warmth"]
    cells = next((c for where in (dry & near_food & mild, dry & near_food, dry) if len(c := np.argwhere(where))), np.empty((0, 2)))
    if len(cells) == 0:
        return
    cy, cx = cells[rng.integers(len(cells))]
    # Others within a few cells of the first one.
    dist = np.maximum(
        np.abs((cells[:, 0] - cy + world.h // 2) % world.h - world.h // 2),
        np.abs((cells[:, 1] - cx + world.w // 2) % world.w - world.w // 2),
    )
    close = cells[dist <= 8]
    picks = close[rng.choice(len(close), size=min(int(ac["count"]), len(close)), replace=False)]
    for y, x in picks:
        genome = founder(world.cfg, rng)
        agent = Agent(id=next_name(world)[0], x=int(x), y=int(y), energy=float(ac["start_energy"]), born=world.tick, idle_since=world.tick, genome=genome)
        agent.lineage = agent.id
        agent.results = deque(maxlen=int(genome["memory"]))
        # Founders start as adults of different ages, so they don't all age in step.
        agent.born = world.tick - int(rng.uniform(0.15, 0.4) * genome["lifespan"])
        world.agents[agent.id] = agent
    from . import character, models
    from . import axes, boats, bows, pickaxes
    from .knowledge import BOWS, deal

    for agent in world.agents.values():
        agent.model = models.draw(world.cfg, agent.id)
        agent.traits = character.founder(world, agent.id)
    axes.equip(world, list(world.agents.values()))
    pickaxes.equip(world, list(world.agents.values()))
    deal(world.cfg, list(world.agents.values()))
    for agent in world.agents.values():
        if BOWS in agent.knows:
            bows.equip(world, agent)
    boats.equip(world)

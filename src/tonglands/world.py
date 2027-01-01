"""World state: plain numpy arrays, one per field. Systems read and write these."""

from dataclasses import dataclass, field

import numpy as np


@dataclass
class World:
    cfg: dict
    elev: np.ndarray          # (h, w) float32, surface height in layers
    water: np.ndarray         # (h, w) float32, surface water depth in layers
    groundwater: np.ndarray   # (h, w) float32, water table elevation
    springs: np.ndarray       # (h, w) bool, where rivers start
    river: np.ndarray         # (h, w) bool, river channel cells
    flow: np.ndarray          # (h, w) float32, catchment: cells of rain passing through
    under: np.ndarray         # (depth, h, w) uint8 material ids, index 0 = original top layer
    top: np.ndarray           # (h, w) uint8, index of the currently exposed layer
    veg: np.ndarray           # (h, w) uint8 vegetation ids
    heat: np.ndarray          # (h, w) float32, 0..1
    moisture: np.ndarray      # (h, w) float32, 0..1
    fuel: np.ndarray          # (h, w) float32, 0..1
    fertility: np.ndarray     # (h, w) float32, 0..1
    rng: np.random.Generator
    burning: np.ndarray = None        # (h, w) bool
    ash: np.ndarray = None            # (h, w) float32, 0..1, fades over time
    # In a small world the warm and the cold belt would lie so close together that it always rained somewhere. So they
    # differ less there, and less evaporates: shares of what the config says (terrain.py). 1 in worlds saved before.
    belts: float = 1.0
    # Which kind of landscape it is (landscapes.py), and how many degrees warmer that makes it.
    landscape: str = ""
    warmer: float = 0.0
    evaporation: float = 1.0
    # Water cycle (see systems/climate.py). All water amounts are in layers.
    entry: np.ndarray = None          # (h, w) int64, flat index where soil water reaches a river or lake
    soil: np.ndarray = None           # (h, w) float32, water held in the ground
    soil_capacity: np.ndarray = None  # (h, w) float32, how much water the ground can hold
    vapour: np.ndarray = None         # (h, w) float32, water vapour in the air above
    cloud: np.ndarray = None          # (h, w) float32, condensed water in clouds
    rain: np.ndarray = None           # (h, w) float32, rain that fell this tick
    snow: np.ndarray = None           # (h, w) float32, water that lies there as snow (systems/seasons.py)
    ice: np.ndarray = None            # (h, w) float32, 0..1: how thick the ice on the water is
    temperature: np.ndarray = None    # (h, w) float32, air temperature in degrees C
    # Plants (see systems/plants.py). veg holds the species.
    growth: np.ndarray = None         # (h, w) float32, 0 = seedling .. 1 = full grown
    food: np.ndarray = None           # (h, w) float32, harvestable food (fruit, grain, roots)
    age: np.ndarray = None            # (h, w) float32, ticks since the plant started
    vigor: np.ndarray = None          # (h, w) float32, 0..1, health; drops under drought and cold, 0 = dies
    fertility_base: np.ndarray = None # (h, w) float32, what fertility slowly returns to
    g_yield: np.ndarray = None        # (h, w) float32, plant genome: food multiplier (about 1)
    g_drought: np.ndarray = None      # (h, w) float32, plant genome: drought tolerance 0..1
    shelter: np.ndarray = None        # (h, w) float32, 0 none, 1 complete: shelters built by agents
    shelter_quality: np.ndarray = None  # (h, w) float32, 0..1: how well they were built, so how long they last
    structure: np.ndarray = None      # (h, w) uint8, 0 none, else a wall or bridge (systems/structures.py)
    structure_state: np.ndarray = None  # (h, w) float32, 1 new .. 0 fallen apart
    fish: np.ndarray = None           # (h, w) float32, 0..1: how full of fish the water is (systems/fish.py)
    campfire: np.ndarray = None       # (h, w) float32, ticks a campfire still burns, 0 none (systems/campfires.py)
    cold_fire: np.ndarray = None      # (h, w) float32, ticks of wood left in a fireplace that went out in the rain, 0 none
    damp: np.ndarray = None           # (h, w) float32, 0 dry .. 1 soaked: how wet the rain has made what lies on the ground
    brim: np.ndarray = None           # (h, w) float32, height of the water at the beginning, 0 where it was dry (systems/springs.py)
    tended: np.ndarray = None         # (h, w) float32, 0 wild, up to 1: how well an agent sowed this plant
    g_speed: np.ndarray = None        # (h, w) float32, plant genome: growth multiplier (about 1)
    tick: int = 0
    time_of_day: float = 0.0  # 0..1, 0 = midnight
    clock_shift: float = 0.0  # ticks to add before counting days, once the length of a tick has been changed (systems/clock.py)
    year_shift: float = 0.0   # days to add before the season is reckoned (systems/seasons.py)
    wind_dir: float = 0.0     # radians, the direction the wind blows towards (0 = east, pi/2 = south)
    wind_strength: float = 0.0
    events: list = field(default_factory=list)
    agents: dict = field(default_factory=dict)    # id -> agents.body.Agent
    deer: dict = field(default_factory=dict)      # "deer4" -> systems.deer.Deer, dead ones too until they rot
    herds: dict = field(default_factory=dict)     # herd number -> where it grazes and until when
    next_deer: int = 1
    deer_rng: np.random.Generator = None
    wolves: dict = field(default_factory=dict)    # "wolf2" -> systems.wolves.Wolf, dead ones too until they rot
    packs: dict = field(default_factory=dict)     # pack number -> where it roams and what it is after
    next_wolf: int = 1
    wolf_rng: np.random.Generator = None
    monsters: dict = field(default_factory=dict)  # "huge1" -> systems.monster.Monster, the dead one too until it rots
    next_monster: int = 1
    monster_rng: np.random.Generator = None
    last_visit: int = -1                          # which of the monster's visits was the last, counted from 0
    # Where the world is opened to be looked at: the cell in the north-west corner. None: not yet chosen (systems/block.py).
    cut: tuple = None
    broken: np.ndarray = None                     # (h, w) float32, 1 where a tree has just been broken, 0 once its stump is gone
    felled: np.ndarray = None                     # (h, w) float32, the same where somebody has felled one with an axe
    shoots: np.ndarray = None                     # (h, w) float32, ticks of growing season until such a stump sprouts again, 0 = it doesn't
    spears: dict = field(default_factory=dict)    # "spear2" -> one lying on the ground (agents/spears.py)
    next_spear: int = 1
    lying: dict = field(default_factory=dict)     # "axe3" -> what the dead left on the ground (agents/belongings.py)
    next_lying: int = 1
    house: np.ndarray = None                      # (h, w) uint8, 0 none, 1 begun, 2 finished (systems/houses.py)
    houses: dict = field(default_factory=dict)    # (x, y) -> what is built into it so far, and what it looks like
    stores: dict = field(default_factory=dict)    # (x, y) of a shelter -> what is kept in it (agents/stores.py)
    makers: dict = field(default_factory=dict)    # (x, y) -> ids of those who made what stands there, for the viewer
    boats: dict = field(default_factory=dict)       # "boat2" -> a rowboat on the water (agents/boats.py)
    next_boat: int = 1
    orchard: np.ndarray = None                    # (h, w) float32, 1 where the felled tree was a fruit tree: one sprouts again
    fellers: dict = field(default_factory=dict)      # (x, y) of a stump -> who felled the tree
    intents: list = field(default_factory=list)   # (agent id, decision) from minds, applied next tick
    minds: dict = field(default_factory=dict)     # name of a model -> what it has thought and cost in this world (agents/models.py)
    begun: str = ""                               # when somebody began it, on the clock on the wall: tells it from others with the same seed
    minds_from: int = 0                           # since which tick that is counted: worlds saved before didn't
    next_agent_number: int = 1                    # how many agents there have been, and one more
    away: dict = field(default_factory=dict)      # id -> beings of a person that have left and can come back (agents/avatar.py)
    names: list = field(default_factory=list)     # all that were ever given, also of the dead (agents/names.py)

    def __post_init__(self):
        zeros = lambda dtype=np.float32: np.zeros(self.elev.shape, dtype)
        if self.burning is None:
            self.burning = zeros(bool)
        for name in (
            "ash", "soil", "soil_capacity", "vapour", "cloud", "rain", "snow", "ice", "temperature",
            "growth", "food", "age", "vigor", "fertility_base", "g_yield", "g_drought", "g_speed", "tended", "shelter", "shelter_quality", "structure_state", "fish", "campfire", "cold_fire", "damp", "brim", "broken", "felled", "shoots", "orchard",
        ):
            if getattr(self, name) is None:
                setattr(self, name, zeros())
        if self.structure is None:
            self.structure = zeros(np.uint8)
        if self.house is None:
            self.house = zeros(np.uint8)
        if self.deer_rng is None:
            self.deer_rng = np.random.default_rng(178)
        if self.wolf_rng is None:
            self.wolf_rng = np.random.default_rng(291)
        if self.monster_rng is None:
            self.monster_rng = np.random.default_rng([int(self.cfg["world"]["seed"]), 613])
        if self.entry is None:
            self.entry = np.arange(self.elev.size, dtype=np.int64).reshape(self.elev.shape)

    @property
    def fireplace(self) -> np.ndarray:
        """Where a campfire stands, burning or cold."""
        return (self.campfire > 0) | (self.cold_fire > 0)

    def animal(self, animal_id: str):
        """A deer, a wolf or the monster, alive or dead; None if there is no such one."""
        return self.deer.get(animal_id) or self.wolves.get(animal_id) or self.monsters.get(animal_id)

    def credit(self, x: int, y: int, who: str, new: bool = False) -> None:
        """Note who made or helped to make what stands in a cell."""
        makers = [] if new else self.makers.get((x, y), [])
        self.makers[(x, y)] = makers if who in makers else [*makers, who]

    def total_water(self) -> float:
        """Everything: surface, ground, air, clouds, snow. Conserved by the water cycle."""
        return float(
            self.water.sum(dtype=np.float64)
            + self.soil.sum(dtype=np.float64)
            + self.vapour.sum(dtype=np.float64)
            + self.cloud.sum(dtype=np.float64)
            + self.snow.sum(dtype=np.float64)
        )

    @property
    def h(self) -> int:
        return self.elev.shape[0]

    @property
    def w(self) -> int:
        return self.elev.shape[1]

    @property
    def depth(self) -> int:
        return self.under.shape[0]

    def surface_material(self) -> np.ndarray:
        """Material id of the exposed layer per cell (bedrock once dug through)."""
        from .materials import Mat

        top = np.minimum(self.top, self.depth - 1)
        mat = np.take_along_axis(self.under, top[None].astype(np.intp), axis=0)[0]
        return np.where(self.top >= self.depth, np.uint8(Mat.BEDROCK), mat)

    def column(self, x: int, y: int) -> list[int]:
        """Remaining underground materials of one cell, top first."""
        return [int(m) for m in self.under[int(self.top[y, x]):, y, x]]

"""Plants: species that grow, bear food and seeds, spread, compete and die.

Every cell holds at most one plant (world.veg is its species). Properties of each
species live in the [species.*] config. Growth depends on what the other systems
provide:
  - soil moisture against the species' water need (drought tolerance helps),
  - temperature against its range,
  - fertility, which growing and harvesting use up and ash, decay and time restore,
  - shade from neighbouring trees.
Grown plants bear food (fruit, grain, roots), which regrows after harvesting.
Plants spread seeds to neighbouring cells: into bare ground, and woody plants also
into the plants they overtake (succession). Plants weaken under bad conditions and
die when their vigor reaches zero; annual plants die after their life span.

Each plant carries a small genome (yield, drought tolerance, growth speed). Seeds
inherit it with a little mutation, so planting the seeds of the best plants changes
a crop over generations.

`harvest` and `plant_seed` are the farming primitives agents use. Plants sown by agents are
tended: they grow faster, bear more and aren't overtaken, until they die or are cut.
"""

import numpy as np

from ..materials import FUNGI, Mat, Veg
from .seasons import chill, leaves

NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
FORMS = {"none": 0, "grass": 1, "bush": 2, "tree": 3}
WOODY = (Veg.TREE, Veg.FRUIT_TREE)  # trees, which give wood
WOOD_SHARE = 0.2  # of a full-grown tree's growth, per piece of wood
FORM_FUEL = np.array([0.0, 0.2, 0.5, 1.0], np.float32)


def species_table(cfg: dict) -> dict:
    """Species properties as arrays indexed by species id (cheap to rebuild each run)."""
    n = len(Veg)
    table = {k: np.zeros(n, np.float32) for k in (
        "grow", "need", "temp_min", "temp_opt", "temp_max", "fertility_use",
        "food_max", "food_rate", "seed_share", "spread", "life",
    )}
    table["annual"] = np.zeros(n, bool)
    table["form"] = np.zeros(n, np.int64)
    table["overtakes"] = np.zeros((n, n), bool)  # [spreader, occupant]
    for v in Veg:
        if v == Veg.NONE:
            continue
        spec = cfg["species"][v.name.lower()]
        for k in table:
            if k in ("annual", "form", "overtakes"):
                continue
            table[k][v] = spec[k]
        table["annual"][v] = spec["annual"]
        table["form"][v] = FORMS[spec["form"]]
        for other in spec["overtakes"]:
            table["overtakes"][v, Veg[other.upper()]] = True
    return table


def form_of(world) -> np.ndarray:
    """Form per cell: 0 none, 1 grass, 2 bush, 3 tree."""
    return species_table(world.cfg)["form"][world.veg]


def init_plants(world) -> None:
    """Give the generated vegetation ages, growth, food and genomes."""
    pc = world.cfg["plants"]
    rng = world.rng
    shape = world.veg.shape
    t = species_table(world.cfg)
    alive = world.veg > 0
    world.growth = np.where(alive, np.clip(0.6 + 0.6 * rng.random(shape, dtype=np.float32), 0, 1), 0).astype(np.float32)
    world.age = np.where(alive, rng.random(shape, dtype=np.float32) * np.maximum(t["life"][world.veg], 2400), 0).astype(np.float32)
    world.food = (world.growth * t["food_max"][world.veg] * rng.random(shape, dtype=np.float32)).astype(np.float32)
    world.vigor = alive.astype(np.float32)
    world.g_yield = np.clip(rng.normal(1.0, pc["genome_spread"], shape), 0.3, 3.0).astype(np.float32)
    world.g_drought = np.clip(rng.normal(0.3, pc["genome_spread"], shape), 0.0, 1.0).astype(np.float32)
    world.g_speed = np.clip(rng.normal(1.0, pc["genome_spread"], shape), 0.3, 3.0).astype(np.float32)
    world.tended = np.zeros(shape, np.float32)
    world.fertility_base = world.fertility.copy()
    _mushrooms(world, pc["mushrooms_at_start"], 0)  # the same ones at whatever hour it begins
    young = np.isin(world.veg, FUNGI)
    world.age[young] = np.random.default_rng([int(world.cfg["world"]["seed"]), 978]).random(int(young.sum())) * 0.8 * t["life"][world.veg[young]]
    world.growth[young] = 1.0
    world.food[young] = t["food_max"][world.veg[young]]
    _update_fuel(world, t)


def grow_plants(world, engine) -> None:
    pc = world.cfg["plants"]
    every = int(pc["every"])
    if world.tick % every:
        return
    dt = float(every)
    _rot_stumps(world, dt)
    rng = world.rng
    t = species_table(world.cfg)
    veg = world.veg
    alive = (veg > 0) & ~world.burning

    # How good conditions are, 0..1, per cell.
    tmin, topt, tmax = t["temp_min"][veg], t["temp_opt"][veg], t["temp_max"][veg]
    temp = world.temperature
    def suits(temp):
        ok = np.where(
            temp < topt,
            np.clip((temp - tmin) / np.maximum(topt - tmin, 1e-3), 0, 1),
            np.clip((tmax - temp) / np.maximum(tmax - topt, 1e-3), 0, 1),
        )
        return np.where((world.tended > 0) & (temp > 0.0), ok + (1.0 - ok) * pc["tended_hardy"] * world.tended, ok)

    temp_ok, colder = suits(temp), chill(world)
    need = t["need"][veg] * (1.0 - 0.6 * world.g_drought)
    water_ok = np.clip(world.moisture / np.maximum(need, 1e-3), 0, 1)
    soil_ok = 0.5 + 0.5 * np.clip(world.fertility, 0, 1)
    trees = (t["form"][veg] == FORMS["tree"]).astype(np.float32)
    shade = sum(np.roll(trees, d, (0, 1)) for d in NEIGHBOURS) / 8.0
    light_ok = np.where((t["form"][veg] == FORMS["tree"]) | np.isin(veg, FUNGI), 1.0, 1.0 - 0.6 * shade)
    # Law of the minimum: the scarcest of warmth, water and light limits growth;
    # fertility scales it.
    env = (np.minimum(np.minimum(temp_ok, water_ok), light_ok) * soil_ok).astype(np.float32)
    env[~alive] = 0.0
    # In winter plants rest: they don't grow, but whoever could live there in summer isn't harmed by the cold.
    health = np.where(alive, np.minimum(np.minimum(suits(temp + colder), water_ok), light_ok) * soil_ok, 0.0).astype(np.float32) if colder > 0.01 else env
    leafy = leaves(world)

    # Growth, and the fertility it uses.
    gain = t["grow"][veg] * world.g_speed * env * dt * pc["growth_speed"] * (1.0 + pc["tended_growth"] * world.tended)
    growing = alive & (world.growth < 1.0)
    world.growth = np.where(growing, np.minimum(1.0, world.growth + gain), world.growth).astype(np.float32)
    world.fertility -= np.where(growing, t["fertility_use"][veg] * env * dt, 0).astype(np.float32)

    # Food on grown plants.
    ripe = alive & (world.growth >= 1.0)
    bears = world.g_yield * (1.0 + pc["tended_yield"] * world.tended)
    cap = t["food_max"][veg] * bears
    more = t["food_rate"][veg] * bears * env * dt * pc["food_speed"] * (1.0 + pc["tended_refill"] * world.tended)
    world.food = np.where(ripe, np.minimum(cap, world.food + more), world.food).astype(np.float32)
    world.fertility -= np.where(ripe, t["fertility_use"][veg] * 0.5 * env * dt, 0).astype(np.float32)
    # When the leaves have fallen, what hangs on a plant falls and rots; roots keep in the ground.
    if leafy.min() < 0.5:
        falls = np.clip(1.0 - 2.0 * leafy, 0.0, 1.0) * world.cfg["year"]["fruit_falls"] * dt
        world.food = np.where(veg == Veg.ROOTS, world.food, world.food * np.clip(1.0 - falls, 0.0, 1.0)).astype(np.float32)
        world.food[world.food < 1e-3] = 0.0

    # Vigor: drops under bad conditions, recovers under good ones.
    world.vigor = np.where(
        alive, np.clip(world.vigor + (health - pc["stress"]) * pc["vigor_rate"] * dt, 0, 1), 0
    ).astype(np.float32)
    world.age = np.where(alive, world.age + dt, 0).astype(np.float32)

    # Death: no vigor left, or an annual plant at the end of its life.
    dead = alive & ((world.vigor <= 0) | (t["annual"][veg] & (world.age > t["life"][veg])))
    if dead.any():
        world.fertility[dead] += pc["decay_fertility"]
        # An annual drops its seeds where it stood: some of them come up again.
        reseed = dead & t["annual"][veg] & ~np.isin(veg, FUNGI) & (world.vigor > 0) & (rng.random(veg.shape, dtype=np.float32) < pc["reseed"])
        _clear(world, dead & ~reseed)
        if reseed.any():
            n = int(reseed.sum())
            world.growth[reseed] = 0.0
            world.food[reseed] = 0.0
            world.age[reseed] = 0.0
            world.vigor[reseed] = 1.0
            world.tended[reseed] = 0.0
            world.g_yield[reseed] = np.clip(world.g_yield[reseed] + rng.normal(0, pc["mutation"], n), 0.3, 3.0)
            world.g_drought[reseed] = np.clip(world.g_drought[reseed] + rng.normal(0, pc["mutation"], n), 0.0, 1.0)
            world.g_speed[reseed] = np.clip(world.g_speed[reseed] + rng.normal(0, pc["mutation"], n), 0.3, 3.0)

    # Spreading seeds to neighbours.
    _spread(world, t, rng, ripe & ~dead, chance=t["spread"][veg] * env * pc["spread_speed"], dt=dt)

    # Seed bank: bare soil sprouts again from seeds and roots left in the ground,
    # so burnt or cleared land greens up without waiting for plants at its edges.
    _sprout(world, rng, dt * leafy)
    _mushrooms(world, pc["mushrooms"] * dt * leafy * (1.0 + (pc["mushrooms_wet"] - 1.0) * world.damp), int(world.tick))

    # Fertility drifts back to its base; ash pushes it above.
    world.fertility += (world.fertility_base - world.fertility) * pc["fertility_recovery"] * dt
    np.clip(world.fertility, 0, 1, out=world.fertility)

    _update_fuel(world, t)

    # Ash fades: blown away and worked into the soil.
    world.ash *= (1.0 - pc["ash_fade"]) ** (dt / 20.0)
    world.ash[world.ash < 0.02] = 0.0


def _spread(world, t, rng, parents, chance, dt) -> None:
    """Each parent may drop one seed on a random neighbour that it can grow on."""
    if not parents.any():
        return
    pc = world.cfg["plants"]
    shape = world.veg.shape
    drop = parents & (rng.random(shape, dtype=np.float32) < chance * dt)
    if not drop.any():
        return
    direction = rng.integers(0, len(NEIGHBOURS), shape)
    surface = world.surface_material()
    ground = (world.water <= world.cfg["water"]["wet_depth"]) & ~world.burning & (
        (surface == Mat.SOIL) | (surface == Mat.CLAY) | (surface == Mat.SAND)
    ) & (world.shelter == 0) & (world.structure == 0) & ~world.fireplace
    noise = pc["mutation"]
    for i, d in enumerate(NEIGHBOURS):
        src = drop & (direction == i)
        if not src.any():
            continue
        moved = lambda a: np.roll(a, d, (0, 1))
        species = moved(np.where(src, world.veg, 0))
        arriving = moved(src)
        target_free = world.veg == 0
        target_overtaken = t["overtakes"][species, world.veg] & (world.tended == 0)
        take = arriving & ground & (target_free | target_overtaken)
        if not take.any():
            continue
        n = int(take.sum())
        world.veg[take] = species[take]
        world.g_yield[take] = np.clip(moved(world.g_yield)[take] + rng.normal(0, noise, n), 0.3, 3.0)
        world.g_drought[take] = np.clip(moved(world.g_drought)[take] + rng.normal(0, noise, n), 0.0, 1.0)
        world.g_speed[take] = np.clip(moved(world.g_speed)[take] + rng.normal(0, noise, n), 0.3, 3.0)
        world.growth[take] = 0.0
        world.food[take] = 0.0
        world.age[take] = 0.0
        world.vigor[take] = 1.0
        world.tended[take] = 0.0


def _sprout(world, rng, dt) -> None:
    pc = world.cfg["plants"]
    surface = world.surface_material()
    bare = (world.veg == Veg.NONE) & (world.shelter == 0) & (world.structure == 0) & ~world.fireplace & ~world.burning & (world.water <= world.cfg["water"]["wet_depth"]) & (
        (surface == Mat.SOIL) | (surface == Mat.CLAY) | (surface == Mat.SAND)
    )
    if not bare.any():
        return
    chance = pc["sprout"] * dt * world.fertility * np.clip(world.moisture * 3.0, 0.0, 1.0)
    new = bare & (rng.random(bare.shape, dtype=np.float32) < chance)
    if not new.any():
        return
    pick = rng.random(bare.shape, dtype=np.float32)
    species = np.where(pick < pc["sprout_grain"], Veg.GRAIN, Veg.GRASS)
    species = np.where((pick > 1.0 - pc["sprout_roots"]) & (world.moisture > 0.5), Veg.ROOTS, species)
    n = int(new.sum())
    world.veg[new] = species[new]
    world.growth[new] = 0.0
    world.food[new] = 0.0
    world.age[new] = 0.0
    world.vigor[new] = 1.0
    world.tended[new] = 0.0
    world.g_yield[new] = np.clip(rng.normal(1.0, pc["genome_spread"], n), 0.3, 3.0)
    world.g_drought[new] = np.clip(rng.normal(0.3, pc["genome_spread"], n), 0.0, 1.0)
    world.g_speed[new] = np.clip(rng.normal(1.0, pc["genome_spread"], n), 0.3, 3.0)


def _mushrooms(world, chance, when: int) -> None:
    """Both kinds come up in the grass beside trees. With dice of their own, so that the world's fall as they would have."""
    trees = np.isin(world.veg, WOODY)
    if not trees.any() or not np.max(chance) > 0:
        return
    beside = np.any([np.roll(trees, d, (0, 1)) for d in NEIGHBOURS], axis=0)
    surface = world.surface_material()
    room = beside & np.isin(world.veg, (Veg.NONE, Veg.GRASS)) & (world.moisture > 0.12) & ((surface == Mat.SOIL) | (surface == Mat.CLAY)) & (
        world.water <= world.cfg["water"]["wet_depth"]) & ~world.burning & (world.shelter == 0) & (world.structure == 0) & ~world.fireplace
    dice = np.random.default_rng([int(world.cfg["world"]["seed"]), when, 977])
    new = room & (dice.random(room.shape) < chance)
    if not new.any():
        return
    n = int(new.sum())
    _clear(world, new)
    world.veg[new] = np.where(dice.random(n) < 0.5, Veg.MUSHROOM, Veg.TOADSTOOL)
    world.vigor[new] = 1.0
    world.g_yield[new], world.g_drought[new], world.g_speed[new] = 1.0, 0.3, 1.0


def _clear(world, mask) -> None:
    world.veg[mask] = Veg.NONE
    world.growth[mask] = 0.0
    world.food[mask] = 0.0
    world.age[mask] = 0.0
    world.vigor[mask] = 0.0
    world.tended[mask] = 0.0


def _clear_cell(world, x: int, y: int) -> None:
    world.veg[y, x] = Veg.NONE
    world.growth[y, x] = 0.0
    world.food[y, x] = 0.0
    world.age[y, x] = 0.0
    world.vigor[y, x] = 0.0
    world.tended[y, x] = 0.0


def _update_fuel(world, t) -> None:
    """Fuel follows form and size; burning cells keep burning down their own fuel."""
    fuel = FORM_FUEL[t["form"][world.veg]] * (0.3 + 0.7 * world.growth)
    world.fuel = np.where(world.burning, world.fuel, fuel).astype(np.float32)


# ---------- farming primitives (for agents) ----------

def harvest(world, x: int, y: int, share: float = 1.0) -> dict | None:
    """Take food from the plant in a cell. Returns what was gathered, or None if nothing.

    Annual plants are cut by harvesting: the cell is free for sowing again.
    Seeds come with the plant's genome, so sowing them passes it on.
    """
    x, y = x % world.w, y % world.h
    species = int(world.veg[y, x])
    if species == Veg.NONE or world.burning[y, x]:
        return None
    t = species_table(world.cfg)
    food = float(world.food[y, x]) * max(0.0, min(1.0, share))
    if food <= 0:
        return None
    world.food[y, x] -= food
    world.fertility[y, x] = max(0.0, world.fertility[y, x] - world.cfg["plants"]["harvest_fertility"] * food)
    seeds = food * float(t["seed_share"][species])
    genome = {
        "yield": float(world.g_yield[y, x]),
        "drought": float(world.g_drought[y, x]),
        "speed": float(world.g_speed[y, x]),
    }
    if t["annual"][species]:
        _clear_cell(world, x, y)
    return {"species": Veg(species).name.lower(), "food": food, "seeds": seeds, "genome": genome}


def _rot_stumps(world, dt: float) -> None:
    """Stumps rot, and are gone where something else is made. Those that are still alive sprout again before."""
    if not world.felled.any():
        return
    taken = (world.shelter > 0) | (world.structure > 0) | world.fireplace | (world.tended > 0)
    world.felled = np.where(taken, 0.0, np.maximum(0.0, world.felled - dt / max(1.0, world.cfg["plants"]["stumps_last"]))).astype(np.float32)
    world.shoots[world.felled <= 0] = world.orchard[world.felled <= 0] = 0.0
    for x, y in [at for at in world.fellers if world.felled[at[1], at[0]] <= 0]:
        del world.fellers[(x, y)]
    if not world.shoots.any():
        return
    # Only while trees have leaves, and not under water or in a fire: then it waits. Grass and the like it grows through.
    surface = world.surface_material()
    ready = (world.shoots > 0) & (leaves(world) > 0.5) & ~world.burning & (world.water <= world.cfg["water"]["wet_depth"]) & (
        (surface == Mat.SOIL) | (surface == Mat.CLAY) | (surface == Mat.SAND)
    )
    up = ready & (world.shoots <= dt)
    world.shoots[ready] -= dt
    world.shoots[up] = 0.0
    up &= ~np.isin(world.veg, WOODY)  # one may have come up beside it from a seed
    _clear(world, up)
    world.veg[up] = np.where(world.orchard[up] > 0, Veg.FRUIT_TREE, Veg.TREE)
    world.vigor[up] = 1.0
    world.g_yield[up], world.g_drought[up], world.g_speed[up] = 1.0, 0.3, 1.0


def cut_wood(world, x: int, y: int, want: int) -> int:
    """Cut up to `want` pieces from a tree. It grows back unless little of it is left; then only its stump is, and chance decides
    whether that sprouts again."""
    x, y = x % world.w, y % world.h
    species = Veg(int(world.veg[y, x]))
    if species not in WOODY or world.burning[y, x]:
        return 0
    got = min(want, int(world.growth[y, x] / WOOD_SHARE + 1e-6))
    world.growth[y, x] = round(float(world.growth[y, x]) - got * WOOD_SHARE, 4)  # rounded, or one piece left counts as none
    if got:
        world.food[y, x] = 0.0  # what hung on the branches is lost, and it bears again once it is full-grown
    if world.growth[y, x] < WOOD_SHARE:
        _clear_cell(world, x, y)
        world.felled[y, x], world.orchard[y, x] = 1.0, species == Veg.FRUIT_TREE
        pc = world.cfg["plants"]
        # Dice of its own, so that the rest of the world goes on as it would have.
        dice = np.random.default_rng([int(world.cfg["world"]["seed"]), int(world.tick), x, y, 613])
        world.shoots[y, x] = max(1.0, pc["sprouts_after"] * (0.5 + dice.random())) if dice.random() < pc["stump_sprouts"] else 0.0
    return got


def can_sow(world, x: int, y: int, clear_grass: bool = False) -> bool:
    """Bare, dry earth; with clear_grass also under grass."""
    x, y = x % world.w, y % world.h
    free = (Veg.NONE, Veg.GRASS) if clear_grass else (Veg.NONE,)
    return bool(
        world.veg[y, x] in free
        and not world.burning[y, x]
        and world.shelter[y, x] == 0
        and world.structure[y, x] == 0
        and not world.fireplace[y, x]
        and world.water[y, x] <= world.cfg["water"]["wet_depth"]
        and int(world.surface_material()[y, x]) in (Mat.SOIL, Mat.CLAY, Mat.SAND)
    )


def plant_seed(world, x: int, y: int, species: str, genome: dict | None = None, tended: float = 0.0, clear_grass: bool = False) -> bool:
    """Sow a seed. Returns False if the cell can't take it. `tended` is how well it was sown."""
    x, y = x % world.w, y % world.h
    if not can_sow(world, x, y, clear_grass):
        return False
    genome = genome or {"yield": 1.0, "drought": 0.3, "speed": 1.0}
    world.veg[y, x] = Veg[species.upper()]
    world.growth[y, x] = 0.0
    world.food[y, x] = 0.0
    world.age[y, x] = 0.0
    world.vigor[y, x] = 1.0
    world.tended[y, x] = tended
    world.g_yield[y, x] = genome["yield"]
    world.g_drought[y, x] = genome["drought"]
    world.g_speed[y, x] = genome["speed"]
    return True

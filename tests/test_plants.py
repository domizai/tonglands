import numpy as np

from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.systems import SYSTEMS
from tonglands.systems.plants import grow_plants, harvest, plant_seed, species_table
from tonglands.terrain import generate


def make_world(**over):
    cfg = load(overrides={"world.width": 96, "world.height": 96, "weather.lightning_per_day": 0.0, **over})
    w = generate(cfg)
    return w, Engine(w, SYSTEMS)


def bare_soil_cell(w):
    w.veg[:] = Veg.NONE
    soil = (w.surface_material() == Mat.SOIL) & (w.water <= w.cfg["water"]["wet_depth"])
    y, x = map(int, np.argwhere(soil)[0])
    return x, y


def test_every_species_has_a_config():
    cfg = load()
    t = species_table(cfg)
    assert t["form"][Veg.TREE] == 3 and t["form"][Veg.GRAIN] == 1
    assert t["food_max"][Veg.FRUIT_TREE] > 0 and t["food_max"][Veg.GRASS] == 0


def test_generated_world_has_food_plants():
    w, _ = make_world()
    for species in (Veg.GRAIN, Veg.BERRY, Veg.FRUIT_TREE, Veg.TREE, Veg.GRASS):
        assert (w.veg == species).any(), species.name
    assert w.food.sum() > 0


def test_sown_grain_grows_ripens_and_can_be_harvested():
    w, e = make_world()
    x, y = bare_soil_cell(w)
    # Ideal conditions, so the test doesn't depend on the weather.
    w.cfg["climate"]["base_temp"] = 20.0
    w.cfg["climate"]["belt_amplitude"] = 0.0
    w.cfg["climate"]["lapse_rate"] = 0.0
    w.cfg["climate"]["day_amplitude"] = 0.0
    w.cfg["plants"]["growth_speed"] = 20.0
    w.cfg["plants"]["food_speed"] = 20.0
    w.cfg["plants"]["spread_speed"] = 0.0
    w.soil[:] = w.soil_capacity
    w.cfg["climate"]["soil_drain"] = 0.0
    w.cfg["climate"]["evaporation_soil"] = 0.0
    genome = {"yield": 1.5, "drought": 0.5, "speed": 1.0}
    assert plant_seed(w, x, y, "grain", genome)
    assert not plant_seed(w, x, y, "grain")  # occupied
    for _ in range(600):
        e.step()
    assert w.veg[y, x] == Veg.GRAIN and w.growth[y, x] == 1.0
    assert w.food[y, x] > 0
    got = harvest(w, x, y)
    assert got["species"] == "grain" and got["food"] > 0 and got["seeds"] > 0
    assert got["genome"]["yield"] == 1.5  # seeds carry the parent's genome
    assert w.veg[y, x] == Veg.NONE  # an annual is cut by harvesting


def test_harvesting_a_bush_keeps_the_plant_and_uses_fertility():
    w, _ = make_world()
    y, x = map(int, np.argwhere(w.veg == Veg.BERRY)[0])
    w.food[y, x] = 0.5
    before = w.fertility[y, x]
    got = harvest(w, x, y)
    assert got["food"] == 0.5
    assert w.veg[y, x] == Veg.BERRY and w.food[y, x] == 0
    assert w.fertility[y, x] < before
    assert harvest(w, x, y) is None  # nothing left


def test_seeds_spread_with_mutated_genomes():
    w, e = make_world(**{"plants.spread_speed": 200.0, "plants.mutation": 0.1})
    w.veg[:] = Veg.NONE
    soil = (w.surface_material() == Mat.SOIL) & (w.water <= w.cfg["water"]["wet_depth"])
    y, x = map(int, np.argwhere(soil)[len(np.argwhere(soil)) // 2])
    w.veg[y, x] = Veg.GRASS
    w.growth[y, x] = 1.0
    w.vigor[y, x] = 1.0
    w.g_yield[:] = 1.0
    w.moisture[:] = 1.0
    for i in range(10):
        w.tick = i * w.cfg["plants"]["every"]
        grow_plants(w, e)
    offspring = (w.veg == Veg.GRASS)
    offspring[y, x] = False
    assert offspring.sum() >= 1
    assert not np.allclose(w.g_yield[offspring], 1.0)  # mutated


def test_fire_destroys_plants_and_food():
    from tonglands.systems.weather import strike

    w, e = make_world(**{"fire.ignite_chance": 1.0, "fire.spread": 0.2, "fire.pace": 1.0})
    w.soil[:] = 0.0
    y, x = map(int, np.argwhere(w.veg == Veg.FRUIT_TREE)[0])
    w.food[y, x] = 1.0
    strike(w, e, x, y, "test")
    for _ in range(200):
        e.step()
    assert w.veg[y, x] == Veg.NONE and w.food[y, x] == 0


def test_rain_puts_out_a_fire():
    from tonglands.systems.fire import fire
    from tonglands.systems.weather import strike

    w, e = make_world(**{"fire.ignite_chance": 1.0, "fire.spread": 0.2})
    w.soil[:] = 0.0
    y, x = map(int, np.argwhere(w.veg == Veg.TREE)[0])
    strike(w, e, x, y, "test")
    for _ in range(3):
        e.step()
    assert w.burning[y, x]
    w.rain[:] = 0.01  # a downpour everywhere
    fire(w, e)
    assert not w.burning.any()


def test_bare_soil_sprouts_again():
    w, e = make_world(**{"plants.spread_speed": 0.0})
    soil = (w.surface_material() == Mat.SOIL) & (w.water <= w.cfg["water"]["wet_depth"])
    w.veg[soil] = Veg.NONE
    w.fertility[:] = 0.8
    w.moisture[:] = 0.5
    for i in range(50):
        w.tick = i * w.cfg["plants"]["every"]
        grow_plants(w, e)
    sprouted = (w.veg[soil] > 0).mean()
    assert 0.2 < sprouted < 1.0

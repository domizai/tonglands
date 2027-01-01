"""What the Status panel tells of wood, metal, water and the rest: counted as those who take it would find it."""

import time

import pytest
from test_mushrooms import patch, scene

from tonglands.config import load
from tonglands.materials import Mat, Veg
from tonglands.protocol import inspect
from tonglands.server import fresh_world
from tonglands.stocks import stocks
from tonglands.systems.ground import dig_cell
from tonglands.systems.plants import cut_wood


def test_wood_is_as_much_as_one_could_cut():
    w, _ = scene()
    patch(w, 3, 3, Veg.TREE, food=0), patch(w, 9, 9, Veg.TREE, food=0), patch(w, 5, 5, Veg.FRUIT_TREE, food=0.5)
    assert stocks(w)["wood"] == [round(300 / 1024, 2), 15]  # from fruit trees too
    assert cut_wood(w, 3, 3, 2) == 2
    assert stocks(w)["wood"][1] == 13
    cut_wood(w, 3, 3, 5), cut_wood(w, 9, 9, 5), cut_wood(w, 5, 5, 5)
    assert stocks(w)["wood"] == [0.0, 0]


def test_metal_is_what_can_still_be_dug_out():
    w, _ = scene()
    w.under[1:] = Mat.STONE
    assert stocks(w)["metal"] == [0.0, 0]
    w.under[0:3, 7, 7] = Mat.ORE
    w.under[w.cfg["ground"]["max_depth"]:, 9, 9] = Mat.ORE  # too deep for anybody
    assert stocks(w)["metal"] == [0.1, 3]
    assert "Gives 3 metal" in str(inspect(w, 7, 7))
    dig_cell(w, 7, 7)
    assert stocks(w)["metal"] == [0.1, 2]


def test_water_food_and_the_ground():
    w, _ = scene()
    w.water[:8] = 1.0
    w.under[0, 16:24] = Mat.SAND
    patch(w, 2, 20, Veg.BERRY, food=0.5), patch(w, 3, 20, Veg.MUSHROOM, food=0.6), patch(w, 4, 20, Veg.TOADSTOOL, food=0.6)
    s = stocks(w)
    assert s["water"] == 25.0 and s["sand"] == 25.0 and s["soil"] == 50.0 and s["stone"] == 0.0  # what lies under water doesn't show
    assert s["food"] == [0.2, 1]  # nobody lives on poisonous ones
    w.veg[24:] = Veg.GRASS
    assert stocks(w)["grass"] == 25.0


@pytest.mark.parametrize("size", [32, 256])
def test_it_is_counted_once_a_second_and_quickly(size):
    from tonglands.engine import Engine

    w = fresh_world(load(overrides={"world.width": size, "world.height": size, "climate.settle_days": 0.0}))
    e = Engine(w, [])
    first = e.status()["stocks"]
    assert 0 < first["water"] < 100 and first["wood"][1] > 0 and first["metal"][1] > 0
    w.water[:] = 0
    assert e.status()["stocks"] is first
    e._stocks = (w, time.monotonic() - 2, first)
    assert e.status()["stocks"]["water"] == 0
    t0 = time.perf_counter()
    stocks(w)
    assert time.perf_counter() - t0 < 0.25
    other = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0}))
    e.reset(other)
    assert e.status()["stocks"]["water"] > 0  # another world, at once

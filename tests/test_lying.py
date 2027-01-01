"""Water and fire do something to the things that lie on the ground, each kind in its own way."""

import numpy as np
import pytest
from test_campfires import being, scene

from tonglands import kinds
from tonglands.agents import belongings, pots
from tonglands.agents.actions import apply_decision
from tonglands.agents.perception import perceive
from tonglands.agents.pots import FOODS
from tonglands.materials import Veg
from tonglands.systems.lying import lying


def bare(**belongs):
    w, e = scene(being())
    w.elev[:] = 5.0
    w.lying.clear()
    w.cfg["belongings"].update(drifts=1.0, wet_food=4.0, seeds_drown=12, **belongs)
    return w, e


def river(w, fall=0.1, depth=0.3):
    """From west to east along row 40."""
    w.elev[40, 20:60] = 4.0 - fall * np.arange(40)
    w.water[40, 20:60] = depth


def tick(w, e, n=1):
    for _ in range(n):
        lying(w, e)
        w.tick += 1


HOUR = lambda w: w.cfg["time"]["ticks_per_hour"]


def test_every_food_is_in_the_table_and_the_unknown_is_heavy():
    assert all(kinds.of(f).spoils and kinds.of(f).burns for f in FOODS)
    assert kinds.of("berry seeds") is kinds.of("grain seeds") and kinds.of("grain seeds").drowns
    assert kinds.of("an idol") == kinds.Kind()


@pytest.mark.parametrize("kind", ["wood", "arrows", "bow"])
def test_what_floats_drifts_about_a_cell_an_hour(kind):
    w, e = bare()
    river(w)
    thing = belongings.put(w, kind, 2, 25, 40)
    tick(w, e, 5 * HOUR(w))
    assert (thing["x"], thing["y"]) == (30, 40)


def test_a_spear_drifts_as_well_and_metal_stays():
    w, e = bare()
    river(w)
    w.spears["spear1"] = {"id": "spear1", "x": 25, "y": 40, "by": "A1", "tick": 0, "thrown": True}
    metal = belongings.put(w, "metal", 1, 25, 40)
    tick(w, e, 3 * HOUR(w))
    assert w.spears["spear1"]["x"] == 28 and metal["x"] == 25


def test_it_stays_on_a_lake_on_land_on_ice_and_before_what_stands_in_its_way():
    w, e = bare()
    w.elev[70:80, 70:80], w.water[70:80, 70:80] = 3.0, 2.0
    lake, land = belongings.put(w, "wood", 1, 75, 75), belongings.put(w, "wood", 1, 10, 10)
    river(w)
    w.ice[40, 20:60] = 2.0
    frozen = belongings.put(w, "wood", 1, 25, 40)
    tick(w, e, 5 * HOUR(w))
    assert [(t["x"], t["y"]) for t in (lake, land, frozen)] == [(75, 75), (10, 10), (25, 40)]
    w.ice[:] = 0
    w.shelter[40, 28] = 1.0
    tick(w, e, 10 * HOUR(w))
    assert (frozen["x"], frozen["y"]) == (27, 40)


def test_deep_water_swallows_all_but_what_floats():
    w, e = bare()
    w.elev[70:80, 70:80], w.water[70:80, 70:80] = 3.0, 2.0
    for n, kind in enumerate(["wood", "metal", "stone", "clay", "axe", "pickaxe", "fruit", "berry seeds"]):
        belongings.put(w, kind, 1, 71 + n, 72)
    pots.stand(w, {"id": "pot1", "holds": [{"kind": "grain", "food": 2.0}], "quality": 0.0, "by": "A1"}, 75, 75, "A1")
    tick(w, e)
    assert [t["kind"] for t in w.lying.values()] == ["wood"]


def test_shallow_water_spoils_food_faster_and_drowns_seeds_unless_they_dry_in_time():
    w, e = bare()
    w.temperature[:] = 18.0
    w.water[30, 30] = w.water[32, 32] = 0.2
    wet, dry = belongings.put(w, "fruit", 1.0, 30, 30), belongings.put(w, "fruit", 1.0, 10, 10)
    pots.stand(w, {"id": "pot1", "holds": [{"kind": "fruit", "food": 1.0}], "quality": 0.0, "by": "A1"}, 32, 32, "A1")
    w.tick = 0
    pots.spoil(w)
    assert 1 - wet["amount"] == pytest.approx(4 * (1 - dry["amount"]), rel=0.02)
    assert w.lying["pot1"]["holds"][0]["food"] > dry["amount"]  # a pot keeps the water out
    seeds = belongings.put(w, "grain seeds", 5, 30, 30)
    tick(w, e, 11 * HOUR(w))
    w.water[30, 30] = 0
    tick(w, e)
    w.water[30, 30] = 0.2
    tick(w, e, 11 * HOUR(w))
    assert seeds["id"] in w.lying
    tick(w, e, 2 * HOUR(w))
    assert seeds["id"] not in w.lying


def test_a_wildfire_burns_what_can_burn():
    w, e = bare()
    for n, kind in enumerate(["wood", "arrows", "bow", "meat", "grain seeds", "metal", "stone", "clay", "axe", "pickaxe"]):
        belongings.put(w, kind, 1, 30 + n, 30)
    pots.stand(w, {"id": "pot1", "holds": [{"kind": "grain", "food": 2.0}], "quality": 0.0, "by": "A1"}, 45, 30, "A1")
    w.spears["spear1"] = {"id": "spear1", "x": 46, "y": 30, "by": "A1", "tick": 0, "thrown": True}
    safe = belongings.put(w, "wood", 1, 60, 30)
    w.burning[30, 30:50] = True
    tick(w, e)
    assert [t["kind"] for t in w.lying.values()] == ["metal", "stone", "clay", "axe", "pickaxe", "pot", "wood"] and safe["id"] in w.lying
    assert w.lying["pot1"]["holds"] == [] and not w.spears


def test_whoever_goes_for_drifting_wood_follows_it():
    a = being()
    w, e = scene(a)
    w.lying.clear()
    w.veg[:] = Veg.NONE
    wood = belongings.put(w, "wood", 2, a.x + 4, a.y)
    _, a.targets = perceive(w, a)
    wood["x"], wood["y"] = a.x + 4, a.y + 5  # meanwhile
    apply_decision(w, e, a, {"thought": "", "action": "take", "target": wood["id"]})
    assert (a.plan["x"], a.plan["y"]) == (wood["x"], wood["y"])
    wood["x"] += 3  # and again while it is on its way
    for _ in range(40):
        e.step()
        if a.wood:
            break
    assert a.wood == 2 and not w.lying

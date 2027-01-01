"""Water that stands in a shelter or a house: the deeper, the less it is worth, until it has gone again."""

import pytest
from test_campfires import being, scene

from tonglands.agents import stores, tiredness
from tonglands.agents.body import felt_temperature
from tonglands.agents.perception import perceive
from tonglands.systems import houses
from tonglands.systems.houses import FINISHED, around, dry, flooded, warmth
from tonglands.systems.shelters import protection, shelters
from tonglands.things import describe


def home(house=False, water=0.0):
    a = being()
    w, e = scene(a)
    w.cfg["shelter"].update(flood_depth=0.3, flood_wear=2.0)
    w.shelter[a.y, a.x], w.shelter_quality[a.y, a.x] = 1.0, 0.5
    if house:
        w.house[a.y, a.x] = FINISHED
        w.houses[(a.x, a.y)] = {k: int(w.cfg["house"][k]) for k in houses.PIECES}
    w.water[a.y, a.x] = water
    return w, e, a


@pytest.mark.parametrize("house, full", [(False, 15.0), (True, 20.0)])
def test_the_deeper_the_water_the_less_warmth(house, full):
    got = [warmth(home(house, depth)[0], *(lambda a: (a.x, a.y))(home(house, depth)[2])) for depth in (0.0, 0.01, 0.15, 0.3, 1.0)]
    assert got == pytest.approx([full, full, full / 2, 0.0, 0.0], abs=0.01)


def test_the_roof_holds_and_all_is_as_before_once_it_is_gone():
    w, _, a = home(True, 0.3)
    assert protection(w, a.x, a.y) == 1.0 and around(w, a.x, a.y) == "house" and flooded(w, a.x, a.y) == pytest.approx(1.0)
    cold = felt_temperature(w, a)
    w.water[:] = 0
    assert felt_temperature(w, a) == pytest.approx(cold + 20.0) and flooded(w, a.x, a.y) == 0.0


def test_one_sleeps_worse_in_it_down_to_as_badly_as_outside():
    for house in (False, True):
        rest = []
        for depth in (0.0, 0.15, 0.3):
            w, _, a = home(house, depth)
            a.tired = 20.0
            rest.append((tiredness.faster(w, a), tiredness.brings(w, a)))
        w, _, a = home(house)
        w.shelter[:], w.house[:] = 0, 0
        w.houses.clear()
        a.tired = 20.0
        assert rest[0] > rest[1] > rest[2] and rest[2] == pytest.approx((tiredness.faster(w, a), tiredness.brings(w, a)))


def test_food_keeps_no_longer_in_it_and_it_wears_twice_as_fast():
    w, e, a = home()
    site = (a.x, a.y)
    assert stores.keeps(w, site) == pytest.approx(2.0)
    shelters(w, e)
    dry_wear = 1.0 - float(w.shelter[a.y, a.x])
    w, e, a = home(water=0.3)
    assert stores.keeps(w, site) == pytest.approx(1.0)
    shelters(w, e)
    assert 1.0 - float(w.shelter[a.y, a.x]) == pytest.approx(2 * dry_wear, rel=0.02)


def test_a_dry_one_beside_it_counts():
    w, _, a = home(water=0.3)
    w.shelter[a.y, a.x + 1] = 0.8
    assert warmth(w, a.x, a.y) == pytest.approx(12.0)
    assert flooded(w, a.x, a.y) == pytest.approx(0.2)


def test_whoever_is_inside_reads_it_and_so_does_the_viewer():
    def told(depth):
        w, _, a = home(True, depth)
        seen = perceive(w, a)[0]
        return next(s for s in seen["self"]["situation"] if s.startswith("you are in a house")), next(s["state"] for s in seen["seen"] if s["id"] == "s1"), str(describe(w, a.x, a.y))

    line, state, box = told(0.0)
    assert "water" not in line and "water" not in state and "Flooded" not in box
    line, state, box = told(0.15)
    assert "water stands in it: it keeps you less warm" in line and state.endswith("water stands in it") and "Flooded, 0.15 layers deep: 50%" in box
    assert "hardly keeps you warm any more" in told(0.29)[0]


def test_floods_can_be_turned_off():
    w, _, a = home(water=1.0)
    w.cfg["shelter"]["flood_depth"] = 0.0
    assert warmth(w, a.x, a.y) == pytest.approx(15.0) and float(dry(w).min()) == 1.0


def test_the_viewer_reads_how_far_the_water_beside_it_is_below_its_floor():
    for of_stone in (True, False):
        w, _, a = home(of_stone, 0.0)
        says = lambda: describe(w, a.x, a.y)[0]["facts"][1]
        w.water[:] = 0.0
        assert "water" not in says()
        w.elev[a.y, a.x + 1], w.water[a.y, a.x + 1] = w.elev[a.y, a.x] - 1.0, 0.3
        assert says() == "Dry inside: the water beside it is 0.7 layers lower than its floor"
        w.water[a.y, a.x + 1] = 1.0
        assert says() == "Dry inside, but the water beside it is as high as its floor"
        w.water[a.y, a.x] = 0.03
        assert says() == "Flooded, 0.03 layers deep: 10% of its warmth is lost, and it wears faster, until the water is gone"

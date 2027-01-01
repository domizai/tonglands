"""Mellows and Snarls that have died out walk in again over an edge of the world."""

import pytest
from test_deer import being, scene

from tonglands.materials import Veg
from tonglands.systems import deer as herds
from tonglands.systems import wolves
from tonglands.systems.block import in_block

SOON = {"deer.come_back_after": 50, "deer.breed": 0.0, "wolves.breed": 0.0}


def empty(*agents, size=32, **over):
    w, e = scene(*agents, **{"world.width": size, "world.height": size, "deer.land_per_deer": 100.0, **SOON, **over})
    w.deer.clear(), w.herds.clear(), w.wolves.clear(), w.packs.clear()
    return w, e


def on_edge(w, o):
    u, v = in_block(w, o.x, o.y)
    return u in (0, w.w - 1) or v in (0, w.h - 1)


def came(e):
    return [x for x in e.events if x["kind"] == "came"]


@pytest.mark.parametrize("seed", range(6))
def test_mellows_walk_in_one_by_one_and_go_further_in(seed):
    w, e = empty(**{"world.seed": seed, "wolves.enabled": False})
    w.cut = (5 * seed, 7 * seed)  # wherever the world is opened to be looked at
    first, crossed, there = {}, 0, set()
    before = {}
    for _ in range(420):  # over the night, when they rest on the way
        e.step()
        for d in w.deer.values():
            if d.id not in first:
                assert on_edge(w, d) or w.tick == 0
                first[d.id] = w.tick
            elif any(abs(now - then) > 1 for now, then in zip(in_block(w, d.x, d.y), before[d.id])):
                crossed += 1
            before[d.id] = in_block(w, d.x, d.y)
            herd = w.herds[d.herd]
            if herds.distance(w, d.x, d.y, herd["x"], herd["y"]) <= 5:
                there.add(d.id)
    ticks = sorted(first.values())
    assert len(ticks) == 4 and all(b - a >= 25 for a, b in zip(ticks, ticks[1:]))
    assert crossed == 0  # they don't turn round and leave over the edge
    assert there == set(first)  # each of them has got to where they were heading
    assert [(x["animal"], x["amount"]) for x in came(e)] == [("Mellows", 4)]
    side, x, y = came(e)[0]["side"], *in_block(w, came(e)[0]["x"], came(e)[0]["y"])
    assert {"north": y == 0, "south": y == w.h - 1, "west": x == 0, "east": x == w.w - 1}[side]


def test_they_come_in_far_from_everybody():
    a = being(x=2, y=16)
    w, e = empty(a, **{"wolves.enabled": False, "agents.enabled": False})
    while not came(e):
        e.step()
    assert herds.distance(w, came(e)[0]["x"], came(e)[0]["y"], a.x, a.y) >= 10


def test_no_more_come_than_the_land_feeds_and_none_where_nothing_grows():
    w, e = empty(**{"wolves.enabled": False})
    w.veg[:] = Veg.NONE
    w.veg[10:18, 10:18] = Veg.GRASS
    assert 2 <= herds.room_for(w) < 3
    while not came(e):
        e.step()
        w.veg[:9] = w.veg[19:] = w.veg[:, :9] = w.veg[:, 19:] = Veg.NONE  # no grass spreads
    for _ in range(130):
        e.step()
    assert len(w.deer) == came(e)[0]["amount"] < 4
    w, e = empty(**{"wolves.enabled": False})
    for _ in range(250):
        w.veg[:] = Veg.NONE
        e.step()
    assert not w.deer and not came(e)


def test_snarls_follow_once_there_is_prey_enough():
    w, e = empty(**{"wolves.come_back_after": 50, "wolves.bite_deer": 0.0, "wolves.deer_per_wolf": 3.5})
    for _ in range(400):
        e.step()
    assert [(x["animal"], x["amount"]) for x in came(e)] == [("Mellows", 4), ("Snarls", 2)]
    assert len(wolves.pack_living(w)) == 2 and len({o.pack for o in w.wolves.values()}) == 1
    assert not any("coming" in g for g in (*w.herds.values(), *w.packs.values()))


def test_a_save_in_between_does_not_stop_the_rest():
    from tonglands import saves

    w, e = empty(**{"wolves.enabled": False})
    while not came(e):
        e.step()
    arrays = {}
    assert saves._unpack(saves._pack(w.herds, arrays), arrays) == w.herds and any("coming" in h for h in w.herds.values())


def test_who_lives_here_walks_out_at_one_end_and_in_at_the_other():
    a = being(x=30, y=16)
    w, e = empty(a, **{"wolves.enabled": False, "deer.enabled": False})
    w.cut = (0, 0)
    a.plan = {"kind": "move", "x": 3, "y": 16, "near": 0, "label": "there", "started": w.tick, "then": None}
    seen = [a.x]
    for _ in range(60):
        e.step()
        seen += [a.x] if a.x != seen[-1] else []
    assert seen == [30, 31, 0, 1, 2, 3] and a.y == 16

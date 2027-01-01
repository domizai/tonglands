"""Mellows: how they live, flee and breed, and how agents hunt them, eat them and share the deed."""

from collections import deque

import numpy as np
import pytest

from tonglands.agents.actions import allowed_actions, apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.chronicle import Chronicler
from tonglands.agents.goods import kind_named
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import decode_frame, encode_frame, inspect
from tonglands.systems import SYSTEMS
from tonglands.systems import deer as herds
from tonglands.systems.structures import WALL
from tonglands.terrain import generate


def scene(*agents, deer=(), **over):
    """A plain of grass at noon, always in summer, with Mellows where they are wanted."""
    w = generate(load(overrides={"climate.belt_amplitude": 0.0, "climate.lapse_rate": 0.0, "year.days": 0, "world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, **over}))
    w.water[:], w.elev[:], w.top[:], w.fish[:] = 0, 10.0, 0, 0
    w.under[:4] = Mat.SOIL
    w.veg[:], w.growth[:], w.food[:], w.tended[:] = Veg.GRASS, 1.0, 0, 0
    w.temperature[:] = 18
    w.tick, w.time_of_day = 600, 0.5
    w.deer, w.herds, w.next_deer = {}, {1: {"x": 50, "y": 50, "until": 10**9}}, 1
    for x, y in deer:
        herds._add(w, x, y, 1, born=w.tick - 5000, lifespan=15000)
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id="A", x=50, y=50, **kw):
    kw = {"energy": 5000, "wake": False, "results": deque(maxlen=50), **kw}
    return Agent(id=id, x=x, y=y, born=0, **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def run(w, e, a, ticks=400):
    for _ in range(ticks):
        e.step()
        if not a.plan:
            return


SURE = {"skills.hunt_chance": 1.0}


def test_generated_land_has_herds_and_an_ocean_has_none():
    w = generate(load(overrides={"world.seed": 42, "world.width": 128, "world.height": 128}))
    assert len(w.deer) >= 6 and all(w.water[d.y, d.x] <= 0.5 for d in w.deer.values())
    assert min(sum(d.herd == h for d in w.deer.values()) for h in w.herds) >= 3
    assert not generate(load(overrides={"deer.enabled": False})).deer
    assert not generate(load(overrides={"world.width": 64, "world.height": 64, "terrain.lake_level": 1.0})).deer


def test_a_herd_grazes_together_and_rests_at_night():
    w, e = scene(deer=[(50, 50), (52, 50), (50, 53), (65, 50)], **{"time.day_ticks": 1200, "deer.breath_back": 400, "deer.grown_after": 2400, "deer.lifespan": 10000})
    for _ in range(300):
        e.step()
    ds = list(w.deer.values())
    assert all(herds.distance(w, d.x, d.y, 50, 50) <= 9 for d in ds) and all(d.fed > 0.7 for d in ds)
    assert w.growth.min() < 0.9
    w.tick = 1150
    e.step()
    assert {d.doing for d in ds} == {"resting"}


def test_deer_run_from_a_being_and_the_herd_runs_along():
    a = being(x=56)
    w, e = scene(a, deer=[(50, 50), (45, 50)])
    near, far = w.deer["mellow1"], w.deer["mellow2"]
    e.step()
    assert near.doing == far.doing == "running"
    for _ in range(40):
        e.step()
    assert herds.distance(w, near.x, near.y, a.x, a.y) >= 13 and near.doing != "running"
    assert w.herds[1] != {"x": 50, "y": 50, "until": 10**9}  # they graze somewhere else now


def test_a_sleeper_and_a_dead_being_scare_nobody():
    a, b = being("A", 55, sleeping_until=10**6), being("B", 50, 55, alive=False, died=600)
    w, e = scene(a, b, deer=[(50, 50)])
    e.step()
    assert w.deer["mellow1"].doing == "grazing"


def test_deer_keep_away_from_fire():
    w, e = scene(deer=[(50, 50)])
    w.campfire[50, 53] = 500
    e.step()
    assert w.deer["mellow1"].doing == "running"
    w.campfire[:] = 0
    w.burning[50, 47], w.heat[50, 47] = True, 1.0
    for _ in range(4):
        e.step()
    d = w.deer["mellow1"]
    assert not w.burning[d.y, d.x] and d.health == 1.0


def test_a_deer_out_of_breath_is_slower_than_its_hunter():
    a = being(x=53)
    w, e = scene(a, deer=[(50, 50)], **SURE, **{"time.day_ticks": 1200, "agents.chase_ticks": 100, "deer.breath_back": 400, "deer.grown_after": 2400, "deer.lifespan": 10000})  # or it would get dark meanwhile
    d = w.deer["mellow1"]
    do(w, e, a, "attack", "mellow1")
    run(w, e, a)
    assert "don't reach it" in a.results[-1] and "mellow1" in a.results[-1] and a.energy > 4900
    d.breath = 0.0
    d.x, d.y = a.x + 4, a.y
    do(w, e, a, "attack", "mellow1")
    run(w, e, a)
    assert "you hit mellow1" in a.results[-1] and d.health == pytest.approx(0.4, abs=0.01)


def test_killing_a_deer_takes_two_blows_and_gives_more_than_one_can_carry():
    a = being(x=51)
    w, e = scene(a, deer=[(50, 50)], **SURE)
    for _ in range(2):
        do(w, e, a, "attack", "mellow1")
    d = w.deer["mellow1"]
    assert not d.alive and d.food == 8.0 and "you kill mellow1; there is 8.0 meat on it" in a.results[-1]
    seen = next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "mellow1")
    assert seen["kind"] == "dead Mellow" and seen["meat"] == 8.0
    assert "food within reach: mellow1 (meat of a dead Mellow)" in perceive(w, a)[0]["self"]["situation"]
    for _ in range(4):
        do(w, e, a, "take", "mellow1")
    assert a.carried_food() == pytest.approx(3.0) and "hands are full" in a.results[-1]
    before = a.energy
    do(w, e, a, "eat", "meat")
    assert a.energy == before + 2000 and a.carried_food() == pytest.approx(2.0)
    do(w, e, a, "attack", "mellow1")
    assert "dead already" in a.results[-1]


def test_a_blow_can_miss_and_practice_makes_a_hunter():
    a, m = being(x=51), being("M", 90, skills={"hunt": 1.0})
    w, e = scene(a, m, deer=[(50, 50)], **{"skills.hunt_chance": 0.0, "skills.hunt_bonus": 0.0})
    do(w, e, a, "attack", "mellow1")
    assert "miss" in a.results[-1] and w.deer["mellow1"].health == 1.0 and a.skills["hunt"] > 0 and "attack" not in a.skills
    assert herds.noticed_from(w, m) == 4 < herds.noticed_from(w, a) <= 8 and herds.noticed_from(w, a, resting=True) <= 4


def test_hunting_together_is_remembered():
    a, b, c = being("A", 51), being("B", 49), being("C", 55)
    w, e = scene(a, b, c, deer=[(50, 50)], **SURE)
    do(w, e, a, "attack", "mellow1")
    do(w, e, b, "attack", "mellow1")
    assert "which A had wounded" in b.results[-1] and "you see B kill mellow1, a Mellow you had wounded" in a.results[-1]
    assert a.bonds["B"]["hunted"] == b.bonds["A"]["hunted"] == 1 and "C" not in a.bonds
    assert "you see B kill mellow1" in c.results[-1] and c.wake
    history = next(s for s in perceive(w, a)[0]["seen"] if s["id"] == "B")["history"]
    assert history == "killed a Mellow together with you"


def test_who_wants_a_living_deer_hunts_it_and_words_find_the_right_one():
    a = being()
    w, e = scene(a, deer=[(58, 50), (60, 50)])
    do(w, e, a, "eat", "mellow1")
    assert a.plan["animal"] == "mellow1" and a.plan["then"]["action"] == "attack"
    herds.die(w, e, w.deer["mellow2"], "old age")
    do(w, e, a, "take", "some meat")
    assert a.plan["animal"] == "mellow2"
    do(w, e, a, "attack", "the Mellow")
    assert a.plan["animal"] == "mellow1"
    run(w, e, a, 5)
    do(w, e, a, "take", "mellow2")
    run(w, e, a)
    assert a.carrying == [{"kind": "meat", "food": 1.0}] and "7.0 is left on it" in a.results[-1]
    do(w, e, a, "pour", "mellow1")
    do(w, e, a, "give", "mellow1", text="meat")
    assert "no such being" in a.results[-1] and kind_named("venison") == "meat"


def test_lost_from_sight():
    a = being()
    w, e = scene(a, deer=[(58, 50)])
    do(w, e, a, "attack", "mellow1")
    w.deer["mellow1"].x = 100
    e.step()
    assert "you lose sight of mellow1" in a.results[-1] and a.plan is None
    del w.deer["mellow1"]
    apply_decision(w, e, a, {"action": "attack", "target": "mellow1"})
    assert "no such being" in a.results[-1]


def test_what_agents_see_of_a_herd():
    a = being()
    w, _ = scene(a, deer=[(60, 50), (61, 50), (62, 50), (63, 50), (64, 50)])
    w.deer["mellow2"].breath, w.deer["mellow3"].health = 0.0, 0.5
    w.deer["mellow1"].born = w.tick
    p = perceive(w, a)[0]
    seen = [s for s in p["seen"] if s["kind"] == "Mellow"]
    assert len(seen) == 3 and seen[0] == {"id": "mellow1", "kind": "Mellow", "dir": "E", "dist": 10, "doing": "grazing", "looks": "young", "herd": "5 in sight"}
    assert seen[1]["doing"] == "out of breath" and seen[2]["doing"] == "grazing, wounded"
    assert "a Mellow is 10 steps away (mellow1); killed, one gives meat for up to 8 meals" in p["self"]["situation"]
    assert any(s.startswith("there is no food in sight except the Mellow") for s in p["self"]["situation"])
    for d in w.deer.values():
        d.x += 25
    p, targets = perceive(w, a)
    far = next(f for f in p["far_away"] if f["kind"] == "herd of Mellows")
    assert far["dir"] == "E" and targets[far["id"]] == ("cell", 85, 50)


def test_meat_rots():
    w, e = scene(deer=[(50, 50)])
    herds.die(w, e, w.deer["mellow1"], "old age")
    w.tick += 1201
    e.step()
    assert not w.deer


def test_deer_eat_crops_and_the_farmer_notices():
    a = being(x=60, places=[{"name": "my grain field", "x": 50, "y": 50, "kind": "field", "from": ""}])
    w, e = scene(a, deer=[(50, 50)])
    w.veg[50, 50], w.tended[50, 50], w.growth[50, 50] = Veg.GRAIN, 1.0, 0.4
    d = w.deer["mellow1"]
    for _ in range(3):
        herds._graze(w, e, d)
    assert w.veg[50, 50] == Veg.NONE and w.tended[50, 50] == 0
    assert sum("mellow1 eats from your field" in r for r in a.results) == 1 and a.wake
    assert "mellow1 ate planted crops" in Chronicler(e).material(w)[0]


def test_walls_keep_deer_out():
    w, e = scene(deer=[(50, 50)])
    w.structure[45:56, [45, 55]] = WALL
    w.structure[[45, 55], 45:56] = WALL
    w.structure_state[w.structure > 0] = 1.0
    w.herds[1].update(x=80, y=50)
    for _ in range(600):
        e.step()
    d = w.deer["mellow1"]
    assert 45 < d.x < 55 and 45 < d.y < 55


def test_a_herd_breeds_until_the_land_is_full_and_one_alone_never():
    fast = {"deer.breed": 0.02, "deer.fawn_every": 100, "deer.grown_after": 100, "agents.enabled": False}
    w, e = scene(deer=[(50, 50), (52, 50)], **{**fast, "deer.land_per_deer": 1600.0})
    room = herds.room_for(w)
    for _ in range(1500):
        e.step()
    assert 5 < len(herds.living(w)) <= room + 1
    w, e = scene(deer=[(50, 50)], **fast, **{"wolves.enabled": False})
    for _ in range(1000):
        e.step()
    assert len(w.deer) == 1


def test_deer_age_and_starve():
    w, e = scene(deer=[(50, 50), (52, 50)])
    w.veg[:] = Veg.NONE
    w.deer["mellow1"].lifespan = 4999
    w.deer["mellow2"].fed = 0.0002
    e.step()
    assert [d.cause for d in w.deer.values()] == ["old age", "starved"]


def test_big_herds_split_and_the_last_one_joins_others():
    w, e = scene(deer=[(50 + i % 5, 50 + i // 5) for i in range(13)], **{"deer.breed": 0.0})
    e.step()
    assert sorted(sum(d.herd == h for d in w.deer.values()) for h in w.herds) == [6, 7]
    w, e = scene(deer=[(50, 50), (52, 50), (20, 20)])
    w.herds[2] = {"x": 20, "y": 20, "until": 10**9}
    w.deer["mellow3"].herd = 2
    e.step()
    assert w.deer["mellow3"].herd == 1 and list(w.herds) == [1]


def test_without_deer_and_without_attacks():
    assert "deer" not in system_prompt(load(overrides={"deer.enabled": False}))
    peaceful = load(overrides={"agents.attack": False})
    assert "attack" in allowed_actions(peaceful) and "- attack: target is a Mellow" in system_prompt(peaceful)
    a, v = being("A", 50), being("V", 51)
    w, e = scene(a, v, **{"agents.attack": False})
    do(w, e, a, "attack", "V")
    assert v.energy == 5000 and "does nothing" in a.results[-1]


def test_the_viewer_gets_deer():
    a = being(x=51)
    w, e = scene(a, deer=[(50, 50)], **SURE)
    header, _ = decode_frame(encode_frame(e, {"layers": []}))
    assert header["deer"] == [["mellow1", 50, 50, "grazing", 1.0, 1.0, 0.0]] and header["status"]["deer"] == 1
    card = inspect(w, 50, 50)["things"][0]
    assert card["title"] == "mellow1, Mellow" and "would give 8.0 meat" in card["facts"][1]
    for _ in range(2):
        do(w, e, a, "attack", "mellow1")
    card = inspect(w, 50, 50)["things"][0]
    assert card["title"] == "mellow1, dead" and card["facts"][0] == "Killed by A"
    assert "A: 2 blows at animals, 2 landed, killed mellow1" in Chronicler(e).material(w)[0]


def test_help_with_a_hunt_is_no_goods_to_trade():
    a, b = being("A", 50), being("B", 55)
    w, e = scene(a, b, deer=[(65, 50)])
    do(w, e, a, "trade", "B", give="my help to hunt mellow1", want="meat")
    assert "only goods can be traded" in a.results[-1] and not a.trades


def test_small_worlds_have_deer_too_and_they_calm_down_and_graze():
    small = {"world.width": 32, "world.height": 32, "weather.lightning_per_day": 0.0}
    for kind in ("hills", "plains", "steppe", "valley"):
        assert len(generate(load(overrides={**small, "world.seed": 5}), 6, kind).deer) >= 3, kind
    # Nobody is ever 18 steps away here. With someone in the middle of the world they used to run until they starved.
    w = generate(load(overrides={**small, "world.seed": 5, "wolves.enabled": False}), 6, "plains")
    a = being("A", 16, 16, energy=10**9)
    w.agents = {"A": a}
    e, before = Engine(w, SYSTEMS), len(w.deer)
    for _ in range(3600):
        a.wake = False
        e.step()
    assert sum(d.alive for d in w.deer.values()) >= before - 1 and not any(d.cause == "starved" for d in w.deer.values())


def test_a_hungry_deer_lets_others_come_closer():
    a = being(x=56)
    w, e = scene(a, deer=[(50, 50)])
    d = w.deer["mellow1"]
    assert herds._threats(w, d, [], False, False) == [(56, 50)]
    d.fed = 0.2
    assert herds.bold(d) == 0.4 and not herds._threats(w, d, [], False, False)
    a.x = 52
    assert herds._threats(w, d, [], False, False) == [(52, 50)]  # but not this close


def test_where_they_have_died_out_a_few_walk_in():
    w, e = scene(**{"deer.come_back_after": 50, "deer.breed": 0.0, "wolves.enabled": False})
    w.deer.clear()
    w.herds.clear()
    for _ in range(130):
        e.step()
    back = [d for d in w.deer.values() if d.alive]
    assert len(back) == 4 and len({d.herd for d in back}) == 1
    for _ in range(200):
        e.step()
    assert sum(d.alive for d in w.deer.values()) == 4  # there are some again: no more come
    w, e = scene(**{"deer.come_back_after": 0, "wolves.enabled": False})
    w.deer.clear()
    for _ in range(300):
        e.step()
    assert not w.deer


def test_what_can_be_attacked_is_told_right_in_every_kind_of_world():
    from tonglands.agents.mind import system_prompt

    line = lambda **over: next((l for l in system_prompt(load(overrides={k.replace("_", ".", 1): v for k, v in over.items()})).split("\n") if l.startswith("- attack")), None)
    assert line().startswith("- attack: target is a being's id, or a Mellow") and "to hunt it" in line()
    assert line(agents_attack=False).startswith("- attack: target is a Mellow")
    without = line(deer_enabled=False, wolves_enabled=False)
    assert without.startswith("- attack: target is a being's id; you go after them") and "meat" not in without
    assert line(agents_attack=False, deer_enabled=False, wolves_enabled=False) is None


@pytest.mark.parametrize(("meal", "many"), [(1.0, "8 meals"), (3.0, "3 meals"), (8.0, "1 meal"), (20.0, "1 meal")])
def test_what_a_dead_one_gives_is_told_in_meals_as_large_as_they_are(meal, many):
    from tonglands.agents.knowledge import CHAPTERS
    a = being()
    w, _ = scene(a, deer=[(55, 50)])
    w.cfg["agents"]["meal"] = meal
    assert any(s.endswith(f"gives meat for up to {many}") for s in perceive(w, a)[0]["self"]["situation"])
    assert f"gives up to {many} of meat" in CHAPTERS["hunting"][0](w.cfg)


def test_how_much_their_lifespans_differ_is_a_setting():
    from tonglands.systems import deer, wolves
    w, _ = scene(being())
    for kind, section in ((deer, "deer"), (wolves, "wolves")):
        w.cfg[section].update(lifespan=1000, lifespan_differs=0.25)
        lives = [kind._lifespan(w) for _ in range(400)]
        assert 750 <= min(lives) < 780 and 1220 < max(lives) <= 1250
        w.cfg[section]["lifespan_differs"] = 0
        assert kind._lifespan(w) == 1000

"""The monster: when it comes, which way it takes, what it breaks and whom it strikes, what holds it off, and what Tonglings know of it."""

import numpy as np
import pytest
from test_deer import being, do, scene

from tonglands import saves
from tonglands.agents import choices, knowledge
from tonglands.agents.chronicle import Chronicler
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.leap import leap
from tonglands.materials import Veg
from tonglands.protocol import decode_frame, encode_frame, inspect
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS, monster, wolves
from tonglands.systems.block import corner
from tonglands.systems.seasons import season, turn_to
from tonglands.systems.structures import WALL, put_up

EVERY_EVENING = {"monster.first_day": 1, "monster.every": 1, "monster.spread": 0}
HITS = {"monster.lands": 1.0, "monster.strikes_every": 10}
THROWS = {"skills.hunt_chance": 1.0, "spear.falloff": 0.0}
SMALL = {"world.width": 40, "world.height": 40}


def meadow(*agents, at=None, side="east", deer=(), **over):
    """The meadow at noon, with the monster on it if it is told where."""
    w, e = scene(*agents, deer=deer, **{"monster.enabled": True, **SMALL, **over})
    w.wolves, w.packs = {}, {}
    w.cut = (0, 0)
    if at:
        w.monsters["huge1"] = monster.Monster(1, *at, side, w.tick)
        w.next_monster = 2
    return w, e


def steps(e, n):
    for _ in range(n):
        e.step()


def memory(agent):
    """What it remembers, without the ticks."""
    return [r.split(": ", 1)[1] for r in agent.results]


def events(e, kind):
    return [v for v in e.events if v["kind"] == kind]


# ---------- coming and going ----------

@pytest.mark.parametrize("cut", [(0, 0), (13, 29)])
def test_it_comes_at_dusk_on_its_day_and_crosses_to_the_other_side(cut):
    folk = [being(f"A{i}", (18 + i + cut[0]) % 40, (20 + cut[1]) % 40) for i in range(8)]
    w, e = meadow(*folk, **{"monster.first_day": 12, "monster.every": 8, "monster.spread": 0})
    w.cut = cut
    w.tick = 2400 + 170  # a day has 240 ticks: shortly before six in the evening of day 11
    steps(e, 60)
    assert not w.monsters
    steps(e, 180)
    assert not w.monsters  # it doesn't come before dusk
    steps(e, 12)
    m = monster.here(w)
    assert 18 <= w.time_of_day * 24 < 20
    for a in folk:
        a.energy = 1e9
    came = events(e, "monster_came")[0]
    assert came["side"] == monster.OPPOSITE[m.side] and monster._to_edge(w, came["side"], came["x"], came["y"]) == 0
    assert all(monster.apart_from(w, a.x, a.y, came["x"], came["y"]) >= 8 for a in folk)
    steps(e, 600)
    left = events(e, "monster_left")[0]
    assert not w.monsters and monster._to_edge(w, m.side, left["x"], left["y"]) == 0
    assert w.last_visit == 0 and len(events(e, "monster_came")) == 1  # nor again on the evening after


def test_the_world_is_opened_once_with_the_tonglings_in_the_middle_and_only_for_the_monster_is_that_an_edge():
    w, _ = meadow(being("A", 39, 3), being("B", 1, 5))
    w.cut = None
    assert corner(w) == (20, 24)
    w.agents["A"].x = w.agents["B"].x = 10
    assert corner(w) == (20, 24)
    w.cut = (30, 24)
    # Across the edge nobody is within its reach, though the world runs into itself there.
    assert monster.apart_from(w, 30, 24, 29, 24) == 39 and monster.apart_from(w, 39, 24, 1, 24) == 2
    way, _ = monster.route(w, 30, 24, ["east"])
    assert way[-1][0] == 29 and way[9][0] in (0, 39) and len(way) == 39


def test_it_comes_once_a_year_in_summer_but_not_in_the_first():
    usual = load()
    assert usual["monster"]["every"] == usual["year"]["days"]  # so it is always the same season
    visits = {}
    for seed in range(40):
        w, _ = meadow(being("A", 20, 20), **{"year.days": 8, "world.width": 16, "world.height": 16})
        w.cfg["world"]["seed"] = seed
        days = [monster.day_of_visit(w, n) for n in range(4)]
        assert days == [monster.day_of_visit(w, n) for n in range(4)]
        for n, day in enumerate(days):
            assert abs(day - (9 + 8 * n)) <= 1
            w.tick = (day - 1) * 240 + 185
            w.time_of_day = 185 / 240
            visits[day - 8 * n] = season(w)
        w.tick, w.time_of_day = 185, 185 / 240
        assert season(w) == "summer" and monster.due(w) is None
    assert visits == {8: "spring", 9: "summer", 10: "summer"}


def test_which_visit_is_due():
    w, _ = meadow(being("A", 20, 20), **{"year.days": 8, "monster.first_day": 9, "monster.every": 8, "monster.spread": 0})

    def due(day, hour=19):
        w.tick = round((day - 1) * 240 + hour * 10)
        w.time_of_day = hour / 24
        return monster.due(w)

    assert [due(d) for d in (1, 8, 9, 10, 11, 17, 25)] == [None, None, 0, 0, None, 1, 2]
    assert due(9, 17) is None and due(9, 20.5) is None
    w.last_visit = 0
    assert [due(d) for d in (9, 10, 17, 25)] == [None, None, 1, 2]
    w.cfg["monster"]["every"] = 0
    assert due(17) is None
    w.last_visit = -1
    assert due(9) == 0 and due(17) is None
    # One can turn to another day of the year, and it comes when that summer does.
    w.cfg["monster"]["every"] = 8
    w.last_visit = 0
    assert due(13) is None
    turn_to(w, 4)
    assert season(w) == "summer" and monster.due(w) is None  # it has been there in this one, or will be next year
    assert [due(d) for d in (13, 17, 21, 29)] == [None, None, 1, 2] and season(w) == "summer"


def test_it_can_be_switched_off_and_an_empty_world_has_none():
    for over, folk in (({"monster.enabled": False}, [being("A", 20, 20)]), ({}, [])):
        w, e = meadow(*folk, **EVERY_EVENING, **over)
        w.tick = 2400 + 170
        steps(e, 60)
        assert not w.monsters


@pytest.mark.parametrize("seed", range(6))
def test_in_real_worlds_it_finds_its_way(seed):
    """Every kind of land, with a fire in the middle of its founders. It must get out again, and never close to the fire."""
    w = fresh_world(load(overrides={"monster.enabled": True, "world.width": 32, "world.height": 32, "world.seed": 900 + 77 * seed, **EVERY_EVENING, "weather.lightning_per_day": 0.0}), True)
    e = Engine(w, SYSTEMS)
    a = next(iter(w.agents.values()))
    w.tick += int((18 / 24 - w.time_of_day) % 1 * 240) - 2
    came = 0
    for _ in range(700):
        w.campfire[a.y, a.x] = 500
        a.energy = max(a.energy, 9000)
        e.step()
        if m := monster.here(w):
            came = 1
            w.cfg["monster"]["enabled"] = False  # no other one after it
            assert monster.apart_from(w, m.x, m.y, a.x, a.y) >= 2
        elif came:
            break
    assert came and not w.monsters


# ---------- its way ----------

def test_it_goes_around_deep_water_and_thickets_but_wades_through_a_stream():
    w, _ = meadow()
    w.water[:, 20] = 1.0
    way, side = monster.route(w, 0, 20, ["east"])
    assert side == "east" and len(way) == 39 and way[-1][0] == 39
    w.water[5:, 20] = 3.0
    way, _ = monster.route(w, 0, 20, ["east"])
    assert all(w.water[y, x] <= 1.5 for x, y in way) and min(y for _, y in way) <= 4
    w.water[:] = 0
    w.veg[10:31, 15:25] = Veg.TREE
    ok = lambda way: sum(w.veg[y, x] == Veg.TREE for x, y in way)
    assert ok(monster.route(w, 0, 20, ["east"])[0]) <= 10  # not all of it is worth a detour
    w.cfg["monster"]["avoids_trees"] = 3.0
    assert ok(monster.route(w, 0, 20, ["east"])[0]) == 0


def test_what_stands_in_its_way_breaks_and_leaves_wood():
    a = being("A", 20, 12)
    w, e = meadow(a, at=(10, 20), **{"monster.avoids_trees": 0.0, "monster.beside": 0.0, "monster.walk": 1.0})
    w.veg[20, 14], w.growth[20, 14] = Veg.TREE, 1.0
    w.veg[20, 16], w.growth[20, 16] = Veg.BERRY, 1.0
    w.shelter[20, 18], w.shelter_quality[20, 18] = 1.0, 0.5
    put_up(w, 20, 20, WALL)
    w.stores[18, 20] = [{"kind": "berries", "amount": 2.0, "by": ["A"]}]
    a.places = [{"kind": "shelter", "name": "home", "x": 18, "y": 20, "from": ""}]
    w.monsters["huge1"].path = [(x, 20) for x in range(11, 40)]
    steps(e, 60)
    assert w.veg[20, 14] != Veg.TREE and w.broken[20, 14] > 0.9 and w.veg[20, 16] != Veg.BERRY
    assert w.shelter[20, 18] == 0 and w.structure[20, 20] == 0 and not w.stores
    lies = {t["kind"]: t["amount"] for t in w.lying.values()}
    assert lies["wood"] >= 1 and lies["berries"] == pytest.approx(2.0, abs=0.3)
    assert [v["what"] for v in events(e, "monster_broke")] == ["shelter", "wall"]
    assert any("huge1 breaks your shelter to pieces" in r for r in a.results)
    w.broken[20, 14] = 0.0005
    e.step()
    assert w.broken[20, 14] < 0.0005


# ---------- fire ----------

def test_it_never_comes_close_to_a_fire_and_leaves_alone_who_stands_beside_one():
    a, b = being("A", 21, 20), being("B", 20, 23)
    w, e = meadow(a, b, at=(5, 20), **HITS)
    w.campfire[20, 20] = 10**6
    closest = 99
    for _ in range(400):
        e.step()
        if m := monster.here(w):
            closest = min(closest, max(abs(m.x - 20), abs(m.y - 20)))
    assert closest == 2 and not w.monsters
    assert a.energy > 4000 and not [v for v in events(e, "monster_struck") if v["agent"] == "A"]


def test_a_fire_lit_right_before_it_drives_it_back_and_who_sees_that_learns():
    a = being("A", 24, 20)
    a.knows = []
    w, e = meadow(a, at=(20, 20))
    e.step()
    w.campfire[20, 21] = 10**6
    steps(e, 12)
    m = monster.here(w)
    assert max(abs(m.x - 21), abs(m.y - 20)) >= 2 and events(e, "monster_roared")[0]["why"] == "fire"
    assert knowledge.MONSTER in a.knows and "how fire holds huge1 back" in " ".join(a.results)


def test_where_fire_blocks_every_way_on_it_waits_and_turns_back():
    w, e = meadow(being("A", 5, 5), at=(10, 20))
    w.campfire[:, 20] = 10**6
    steps(e, 60)
    m = monster.here(w)
    assert m.x <= 18 and m.doing in ("waiting", "roaring") and not m.leaving
    steps(e, 300)
    assert not w.monsters and events(e, "monster_turned")[0]["why"] == "fire" and events(e, "monster_left")[0]["x"] < 18


def test_shut_in_by_deep_water_and_fire_it_gets_out_in_the_end():
    w, e = meadow(being("A", 5, 5), at=(20, 20))
    w.water[:] = 4.0
    w.water[17:24, 17:24] = 0.0
    w.cfg["water"]["rate"] = 0.0
    for _ in range(700):
        w.water[17:24, 17:24] = 0.0
        e.step()
    assert not w.monsters


# ---------- whom it strikes ----------

def test_it_strikes_who_is_close_wakes_them_and_can_kill():
    a, far = being("A", 14, 20, energy=9000), being("F", 14, 27, energy=9000)
    w, e = meadow(a, far, at=(12, 20), **HITS)
    a.sleeping_until = w.tick + 500
    e.step()
    assert a.energy < 6100 and not a.is_sleeping(w.tick) and f"{monster.LOOKS} (huge1) strikes you: you lose 3000 energy" in memory(a)
    assert w.monsters["huge1"].strike["how"] == "fists" and "you see huge1 strike at A" in memory(far)
    steps(e, 60)
    assert not a.alive and a.cause == monster.CAUSE and far.energy > 8000
    assert any("you see A die (wounds)" in r for r in far.results)


def test_its_claws_strike_several_and_animals_too():
    a, b = being("A", 13, 20, energy=9000), being("B", 12, 21, energy=9000)
    w, e = meadow(a, b, at=(12, 20), deer=[(11, 20)], **HITS)
    w.wolves["snarl1"] = wolves.Wolf(1, 11, 19, 1, 0, 10**6)
    w.packs[1] = {"x": 11, "y": 19, "until": 10**9, "prey": None, "since": 0, "calm": 10**9}
    e.step()
    assert w.monsters["huge1"].strike["how"] == "claws" and a.energy < 6700 and b.energy < 6700
    assert w.deer["mellow1"].cause == monster.CAUSE and w.wolves["snarl1"].cause == monster.CAUSE


def test_whoever_keeps_away_is_safe_and_mellows_run():
    a = being("A", 20, 26)
    w, e = meadow(a, at=(4, 20), deer=[(20, 21), (22, 20)], **HITS)
    steps(e, 420)
    assert not w.monsters and a.energy > 3500 and all(d.alive for d in w.deer.values())


# ---------- spears ----------

def test_bare_hands_do_nothing_a_spear_wounds_it_and_it_comes_after_the_thrower():
    a = being("A", 16, 20, energy=9000)
    w, e = meadow(a, at=(12, 20), **THROWS)
    do(w, e, a, "attack", "huge1")
    assert a.plan["animal"] == "huge1"  # without a spear it would have to go there
    a.plan, a.spears = None, 1
    do(w, e, a, "attack", "huge1")
    m = w.monsters["huge1"]
    assert m.health < 0.95 and m.after == "A" and not a.spears and len(w.spears) == 1
    assert "you throw your spear at huge1 from 4 steps and hit; it is wounded and turns on you" in a.results[-1]
    assert events(e, "monster_roared")[-1]["why"] == "wounded"
    assert "huge1 comes after you; it is 4 steps away" in perceive(w, a)[0]["self"]["situation"]
    steps(e, 40)
    assert events(e, "monster_struck") and w.monsters["huge1"].strike["how"] == "slam"
    w2, e2 = meadow(b := being("B", 13, 20), at=(12, 20), **THROWS)
    do(w2, e2, b, "attack", "the huge thing")
    assert w2.monsters["huge1"].health == 1.0 and "does not even seem to feel it" in b.results[-1]


def test_several_drive_it_off_and_it_can_be_killed():
    folk = [being(f"A{i}", 16, 17 + i, spears=2, energy=9000) for i in range(6)]
    w, e = meadow(*folk, at=(12, 20), **THROWS)
    for i, a in enumerate(folk[:5]):
        do(w, e, a, "attack", "huge1")
    m = w.monsters["huge1"]
    assert m.leaving and m.after is None and events(e, "monster_turned")[0]["why"] == "wounds" and "makes off" in folk[4].results[-1]
    for a in (*folk, *folk):
        if m.alive and a.spears:
            do(w, e, a, "attack", "huge1")
    assert not m.alive and m.food == 30.0 and len(m.hunters) >= 5 and not m.path
    last = next(a for a in folk if any("and kill it" in r for r in a.results))
    assert last.joy and "had wounded it. There is 30 meat on it" in last.results[-1]
    assert all("fought something huge together with you" in monster_history(last, o.id) for o in folk if o is not last and o.id in m.hunters)
    p = next(s for s in perceive(w, last)[0]["seen"] if s["id"] == "huge1")
    assert p["kind"].startswith("dead: ") and p["meat"] == 30.0
    last.x, last.y = 13, 20
    do(w, e, last, "eat", "huge1")
    assert m.food < 30.0
    steps(e, 3)
    assert monster.here(w) is None and m.id in w.monsters


def monster_history(agent, other):
    from tonglands.agents.relations import history

    return history(agent, other)


# ---------- what one sees, hears and knows ----------

def test_one_is_told_what_one_sees_once_and_once_more_when_it_is_close():
    a, b = being("A", 20, 25), being("B", 20, 26)
    a.knows, b.knows = [], [knowledge.MONSTER]
    a.traits, b.traits = {"courage": 0.0}, {"courage": 1.0}
    w, e = meadow(a, b, at=(14, 25), **{"monster.reach": 1})
    e.step()
    told = [r for r in memory(a) if monster.LOOKS in r]
    assert told == [f"{monster.LOOKS} is there, 6 steps to the W of you (huge1)"] and a.wake
    assert a.fright["level"] > 0.8 > 0.2 > b.fright["level"]
    steps(e, 16)
    assert sum(monster.LOOKS in r for r in a.results) == 1 and sum("huge1 is only" in r for r in a.results) == 1
    kind = lambda agent: next(s for s in perceive(w, agent)[0]["seen"] if s["id"] == "huge1")["kind"]
    assert kind(a) == monster.LOOKS and kind(b) == f"the monster, {monster.LOOKS}"
    assert not any("monster" in s for s in perceive(w, a)[0]["self"]["situation"])
    assert any("the monster you know about: it keeps away from fire" in s for s in perceive(w, b)[0]["self"]["situation"])


def test_it_is_seen_in_the_dark_and_its_roar_wakes_sleepers():
    a = being("A", 20, 20)
    w, e = meadow(a, at=(13, 20))
    w.tick, w.time_of_day = 0, 0.0
    m = w.monsters["huge1"]
    assert monster.in_sight(w, a, m) and any(s["id"] == "huge1" for s in perceive(w, a)[0]["seen"])
    a.sleeping_until = w.tick + 100
    monster.roar(w, e, m, "it comes")
    assert not a.is_sleeping(w.tick) and "a terrible roar wakes you; it comes from the W" in memory(a)


def test_some_founders_have_heard_of_it_and_nobody_else_learns_that_there_is_something_to_hear():
    cfg = load(overrides={"monster.enabled": True})
    folk = [being(f"A{i}") for i in range(6)]
    knowledge.deal(cfg, folk)
    knowing = [a for a in folk if knowledge.MONSTER in a.knows]
    assert len(knowing) == 2
    plain = load(overrides={"monster.enabled": False})
    others = [being(f"A{i}") for i in range(6)]
    knowledge.deal(plain, others)
    assert [[c for c in a.knows if c != knowledge.MONSTER] for a in folk] == [a.knows for a in others]  # nobody knows less because of it
    for a in folk:
        rules = system_prompt(cfg, chapters=knowledge.known(cfg, a))
        assert ("monster" in rules.lower()) == (a in knowing) == (monster.LOOKS in rules)
    text = knowledge._monster(cfg)
    assert "no closer than 2 steps to a campfire" in text and "about 5 hits until it makes off, and about 10 to kill it" in text


def test_it_can_be_taught():
    a, b = being("A", 20, 20), being("B", 21, 20)
    a.knows, b.knows = [knowledge.MONSTER], []
    w, e = meadow(a, b, **{"agents.lesson_ticks": 0})
    do(w, e, a, "teach", "B", text="the big monster with antlers")
    assert knowledge.MONSTER in b.knows


# ---------- viewers, saves, reports ----------

def test_viewers_see_it_and_what_it_does():
    w, e = meadow(being("A", 13, 20, energy=9000), at=(12, 20), **HITS)
    e.step()
    header, layers = decode_frame(encode_frame(e, {"layers": ["broken"]}))
    m = header["monsters"][0]
    assert m["doing"] == "striking" and m["strike"]["how"] == "fists" and header["status"]["monster"] and layers["broken"].shape == (40, 40)
    assert inspect(w, 12, 20)["things"][0]["title"] == "The monster"
    assert choices.at(w, w.agents["A"], 12, 20, "huge1")["options"][0]["label"] == "Attack"
    text, _ = Chronicler(e).material(w, (0, 0))
    assert "The monster:" in text and "the monster struck A, who lost 3000 energy" in text


def test_a_save_keeps_it_and_time_can_jump(tmp_path):
    w, e = meadow(being("A", 13, 20, energy=9000), at=(12, 20), **HITS)
    steps(e, 3)
    w.broken[5, 5] = 0.5
    saves.write(tmp_path / "m.npz", *saves.snapshot(e, "m"))
    got = saves.read(tmp_path / "m.npz", w.cfg).world
    m, n = w.monsters["huge1"], got.monsters["huge1"]
    assert (n.x, n.y, n.strike, n.seen, n.next_strike) == (m.x, m.y, m.strike, m.seen, m.next_strike) and got.broken[5, 5] == np.float32(0.5)
    assert got.last_visit == w.last_visit
    before, next_strike = w.tick, m.next_strike
    by = leap(w, 6.0)
    assert by > 0 and m.next_strike == next_strike + by and w.tick == before + by


def test_some_can_be_let_in_at_any_time_and_all_of_them_live():
    w, e = meadow(being("A", 20, 20, energy=1e9), **{"monster.first_day": 12, "monster.every": 8, "monster.spread": 0, "world.width": 64, "world.height": 64})
    w.tick = 2400 + 100  # in the morning of day 11
    assert monster.summon(w, e, 3) == 3 and [m.id for m in w.monsters.values()] == ["huge1", "huge2", "huge3"]
    came = events(e, "monster_came")
    assert len(came) == 3 and all(v["by_hand"] for v in came) and e.status()["monsters"] == 3
    for m in w.monsters.values():
        assert all(monster.apart_from(w, m.x, m.y, o.x, o.y) >= 4 for o in w.monsters.values() if o is not m)
    at = {m.id: (m.x, m.y) for m in w.monsters.values()}
    steps(e, 60)
    assert all((m.x, m.y) != at[m.id] for m in w.monsters.values())  # not only the first one
    steps(e, 1200)
    assert not w.monsters and len(events(e, "monster_left")) >= 3


def test_there_is_a_limit_and_the_yearly_one_comes_all_the_same():
    w, e = meadow(being("A", 20, 20, energy=1e9), **{"monster.first_day": 11, "monster.every": 8, "monster.spread": 0, "world.width": 64, "world.height": 64})
    w.tick = 2400 + 176  # just before six on day 11
    assert monster.summon(w, e, 99) == monster.MOST and monster.summon(w, e, 1) == 0
    for m in list(w.monsters.values())[2:]:
        del w.monsters[m.id]
    steps(e, 12)
    assert w.last_visit == 0 and [m.by_hand for m in w.monsters.values()] == [True, True, False]

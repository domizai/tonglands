"""The manual of the world: what is in it, who knows which part, and how it gets around."""

import json

import pytest

from tonglands import saves
from tonglands.agents import knowledge
from tonglands.agents.actions import apply_decision, schema
from tonglands.agents.body import Agent
from tonglands.agents.knowledge import CHAPTERS, all_of, deal, known, manual, meant
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Veg
from tonglands.protocol import agent_detail, agents_summary
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS


def scene(*beings, **over):
    w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "time.start": 12.0, "deer.enabled": False, "weather.lightning_per_day": 0.0, **over}))
    w.agents = {a.id: a for a in beings}
    w.water[:] = w.food[:] = w.shelter[:] = 0
    w.veg[:] = Veg.NONE
    w.springs[:] = False
    w.brim[:] = 0
    w.wolves.clear()
    return w, Engine(w, SYSTEMS)


def being(id="Ann", x=16, y=16, **kw):
    return Agent(**{"id": id, "x": x, "y": y, "energy": 9000, "wake": False, "knows": [], **kw})


def do(w, e, a, ticks=60, **decision):
    _, a.targets = perceive(w, a)
    w.intents.append((a.id, {"thought": "", **decision}))
    for _ in range(ticks):
        e.step()
        if a.plan is None:
            break
    return [r.split(": ", 1)[1] for r in a.results]


def test_the_founders_know_everything_between_them_and_each_only_a_part():
    for seed in range(1, 8):
        cfg = load(overrides={"world.width": 32, "world.height": 32, "world.seed": seed, "climate.settle_days": 0.0})
        beings = list(fresh_world(cfg).agents.values())
        extra = lambda a: 3 + ("winter" in a.knows) + ("pottery" in a.knows) + ("bows" in a.knows) + ("rowboats" in a.knows) + bool(a.pickaxe)
        # Farming and houses are among the three, or on top of them.
        assert all(len(set(a.knows)) == len(a.knows) and extra(a) <= len(a.knows) <= extra(a) + ("farming" in a.knows) + ("houses" in a.knows) for a in beings)
        # One half of what a winter takes is known to some, the other to somebody else.
        assert sum("winter" in a.knows for a in beings) == 2 and sum("pottery" in a.knows for a in beings) == 1
        assert not any({"winter", "pottery"} <= set(a.knows) for a in beings)
        times = [sum(c in a.knows for a in beings) for c in all_of(cfg)]
        assert min(times) >= 1 and max(times) <= 3 and len({tuple(a.knows) for a in beings}) > 1


def test_the_numbers_come_from_the_settings_and_there_is_nothing_about_what_there_isnt():
    cfg = load(overrides={"shelter.wood_needed": 23, "campfire.reach": 7})
    assert "about 23 wood" in manual(cfg, ["shelters"]) and "within 7 steps" in manual(cfg, ["fire"])
    tame = load(overrides={"wolves.enabled": False, "deer.enabled": False})
    text = manual(tame, all_of(tame)).lower()
    assert "snarl" not in text and "mellow" not in text and "hunting" not in all_of(tame)


def test_the_rules_hold_only_what_one_knows():
    cfg = load()
    rules = system_prompt(cfg, chapters=["fire"])
    assert "* fire: A campfire is built" in rules and "You know how to build a campfire;" in rules
    assert "takes about 8 wood" not in rules and "You know nothing yet about shelters, houses, trees and wood, metal and axes, stone and pickaxes, pottery, winter, farming" in rules
    assert "text is a topic you know about, as listed below" in rules and "* fire:" in rules
    none = system_prompt(cfg, {"teach"}, [])
    assert "What you know" not in none and "- teach:" not in none and "You don't know yet how anything is built" in none
    for chapters in ([], ["fire"], all_of(cfg)):  # also those who know everything: they are the ones to pass it on
        told = system_prompt(cfg, chapters=chapters)
        assert all(words in told for words in ("ask them to teach you", "find it out yourself, by trying", "is lost when the last one who knows it dies"))
    everything = system_prompt(load(overrides={"agents.knowledge": 0}))
    assert "is lost when" not in everything
    assert all(f"* {c}:" in everything for c in all_of(cfg)) and "teach" not in everything and "nothing yet" not in everything
    assert len(system_prompt(cfg)) < 4 * 3900  # there is room for it beside what one perceives: a slot has 8192 tokens


def test_the_answer_can_only_name_what_one_knows():
    shape = next(s for s in schema(load(), chapters=["fire", "Snarls"])["anyOf"] if s["properties"]["action"]["enum"] == ["teach"])
    assert shape["properties"]["text"]["enum"] == ["fire", "Snarls"]
    assert "teach" not in json.dumps(schema(load(overrides={"agents.knowledge": 0}))) and "teach" not in json.dumps(schema(load(), chapters=[]))


def lesson(ticks=30, bob=19, **over):
    a, b = being(knows=["fire", "fishing"]), being("Bob", x=bob)
    w, e = scene(a, b, **{"agents.lesson_ticks": ticks, **over})
    return w, e, a, b


def decide(w, e, a, ticks=1, **decision):
    """Something in between, without waiting for what comes of it."""
    _, a.targets = perceive(w, a)
    w.intents.append((a.id, {"thought": "", **decision}))
    for _ in range(ticks):
        e.step()


def test_one_teaches_another_and_it_takes_its_time():
    w, e, a, b = lesson(bob=24)
    decide(w, e, a, action="teach", target="Bob", text="fire")
    for _ in range(60):
        e.step()
        if a.plan and a.plan["kind"] == "teach":
            break
    assert "Ann begins to teach you about fire" in b.results[-1] and b.wake and b.knows == [] and a.state(w.tick) == "teaching"
    b.wake = False
    began = w.tick
    while a.plan:
        e.step()
    assert 28 <= w.tick - began <= 31 and b.knows == ["fire"] and not b.lessons
    assert "you have taught Bob about fire" in a.results[-1] and "Ann has taught you about fire" in b.results[-1] and b.wake
    assert a.bonds["Bob"] == {"i_taught": 1} and b.bonds["Ann"] == {"taught": 1}
    event = next(ev for ev in e.events if ev["kind"] == "learned")
    assert (event["agent"], event["of"], event["what"], event["how"]) == ("Bob", "Ann", "fire", "taught")


def test_what_nobody_can_teach():
    w, e, a, b = lesson(ticks=0)  # at once
    assert do(w, e, a, action="teach", target="Bob", text="fire")[-1] == "you have taught Bob about fire" and b.knows == ["fire"]
    assert do(w, e, a, action="teach", target="Bob", text="fire")[-1] == "teach Bob: Bob knows about fire already"
    assert "you know nothing about Snarls yourself; you know about fire, fishing" in do(w, e, a, action="teach", target="Bob", text="Snarls")[-1]
    b.sleeping_until = w.tick + 50
    assert "asleep" in do(w, e, a, action="teach", target="Bob", text="fishing")[-1]


def test_a_lesson_goes_on_while_they_talk_and_eat_and_both_are_told():
    w, e, a, b = lesson(bob=17)
    a.carrying = [{"kind": "berries", "food": 0.5, "seeds": 0, "genome": None}]
    decide(w, e, a, 15, action="teach", target="Bob", text="fire")
    said = lambda x: " ".join(perceive(w, x)[0]["self"]["situation"])
    assert "you are teaching Bob about fire: about half is done" in said(a) and "Ann is teaching you about fire: about half is done" in said(b)
    assert next(s for s in perceive(w, b)[0]["seen"] if s["id"] == "Ann")["doing"] == "teaching"
    for decision in ({"action": "say", "text": "Fire is hot"}, {"action": "eat", "target": "berries"}, {"action": "wait"}, {"action": "teach", "target": "Bob", "text": "fire"}):
        decide(w, e, a, **decision)
        assert a.plan and a.plan["kind"] == "teach", decision
    for _ in range(20):
        e.step()
    assert b.knows == ["fire"]


def test_a_lesson_stands_still_while_one_is_further_away_and_is_over_out_of_hearing():
    w, e, a, b = lesson(bob=17)
    decide(w, e, a, 10, action="teach", target="Bob", text="fire")
    said = lambda x: " ".join(perceive(w, x)[0]["self"]["situation"])
    shown = lambda: {s["id"]: (s["state"], "teaches" in s) for s in agents_summary(w)}
    heard, near = b.lessons["fire"], b.x
    assert shown() == {"Ann": ("teaching", True), "Bob": ("learning", False)} and "stands still" not in said(a) + said(b)
    b.x = a.x + 6
    e.step()
    assert b.lessons["fire"] == heard and a.plan["away"] == 1  # nothing gets across
    assert shown()["Ann"] == ("waiting", False) and shown()["Bob"][0] != "learning" and agent_detail(w, "Bob")["lesson"]["still"]
    assert "stands still: Bob is 6 steps away" in said(a) and "stands still: Ann is 6 steps away" in said(b)
    b.x = near
    e.step()
    assert b.lessons["fire"] == heard + 1 and shown()["Ann"] == ("teaching", True)
    b.x = a.x + int(w.cfg["agents"]["hearing"]) + 1
    e.step()
    assert a.plan is None and "Bob has gone away" in a.results[-1] and b.lessons["fire"] == heard + 1


def test_a_broken_off_lesson_goes_on_with_somebody_else():
    w, e, a, b = lesson(bob=17)
    c = w.agents["Cid"] = being("Cid", x=16, y=17, knows=["fire"])
    decide(w, e, a, 15, action="teach", target="Bob", text="fire")
    half = b.lessons["fire"]
    decide(w, e, c, action="teach", target="Bob", text="fire")
    assert "teach Bob: Ann is teaching Bob right now" in c.results[-1]
    decide(w, e, a, action="move_to", target="W")
    assert "you stop teaching Bob about fire; Bob knows about half of it" in " ".join(a.results) and "Ann stops teaching you" in " ".join(b.results)
    decide(w, e, c, 30 - half + 1, action="teach", target="Bob", text="fire")
    assert "you know about half of it already" in " ".join(b.results) and b.knows == ["fire"] and "Cid has taught you" in b.results[-1]


def test_who_walks_off_or_falls_asleep_ends_it():
    w, e, a, b = lesson(bob=17)
    decide(w, e, a, 10, action="teach", target="Bob", text="fire")
    b.x = 22
    for _ in range(8):
        e.step()
    assert a.plan  # it may fetch something to eat
    for _ in range(8):
        e.step()
    assert a.plan is None and "Bob has gone away and knows about a quarter about fire" in a.results[-1] and a.wake
    b.x = 17
    decide(w, e, a, 5, action="teach", target="Bob", text="fire")
    b.sleeping_until = w.tick + 100
    e.step()
    assert a.plan is None and "Bob has fallen asleep" in a.results[-1]


def test_nobody_gets_bored_in_a_lesson_or_learns_twice_at_once():
    w, e, a, b = lesson(ticks=200, bob=17)
    b.genome = {**{k: g["mean"] for k, g in w.cfg["genes"].items()}, "patience": 20, "lifespan": 99999}
    decide(w, e, a, 1, action="teach", target="Bob", text="fire")
    b.wake = False
    for _ in range(60):
        e.step()
    assert not b.wake and not any("nothing happened" in r for r in b.results)
    b.knows = ["Snarls"]
    decide(w, e, b, action="teach", target="Ann", text="Snarls")
    assert "teach Ann: Ann is teaching you right now" in b.results[-1]
    assert agent_detail(w, "Bob")["lessons"]["fire"] == pytest.approx(0.31, abs=0.02)


def test_who_does_it_finds_it_out_and_who_watches_often_enough_too():
    a, b, far = being(wood=8), being("Bob", x=18), being("Far", x=28)
    w, e = scene(a, b, far)
    do(w, e, a, action="build", what="campfire")
    assert a.knows == ["fire"] and "you have found out about fire by yourself" in " ".join(a.results)
    assert b.knows == [] and b.watched == {"fire": 1} and not far.watched
    for _ in range(3):
        w.campfire[:], a.wood = 0, 4
        do(w, e, a, action="build", what="campfire")
    assert b.knows == ["fire"] and not b.watched and "watched often enough" in " ".join(b.results) and far.knows == []


def test_what_fails_teaches_nobody():
    a = being(seeds={"grain": {"amount": 2, "genome": None}})
    w, e = scene(a, **{"skills.sprout": 0.0, "skills.sprout_bonus": 0.0})
    do(w, e, a, action="build", what="campfire")
    do(w, e, a, action="plant", target="grain seeds")
    assert a.knows == []


def test_parents_think_of_teaching_a_young_child_but_cant_see_what_it_knows():
    a, child = being(knows=["fire", "Snarls"], children=["Kid"]), being("Kid", x=17, knows=[], genome={"lifespan": 10000})
    w, _ = scene(a, child)
    said = lambda: [s for s in perceive(w, a)[0]["self"]["situation"] if "teach" in s]
    child.born = w.tick - 100
    hint = said()
    assert hint == ["your child Kid is still young; teach Kid what you know of this world"]
    child.knows = ["fire", "Snarls"]
    assert said() == hint, "the same, whatever the child knows"
    child.born = w.tick - 9000
    assert said() == [], "grown up"
    child.born, a.knows = w.tick - 100, []
    assert said() == [], "nothing to teach"


def test_newborns_know_nothing():
    a, b = being(knows=None, born=-4000), being("Bob", x=17, knows=None, born=-4000)
    w, e = scene(a, b)
    a.offers[b.id] = w.tick
    do(w, e, b, action="reproduce", target="Ann", child="Kid")
    assert w.agents["Kid"].knows == []


def test_without_the_manual_spread_out_everybody_knows_everything():
    a = being()
    w, _ = scene(a, **{"agents.knowledge": 0})
    assert known(w.cfg, a) == all_of(w.cfg) and "knows" not in agent_detail(w, "Ann")
    w.cfg["agents"]["knowledge"] = 1  # switched on in the tuning panel
    assert agent_detail(w, "Ann")["knows"] == [] and len(agent_detail(w, "Ann")["knows_not"]) == len(all_of(w.cfg))
    a.knows = None  # from an older save
    assert known(w.cfg, a) == all_of(w.cfg)


def test_a_save_keeps_what_everybody_knows(tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    a = being(knows=["fire"], watched={"fishing": 2})
    w, e = scene(a)
    path = saves.path_for("x")
    saves.write(path, *saves.snapshot(e, "x"))
    kept = saves.read(path, w.cfg).world.agents["Ann"]
    assert kept.knows == ["fire"] and kept.watched == {"fishing": 2}


@pytest.mark.parametrize("said, chapter", [("fire", "fire"), ("how to make a campfire", "fire"), ("planting seeds", "farming"), ("the Snarls", "Snarls"), ("digging", "water and ditches"), ("love", None)])
def test_words_for_a_chapter(said, chapter):
    assert meant(said, all_of(load())) == chapter
    assert knowledge.meant(said, []) is None


def test_whoever_knows_about_shelters_or_about_fire_knows_that_they_go_together():
    from tonglands.agents.knowledge import CHAPTERS
    from tonglands.config import load

    cfg = load()
    assert "campfire" in CHAPTERS["shelters"][0](cfg) and "shelter" in CHAPTERS["fire"][0](cfg)


def family(**kid):
    """Two parents who know nothing about children, their child, and a stranger who stands by."""
    mum, dad, kid, other = being("Mum", 15), being("Dad", 17), being("Kid", 16, **{"born": 0, "calls": 3, "last_tokens": 2000, "genome": {"lifespan": 15000}, **kid}), being("Joe", 18)
    mum.children, dad.children, kid.parents = ["Kid"], ["Kid"], ["Mum", "Dad"]
    return mum, dad, kid, other


def test_the_chapter_on_children_has_its_numbers_from_the_settings():
    from tonglands.agents.knowledge import CHAPTERS

    text = CHAPTERS["children"][0](load(overrides={"life.child_energy": 1234}))
    assert "1234 energy" in text and "carries about 30% of" in text and "name places" in text and "grown up after about 9 days" in text
    assert "weak" not in CHAPTERS["children"][0](load(overrides={"growing.enabled": False}))
    assert meant("how to raise children", all_of(load())) == "children"


def test_everybody_is_told_that_the_young_cannot_have_children():
    from tonglands.agents.mind import system_prompt

    assert "Who looks young can't have children yet" in system_prompt(load(), chapters=[])


def test_having_a_child_teaches_the_parents_about_children_but_not_the_child():
    mum, dad, kid, joe = family()
    for a in (mum, dad, kid, joe):
        a.knows = []
    w, e = scene(mum, dad, kid, joe)
    since = e.next_event_id
    e.emit("born", agent="Kid", parents=["Mum", "Dad"], x=16, y=16, generation=2)
    knowledge.learn_from_deeds(w, e, since)
    assert mum.knows == dad.knows == ["children"] and kid.knows == [] and not kid.watched
    assert joe.knows == [] and joe.watched == {"children": 1}


def test_parents_see_that_their_child_has_little_energy_left():
    told = lambda w, a: [s for s in perceive(w, a)[0]["self"]["situation"] if "more thought" in s and "your child" in s]
    mum, dad, kid, joe = family(energy=800)  # a thought costs 80
    w, _ = scene(mum, dad, kid, joe)
    assert told(w, mum) == told(w, dad) == ["your child Kid has energy for only about 10 more thoughts"] and not told(w, joe)
    kid.energy = 3000
    assert not told(w, mum)
    kid.energy, kid.x, kid.y, mum.genome = 800, 0, 0, {"sight": 8}  # out of sight
    assert not any(s["id"] == "Kid" for s in perceive(w, mum)[0]["seen"])
    assert not told(w, mum)
    kid.x, kid.y, kid.genome = 16, 16, {}  # grown up
    assert not told(w, mum)


def test_what_is_told_of_hollows_is_so():
    from tonglands.agents.knowledge import CHAPTERS

    assert "In a hollow the soil is moister" in CHAPTERS["farming"][0](load())
    assert "hollows stay moist the longest" in CHAPTERS["water and ditches"][0](load())


def test_whoever_watches_sees_who_learns_what_from_whom_for_as_long_as_the_lesson_lasts():
    w, e, a, b = lesson(bob=24)
    states = lambda: {s["id"]: s["state"] for s in agents_summary(w)}
    assert "lesson" not in agent_detail(w, "Bob") and states()["Bob"] == "standing" and not any("teaches" in s for s in agents_summary(w))
    decide(w, e, a, action="teach", target="Bob", text="fire")
    for _ in range(60):
        e.step()
        if a.plan and a.plan["kind"] == "teach":
            break
    assert agent_detail(w, "Bob")["lesson"] == {"from": "Ann", "chapter": "fire"} and "lesson" not in agent_detail(w, "Ann")
    assert agent_detail(w, "Ann")["plan"]["agent"] == "Bob" and agent_detail(w, "Ann")["plan"]["chapter"] == "fire"
    assert states() == {**states(), "Ann": "teaching", "Bob": "learning"}
    seen = lambda: {s["id"]: s["teaches"] for s in agents_summary(w) if "teaches" in s}
    half = lambda: b.lessons.get("fire", 0) / int(w.cfg["agents"]["lesson_ticks"])
    while half() < 0.5:
        e.step()
    assert set(seen()) == {"Ann"} and seen()["Ann"] == {"who": "Bob", "about": "fire", "done": pytest.approx(half(), abs=0.01)}
    b.thinking = True
    assert states()["Bob"] == "thinking"
    b.thinking = False
    while a.plan:
        e.step()
    assert "lesson" not in agent_detail(w, "Bob") and states()["Bob"] == "standing"


@pytest.mark.parametrize("seed", range(1, 9))
def test_half_of_the_founders_know_farming_and_a_third_houses_on_top_of_the_rest(seed):
    def dealt(**kw):
        cfg = load(overrides={"world.seed": seed, **kw})
        folk = [Agent(id=f"A{i}", x=0, y=0, energy=1) for i in range(6)]
        deal(cfg, folk)
        return folk

    count = lambda folk, chapter: sum(chapter in a.knows for a in folk)
    now, before = dealt(), dealt(**{"agents.know_farming": 0.0, "agents.know_houses": 0.0})
    assert (count(now, "farming"), count(now, "houses")) == (3, 2)
    assert count(before, "farming") <= 2 and count(before, "houses") <= 2
    for a, b in zip(now, before):
        assert set(b.knows) <= set(a.knows) and set(a.knows) - set(b.knows) <= {"farming", "houses"}  # nobody goes without anything for it
        assert len(a.knows) == len(set(a.knows))


def test_farmers_know_that_grain_is_worth_it():
    assert "Grain gives 1.5 times the energy of other food" in CHAPTERS["farming"][0](load())
    assert "the energy of other food" not in CHAPTERS["farming"][0](load(overrides={"agents.grain_fills": 1.0}))

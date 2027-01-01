"""What Tonglings are like: where it comes from, what they are told, and how they feel about what happens to them."""

import copy
from collections import deque

import numpy as np
import pytest

from tonglands import saves
from tonglands.agents import character
from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent, populate
from tonglands.agents.names import by_name, name_reasons
from tonglands.agents.character import TRAITS, anger_at, child_of, feelings, in_words, wronged
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agent_detail, agents_summary
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate

CC = load()["character"]


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 64, "world.height": 64, "weather.lightning_per_day": 0.0, **over}))
    w.water[:], w.top[:], w.food[:] = 0, 0, 0
    w.under[0], w.veg[:] = Mat.SOIL, Veg.GRASS
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id, x, **traits):
    return Agent(id=id, x=x, y=30, energy=8000, born=-4000, wake=False, results=deque(maxlen=50), traits={**dict.fromkeys(TRAITS, 0.5), **traits})


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def test_every_founder_is_somebody_and_the_world_stays_as_it_was():
    w, _ = scene()
    populate(w)
    assert all(set(a.traits) == set(TRAITS) and all(0 <= v <= 1 for v in a.traits.values()) for a in w.agents.values())
    v, _ = scene(**{"character.enabled": False})
    populate(v)
    assert [(a.id, a.genome) for a in w.agents.values()] == [(a.id, a.genome) for a in v.agents.values()] and not any(a.traits for a in v.agents.values())


def test_characters_do_not_average_out():
    dice = np.random.default_rng(1)
    alive = [{t: float(dice.random()) for t in TRAITS} for _ in range(12)]
    before = np.std([[a[t] for t in TRAITS] for a in alive], axis=0).mean()
    for _ in range(40):
        alive = [child_of(CC, dice, [alive[i] for i in dice.choice(12, 2, replace=False)]) for _ in range(12)]
    m = np.array([[a[t] for t in TRAITS] for a in alive])
    assert m.std(axis=0).mean() > 0.8 * before and (abs(m - 0.5) > 0.4).mean() > 0.2 and m.min() >= 0 and m.max() <= 1


def test_a_trait_is_from_one_parent_and_sometimes_stronger():
    hot, cold = dict.fromkeys(TRAITS, 0.8), dict.fromkeys(TRAITS, 0.2)
    quiet = {**CC, "new": 0, "stronger": 0, "change": 0}
    dice = np.random.default_rng(2)
    assert {v for _ in range(20) for v in child_of(quiet, dice, [hot, cold]).values()} == {0.8, 0.2}
    assert all(v > 0.85 for v in child_of({**quiet, "stronger": 1}, dice, [hot, hot]).values())
    mixed = [v for _ in range(20) for v in child_of(quiet, dice, [hot, {}]).values()]  # the other one is a person
    assert 0.3 < np.mean([v == 0.8 for v in mixed]) < 0.7


def test_it_is_told_in_words_and_only_what_stands_out():
    a = being("A", 30, temper=0.95, honesty=0.05, humour=0.6)
    w, _ = scene(a)
    assert sorted(in_words(w.cfg, a)) == sorted([TRAITS["temper"][1], TRAITS["honesty"][0]])
    told = perceive(w, a)[0]["self"]
    assert told["you_are_like"] == in_words(w.cfg, a) and "0.95" not in str(told) and "you_feel" not in told
    for t in TRAITS:
        a.traits[t] = 0.99
    assert len(in_words(w.cfg, a)) == CC["told"]
    assert "you_are_like" in system_prompt(load()) and "you_are_like" not in system_prompt(load(overrides={"character.enabled": False}))


def test_the_same_deed_makes_one_furious_and_leaves_another_cold():
    hot, cool, thief = being("H", 30, temper=1.0), being("C", 32, temper=0.0), being("T", 31)
    w, e = scene(hot, cool, thief, **{"agents.steal_chance": 0.0, "agents.steal_asleep": 0.0, "skills.steal_bonus": 0.0})
    for v in (hot, cool):
        v.wood = 2
        do(w, e, thief, "steal", v.id, text="wood")
    assert "you are furious with T: T tried to steal wood from you" in [f for _, f in feelings(w, hot)]
    assert not feelings(w, cool) and anger_at(w, cool, "T") > 0
    assert next(a for a in agents_summary(w) if a["id"] == "H")["mood"] == "angry" and "mood" not in next(a for a in agents_summary(w) if a["id"] == "C")
    others = next(s for s in perceive(w, cool)[0]["seen"] if s["id"] == "H")
    assert "feel" not in str(others) and "like" not in others  # nobody is told how others are


@pytest.mark.parametrize("differs", [1.0, 3.0, 8.0])
def test_how_much_longer_a_grudge_lasts_is_a_setting(differs):
    kind, usual, bitter, foe = being("K", 30, forgiveness=1.0), being("U", 31, forgiveness=0.5), being("B", 32, forgiveness=0.0), being("F", 33)
    w, _ = scene(kind, usual, bitter, foe)
    w.cfg["character"].update(anger_lasts=100, anger_differs=differs)
    for a, half in ((kind, 100 / differs), (usual, 100), (bitter, 100 * differs)):
        a.anger["F"] = {"level": 0.8, "tick": w.tick - half, "why": "F took your wood"}
        assert anger_at(w, a, "F") == pytest.approx(0.4)


def test_anger_fades_sooner_in_the_forgiving_and_with_a_gift():
    kind, bitter, foe = being("K", 30, forgiveness=1.0), being("B", 31, forgiveness=0.0), being("F", 32)
    w, e = scene(kind, bitter, foe)
    for a in (kind, bitter):
        wronged(w, a, "F", "B attacked you", 0.8)
    w.tick += 240
    assert not feelings(w, kind) and any(m == "angry" for m, _ in feelings(w, bitter))
    before = anger_at(w, bitter, "F")
    foe.wood = 2
    do(w, e, foe, "give", "B", text="wood")
    assert anger_at(w, bitter, "F") == pytest.approx(0.4 * before, abs=0.01)
    foe.alive, foe.died = False, w.tick
    bitter.anger["F"]["level"] = 1.0
    assert not feelings(w, bitter)  # nobody is angry with the dead


def test_fear_company_and_boredom_depend_on_who_it_is():
    timid, bold = being("A", 10, courage=0.0, sociability=1.0, curiosity=1.0), being("B", 50, courage=1.0, sociability=0.0, curiosity=0.0)
    w, e = scene(timid, bold)
    for a in (timid, bold):
        character.frightened(w, a, "a Snarl came after you", 0.6)
        character.in_company(w, a)
    assert ("scared", "you are terrified: a Snarl came after you") in feelings(w, timid) and not feelings(w, bold)
    w.tick += 300
    for a in (timid, bold):
        a.log.extend({"tick": 1, "kind": "decision", "decision": {"action": "fish"}} for _ in range(12))
    assert [m for m, _ in feelings(w, timid)] == ["lonely", "bored"] and not feelings(w, bold)
    assert character.mood(w, timid) == "lonely" and character.mood(w, bold) == ""
    assert ("scared", "you are alone in the dark, and it frightens you") in feelings(w, timid, dark=True)


def test_a_person_has_no_character_put_on_them():
    me = Agent(id="Me", x=30, y=30, energy=5000, human=True)
    w, _ = scene(me, being("A", 31))
    wronged(w, me, "A", "B attacked you", 1.0)
    assert not me.anger and "you_are_like" not in perceive(w, me)[0]["self"] and "traits" not in agent_detail(w, "Me")


def test_saves_keep_it_and_old_ones_get_one(tmp_path):
    a, b = being("A", 30, temper=0.9), Agent(id="B", x=31, y=30, energy=5000, parents=["A"])
    w, e = scene(a, b)
    wronged(w, a, "B", "B attacked you", 0.8)
    saves.write(tmp_path / "s.npz", *saves.snapshot(e, "s"))
    back = saves.read(tmp_path / "s.npz", load()).world.agents
    assert back["A"].traits == a.traits and back["A"].anger == a.anger and set(back["B"].traits) == set(TRAITS)
    detail = agent_detail(w, "A")
    assert detail["traits"]["temper"] == 0.9 and detail["told"] == ["temper"] and detail["feels"]


def test_the_measurement_puts_the_same_situation_with_only_the_character_changed(tmp_path):
    import asyncio
    import json

    from tonglands import persona

    seen = {}
    for t in TRAITS:
        low, high = (perceive(*persona.scene(t, v))[0] for v in (persona.LOW, persona.HIGH))
        assert low["self"].pop("you_are_like") == [TRAITS[t][0]] and high["self"].pop("you_are_like") == [TRAITS[t][1]]
        feels = [p["self"].pop("you_feel", None) for p in (low, high)]
        assert low == high, t
        seen[t] = feels
    assert seen["temper"][0] != seen["temper"][1] and seen["forgiveness"][0] != seen["forgiveness"][1]

    async def llm(messages, options):
        if "which" in options["schema"].get("properties", {}):  # the judge: takes whoever shouts
            a, b = messages[1]["content"].split("Being A.")[1].split("Being B.")
            return json.dumps({"which": "A" if "!" in a else "B"}), {}
        hot = TRAITS["temper"][1] in messages[1]["content"]
        return json.dumps({"thought": "secret", "action": "say", "text": "Get off my field!" if hot else "Please ask first."}), {}

    told = []
    out = asyncio.run(persona.run("Qwen", 4, tmp_path, llm=llm, say=told.append, only=["temper"]))
    assert out["temper"]["right"] == out["temper"]["of"] == 4 and "4 of 4" in told[0] and "secret" not in told[0] and len(list(tmp_path.iterdir())) == 1


def test_the_well_fed_are_told_so_and_the_others_not():
    a = being("A", 30)
    w, _ = scene(a)
    a.last_tokens = 2000  # 80 energy
    says = lambda: [s for s in perceive(w, a)[0]["self"]["situation"] if "well fed" in s]
    a.energy = 8000
    assert says() == ["you are well fed and not hungry: even if you eat nothing, your energy lasts for about 99 more thoughts"]
    a.energy = 4000
    assert not says()
    w.cfg["agents"]["well_fed"], a.energy = 0, 8000
    assert not says()


def test_strangers_make_the_mistrustful_uneasy_until_they_know_them():
    wary, open_, new = being("W", 30, trust=0.0), being("O", 31, trust=1.0), being("N", 33)
    w, e = scene(wary, open_, new)
    wary.known["O"] = CC["strange_for"]
    says = "you are uneasy: N is close to you, and you hardly know N"
    assert feelings(w, wary) == [("uneasy", says)] and not feelings(w, open_) and says in perceive(w, wary)[0]["self"]["you_feel"]
    new.x = 36  # not that close
    assert not feelings(w, wary)
    new.x, new.sleeping_until = 33, 10**9
    assert not feelings(w, wary)
    character.get_to_know(w, wary, CC["strange_for"])  # it doesn't get to know the sleeping
    assert "N" not in wary.known
    new.sleeping_until = 0
    character.get_to_know(w, wary, CC["strange_for"] - 10)
    assert feelings(w, wary)
    character.get_to_know(w, wary, 10)
    assert not feelings(w, wary)
    wary.known.clear()
    assert feelings(w, wary) == [("uneasy", "you are uneasy: O and N are close to you, and you hardly know them")]
    wary.children, new.wood, new.x = ["O"], 2, 29
    do(w, e, new, "give", "W", text="wood")
    assert not feelings(w, wary)  # its own child, and one who has given it something


def test_time_near_each_other_counts_as_the_world_goes_on():
    a, b, far = being("A", 20), being("B", 22), being("F", 50)
    w, e = scene(a, b, far, **{"deer.enabled": False, "wolves.enabled": False})
    for _ in range(40):
        e.step()
    assert a.known == {"B": 40} and b.known == {"A": 40} and not far.known


def test_a_trait_that_is_new_is_added_to_those_who_have_the_others(tmp_path):
    a = being("A", 30, temper=0.9)
    del a.traits["trust"]
    had = dict(a.traits)
    w, e = scene(a)
    a.known["B"] = 30
    saves.write(tmp_path / "s.npz", *saves.snapshot(e, "s"))
    back = saves.read(tmp_path / "s.npz", load()).world.agents["A"]
    assert set(back.traits) == set(TRAITS) and {t: back.traits[t] for t in had} == had and back.known == {"B": 30}


def test_to_look_at_a_face_changes_nothing():
    a, b = being("A", 10, sociability=1.0), being("B", 12, sociability=1.0)
    w, e = scene(a, b)
    assert character.mood(w, a) == "" and a.company is None  # nobody has asked it yet
    a.company = 0
    w.tick = 5000
    before = copy.deepcopy(a)
    assert character.mood(w, a) == "" and a == before  # there is somebody, but that is for the world to notice
    b.x = 60
    assert character.mood(w, a) == "lonely" and a == before


def test_reasons_name_whom_they_are_about_also_in_older_saves():
    assert by_name("they attacked you, and you were fond of them", "Kringo") == "Kringo attacked you, and you were fond of Kringo"
    assert by_name("they are your child", "Luna") == "Luna is your child" and by_name("you hunted together", "Luna") == "you hunted together"
    a = being("A", 10)
    a.anger["Kringo"] = {"level": 1.0, "tick": 0, "why": "they took food from your field"}
    a.fond["Luna"] = {"level": 0.6, "tick": 0, "why": "you looked after them", "weight": 0.1, "seen": 0}
    for _ in range(2):  # it changes nothing more the second time
        name_reasons([a])
        assert a.anger["Kringo"]["why"] == "Kringo took food from your field" and a.fond["Luna"]["why"] == "you looked after Luna"

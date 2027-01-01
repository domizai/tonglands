"""Affection, grief and happiness: what brings them about, and how much it depends on who one is."""

import pytest
from test_character import being, do, scene

from tonglands import saves
from tonglands.agents import hearts
from tonglands.agents.actions import _birth
from tonglands.agents.character import anger_at, feelings, mood, wronged
from tonglands.agents.genome import founder as genes
from tonglands.agents.hearts import FOND, LOVES, fondness
from tonglands.agents.system import die
from tonglands.config import load
from tonglands.protocol import agent_detail, agents_summary

CC = load()["character"]
CALM = {"deer.enabled": False, "wolves.enabled": False}
says = lambda w, a: [words for m, words in feelings(w, a) if m != "lonely"]


def gift(w, e, a, b, times=1):
    for _ in range(times):
        a.wood = 1
        do(w, e, a, "give", b.id, text="wood")
        b.wood = 0


def fond(w, a, of, level, why="they gave you something", seen=0):
    a.fond[of] = {"level": level, "tick": w.tick, "why": why, "weight": 0.1, "seen": w.tick - seen}


def test_the_same_kindness_moves_the_warm_hearted_much_more_than_the_reserved():
    level = {}
    for name, traits in {"warm": {"warmth": 1.0}, "average": {}, "reserved": {"warmth": 0.0}, "mistrustful": {"trust": 0.0}}.items():
        a, b = being("A", 30), being("B", 31, **traits)
        w, e = scene(a, b, **CALM)
        gift(w, e, a, b, 4)
        level[name] = fondness(w, b, "A")
    assert level["warm"] > 0.55 and FOND < level["average"] < level["warm"] and level["reserved"] < FOND / 2 and level["mistrustful"] < level["average"]


def test_it_grows_slowly_by_time_together_and_is_not_the_same_on_both_sides():
    a, b = being("A", 30, warmth=1.0), being("B", 32, warmth=0.0)
    w, e = scene(a, b, **CALM)
    for _ in range(5 * 48):  # five days, asked every ten ticks
        w.tick += 10
        hearts.live(w, a, 10)
        hearts.live(w, b, 10)
    assert 0.25 < fondness(w, a, "B") < LOVES and fondness(w, b, "A") < 0.15
    assert "you are fond of B: you have spent much time together" in says(w, a) or fondness(w, a, "B") < FOND
    assert agent_detail(w, "B")["bonds"] == []


def test_food_in_need_counts_far_more_than_a_present():
    level = {}
    for energy in (8000, 1000):
        a, b = being("A", 30), being("B", 31)
        w, e = scene(a, b, **CALM)
        b.energy, a.carrying = energy, [{"kind": "berries", "food": 0.5}]
        do(w, e, a, "give", "B", text="berries")
        level[energy] = fondness(w, b, "A")
    assert level[1000] > 2.5 * level[8000]
    assert b.fond["A"]["why"] == "A gave you food when you were starving" and "you are happy: A gave you berries when you were starving" in says(w, b)


def test_being_wronged_by_somebody_one_is_fond_of_hurts_more_and_breaks_it():
    a, b = being("A", 30), being("B", 31)
    w, _ = scene(a, b, **CALM)
    wronged(w, a, "B", "B attacked you", 0.8)
    from_a_stranger = anger_at(w, a, "B")
    a.anger.clear()
    fond(w, a, "B", 0.8)
    wronged(w, a, "B", "B attacked you", 0.8)
    assert anger_at(w, a, "B") > from_a_stranger or from_a_stranger == 1.0
    assert "B attacked you, and you were fond of B" in says(w, a)[0] and fondness(w, a, "B") < FOND
    before = fondness(w, a, "B")
    hearts.good(w, a, "B", "gave")
    assert fondness(w, a, "B") - before < 0.05  # the angry aren't moved by a present


def test_one_can_be_fond_of_somebody_and_angry_with_them():
    a, b = being("A", 30), being("B", 31)
    w, _ = scene(a, b, **CALM)
    fond(w, a, "B", 0.95)
    wronged(w, a, "B", "they took food from your field", 0.45)
    assert [m for m, _ in feelings(w, a)] == ["angry", "fond"]


def test_it_misses_whom_it_has_not_seen_for_long_even_if_they_are_dead():
    a, b = being("A", 30), being("B", 60)
    w, e = scene(a, b, **CALM)
    w.tick = 5000
    fond(w, a, "B", 0.6, seen=300)
    a.company = w.tick  # somebody else is there: it isn't lonely besides
    assert not says(w, a) and not hearts.misses_somebody(w, a) and mood(w, a) == ""
    fond(w, a, "B", 0.6, seen=960)
    assert says(w, a) == [f"you miss B: you haven't seen B for {round(960 / w.cfg['time']['day_ticks'], 1)} days"] and mood(w, a) == "lonely"
    a.joy = {"level": 0.6, "tick": w.tick, "why": "you are in good company"}
    assert mood(w, a) == "happy"  # what lasts for days shows only when nothing else does
    a.joy = None
    die(w, e, b, "old age")  # far away: it doesn't know
    hearts.live(w, a, 10)
    assert "miss B" in says(w, a)[0] and not a.mourned
    b.x = 33  # it comes by and sees the body
    hearts.live(w, a, 10)
    assert says(w, a) == ["you are grieving: B, whom you were fond of, is dead"] and mood(w, a) == "sad"
    w.tick += int(6 * CC["grief_lasts"])
    assert not says(w, a)


def test_whoever_sees_somebody_they_love_die_grieves_and_strangers_do_not():
    a, b, c = being("A", 30), being("B", 31), being("C", 32)
    w, e = scene(a, b, c, **CALM)
    fond(w, a, "B", 0.9)
    die(w, e, b, "starved")
    assert says(w, a) == ["you are grieving: B, whom you loved, is dead"] and not says(w, c)
    assert agents_summary(w)[0]["mood"] == "sad"


def test_seeing_somebody_again_makes_happy():
    a, b = being("A", 30), being("B", 31)
    w, _ = scene(a, b, **CALM)
    w.tick = 5000
    fond(w, a, "B", 0.6, seen=960)
    hearts.live(w, a, 10)
    assert says(w, a)[0].startswith("you are happy: you see B again after") and mood(w, a) == "happy"
    assert "miss" not in " ".join(says(w, a))


@pytest.mark.parametrize("trait, happens", [
    ("curiosity", lambda w, a: hearts.cheered(w, a, "x", 0.5, "curiosity")),
    ("pride", lambda w, a: hearts.first(w, a, "fish", "x")),
    ("generosity", lambda w, a: hearts.given(w, a, w.agents["B"], "wood", False)),
])
def test_what_makes_happy_depends_on_who_one_is(trait, happens):
    joy = {}
    for level in (0.0, 1.0):
        a = being("A", 30, **{trait: level})
        w, _ = scene(a, being("B", 31), **CALM)
        happens(w, a)
        joy[level] = hearts.joy(w, a)
    assert joy[1.0] > 3 * joy[0.0] and joy[0.0] < hearts.HAPPY <= joy[1.0]


def test_happiness_passes_and_a_first_time_comes_only_once():
    a = being("A", 30, pride=1.0)
    w, _ = scene(a, **CALM)
    hearts.first(w, a, "fish", "you have caught your first fish")
    assert says(w, a) == ["you are overjoyed: you have caught your first fish"]
    w.tick += 4 * CC["joy_lasts"]
    a.company = w.tick
    hearts.first(w, a, "fish", "you have caught your first fish")
    assert not says(w, a) and mood(w, a) == ""


def test_a_family_is_fond_of_each_other_from_the_start_and_a_birth_is_a_joy():
    a, b = being("A", 30, warmth=0.8), being("B", 31)
    w, e = scene(a, b, **CALM)
    for p in (a, b):
        p.genome = genes(w.cfg, w.rng)
    child, _ = _birth(w, e, [a, b], (30, 31), "Pip")
    assert fondness(w, a, child.id) >= FOND and fondness(w, child, "A") > 0.2 and fondness(w, a, "B") > 0
    assert f"you are overjoyed: your child {child.id} is born" in says(w, a)


def test_an_attack_on_somebody_one_is_fond_of_makes_angry():
    a, b, c = being("A", 30), being("B", 31), being("C", 32)
    w, e = scene(a, b, c, **CALM)
    fond(w, c, "B", 0.7)
    do(w, e, a, "attack", "B")
    assert any("A attacked B, whom you are fond of" in s for s in says(w, c))


def test_no_more_than_three_feelings_are_told_and_nobody_is_told_what_others_feel():
    a = being("A", 30)
    others = [being(i, 31 + n) for n, i in enumerate("BCDEF")]
    w, _ = scene(a, *others, **CALM)
    for o in others:
        fond(w, a, o.id, 0.9)
    hearts.cheered(w, a, "x", 0.9)
    wronged(w, a, "F", "B attacked you", 0.8)
    assert len(says(w, a)) == 3
    b = agent_detail(w, "A")["bonds"]
    assert {x["id"]: x.get("fond") for x in b}["B"] == "loves"
    assert "A" not in str(says(w, others[0]))


def test_it_can_be_switched_off_a_person_is_left_alone_and_a_save_keeps_it(tmp_path):
    a, b = being("A", 30, warmth=1.0), being("B", 31)
    w, e = scene(b, a, **{**CALM, "character.affection": False})
    gift(w, e, b, a, 5)
    assert not a.fond and not says(w, a)
    w.cfg["character"]["affection"] = True
    b.human = True
    gift(w, e, a, b, 5)
    assert not b.fond and a.fond  # who gives grows fond as well
    fond(w, a, "B", 0.8)
    saves.write(tmp_path / "s.npz", *saves.snapshot(e, "s"))
    assert fondness(w, saves.read(tmp_path / "s.npz", load()).world.agents["A"], "B") == pytest.approx(0.8)


# ---------- a death ----------

def knows(a, b, ticks=240):
    a.known[b.id] = ticks


@pytest.mark.parametrize("warmth, stranger, known", [(1.0, "shaken", "deeply shaken"), (0.5, "", "shaken"), (0.2, "", "shaken"), (0.0, "", "")])
def test_how_much_a_death_shakes_one_depends_on_warmth_and_on_how_well_one_knew_them(warmth, stranger, known):
    for ticks, expected in ((0, stranger), (240, known)):
        a, b = being("A", 30, warmth=warmth), being("B", 31)
        w, e = scene(a, b, **CALM)
        knows(a, b, ticks)
        die(w, e, b, "starved")
        assert says(w, a) == ([f"you are {expected}: B{', whom you knew,' if ticks else ''} died in front of you"] if expected else [])
        assert (mood(w, a) == "sad") == bool(expected) and a.wake and "B has died near you" in a.wake_reasons


def test_it_passes_within_a_day_and_whoever_one_is_angry_with_moves_one_less():
    a, b, c = being("A", 30, warmth=0.8), being("B", 31), being("C", 32, warmth=0.8)
    w, e = scene(a, b, c, **CALM)
    knows(a, b), knows(c, b)
    c.anger["B"] = {"level": 0.8, "tick": w.tick, "why": "x"}
    die(w, e, b, "starved")
    assert "shaken" in says(w, a)[0] and not says(w, c)
    w.tick += int(3 * CC["shaken_lasts"])
    assert not says(w, a) and mood(w, a) == ""


def test_one_is_told_who_they_were_but_not_what_they_leave():
    a, b = being("A", 30), being("B", 31)
    w, e = scene(a, b, **CALM)
    a.parents, b.children, b.wood = ["B"], ["A"], 3
    a.bonds["B"] = {"gave": 2, "taught": 1, "child": 1}
    die(w, e, b, "starved")
    told = a.results[-1]
    assert told.endswith("B was your parent. B had a child with you, gave you something twice, taught you something.") and "you see B die (starvation); B lived" in told
    assert "wood" not in told and any(t["kind"] == "wood" for t in w.lying.values())


def test_whoever_slept_through_it_finds_the_body_once():
    a, b, c = being("A", 30, warmth=0.9), being("B", 31), being("C", 60)
    w, e = scene(a, b, c, **CALM)
    knows(a, b)
    hearts.look_for_dead(w, a)
    a.sleeping_until = 10**6
    die(w, e, b, "poisoned by mushrooms")
    w.tick += 10
    hearts.look_for_dead(w, a)
    assert not a.results
    a.sleeping_until = 0
    for _ in range(3):
        w.tick += 10
        hearts.look_for_dead(w, a)
        hearts.look_for_dead(w, c)
    assert [r.split(": ", 1)[1].split(";")[0] for r in a.results] == ["you find B dead (poison)"] and says(w, a) == ["you are shaken: you have found B, whom you knew, dead"]
    assert a.wake_reasons[-1] == "you have found B dead" and not c.results  # far away


def test_who_has_seen_it_does_not_find_it_again_and_old_bodies_are_nothing_new():
    a, b = being("A", 30), being("B", 31)
    w, e = scene(a, b, **CALM)
    die(w, e, b, "starved")
    w.tick += 10
    hearts.look_for_dead(w, a)
    assert sum("B" in r for r in a.results) == 1
    late = being("L", 30)
    w.agents["L"] = late  # born, or loaded from an old save
    hearts.look_for_dead(w, late)
    w.tick += 10
    hearts.look_for_dead(w, late)
    assert not late.results and late.seen_dead == ["B"]


def test_a_killing_frightens_the_timid_unless_the_attack_already_has():
    from tonglands.agents.character import fear, frightened
    level = {}
    for name, courage, before in (("timid", 0.0, False), ("brave", 1.0, False), ("saw", 0.0, True)):
        a, b = being("A", 30, courage=courage), being("B", 31)
        w, e = scene(a, b, **CALM)
        if before:
            frightened(w, a, "C attacked B", 0.35)
        die(w, e, b, "killed by C")
        level[name] = fear(w, a), a.fright["why"]
    assert level["timid"][0] > 0.6 and level["brave"][0] < 0.1 and level["saw"] == (pytest.approx(0.35 * 1.35, abs=0.01), "C attacked B")


def test_without_feelings_one_is_still_told(tmp_path):
    a, b = being("A", 30, warmth=1.0), being("B", 31)
    w, e = scene(a, b, **CALM, **{"character.affection": False})
    die(w, e, b, "starved")
    assert "you see B die" in a.results[-1] and not says(w, a) and a.shaken is None
    saves.write(tmp_path / "s.npz", *saves.snapshot(e, "s"))
    assert saves.read(tmp_path / "s.npz", w.cfg).world.agents["A"].seen_dead == ["B"]

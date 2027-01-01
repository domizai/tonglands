"""Being awake makes tired, being tired weakens, and only sleep helps."""

import pytest
from test_deer import being, do, scene

from tonglands import saves
from tonglands.agents import avatar, tiredness
from tonglands.agents.body import ability, aged
from tonglands.agents.perception import perceive
from tonglands.agents.tiredness import alert, ticks_to_rest, word
from tonglands.config import load

HOUR = 10  # ticks


def hours(w, e, n):
    for _ in range(round(n * HOUR)):
        e.step()


def quiet(*agents, **over):
    w, e = scene(*agents, **{"agents.metabolism": 0.0, "agents.cold_cost": 0.0, "wolves.enabled": False, "agents.steal": True, **over})
    for a in agents:
        a.wake = False
        a.idle_since = 10**9
    return w, e


def test_it_builds_up_and_a_night_makes_up_for_two_days():
    a = being("A", 50)
    w, e = quiet(a)
    assert load()["time"]["ticks_per_hour"] == HOUR
    hours(w, e, 41)
    assert a.tired == pytest.approx(41, abs=0.2) and ticks_to_rest(w, a) == pytest.approx(7 * HOUR, abs=2)
    do(w, e, a, "sleep")
    hours(w, e, 6.9)
    assert a.is_sleeping(w.tick) and a.tired < 1.2
    hours(w, e, 0.3)
    assert not a.is_sleeping(w.tick) and word(w, a) == "rested"


def test_it_weakens_step_by_step_and_is_not_taken_for_age():
    a = being("A", 50)
    w, _ = quiet(a)
    left = []
    for a.tired in (0, 30, 36, 42, 51, 60):
        left.append(alert(w, a))
        assert ability(w, a, "speed") == pytest.approx(aged(w, a, "speed") * left[-1]) and ability(w, a, "sight") <= aged(w, a, "sight")
    assert left == pytest.approx([1, 1, 0.925, 0.85, 0.725, 0.6])


def test_an_old_story_of_ageing_does_not_come_up_at_bedtime():
    a = being("A", 50)
    w, e = quiet(a)
    hours(w, e, 35)
    assert not any("used to" in r for r in a.results) and any("you are getting tired" in r for r in a.results)


def test_whoever_stays_awake_too_long_drops_where_they_are_and_voices_do_not_wake_them():
    a, b = being("A", 50), being("B", 51)
    w, e = quiet(a, b, **{"agents.attack_chance": 5.0})
    a.tired = 59.9
    hours(w, e, 0.3)
    assert a.is_sleeping(w.tick) and any("fall asleep where you are" in r for r in a.results) and any(ev["kind"] == "dropped" for ev in e.events)
    do(w, e, b, "say", text="A, wake up!")
    assert a.is_sleeping(w.tick) and a.heard  # it will know of it later
    do(w, e, b, "attack", "A")
    assert not a.is_sleeping(w.tick)  # a blow wakes anybody
    a.sleeping_until, a.tired = w.tick + 50, 10.0
    do(w, e, b, "say", text="A, good morning!")
    assert not a.is_sleeping(w.tick)


def test_they_are_told_plainly():
    a = being("A", 50)
    w, _ = quiet(a)
    says = lambda: " | ".join(perceive(w, a)[0]["self"]["situation"])
    assert "you are well rested: sleep does nothing for you now" in says()
    a.tired = 10
    assert "rested" not in says() and "tired" not in says()
    a.tired = 32
    assert "you are tired: you walk slower" in says()
    a.tired = 57.2
    assert "you fall asleep in about 3 hours, wherever you are then" in says()


def test_it_can_be_switched_off():
    a = being("A", 50)
    w, e = quiet(a, **{"tiredness.enabled": False})
    a.tired = 25
    hours(w, e, 1)
    assert a.tired == 0 and not any("rested" in s for s in perceive(w, a)[0]["self"]["situation"])


def test_the_avatar_gets_tired_too():
    w, e = quiet(being("A", 60))
    avatar.enter(w, e, "Robin", 50, 50)
    me = w.agents["Robin"]
    me.tired = 59.95
    hours(w, e, 0.3)
    assert me.is_sleeping(w.tick) and avatar.state(w)["tired"] == "exhausted"
    assert avatar.command(w, e, {"do": "say", "text": "Hello?"}) == "you are asleep"
    me.tired = 12  # no longer exhausted, but it sleeps on, like everybody
    assert avatar.command(w, e, {"do": "say", "text": "Hello?"}) == "you are asleep"
    me.sleeping_until = w.tick
    assert avatar.command(w, e, {"do": "say", "text": "Hello?"}) is None and tiredness.word(w, me) == "awake"


def test_one_can_have_them_sleep_every_day_again():
    a = being("A", 50)
    w, _ = quiet(a, **{"tiredness.cycle": 24, "tiredness.tired_after": 14, "tiredness.exhausted_after": 20, "tiredness.drops_after": 30})
    a.tired = 17
    assert word(w, a) == "tired" and ticks_to_rest(w, a) == pytest.approx(7 * HOUR, abs=2)


def test_beings_in_older_saves_sleep_as_rarely_unless_somebody_had_changed_it(tmp_path):
    for own, tired_after in ((14, 30), (18, 18)):
        w, e = quiet(being("A", 50))
        now = load()
        w.cfg["tiredness"].update(tired_after=own, exhausted_after=20, drops_after=30)
        del w.cfg["tiredness"]["cycle"]
        saves.write(tmp_path / "old.npz", *saves.snapshot(e, "old"))
        tc = saves.read(tmp_path / "old.npz", now).world.cfg["tiredness"]
        assert (tc["cycle"], tc["tired_after"], tc["exhausted_after"], tc["drops_after"]) == (48, tired_after, 42, 60)

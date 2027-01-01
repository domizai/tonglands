"""When something is at stake for a being, so that it may think for longer."""

import re
from pathlib import Path

import pytest
from test_deer import being, scene

from tonglands.agents import stakes
from tonglands.agents.perception import perceive
from tonglands.systems.wolves import Wolf


def stake(w, a):
    return stakes.at_stake(w, a, perceive(w, a)[0])


def test_nothing_is_at_stake_on_a_quiet_day_even_with_snarls_in_the_distance():
    a, b = being("Ann", energy=9000), being("Bob", x=51)
    w, e = scene(a, b)
    assert stake(w, a) == ""
    a.wake_up("someone speaks")
    a.wake_up("you have learned about fire")
    a.wake_up("Bob attacks mellow3")
    far = int(w.cfg["minds"]["stake_near"]) + 1
    w.wolves["snarl1"] = Wolf(1, 50 + far, 50, 1, 0, 10**6)
    assert "snarl1" in {s["id"] for s in perceive(w, a)[0]["seen"]} and stake(w, a) == ""
    w.wolves["snarl1"].x -= 1
    assert stake(w, a) == "a Snarl is close"
    w.wolves["snarl1"].died = w.tick  # meat
    assert stake(w, a) == ""


def test_hunger_cold_and_fire_are():
    a = being(energy=9000)
    w, e = scene(a)
    w.temperature[:] = 4  # chilly, no more
    assert stake(w, a) == ""
    w.temperature[:] = -8
    assert stake(w, a) == "it is freezing"
    a.energy = 150
    assert stake(w, a) == "it is starving"  # that comes first
    w.burning[50, 53] = 5
    assert stake(w, a) == "a wildfire is close"


@pytest.mark.parametrize("why, words", [
    ("someone attacks you and misses", "it is attacked"), ("a Snarl attacks you", "it is attacked"), ("Snarls are after you", "Snarls are after it"),
    ("huge1 strikes at you", "the monster strikes at it"), ("huge1 strikes someone near you", "somebody near it is attacked"), ("huge2 is close to you", "the monster is close"),
    ("someone offers you a trade", "it is offered a trade"), ("someone wants to have a child with you", "somebody wants a child with it"), ("Bob calls for help", "somebody calls for help"),
    ("someone takes from your pot", "something is taken from it"),
])
def test_so_is_what_has_just_happened(why, words):
    a = being(energy=9000)
    w, e = scene(a)
    a.wake_up("time passes")
    a.wake_up(why)
    assert stake(w, a) == words


def test_every_event_is_one_that_there_is():
    """The words with which beings are woken are looked for in the code itself: if they change there, this must too."""
    source = Path(stakes.__file__).parents[1]
    woken = [m for f in source.rglob("*.py") for line in f.read_text(encoding="utf-8").splitlines() if "wake_up(" in line for m in re.findall(r'"((?:[^"\\\\]|\\\\.)+)"', line)]
    woken += [m for f in source.rglob("*.py") for m in re.findall(r'wake_up\(f"([^"]+)"', f.read_text(encoding="utf-8"))]
    woken = [re.sub(r"\{LOOKS\}", "something huge", t) for t in woken]
    for what, _ in stakes.DANGERS + stakes.MATTERS:
        for part in what.split("|") if "(" not in what else [what]:
            assert any(re.search(part, t) for t in woken), part

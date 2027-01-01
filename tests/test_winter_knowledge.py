"""Some know that winter comes, others how to make a pot; only together it helps."""

import pytest

from tonglands.agents.body import Agent, populate
from tonglands.agents.knowledge import _pottery, _winter, all_of, bare_days, deal, known, live_through_winter
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS, seasons
from tonglands.terrain import generate


def scene(*beings, **over):
    w = generate(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "deer.enabled": False, "wolves.enabled": False, **over}))
    w.agents = {a.id: a for a in beings}
    return w


def being(id="Ann", x=20, **kw):
    return Agent(**{"id": id, "x": x, "y": 20, "energy": 8000, "wake": False, **kw})


def test_neither_half_gives_the_other_away():
    cfg = load()
    how, why = _pottery(cfg), _winter(cfg)
    assert "clay" in how and "campfire" in how and not any(w in how.lower() for w in ("winter", "store", "supplies", "starve"))
    assert "nothing grows" in why and "clay pots, which some beings know how to make" in why and "dig" not in why and "campfire" not in why
    assert "The year has 8 days" in why and "about 3 days" in why
    assert "winter" not in all_of(load(overrides={"year.days": 0}))


def test_how_long_nothing_hangs_on_the_plants_is_as_it_is_in_the_world():
    w = scene()
    w.elev[:], w.belts, w.warmer = 0.0, 0.0, 0.0
    bare = 0
    for k in range(800):
        w.year_shift = k / 100
        bare += seasons.leaves(w).mean() < 0.5
    assert bare / 100 == pytest.approx(bare_days(w.cfg), abs=0.1)


def test_only_who_knows_the_year_counts_the_days():
    ann, bob = being(knows=["winter"]), being("Bob", 22, knows=["pottery"])
    w = scene(ann, bob)
    says = lambda a: perceive(w, a)[0]["world"].get("winter")
    seasons.turn_to(w, 4)
    assert says(ann) == "begins in about 4 days" and says(bob) is None and "summer" in perceive(w, bob)[0]["world"]["season"]
    seasons.turn_to(w, 7)
    assert says(ann) == "begins in about 1 day"
    seasons.turn_to(w, 8)
    assert says(ann) == "it is winter, for about 2 days more"
    assert "nothing grows" in system_prompt(w.cfg, set(), ["winter"]) and "about winter" not in system_prompt(w.cfg, set(), ["winter"])


@pytest.mark.parametrize("n", [1, 2, 3, 6, 12])
def test_whoever_begins_nobody_knows_both(n):
    for seed in range(5):
        cfg = load(overrides={"world.seed": seed})
        beings = [being(f"B{i}") for i in range(n)]
        deal(cfg, beings)
        assert not any({"winter", "pottery"} <= set(a.knows) for a in beings)
        assert sum("winter" in a.knows for a in beings) == max(1, round(n * 0.33)) and sum("pottery" in a.knows for a in beings) == (max(1, round(n * 0.17)) if n > 1 else 0)


def test_who_has_lived_through_a_winter_knows_it():
    w = scene()
    day = int(w.cfg["time"]["day_ticks"])
    old, new, gone = being(knows=[], born=-9000), being("New", 22, knows=[]), being("Gone", 24, knows=[], born=-9000, alive=False)
    w.agents = {a.id: a for a in (old, new, gone)}
    e = Engine(w, SYSTEMS)
    seasons.turn_to(w, 1)
    new.born = w.tick
    for _ in range(day + 5):
        w.tick += 1
        live_through_winter(w, e)
    assert "winter" in old.knows and "winter" not in new.knows and "winter" not in gone.knows
    assert sum("you have lived through a winter" in r for r in old.results) == 1

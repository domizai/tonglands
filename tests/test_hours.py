"""Lengths of time are in hours and days in the config, and rates per hour or day; in the program both are in ticks."""

import re

import pytest

from tonglands import config, saves, tuning
from tonglands.agents.body import Agent
from tonglands.config import DAYS, LENGTHS, RATES, ROOT, load
from tonglands.engine import Engine
from tonglands.host import Host, fresh_world, set_own
from tonglands.systems import SYSTEMS
from tonglands.systems.clock import keeping_time

REAL = ROOT / "config" / "default.toml"
SMALL = {"world.width": 32, "world.height": 32, "climate.settle_days": 0.0}


def test_the_config_has_every_length_in_hours_or_days():
    cfg = load(REAL)
    a_day = cfg["time"]["day_ticks"]
    assert a_day == 24 * cfg["time"]["ticks_per_hour"]
    for section, names in LENGTHS.items():
        for name, (written, unit) in names.items():
            if section == "avatar":
                continue
            told = cfg["lengths"][section][name]
            assert config._table(cfg, section)[name] == (max(1, round(told * a_day / (1 if unit == DAYS else 24))) if told else 0), (section, name)
            assert written == name or written not in config._table(cfg, section)


def test_with_twice_the_ticks_everything_lasts_as_long_in_days():
    usual, fine = load(REAL, {"time.ticks_per_hour": 20}), load(REAL, {"time.ticks_per_hour": 40})
    for section, names in LENGTHS.items():
        for name in names:
            if name in (a := config._table(usual, section) or {}):
                assert config._table(fine, section)[name] == pytest.approx(2 * a[name], abs=1), (section, name)
    assert fine["agents"]["sleep_ticks"] == 2 * usual["agents"]["sleep_ticks"] and fine["ablaze"]["cost"] == usual["ablaze"]["cost"]  # to burn goes by ticks


def test_a_file_from_before_has_ticks_and_means_the_same(tmp_path):
    now = load(REAL)
    old = tmp_path / "old.toml"
    old.write_text(f'[time]\nminutes_per_tick = 3\nstart = 6\n[agents]\nlesson_ticks = 100\n[life]\ncorpse_ticks = 1200\n[genes.lifespan]\nmean = 5760\n[spear]\nlasts = 0\n')
    cfg = load(old)
    assert cfg["time"] == {"start": 6, "ticks_per_hour": 20, "day_ticks": 480}
    assert (cfg["agents"]["lesson_ticks"], cfg["life"]["corpse_ticks"], cfg["genes"]["lifespan"]["mean"], cfg["spear"]["lasts"]) == (100, 1200, 5760, 0)
    assert cfg["lengths"] == {"agents": {"lesson_ticks": 5}, "life": {"corpse_ticks": 2.5}, "genes.lifespan": {"mean": 12}, "spear": {"lasts": 0}}
    (tmp_path / "new.toml").write_text(tuning.to_toml(now))
    text = (tmp_path / "new.toml").read_text()
    assert load(tmp_path / "new.toml") == now and "lesson_takes = " in text and "lengths" not in text and not re.search(r"^(lesson_ticks|day_ticks) =", text, re.M)


def test_a_save_from_before_keeps_its_lengths_and_the_ticks_it_had(tmp_path):
    e = Engine(fresh_world(load(overrides=SMALL)), SYSTEMS)
    info, state, arrays = saves.snapshot(e, "old")
    cfg = state["world"]["cfg"]
    cfg = cfg if "time" in cfg else cfg["v"]
    del cfg["lengths"], cfg["time"]["ticks_per_hour"]
    cfg["time"].update(minutes_per_tick=1.2, day_ticks=1200)
    cfg["life"]["cooldown"] = 600
    del cfg["wolves"]["calm_ticks"]  # there wasn't such a thing then
    saves.write(tmp_path / "old.npz", info, state, arrays)
    now = load()
    back = saves.read(tmp_path / "old.npz", now).world.cfg
    assert back["time"]["ticks_per_hour"] == 50 and back["life"]["cooldown"] == 600 and back["lengths"]["life"]["cooldown"] == 12
    assert back["lengths"]["wolves"]["calm_ticks"] == now["lengths"]["wolves"]["calm_ticks"] and back["wolves"]["calm_ticks"] == 5 * now["wolves"]["calm_ticks"]


def test_when_the_ticks_change_everybody_stays_as_old_as_they_are():
    w = fresh_world(load(overrides=SMALL))
    a = Agent(id="A", x=1, y=1, energy=5000, born=w.tick - 480, genome={"lifespan": 2400, "patience": 50}, last_birth=w.tick - 240)
    b = Agent(id="B", x=2, y=2, energy=5000, born=w.tick, genome={"lifespan": 1200, "patience": 10})
    w.agents = {"A": a, "B": b}
    day = lambda: w.cfg["time"]["day_ticks"]
    was = [(m.born, m.lifespan, m) for m in w.deer.values()]
    assert day() == 240
    keeping_time(w, lambda: tuning.apply(w.cfg, "time", "ticks_per_hour", 20))
    assert day() == 480 and a.age(w) == 960 and a.genome == {"lifespan": 4800, "patience": 100} and w.tick - a.last_birth == 480
    assert b.age(w) == 0 and b.last_birth == -10**9  # never is never
    assert all(m.lifespan == 2 * life and w.tick - m.born == 2 * (w.tick - born) for born, life, m in was)


def test_tuning_shows_hours_and_days():
    cfg, base = load(), load()
    told = lambda key: next(p for p in tuning.describe(cfg, base)["params"] if p["key"] == key)
    assert told("lesson_ticks")["label"].endswith("(hours)") and told("lesson_ticks")["value"] == base["lengths"]["agents"]["lesson_ticks"]
    assert tuning.apply(cfg, "agents", "lesson_ticks", 2.5) and cfg["agents"]["lesson_ticks"] == 25 and told("lesson_ticks")["value"] == 2.5
    config.derive(cfg)
    assert cfg["agents"]["lesson_ticks"] == 25  # it stays
    tuning.defaults(cfg, base)
    assert cfg == base


def test_ones_own_lifespan_is_in_days_as_well(tmp_path):
    e = Engine(fresh_world(load(overrides=SMALL)), SYSTEMS)
    file = tmp_path / "mine.toml"
    file.write_text(tuning.to_toml(load()) + "\n[avatar]\nlifespan = 3\n" if "[avatar]" not in tuning.to_toml(load()) else tuning.to_toml(load()).replace("[avatar]", "[avatar]\nlifespan = 3"))
    assert set_own(Host(e, config=file)) is None
    assert e.world.cfg["avatar"]["lifespan"] == 3 * e.world.cfg["time"]["day_ticks"]
    file.write_text(file.read_text().replace("lifespan = 3\n", "speed = 5\n", 1))
    assert set_own(Host(e, config=file)) is None and e.world.cfg["avatar"] == {"speed": 0.5}


def test_rates_are_per_hour_or_day_however_many_ticks_that_is():
    cfgs = {n: load(REAL, {"time.ticks_per_hour": n}) for n in (10, 20, 40)}
    for section, names in RATES.items():
        for name, (unit, per) in names.items():
            if section == "avatar":
                continue
            told = {n: config._table(c, section)[name] / per * (24 * n if unit == DAYS else n) for n, c in cfgs.items()}
            assert told[10] == pytest.approx(told[20]) == pytest.approx(told[40]) == pytest.approx(cfgs[20]["rates"][section][name]), (section, name)


def test_a_day_costs_as_much_energy_and_a_walk_as_long_whatever_a_tick_is():
    def a_day(n):
        w = fresh_world(load(overrides={**SMALL, "time.ticks_per_hour": n, "agents.count": 1, "deer.enabled": False, "wolves.enabled": False, "weather.lightning_per_day": 0.0, "climate.base_temp": 25.0, "agents.metabolism": 2.0 / n, "genes.speed.mean": 5.0 / n}))
        a = next(iter(w.agents.values()))
        a.wake, a.tired, a.genome = False, 0.0, {**a.genome, "speed": 5.0 / n}
        e, before = Engine(w, SYSTEMS), a.energy
        for _ in range(8 * n):
            e.step()
        return before - a.energy

    few, many = a_day(10), a_day(40)
    assert few > 0 and many == pytest.approx(few, rel=0.02)


def test_what_somebody_can_do_changes_with_the_ticks():
    w = fresh_world(load(overrides=SMALL))
    a = next(iter(w.agents.values()))
    a.genome = {**a.genome, "speed": 1.0}
    a.noticed = {"sight": 20, "speed": 0.8}
    age = w.age.copy()
    keeping_time(w, lambda: tuning.apply(w.cfg, "time", "ticks_per_hour", 20))
    assert a.genome["speed"] == 0.5 and a.noticed["speed"] == 0.4  # as many cells an hour
    assert w.age == pytest.approx(2 * age)  # and the plants are as many days old


def test_tuning_shows_rates_as_the_config_does():
    cfg, base = load(), load()
    told = lambda key: next(p for p in tuning.describe(cfg, base)["params"] if (p["section"], p["key"]) == key)
    for section, key, label, low, high, _ in tuning.TUNABLE:
        if tuning._timed(section, key):
            assert low <= load(REAL)[tuning._timed(section, key)][section][key] <= high, (section, key)  # the slider reaches it
            assert "tick" not in label, label
    assert tuning.apply(cfg, "agents", "metabolism", 5) and cfg["agents"]["metabolism"] == 5 / cfg["time"]["ticks_per_hour"] and told(("agents", "metabolism"))["value"] == 5

"""Kinds of landscape: the seed picks one, and each is what its name says."""

from collections import Counter

import numpy as np

from tonglands.agents.body import populate
from tonglands.config import load
from tonglands.landscapes import kind_of, settings, shaped
from tonglands.materials import Mat, Veg
from tonglands.protocol import meta
from tonglands.server import fresh_world
from tonglands.terrain import generate

CFG = load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0})


def seeded(seed, **over):
    return {**CFG, "world": {**CFG["world"], "seed": seed, **over}}


def measure(kind):
    """Averages over a few worlds of a kind."""
    rows = []
    for seed in range(6):
        w = generate(seeded(seed), 12, kind)
        land = w.water <= 0.05
        rows.append({
            "relief": np.ptp(np.percentile(w.elev, [2, 98])), "water": (~land).mean(), "trees": np.isin(w.veg, [Veg.TREE, Veg.FRUIT_TREE]).mean(),
            "sand": (w.surface_material() == Mat.SAND)[land].mean(), "rock": (w.surface_material() == Mat.STONE).mean(), "grain": (w.veg == Veg.GRAIN).mean(),
            "warm": w.temperature.mean(), "dry": w.evaporation,
        })
    return {k: float(np.mean([r[k] for r in rows])) for k in rows[0]}


def test_the_seed_picks_the_kind_the_same_at_any_size_and_all_of_them_come_up():
    kinds = Counter(kind_of(seeded(s)) for s in range(800))
    assert set(kinds) == set(CFG["landscapes"]) and min(kinds.values()) > 60
    assert all(kind_of(seeded(s)) == kind_of(seeded(s, width=256, height=256)) for s in range(20))
    rare = {**seeded(1), "landscapes": {"a": {"weight": 0.0}, "b": {}}}
    assert {kind_of({**rare, "world": {"seed": s}}) for s in range(50)} == {"b"}
    assert kind_of({**seeded(1), "landscapes": {}}) == ""


def test_every_kind_is_what_its_name_says():
    is_ = {kind: measure(kind) for kind in CFG["landscapes"]}
    most = lambda what: max(is_, key=lambda k: is_[k][what])
    least = lambda what: min(is_, key=lambda k: is_[k][what])
    assert (most("relief"), least("relief"), most("water"), most("trees"), most("sand"), most("rock"), most("warm")) == ("mountains", "plains", "lakes", "forest", "desert", "mountains", "desert")
    assert is_["desert"]["sand"] > 0.4 and is_["forest"]["trees"] > 0.3 and is_["mountains"]["relief"] > 3 * is_["plains"]["relief"]
    assert is_["steppe"]["trees"] < is_["hills"]["trees"] and is_["steppe"]["dry"] < is_["hills"]["dry"] and is_["plains"]["grain"] > is_["hills"]["grain"]


def test_six_find_a_place_and_something_to_eat_in_every_kind():
    for kind in CFG["landscapes"]:
        for seed in range(5):
            w = generate(seeded(seed), 12, kind)
            populate(w)
            assert len(w.agents) == 6 and w.food.sum() > 8, (kind, seed)


def test_a_new_world_has_its_kind_and_keeps_the_settings_of_the_config():
    before = {s: dict(CFG[s]) for s in ("terrain", "vegetation", "rivers", "climate")}
    seed = next(s for s in range(100) if kind_of(seeded(s)) == "desert")
    w = fresh_world(seeded(seed))
    assert w.landscape == meta(w)["landscape"] == "desert" and w.warmer == 6
    again = fresh_world(w.cfg)  # as "Reset" does: the settings mustn't add up
    assert (again.elev == w.elev).all() and again.warmer == 6
    assert before == {s: dict(w.cfg[s]) for s in before}
    assert settings(CFG, "no such")[:3] == (CFG["terrain"], CFG["vegetation"], CFG["rivers"])


def test_shapes_keep_the_mean_height_and_spread():
    n = np.random.default_rng(1).normal(0.5, 0.1, (64, 64)).astype(np.float32)
    assert shaped(n, "hills") is n
    for form in ("ridges", "valley"):
        m = shaped(n, form)
        assert abs(m.mean() - n.mean()) < 1e-3 and abs(m.std() - n.std()) < 1e-3
    middle = np.abs(n - n.mean()) < 0.005  # where the winding line runs: a crest, or the bottom of the valley
    assert shaped(n, "ridges")[middle].min() > 0.6 and shaped(n, "valley")[middle].max() < 0.4

import numpy as np

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import populate
from tonglands.agents.genome import founder, inherit
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def setup(**over):
    cfg = load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "agents.names": False, **over})
    w = generate(cfg)
    populate(w)
    return w, Engine(w, SYSTEMS)


def ready_pair(w):
    a, b = w.agents["A1"], w.agents["A2"]
    a.energy = b.energy = 5000
    a.x, a.y = (b.x + 1) % w.w, b.y
    return a, b


def test_genes_stay_within_limits_and_mutate():
    cfg = load()
    rng = np.random.default_rng(3)
    parent = founder(cfg, rng)
    children = [inherit(cfg, rng, parent) for _ in range(50)]
    for g in children:
        for name, spec in cfg["genes"].items():
            assert spec["min"] <= g[name] <= spec["max"]
    assert any(c["speed"] != parent["speed"] for c in children)
    assert isinstance(children[0]["sight"], int)


def test_reproducing_alone_makes_a_child_and_costs_energy():
    w, e = setup(**{"life.alone": True})
    a, _ = ready_pair(w)
    apply_decision(w, e, a, {"thought": "", "action": "reproduce"})
    child = w.agents["A7"]
    assert child.parents == ["A1"] and child.generation == a.generation + 1
    assert child.lineage == a.lineage
    lc = w.cfg["life"]
    assert a.energy == 5000 - lc["child_energy"] - lc["reproduce_cost"]
    assert "A7" in a.children
    assert any(ev["kind"] == "born" for ev in e.events)


def test_reproducing_together_needs_both_to_agree():
    w, e = setup()
    a, b = ready_pair(w)
    apply_decision(w, e, a, {"thought": "", "action": "reproduce", "target": "A2"})
    assert len(w.agents) == 6  # only an offer so far
    assert "A1 wants to have a child with you" in b.results[-1]
    apply_decision(w, e, b, {"thought": "", "action": "reproduce", "target": "A1"})
    child = w.agents["A7"]
    assert sorted(child.parents) == ["A1", "A2"]
    share = (w.cfg["life"]["child_energy"] + w.cfg["life"]["reproduce_cost"]) / 2
    assert a.energy == b.energy == 5000 - share


def test_young_or_weak_bodies_cannot_reproduce():
    w, e = setup(**{"life.alone": True})
    a, _ = ready_pair(w)
    a.energy = 100
    apply_decision(w, e, a, {"thought": "", "action": "reproduce"})
    assert "too weak" in a.results[-1]
    a.energy = 5000
    a.born = w.tick  # newborn
    apply_decision(w, e, a, {"thought": "", "action": "reproduce"})
    assert "not ready" in a.results[-1]
    assert len(w.agents) == 6


def test_old_age_ends_a_life_and_the_body_disappears_later():
    w, e = setup(**{"life.corpse_ticks": 5})
    a = w.agents["A1"]
    a.energy = 10**6
    a.born = w.tick - a.genome["lifespan"]
    e.step()
    assert not a.alive and a.cause == "old age"
    for _ in range(8):
        e.step()
    assert "A1" not in w.agents


def test_the_sky_strikes_above_the_population_limit():
    w, e = setup(**{"life.max_population": 4})
    e.step()
    alive = [a for a in w.agents.values() if a.alive]
    assert len(alive) == 4
    struck = [a for a in w.agents.values() if a.cause == "struck from the sky"]
    assert len(struck) == 2


def test_genes_shape_the_body():
    w, e = setup()
    a = w.agents["A1"]
    fast, slow = dict(a.genome, speed=0.8), dict(a.genome, speed=0.1)
    a.genome = fast
    cost_fast = a.genome and __import__("tonglands.agents.genome", fromlist=["body_cost"]).body_cost(w.cfg, fast)
    cost_slow = __import__("tonglands.agents.genome", fromlist=["body_cost"]).body_cost(w.cfg, slow)
    assert cost_fast > cost_slow  # a faster body burns more energy


def test_a_ready_body_is_stated_as_a_fact():
    from tonglands.agents.perception import perceive

    w, e = setup()
    a = w.agents["A1"]
    a.energy = 5000
    p, _ = perceive(w, a)
    assert "your body is ready to have a child" in p["self"]["situation"]
    a.energy = 100
    p, _ = perceive(w, a)
    assert "your body is ready to have a child" not in p["self"]["situation"]


def test_a_partner_is_required_unless_allowed():
    from tonglands.agents.mind import system_prompt

    w, e = setup()  # the default
    a, b = ready_pair(w)
    apply_decision(w, e, a, {"thought": "", "action": "reproduce"})
    assert "can't have a child on your own" in a.results[-1]
    assert a.energy == 5000 and len(w.agents) == 6
    assert "alone:" not in system_prompt(w.cfg)
    assert "alone;" in system_prompt({**w.cfg, "life": {**w.cfg["life"], "alone": True}})
    assert '{"thought": "low energy' in system_prompt(w.cfg)  # the example is still valid JSON


def looks_of(cfg, rng, n):
    from tonglands.agents.genome import LOOKS
    return LOOKS, [founder(cfg, rng) for _ in range(n)]


def test_founders_have_any_looks_and_they_change_nothing_else():
    from tonglands.agents.genome import body_cost
    cfg = load()
    looks, many = looks_of(cfg, np.random.default_rng(1), 600)
    assert set(looks) == {k for k, s in cfg["genes"].items() if s.get("look")}
    for k in looks:
        low, high = cfg["genes"][k]["min"], cfg["genes"][k]["max"]
        v = np.array([g[k] for g in many])
        assert low <= v.min() < low + 0.03 * (high - low) and high - 0.03 * (high - low) < v.max() <= high
    g = many[0]
    assert body_cost(cfg, g) == body_cost(cfg, {**g, **{k: many[1][k] for k in looks}})


def test_a_child_is_a_mixture_of_both_parents_weighted_gene_by_gene():
    cfg = load(None, {"life.look_mutation": 0.0})
    rng = np.random.default_rng(5)
    looks, (a, b) = looks_of(cfg, rng, 2)
    a, b = {**a, "fur_hue": 0.95, "shape_top": -0.8, "shape_waist": -0.5}, {**b, "fur_hue": 0.15, "shape_top": 0.6, "shape_waist": 0.9}
    kids = [inherit(cfg, rng, a, b) for _ in range(400)]
    for k in looks:
        if k != "fur_hue":
            assert all(min(a[k], b[k]) - 1e-3 <= c[k] <= max(a[k], b[k]) + 1e-3 for c in kids)
    # From purple red to orange the short way, through red and not through green and blue.
    assert all(c["fur_hue"] >= 0.949 or c["fur_hue"] <= 0.151 for c in kids)
    weights = np.array([(c["shape_top"] + 0.8) / 1.4 for c in kids])
    assert abs(weights.mean() - 0.5) < 0.06 and (np.abs(weights - 0.5) > 0.35).mean() > 0.45  # mostly after one of them
    others = np.array([(c["shape_waist"] + 0.5) / 1.4 for c in kids])
    assert abs(np.corrcoef(weights, others)[0, 1]) < 0.15  # each gene has its own weight


def test_after_many_generations_they_still_look_different():
    cfg = load()
    rng = np.random.default_rng(9)
    looks, people = looks_of(cfg, rng, 200)
    for _ in range(25):
        people = [inherit(cfg, rng, *(people[i] for i in rng.choice(len(people), 2, replace=False))) for _ in people]
    for k in looks:
        spec = cfg["genes"][k]
        v = np.array([g[k] for g in people])
        assert spec["min"] <= v.min() and v.max() <= spec["max"]
        if not spec.get("circle"):
            assert v.std() > 0.12 * (spec["max"] - spec["min"]), k


def test_beings_see_each_others_looks_and_know_their_own():
    from tonglands.agents.perception import perceive
    w, _ = setup()
    a, b = ready_pair(w)
    span = a.genome["lifespan"] = b.genome["lifespan"] = 15000
    a.born = b.born = w.tick - span // 2
    plain = {"shape_top": 0.1, "shape_waist": 0.0, "shape_corner": -0.2, "shape_slender": 0.0, "fur_hue": 0.6, "fur_light": 0.5, "strength": 1.0}
    w.cfg["agents"]["see_looks"] = True
    a.genome.update(plain)
    b.genome.update(plain, shape_top=-0.9, shape_slender=0.5, shape_waist=0.4, fur_hue=0.99, fur_light=0.9, strength=1.4)

    def read(me, other):
        p = perceive(w, me)[0]
        return p["self"].get("you_look"), next(s["looks"] for s in p["seen"] if s["id"] == other.id)

    of_b = "large, very wide at the bottom, tall and narrow, light red fur"
    assert read(a, b) == ("evenly rounded, blue fur", f"grown, {of_b}")
    assert read(b, a) == (of_b, "grown, evenly rounded, blue fur")
    b.born = w.tick - span * 9 // 10  # it isn't told that it looks old
    assert read(a, b)[1] == f"old, {of_b}" and read(b, a)[0] == of_b
    b.born = w.tick - 10  # a strong child is still small
    assert read(a, b)[1] == "young, very wide at the bottom, tall and narrow, light red fur"
    w.cfg["agents"]["see_looks"] = False
    assert read(a, b) == (None, "young")


def test_every_look_has_words():
    from tonglands.agents.body import figure
    w, _ = setup()
    a, rng = w.agents["A1"], np.random.default_rng(2)
    said = set()
    for _ in range(3000):
        a.genome = founder(w.cfg, rng)
        words = figure(w, a)
        assert 2 <= len(words) <= 4 and words[-1].endswith(" fur")
        said.update(words)
    for hue in (0.0, 1.0):
        a.genome["fur_hue"] = hue
        assert figure(w, a)[-1].endswith("red fur")
    assert len([x for x in said if x.endswith("fur")]) == 27

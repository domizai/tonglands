"""Relationships: deeds between agents, remembered for life by those who noticed them."""

from collections import deque

from tonglands.agents.actions import apply_decision
from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.agents.relations import history, note
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.protocol import agent_detail
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def scene(*agents, **over):
    w = generate(load(overrides={"world.width": 128, "world.height": 128, "weather.lightning_per_day": 0.0, "skills.sprout": 1.0, **over}))
    w.water[:], w.top[:] = 0, 0
    w.under[0] = Mat.SOIL
    w.veg[:] = Veg.GRASS
    w.food[:] = 0
    w.agents = {a.id: a for a in agents}
    return w, Engine(w, SYSTEMS)


def being(id, x=50, **kw):
    kw.setdefault("carrying", [{"kind": "berries", "food": 0.5} for _ in range(3)])
    return Agent(id=id, x=x, y=50, energy=5000, wake=False, results=deque(maxlen=5), **kw)


def do(w, e, a, action, target="", **kw):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "", "action": action, "target": target, **kw})


def seen(w, a, id):
    return next(s for s in perceive(w, a)[0]["seen"] if s["id"] == id)


def test_gifts_and_attacks_are_remembered_long_after_memory_has_faded():
    a, b, c = being("A"), being("B", 51), being("C", 56)
    w, e = scene(a, b, c, **{"agents.attack_chance": 1.0})
    assert "history" not in seen(w, b, "A")
    do(w, e, a, "give", "B", text="berries")
    do(w, e, a, "give", "B", text="berries")
    do(w, e, a, "attack", "B")
    for i in range(20):
        b.remember(i, "something else")
    assert seen(w, b, "A")["history"] == "attacked you; gave you something twice"
    assert seen(w, a, "B")["history"] == "was attacked by you; got something from you twice"
    assert seen(w, c, "A")["history"] == "was seen attacking others; was seen giving to others twice"
    assert agent_detail(w, "B")["bonds"] == [{"id": "A", "history": "attacked you; gave you something twice"}]


def test_what_nobody_noticed_does_not_count():
    a, v, asleep = being("A", carrying=[]), being("V", 51), being("S", 54, sleeping_until=999)
    w, e = scene(a, v, asleep, **{"agents.steal_chance": 1.0})
    do(w, e, a, "steal", "V")
    assert history(v, "A") == "" and history(asleep, "A") == "" and history(a, "V") == "was robbed by you"
    w.cfg["agents"]["steal_chance"], w.cfg["skills"]["steal_bonus"] = 0.0, 0.0
    a.carrying = []
    do(w, e, a, "steal", "V")
    assert history(v, "A") == "tried to steal from you"


def test_trading_and_having_a_child_bind_both():
    a, b = being("A", wood=2), being("B", 51)
    w, e = scene(a, b)
    do(w, e, a, "trade", "B", give="wood", want="berries")
    do(w, e, b, "trade", "A", give="berries", want="wood")
    assert history(a, "B") == history(b, "A") == "traded with you"
    a.born = b.born = -4000
    do(w, e, a, "reproduce", "B")
    do(w, e, b, "reproduce", "A")
    assert history(a, "B").startswith("has a child with you") and history(b, "A").startswith("has a child with you")


def test_help_with_a_shelter_and_a_field_and_taking_from_it():
    a, b = being("A", wood=2), being("B", 54, wood=2, water=1.0)
    a.add_seeds("grain", 3, None)
    w, e = scene(a, b)
    do(w, e, a, "build", what="shelter")
    b.x = 51
    do(w, e, b, "build", what="shelter")
    assert history(a, "B") == "worked on your shelter" and "B works on your shelter" in " ".join(a.results)
    assert history(b, "B") == "" and history(b, "A") == ""
    a.x, b.x = 70, 72
    do(w, e, a, "plant")
    do(w, e, b, "pour", "p1")
    for _ in range(20):
        e.step()
    assert "watered your crops" in history(a, "B")
    w.food[w.tended > 0], w.growth[w.tended > 0] = 0.5, 1.0
    a.wake = False
    do(w, e, b, "eat", "f1")
    for _ in range(20):
        e.step()
    assert "took food from your field" in history(a, "B") and a.wake
    before = dict(b.bonds.get("A", {}))
    do(w, e, a, "eat", "f1")  # one's own field
    for _ in range(20):
        e.step()
    assert b.bonds.get("A", {}) == before


def test_only_the_most_telling_deeds_are_shown():
    a = being("A")
    for deed in ("saw_give", "i_gave", "traded", "gave", "attacked", "watered"):
        note(a, "B", deed)
    assert history(a, "B") == "attacked you; gave you something; watered your crops; traded with you"
    note(a, "A", "gave")
    assert "A" not in a.bonds

"""Mellows and Snarls, once deer and wolves: nobody reads the old words any more, and older saves still work."""

import json

from tonglands import saves
from tonglands.agents.body import Agent
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.agents.actions import resolve
from tonglands.beasts import in_new_words, renamed
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS

OLD = ("deer", "wolf", "wolves")


def test_old_words_become_new_ones():
    for old, new in {
        "deer4 eats from your field": "mellow4 eats from your field", "a deer is 5 steps away (deer2)": "a Mellow is 5 steps away (mellow2)", "Deer run when one comes": "Mellows run when one comes",
        "3 wolves come towards you": "3 Snarls come towards you", "The wolf bit me": "The Snarl bit me", "a herd of deer": "a herd of Mellows", "killed by wolves": "killed by Snarls", "deer_died": "deer_died", "reindeers": "reindeers",
    }.items():
        assert in_new_words(old) == new


def test_names_of_fields_and_settings_stay():
    state = {"deer": {"deer1": {"!": "Deer", "v": {"number": 1}}}, "cfg": {"wolves": {"note": "wolves"}}, "agents": {"A": {"knows": ["wolves", "fire"], "watched": {"wolves": 2}, "plan": {"animal": "deer1"}}}}
    assert renamed(state) == {"deer": {"mellow1": {"!": "Deer", "v": {"number": 1}}}, "cfg": {"wolves": {"note": "wolves"}}, "agents": {"A": {"knows": ["Snarls", "fire"], "watched": {"Snarls": 2}, "plan": {"animal": "mellow1"}}}}


def test_a_save_from_before_goes_on(tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    w = fresh_world(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0, "agents.attempts_file": "/dev/null"}))
    e = Engine(w, SYSTEMS)
    assert w.deer and w.wolves
    a = next(iter(w.agents.values()))
    a.knows, a.watched = ["Snarls"], {}
    a.remember(5, "2 Snarls come towards you; mellow1 runs")
    e.emit("hunted", agent=a.id, animal="mellow1", x=1, y=1, landed=True, killed=False)
    path = saves.path_for("old")
    info, state, arrays = saves.snapshot(e, "old")
    del info["beasts"]
    text = json.dumps(state)
    for new, old in (("mellow", "deer"), ("snarl", "wolf"), ("Snarls", "wolves"), ("Mellow", "deer")):
        text = text.replace(new, old)
    assert '"deer1"' in text and "mellow" not in text
    saves.write(path, info, json.loads(text), arrays)

    loaded = saves.read(path, w.cfg)
    old = loaded.world
    assert all(k == d.id for k, d in (*old.deer.items(), *old.wolves.items())) and set(old.deer) == set(w.deer) and set(old.wolves) == set(w.wolves)
    b = old.agents[a.id]
    assert b.knows == ["Snarls"] and b.results[-1].endswith("2 Snarls come towards you; mellow1 runs")
    assert next(ev for ev in loaded.engine["events"] if ev["kind"] == "hunted")["animal"] == "mellow1"
    go = Engine(old, SYSTEMS)
    for x in old.agents.values():
        x.wake = False
    for _ in range(60):
        go.step()
    assert old.deer and not go.errors


def test_nobody_reads_the_old_words():
    w = fresh_world(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0}))
    read = system_prompt(w.cfg) + "".join(json.dumps(perceive(w, a)[0]) for a in w.agents.values())
    assert "Mellow" in read and "mellow" in read and not any(word in read.lower() for word in OLD)


def test_an_animal_is_found_however_it_is_written():
    w = fresh_world(load(overrides={"world.width": 48, "world.height": 48, "climate.settle_days": 0.0}))
    d = next(iter(w.deer.values()))
    a = w.agents["Ann"] = Agent(id="Ann", x=(d.x + 2) % w.w, y=d.y, energy=5000)
    w.time_of_day = 0.5
    _, a.targets = perceive(w, a)
    for said in (d.id, d.id.capitalize(), f"Mellow {d.number}", "the Mellow", "a deer"):
        assert resolve(w, a, said)[0] == "animal", said

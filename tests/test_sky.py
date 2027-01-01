"""What they see of the weather away from where they stand."""

from tonglands.agents.body import Agent
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS, weather


def scene(*beings, hour=12.0):
    w = fresh_world(load(overrides={"world.width": 64, "world.height": 64, "climate.settle_days": 0.0, "time.start": hour, "deer.enabled": False, "wolves.enabled": False}))
    w.agents = {a.id: a for a in beings}
    w.rain[:] = w.cloud[:] = 0
    return w


def being(id="Ann", x=32, y=32, **kw):
    return Agent(id=id, x=x, y=y, energy=9000, wake=False, **kw)


sky = lambda w, a: perceive(w, a)[0]["world"]["weather"]


def test_rain_is_seen_from_afar_and_dark_clouds_announce_it():
    a = being()
    w = scene(a)
    assert sky(w, a) == "clear"
    w.rain[30:35, 18:21] = 0.001
    assert sky(w, a) == "clear; it rains 12 steps to the W"
    full = w.cfg["climate"]["rain_threshold"]
    w.cloud[32, 32] = 0.5 * full
    assert sky(w, a) == "cloudy; it rains 12 steps to the W"
    w.cloud[32, 32] = 0.9 * full
    assert sky(w, a) == "dark clouds above, it may rain soon; it rains 12 steps to the W"
    w.rain[28:37, 24:36] = 0.001
    assert sky(w, a) == "raining; it is dry 4 steps to the E"
    w.rain[:] = 0.001
    assert sky(w, a) == "raining, as far as you can see"


def test_by_night_only_what_is_close():
    a = being()
    w = scene(a, hour=0.0)
    w.rain[32, 20] = 0.001
    assert sky(w, a) == "clear"
    w.rain[32, 27] = 0.001
    assert "it rains 5 steps to the W" in sky(w, a)


def test_rain_far_away_stops_nobody_and_wakes_nobody():
    a = being()
    w = scene(a)
    before = perceive(w, a)[0]["seen"]
    w.rain[32, 25] = 0.001
    assert perceive(w, a)[0]["seen"] == before and not a.wake


def test_lightning_is_seen_by_those_who_are_awake_and_near(monkeypatch):
    near, asleep, far = being(y=40), being("Bob", 33, 40, sleeping_until=10**9), being("Cid", 2, 2)
    w = scene(near, asleep, far, hour=0.0)
    w.rng = type("Dice", (), {"poisson": lambda self, n: 1, "integers": lambda self, n: 32, "random": lambda self: 0.0})()
    w.cloud[:] = 1.0
    weather.lightning(w, Engine(w, SYSTEMS))
    assert near.results[-1].endswith("lightning strikes 8 steps to the N") and not near.wake
    assert not asleep.results and not far.results


def struck(w):
    """Lightning strikes at (32, 32), once."""
    w.rng = type("Dice", (), {"poisson": lambda self, n: 1, "integers": lambda self, n: 32, "random": lambda self: 0.0})()
    w.cloud[:] = 1.0
    e = Engine(w, SYSTEMS)
    weather.lightning(w, e)
    return e


def test_lightning_takes_the_same_from_everyone_it_hits_and_wakes_them():
    full, near = being(sleeping_until=10**9), being("Bob", 33, 32)
    full.energy = 10000
    w = scene(full, near)
    e = struck(w)
    assert full.alive and full.energy == 1000 and full.wake and not full.is_sleeping(w.tick)
    assert full.results[-2].endswith("lightning strikes you: you lose 9000 energy") and full.results[-1].endswith("you catch fire from the lightning")
    assert full.fright["why"] == "lightning struck you"
    assert near.energy == 9000 and near.results[-2].endswith("lightning strikes Ann, 1 step to the W")
    assert near.wake_reasons[-1] == "someone near you is on fire"
    assert [(v["agent"], v["lost"]) for v in e.events if v["kind"] == "lightning_hit"] == [("Ann", 9000)]


def test_whoever_has_less_dies_of_it():
    weak, near = being(), being("Bob", 33, 32)
    weak.energy = 8999
    w = scene(weak, near)
    struck(w)
    assert not weak.alive and weak.cause == "struck by lightning"
    assert "you see Ann die (struck by lightning)" in near.results[-1]


def test_lightning_can_be_made_harmless():
    a = being()
    w = scene(a)
    w.cfg["agents"]["lightning_cost"] = 0.0
    struck(w)
    assert a.energy == 9000 and a.results[-1].endswith("lightning strikes right where you stand")

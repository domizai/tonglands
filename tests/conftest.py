"""No test writes into the folders of the project: what agents try and fail at is kept there for good."""

import tempfile
from pathlib import Path

import pytest

from tonglands import config, saves, tuning
from tonglands.agents import attempts, mind


SETTLED = {
    "saves": {"keep_in": "folder"},  # the browser has tests of its own
    "time": {"ticks_per_hour": 10},
    "agents": {"metabolism": 0.2, "can_try": True, "count": 6, "meal": 1.0},
    "campfire": {"ticks_per_wood": 200, "max_ticks": 800},  # whatever the config says right now
    "structures": {"steepest": 1.0},
    "tiredness": {"sleep_wild": 7, "night_wild": 0.0, "night_sheltered": 0.0},  # only test_stores.py is about where one sleeps
    "genes.sight": {"mean": 20, "spread": 0.2, "min": 5, "max": 40},  # what is in sight of whom
    "life": {"cooldown": 600, "ageing": 1.5},
    "genes.lifespan": {"mean": 15000, "spread": 0.2, "min": 10000, "max": 20000},  # long enough to tell a whole story
    "genes.speed": {"mean": 0.25, "spread": 0.2, "min": 0.08, "max": 0.8},  # who can catch whom
    # Few and peaceful animals, or they would mix in where a test is about something else.
    "monster": {"enabled": False, "first_day": 9, "fire_reach": 2, "walk": 0.15, "charge": 0.3, "fist": 1500.0, "claws": 2400.0, "slam": 3800.0, "lands": 0.7},
    "deer": {"walk": 0.12, "run": 0.55, "land_per_deer": 300.0, "fawn_every": 2400, "breed": 0.0008, "grown_after": 2400, "come_back_after": 0, "lifespan": 10000},
    "wolves": {
        "lifespan": 10000, "grown_after": 1800, "pup_every": 2400, "breed": 0.0008,
        "walk": 0.2, "run": 0.5, "deer_per_wolf": 5.0, "hungry": 0.6, "starving": 0.2, "company": 3, "shy": 7.0, "fire_reach": 6.0, "calm_ticks": 200, "gives_up": 250, "sees": 14.0, "bite_lands": 0.5,
    },
}


def _settled() -> Path:
    """The settings, but with what is changed now and then to one's liking as the tests count on it: they are about the program, not about how
    long somebody wants their days to be, or which model they use. The tests count in ticks. So whatever length or rate isn't named above is
    the same in ticks as with 20 of them an hour, although here an hour has only 10."""
    cfg = config.load(overrides={"time.ticks_per_hour": 20})
    for section, values in SETTLED.items():
        table = config._table(cfg, section)
        for key, value in values.items():
            assert key in table, f"{key} isn't in [{section}] any more"
            table[key] = value
    cfg["avatar"] = {}  # what somebody wishes for their own being
    del cfg["lengths"], cfg["rates"]
    config.derive(cfg)
    for model in cfg["minds"]["models"]:
        model["share"] = 1
    path = Path(tempfile.mkdtemp()) / "settled.toml"
    path.write_text(tuning.to_toml(cfg), encoding="utf-8")
    return path


config.DEFAULT_CONFIG = _settled()  # before any test is read: some load the settings right there


@pytest.fixture(autouse=True)
def records_elsewhere(tmp_path, monkeypatch):
    monkeypatch.setattr(attempts, "ROOT", tmp_path)
    monkeypatch.setattr(saves, "SAVES", tmp_path / "saves")  # autosave may be switched on in the real one


@pytest.fixture(autouse=True)
def no_local_models(monkeypatch):
    """Nor do they ask a llama-server that may be running here whether it is there."""
    async def knock(self, world):
        pass

    monkeypatch.setattr(mind.AgentRuntime, "knock", knock)


@pytest.fixture(autouse=True)
def no_paid_models(monkeypatch, tmp_path_factory):
    """The tests are about the program, not about the computer they run on: no key, no sign-in, nothing paid."""
    for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_PROFILE", "OPENAI_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("ANTHROPIC_CONFIG_DIR", str(tmp_path_factory.getbasetemp() / "nobody"))

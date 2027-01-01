"""Worlds and settings that the browser keeps, for a program of its own: what it needs from the page, and gives to it."""

import asyncio
import base64
import json

import pytest

from tonglands import host as hosts
from tonglands import saves, tuning
from tonglands.config import load
from tonglands.difficulty import level
from tonglands.engine import Engine
from tonglands.host import fresh_world
from tonglands.systems import SYSTEMS


class Page:
    closed = False

    def __init__(self):
        self.heard = []

    async def send_str(self, text):
        self.heard.append(json.loads(text))

    async def send_bytes(self, data):
        pass

    def last(self, kind):
        return next((m for m in reversed(self.heard) if m["type"] == kind), None)


def settings():
    return load(overrides={"world.width": 24, "world.height": 24, "climate.settle_days": 0.0, "agents.llm_url": "http://127.0.0.1:9/none", "saves.keep_in": "browser"})


def play(talk, goes_on=True):
    async def run():
        cfg = settings()
        host = hosts.Host(Engine(fresh_world(cfg), SYSTEMS), cfg, goes_on=goes_on)
        await host.start()
        page = Page()
        await hosts.welcome(host, page)
        try:
            await talk(host, page, lambda **m: hosts.handle(host, page, m))
        finally:
            hosts.farewell(host, page)
            await host.stop()

    asyncio.run(run())


def test_a_page_may_put_its_last_world_in_place_of_one_nobody_has_asked_for(tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path / "saves")

    async def talk(host, page, does):
        assert page.last("saves")["goes_on"] is True
        await does(type="control", action="step", count=3)
        assert "goes_on" not in hosts.saves_state(host)  # it has begun to live
        await does(type="control", action="reset", seed=5)
        assert "goes_on" not in hosts.saves_state(host)  # somebody wanted that one
        assert not (tmp_path / "saves").exists()

    play(talk)

    async def asked(host, page, does):
        assert "goes_on" not in page.last("saves")

    play(asked, goes_on=False)


def test_the_last_moments_are_handed_over_when_it_stops():
    async def talk(host, page, does):
        await hosts.hand_over(host)
        assert page.last("world_file") is None  # nothing has happened yet
        await does(type="control", action="step", count=4)
        await hosts.hand_over(host)
        told = page.last("world_file")
        assert told["ref"] == 0 and told["name"].startswith("autosave, seed ") and told["info"]["tick"] == host.engine.world.tick
        again = saves.read(base64.b64decode(told["file"]), settings(), "again")
        assert again.world.tick == host.engine.world.tick

    play(talk)


def test_new_worlds_begin_with_the_settings_a_page_has_kept():
    async def talk(host, page, does):
        now = lambda s, k: tuning.get(host.engine.world.cfg, s, k)
        usual = now("agents", "metabolism")
        await does(type="usual", values={"difficulty.level": 0.8, "agents.metabolism": 33, "no.such": 1, "agents.llm_url": "x", "minds.nothing": 5})
        assert now("agents", "metabolism") == 33 and level(host.engine.world.cfg) == 0.8  # nothing has happened in this one yet
        await does(type="control", action="step", count=2)
        await does(type="set_param", section="agents", key="metabolism", value=50)
        await does(type="control", action="reset", seed=3)
        assert now("agents", "metabolism") == 50 and level(host.engine.world.cfg) == 0.8  # what was tuned since counts more
        host.tuned.clear()
        await does(type="set_param", section="difficulty", key="level", value=0.2)
        await does(type="control", action="reset", seed=3)
        assert level(host.engine.world.cfg) == 0.2 and now("agents", "metabolism") == 33
        # A world that is there already isn't changed, and without any it is as the config says.
        await does(type="control", action="step", count=1)
        await does(type="usual", values={})
        assert now("agents", "metabolism") == 33
        host.tuned.clear()
        await does(type="set_param", section="difficulty", key="level", value=0.5)
        await does(type="control", action="reset", seed=3)
        assert now("agents", "metabolism") == usual
        told = {p["key"]: p["value"] for p in page.last("params")["params"]}
        assert told["metabolism"] == usual  # and the panel is told

    play(talk)


@pytest.mark.parametrize("values", [None, [], "x", {"agents.metabolism": "many"}, {"": 3}, {"agents": 3}])
def test_nonsense_in_place_of_settings_changes_nothing(values):
    async def talk(host, page, does):
        before = tuning.get(host.engine.world.cfg, "agents", "metabolism")
        try:
            await does(type="usual", values=values)
        except (TypeError, ValueError):
            pytest.fail("it must not hurt")
        assert tuning.get(host.engine.world.cfg, "agents", "metabolism") == before

    play(talk)

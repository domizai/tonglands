"""The world and the pages that show it, without any connection between them: as it can run in a browser."""

import asyncio
import json
import subprocess
import sys

import pytest

from test_saves import folder  # noqa: F401
from tonglands import host as hosts
from tonglands import saves
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.host import Host, farewell, fresh_world, handle, welcome
from tonglands.systems import SYSTEMS


class Paper:
    """A page that only writes down what it is sent."""

    def __init__(self):
        self.closed, self.texts, self.frames = False, [], []

    async def send_str(self, text):
        self.texts.append(json.loads(text))

    async def send_bytes(self, data):
        self.frames.append(data)

    def last(self, kind):
        return next((t for t in reversed(self.texts) if t["type"] == kind), None)

    async def until(self, true):
        for _ in range(500):
            if got := true():
                return got
            await asyncio.sleep(0.01)
        raise AssertionError("it never came")


def small():
    return load(overrides={"world.width": 24, "world.height": 24, "climate.settle_days": 0.0, "agents.llm_url": "http://127.0.0.1:9/none"})


def play(talk, cfg=None):
    async def run():
        cfg_ = cfg or small()
        host = Host(Engine(fresh_world(cfg_), SYSTEMS), cfg_)
        await host.start()
        page = Paper()
        await welcome(host, page)
        try:
            await talk(host, page)
        finally:
            farewell(host, page)
            host.wait_no_longer()
            await host.stop()
        assert not host.clients and not host.shows and all(t.done() for t in host.tasks)

    asyncio.run(run())


@pytest.mark.parametrize("threads", [True, False])
def test_a_page_needs_no_connection(folder, monkeypatch, threads):
    monkeypatch.setattr(hosts, "THREADS", threads)  # a browser has none

    async def talk(host, page):
        assert [t["type"] for t in page.texts[:7]] == ["meta", "params", "saves", "autosave", "connections", "chat", "chronicle"]
        await page.until(lambda: page.frames)
        tick = host.engine.world.tick
        await handle(host, page, {"type": "control", "action": "step", "count": 5})
        assert host.engine.world.tick == tick + 5
        many = len(page.frames)
        await page.until(lambda: len(page.frames) > many)
        await handle(host, page, {"type": "save", "name": "One"})
        assert (await page.until(lambda: page.last("save_state")))["saved"] == "One"
        await handle(host, page, {"type": "download", "ref": 7, "as": "Two"})
        file = (await page.until(lambda: page.last("world_file")))["file"]
        await handle(host, page, {"type": "control", "action": "reset", "seed": 3, "size": 16})
        assert page.last("meta")["seed"] == 3 == host.engine.world.cfg["world"]["seed"]
        await handle(host, page, {"type": "open_file", "name": "Two", "file": file})
        assert page.last("save_state")["loaded"] == "Two" and host.engine.world.tick == tick + 5
        assert sorted(s["name"] for s in saves.listing()) == ["One", "Two"]

    play(talk)


def test_every_page_is_told_and_looks_where_it_wants(folder):
    async def talk(host, page):
        other = Paper()
        await welcome(host, other)
        await handle(host, other, {"type": "view", "x": 0, "y": 0, "w": 8, "h": 8, "max_dim": 8, "layers": ["veg"]})
        assert host.clients[other]["view"]["w"] == 8 and host.clients[page]["view"]["w"] == 24
        for p in (page, other):
            p.texts.clear()
        await handle(host, page, {"type": "set_param", "section": "wolves", "key": "bite", "value": 5})
        assert page.last("params") and other.last("params")
        await handle(host, page, {"type": "inspect", "x": 1, "y": 1})
        assert page.last("inspect") and not other.last("inspect")
        farewell(host, other)
        farewell(host, other)  # twice is no harm
        assert list(host.clients) == [page]

    play(talk)


def test_what_a_page_sets_is_told_at_once_while_the_world_is_paused(folder):
    """The next frame may be the last one for long, and with an older limit in it the page would show that."""
    async def talk(host, page):
        await page.until(lambda: page.frames)
        for usd in (5, 7):
            await handle(host, page, {"type": "set_param", "section": "minds", "key": "spend_limit", "value": usd})
            # Nothing else has had its turn since: this is what a frame sent right now would say.
            assert host.engine.status()["minds"]["limit"] == usd and not host.engine.running

    play(talk)


def test_neither_the_world_nor_its_pages_need_a_server():
    """What a browser doesn't have must not even be asked for."""
    code = "import sys, tonglands.host; print([m for m in ('aiohttp', 'truststore', 'ssl', 'tonglands.server', 'anthropic') if m in sys.modules])"
    assert subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True).stdout.strip() in ("[]", "['ssl']")  # asyncio takes that one along

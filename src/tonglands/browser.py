"""The world inside a page, started by frontend/src/net/inside.worker.ts, which hands messages on in both directions. What server.py is to a
program of its own, this is to a browser; everything else is the same (host.py)."""

import asyncio
import copy
import json

from . import difficulty, saves
from .agents import models
from .config import load
from .engine import Engine
from .host import Host, fresh_world, handle, welcome
from .keys import PROVIDERS, take, usable
from .systems import SYSTEMS

BREATH = 0.03  # seconds: engine.py


class Inside:
    """The one page there is. `text` and `data` hand something on to it."""

    closed = False

    def __init__(self, text, data):
        self._text, self._data = text, data

    async def send_str(self, text: str) -> None:
        self._text(text)

    async def send_bytes(self, data: bytes) -> None:
        self._data(data)


class Running:
    def __init__(self, host: Host, page: Inside):
        self.host, self.page, self._asked = host, page, asyncio.Queue()
        self.task = asyncio.create_task(self._answer())

    def ask(self, text: str) -> None:
        """A message from the page. They are answered one after another, as they come."""
        self._asked.put_nowait(text)

    async def _answer(self) -> None:
        while True:
            text = await self._asked.get()
            try:
                data = json.loads(text)
                await handle(self.host, self.page, data)
            except Exception as e:  # nobody could start it again but by loading the page anew
                self.host.engine.report(e, "an answer to the page")


def settings(path: str | None = None, local: bool = True, limit: float | None = None) -> dict:
    """Those of the config. Only what can't be the same is different here: worlds are kept by the page, as there is no folder, and nothing is
    recorded. On a public page (`local` is false) no model is looked for on the computer of everybody who comes by."""
    cfg = load(path)
    cfg.setdefault("saves", {})["keep_in"] = "browser"
    minds = cfg.setdefault("minds", {})
    minds["local"] = local
    if limit is not None:
        minds["spend_limit"] = limit
    if not local:  # whoever brings a key wants that model to be used, whatever share it has here
        minds["models"] = [{**m, "share": 1} for m in models.listed(cfg) if models.paid(m)]
    cfg["agents"]["attempts_file"] = cfg["agents"]["failures_file"] = ""
    return cfg


async def begin(text, data, kept: bytes | None = None, path: str | None = None, local: bool = True, keys: dict | None = None, spent: float = 0.0, limit: float | None = None) -> Running:
    """Starts the world, from the file `kept` if there is one that can be read. `local`: whether a model on this computer may be looked
    for. `keys`: those the page has kept, by provider, with what they have `spent` and their `limit`."""
    for provider, key in (keys or {}).items():
        if provider in PROVIDERS and usable(key):
            take(provider, key)
    cfg = settings(path, local, limit)
    loaded = None
    if kept:
        try:
            loaded = saves.read(kept, cfg, "the last world")
        except saves.SaveError as e:
            print(f"Beginning a new world: {e}")
    if loaded is None:
        begins = copy.deepcopy(cfg)
        difficulty.put(begins, cfg, difficulty.level(cfg))
        world = fresh_world(begins)
    else:
        world = loaded.world
    host = Host(Engine(world, SYSTEMS), cfg, loaded, path)  # the page has handed in its last world already, if there is one
    host.engine.breath, host.deals = BREATH, models.deal_connected
    await host.start()
    host.engine.runtime.before = spent
    host.engine.runtime.deal(host.engine.world, models.deal_connected)
    page = Inside(text, data)
    await welcome(host, page)
    return Running(host, page)

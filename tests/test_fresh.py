"""An outdated page or program says so, instead of looking as if something were missing."""

import asyncio
import os

from aiohttp.test_utils import TestClient, TestServer

from tonglands import fresh
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.server import fresh_world, make_app
from tonglands.systems import SYSTEMS

OLD, BUILT, NEW = 1_000, 2_000, 3_000


def put(path, when, text="x"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    os.utime(path, (when, when))


def test_a_page_is_old_once_something_it_was_built_from_has_changed(tmp_path):
    pages = tmp_path / "frontend" / "dist"
    put(pages / "index.html", BUILT)
    assert not fresh.page_is_old(pages)  # as in a container: there is only the finished page
    for name in ("src/ui/Connect.tsx", "src/style.css", "index.html", "public/sounds/rain.mp3"):
        put(pages.parent / name, OLD)
    assert not fresh.page_is_old(pages)
    put(pages.parent / "src/ui/Connect.test.ts", NEW)
    assert not fresh.page_is_old(pages)  # tests aren't in it
    for name in ("src/ui/Connect.tsx", "index.html", "public/sounds/rain.mp3"):
        put(pages.parent / name, NEW)
        assert fresh.page_is_old(pages), name
        put(pages.parent / name, OLD)
    assert not fresh.page_is_old(tmp_path / "nowhere")


def test_a_program_is_old_once_it_has_been_changed(tmp_path, monkeypatch):
    monkeypatch.setattr(fresh, "HERE", tmp_path)
    monkeypatch.setattr(fresh, "STARTED", BUILT)
    put(tmp_path / "agents" / "mind.py", OLD)
    put(tmp_path / "__pycache__" / "mind.cpython-313.pyc", NEW)
    assert not fresh.program_is_old()
    put(tmp_path / "agents" / "mind.py", NEW)
    assert fresh.program_is_old()


def test_whoever_opens_an_old_page_reads_it_there(tmp_path):
    pages = tmp_path / "dist"
    put(pages / "index.html", BUILT, "<html><body><div id=app></div></body></html>")

    async def text():
        cfg = load(overrides={"world.width": 24, "world.height": 24, "climate.settle_days": 0.0})
        async with TestClient(TestServer(make_app(Engine(fresh_world(cfg), SYSTEMS), cfg, pages=pages))) as client:
            ws = await client.ws_connect("/ws")
            meta = await ws.receive_json()
            return await (await client.get("/")).text(), meta["outdated"]

    page, outdated = asyncio.run(text())
    assert "out of date" not in page and outdated is False
    put(tmp_path / "src" / "main.tsx", NEW)
    page, _ = asyncio.run(text())
    assert "out of date" in page and fresh.BUILD in page and "<div id=app>" in page

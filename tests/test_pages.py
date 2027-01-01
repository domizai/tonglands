"""The finished 3D view, served by the simulation itself: one address for all of it, as in the Docker image."""

import asyncio
import re
import sys
from pathlib import Path

import pytest
from aiohttp.test_utils import TestClient, TestServer

from test_saves import folder, small  # noqa: F401
from tonglands import server

ROOT = Path(__file__).parents[1]


def answers(pages, *paths):
    async def go():
        client = TestClient(TestServer(server.make_app(small(**{"agents.enabled": True, "agents.llm_url": "http://127.0.0.1:9/none"}), pages=pages)))
        await client.start_server()
        try:
            out = []
            for path in paths:
                r = await client.get(path)
                out.append((r.status, (await r.text())[:40]))
            ws = await client.ws_connect("/ws")
            out.append((await ws.receive_json())["type"])
            await ws.close()
            return out
        finally:
            await client.close()

    return asyncio.run(go())


def test_the_page_and_the_world_have_one_address(folder, tmp_path):
    pages = tmp_path / "dist"
    (pages / "assets").mkdir(parents=True)
    (pages / "index.html").write_text("<!doctype html>the page")
    (pages / "assets" / "a.js").write_text("let a")
    (tmp_path / "secret.txt").write_text("not for everybody")
    first, script, listing, missing, outside, socket = answers(pages, "/", "/assets/a.js", "/assets/", "/none", "/%2e%2e/secret.txt")
    assert first == (200, "<!doctype html>the page") and script == (200, "let a") and socket == "meta"
    assert listing[0] == 403 and missing[0] == 404 and outside[0] in (403, 404) and "not for" not in outside[1]


def test_without_one_it_says_how_to_watch(folder):
    (status, text), socket = answers(None, "/")
    assert status == 200 and text.startswith("Tonglands runs here") and socket == "meta"


@pytest.mark.parametrize("url", ["192.168.1.5:8090", "http://192.168.1.5:8090", "http://192.168.1.5:8090/", "http://192.168.1.5:8090/v1/chat/completions"])
def test_the_address_of_the_model_server_is_enough(url):
    assert server.local_address(url) == "http://192.168.1.5:8090/v1/chat/completions"


def test_a_page_that_was_never_built_is_said_at_once(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(sys, "argv", ["tonglands", "--pages", str(tmp_path)])
    with pytest.raises(SystemExit):
        server.run()
    assert "Build it first" in capsys.readouterr().err


def test_the_image_gets_nothing_private():
    ignored = (ROOT / ".dockerignore").read_text().splitlines()
    rules = [line for line in ignored if line and not line.startswith("#")]
    assert rules[0] == "*"  # nothing but what is named
    allowed = {line[1:] for line in rules if line.startswith("!")}
    assert allowed == {"pyproject.toml", "uv.lock", "README.md", "config", "src", "frontend"} and "**/.env*" in rules
    copied = re.findall(r"^COPY (?!--from)(.+) \S+$", (ROOT / "Dockerfile").read_text(), re.M)
    assert {part.split("/")[0] for line in copied for part in line.split()} <= allowed
    assert re.search(r'^\s+- "127\.0\.0\.1:', (ROOT / "compose.yaml").read_text(), re.M)  # only this computer

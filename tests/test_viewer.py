"""The technical viewer listens to a world from outside, and neither needs the other to run."""

import asyncio
import json
import sys

import aiohttp
from aiohttp.test_utils import TestClient, TestServer

from tonglands.config import load
from tonglands.engine import Engine
from tonglands.protocol import decode_frame
from tonglands.server import make_app
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate
from tonglands.viewer import make_viewer


def world():
    return Engine(generate(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0, "agents.enabled": False})), SYSTEMS)


async def serve(app, port=None):
    server = TestServer(app, port=port) if port else TestServer(app)
    client = TestClient(server)
    await client.start_server()
    return client


async def until(ws, fits):
    while True:
        msg = await asyncio.wait_for(ws.receive(), timeout=10)
        assert msg.type in (aiohttp.WSMsgType.TEXT, aiohttp.WSMsgType.BINARY), msg
        if fits(msg):
            return msg


is_meta = lambda m: m.type == aiohttp.WSMsgType.TEXT and json.loads(m.data)["type"] == "meta"
is_frame = lambda m: m.type == aiohttp.WSMsgType.BINARY


def test_the_simulation_has_no_pages_and_says_where_they_are():
    async def run():
        sim = await serve(make_app(world()))
        text = await (await sim.get("/")).text()
        assert "tonglands-viewer" in text and "<html" not in text
        assert (await sim.get("/viewer/main.js")).status == 404
        await sim.close()

    asyncio.run(run())


def test_the_viewer_shows_and_steers_a_world_that_runs_elsewhere():
    async def run():
        engine = world()
        sim = await serve(make_app(engine))
        viewer = await serve(make_viewer(f"127.0.0.1:{sim.port}"))
        assert "<html" in await (await viewer.get("/")).text()
        script = await viewer.get("/viewer/main.js")
        assert script.status == 200 and script.headers["Cache-Control"] == "no-store"
        ws = await viewer.ws_connect("/ws", max_msg_size=0)
        assert json.loads((await until(ws, is_meta)).data)["seed"] == 42
        assert decode_frame((await until(ws, is_frame)).data)[0]["status"]["tick"] == engine.world.tick
        await ws.send_str(json.dumps({"type": "control", "action": "play"}))
        for _ in range(50):
            if engine.running:
                break
            await asyncio.sleep(0.05)
        assert engine.running
        # The viewer goes, the world doesn't care.
        await viewer.close()
        before = engine.world.tick
        await asyncio.sleep(0.3)
        assert engine.running and engine.world.tick > before and not sim.server.app["host"].clients
        await sim.close()

    asyncio.run(run())


def test_without_a_world_the_viewer_waits_for_one():
    async def run():
        first = await serve(make_app(world()))
        port = first.port
        viewer = await serve(make_viewer(f"127.0.0.1:{port}"))
        ws = await viewer.ws_connect("/ws", max_msg_size=0)
        await until(ws, is_meta)
        await first.close()  # the world stops: the page is told
        while (msg := await asyncio.wait_for(ws.receive(), timeout=10)).type in (aiohttp.WSMsgType.TEXT, aiohttp.WSMsgType.BINARY):
            pass
        assert msg.type in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSED)
        answer = await viewer.get("/ws")
        assert answer.status == 502 and str(port) in await answer.text()
        assert (await viewer.get("/")).status == 200
        again = await serve(make_app(world()), port)
        await until(await viewer.ws_connect("/ws", max_msg_size=0), is_meta)
        await viewer.close()
        await again.close()

    asyncio.run(run())


def test_it_can_run_without_anybody_pressing_play():
    async def run(play):
        engine = world()
        sim = await serve(make_app(engine, play=play))
        before = engine.world.tick
        await asyncio.sleep(0.3)
        await sim.close()
        return engine.world.tick > before

    assert asyncio.run(run(True)) and not asyncio.run(run(False))


def test_the_viewer_needs_nothing_of_the_simulation():
    import subprocess

    loaded = subprocess.run([sys.executable, "-c", "import sys, tonglands.viewer; print([m for m in sys.modules if m.startswith('tonglands') or m == 'numpy'])"], capture_output=True, text=True, check=True).stdout
    assert "numpy" not in loaded and "engine" not in loaded and "server" not in loaded

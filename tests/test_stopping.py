"""^C: viewers are told, nothing is waited for that nobody needs any more, and no error shows."""

import asyncio
import json
import time

import aiohttp
import pytest
from aiohttp.test_utils import TestClient, TestServer

from tonglands import saves, server
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


def stopped(before=None) -> tuple[list, float, list]:
    """Stops a server with an open viewer. Returns how the connection ended, how long it took, and what went wrong unseen."""
    async def run():
        wrong = []
        asyncio.get_running_loop().set_exception_handler(lambda loop, context: wrong.append(context))
        world = generate(load(overrides={"world.width": 32, "world.height": 32, "agents.enabled": False}))
        client = TestClient(TestServer(server.make_app(Engine(world, SYSTEMS))))
        await client.start_server()
        ws = await client.ws_connect("/ws")
        if before:
            await ws.send_str(json.dumps(before))
        await asyncio.sleep(0.3)

        async def read():
            while (msg := await ws.receive()).type in (aiohttp.WSMsgType.TEXT, aiohttp.WSMsgType.BINARY):
                pass
            return [msg.type, ws.close_code]

        reading = asyncio.create_task(read())
        t0 = time.perf_counter()
        await client.server.close()
        took = time.perf_counter() - t0
        end = await asyncio.wait_for(reading, 5)
        await client.close()
        return end, took, wrong

    return asyncio.run(run())


def test_open_viewers_are_told_that_it_stops():
    end, took, wrong = stopped()
    assert end == [aiohttp.WSMsgType.CLOSE, aiohttp.WSCloseCode.GOING_AWAY]
    assert took < 1.5 and not wrong


def test_a_world_that_is_being_made_is_not_waited_for(monkeypatch):
    monkeypatch.setattr(server, "fresh_world", lambda *_: time.sleep(4))
    end, took, wrong = stopped({"type": "control", "action": "reset", "seed": 7})
    assert end[1] == aiohttp.WSCloseCode.GOING_AWAY
    assert took < 1.5 and not wrong


def test_stopping_before_there_is_a_world_shows_no_error(monkeypatch):
    def interrupted():
        raise KeyboardInterrupt

    monkeypatch.setattr(server, "run", interrupted)
    with pytest.raises(SystemExit) as e:
        server.main()
    assert e.value.code == 130 and e.value.__suppress_context__


def starts(monkeypatch, *args):
    """What the program begins with, without running it."""
    got = {}
    monkeypatch.setattr(server.web, "run_app", lambda app, **_: got.update(host=app["host"]))
    monkeypatch.setattr("sys.argv", ["tonglands", *args])
    monkeypatch.setattr(server, "read_keys", lambda: None)
    small = {"world.width": 32, "world.height": 32, "climate.settle_days": 0.0}
    monkeypatch.setattr(server, "load", lambda path=None, overrides=None, real=load: real(path, {**small, **(overrides or {})}))
    server.run()
    return got["host"]


def test_it_goes_on_with_the_last_world_unless_one_wants_another(monkeypatch, capsys):
    first = starts(monkeypatch)
    assert first.loaded is None  # there is none yet
    world = first.engine.world
    world.tick += 77
    saves.write(saves.path_for("Mine"), *saves.snapshot(first.engine, "Mine"))
    again = starts(monkeypatch)
    assert again.loaded.info["name"] == "Mine" and again.engine.world.tick == world.tick and "Going on with “Mine”" in capsys.readouterr().out
    for other in (["--new"], ["--seed", "3"], ["--size", "24"], ["--config", "config/default.toml"]):
        assert starts(monkeypatch, *other).loaded is None, other
    with pytest.raises(SystemExit):
        starts(monkeypatch, "--load", "--new")


def test_a_last_world_that_cant_be_read_keeps_nobody_from_beginning(monkeypatch, capsys):
    host = starts(monkeypatch)
    saves.write(saves.path_for("Old"), *saves.snapshot(host.engine, "Old"))

    def damaged(*a, **k):
        raise saves.SaveError("it is damaged")

    monkeypatch.setattr(saves, "read", damaged)
    assert starts(monkeypatch).loaded is None and "Beginning a new world: it is damaged" in capsys.readouterr().out


def test_autosave_is_on_until_somebody_switches_it_off():
    assert saves.autosaves()
    assert not saves.autosaves(False) and not saves.autosaves()
    assert saves.autosaves(True) and saves.autosaves()
    (saves.SAVES / ".autosave").write_text("")  # as older versions kept it
    assert saves.autosaves()


def test_worlds_with_the_same_seed_have_an_autosave_of_their_own_each(monkeypatch):
    one = starts(monkeypatch, "--new").engine
    two = starts(monkeypatch, "--new").engine
    two.world.begun = "31.12.2027 23.59.58"
    names = {saves.path_for(saves.autosave_name(e.world)).stem for e in (one, two)}
    assert len(names) == 2 and one.world.begun and all(n.startswith("autosave, seed ") for n in names)
    saves.write(saves.path_for("Mine"), *saves.snapshot(one, "Mine"))
    assert saves.autosave_name(saves.read(saves.path_for("Mine"), one.world.cfg).world) == saves.autosave_name(one.world)  # it stays the same one
    two.world.cfg["world"]["seed"] = 10**30
    assert saves.path_for(saves.autosave_name(two.world)).stem == "autosave, 31.12.2027 23.59.58"
    two.world.cfg["world"]["seed"], two.world.begun = 42, ""
    assert saves.autosave_name(two.world) == "autosave, seed 42, 32 x 32"  # from an older version: as it was

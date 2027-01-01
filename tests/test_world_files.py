"""Worlds as files: handed out, opened again, and kept by the pages instead of the folder."""

import base64
import io
import json
import zipfile

import numpy as np
import pytest

from test_saves import answer, folder, live, serve, small  # noqa: F401
from tonglands import saves
from tonglands.config import load

NO_MODEL = {"agents.enabled": True, "agents.llm_url": "http://127.0.0.1:9/none"}
text = lambda file: base64.b64encode(file).decode()


def test_a_file_is_the_same_as_a_save_and_has_nothing_of_the_machine(folder):
    e = small()
    live(e, 50)
    e.world.cfg.setdefault("minds", {})["models"] = [{"name": "Mine", "provider": "local", "url": "http://my.computer/v1"}]
    e.world.cfg["agents"]["llm_url"] = "http://my.computer"
    file = saves.packed(*saves.snapshot(e, "x"))
    with np.load(io.BytesIO(file)) as data:
        assert b"my.computer" not in data["state"].tobytes()
    assert e.world.cfg["agents"]["llm_url"] == "http://my.computer"  # the world itself keeps it
    base = load()
    w = saves.read(file, base, "x").world
    assert w.tick == e.world.tick and np.array_equal(w.water, e.world.water)
    assert w.cfg["agents"]["llm_url"] == base["agents"]["llm_url"] and w.cfg["minds"]["models"] == base["minds"]["models"]


def test_what_a_file_from_elsewhere_says_of_models_and_money_counts_for_nothing(folder):
    e = small()
    info, state, arrays = saves.snapshot(e, "x")
    state["world"]["cfg"].setdefault("minds", {}).update(models=[{"name": "Theirs", "provider": "local", "url": "http://evil"}], spend_limit=1e9)
    state["world"]["cfg"]["agents"]["attempts_file"] = "/etc/somewhere"
    base = load()
    cfg = saves.read(saves.packed(info, state, arrays), base, "x").world.cfg
    assert cfg["minds"]["models"] == base["minds"]["models"] and cfg["minds"]["spend_limit"] == base["minds"]["spend_limit"] and cfg["agents"]["attempts_file"] == base["agents"]["attempts_file"]


def test_anything_else_is_refused_in_words(folder, monkeypatch):
    good = saves.packed(*saves.snapshot(small(), "x"))
    other = io.BytesIO()
    with zipfile.ZipFile(other, "w") as z:
        z.writestr("holiday.jpg", b"?")
    for bad in (b"", b"?" * 500, good[: len(good) // 2], other.getvalue()):
        with pytest.raises(saves.SaveError, match="“x” isn't a saved world, or is damaged"):
            saves.read(bad, load(), "x")
    monkeypatch.setattr(saves, "UNPACKED", 1000)
    with pytest.raises(saves.SaveError, match="too large"):
        saves.read(good, load(), "x")
    monkeypatch.setattr(saves, "LARGEST", 1000)
    with pytest.raises(saves.SaveError, match="too large"):
        saves.read(good, load(), "x")


@pytest.mark.parametrize("file, name", [("My world.tonglands", "My world"), ("old one.NPZ", "old one"), ("My friend’s: world?.tonglands", "My friend s world"), ("../../etc/passwd", "etc passwd"), ("Grüne Insel (2).tonglands", "Grüne Insel (2)"), ("???", "a world"), ("x" * 90, "x" * 60), ("", "a world")])
def test_names_of_files_become_names_of_saves(file, name):
    assert saves.fitting(file) == name and saves.path_for(name).stem == name


def test_a_name_that_is_taken_gets_a_number():
    have = {"a", "a (2)", "b" * 60}
    assert [saves.free(n, have.__contains__) for n in ("c", "a", "b" * 60)] == ["c", "a (3)", "b" * 56 + " (2)"]


def test_the_server_hands_them_out_and_opens_them(folder):
    e = small(**NO_MODEL)
    live(e, 60)
    saved = e.world.tick

    async def talk(ws):
        assert (first := await answer(ws, "saves"))["files"] and first["keep_in"] == "folder"
        await ws.send_json({"type": "save", "name": "One"})
        await answer(ws, "save_state")
        await ws.send_json({"type": "download", "ref": 3, "name": "One"})
        got = await answer(ws, "world_file")
        assert (got["ref"], got["name"]) == (3, "One") and base64.b64decode(got["file"]) == saves.path_for("One").read_bytes()
        await ws.send_json({"type": "download", "ref": 4, "name": "None"})
        assert "no save called “None”" in (await answer(ws, "world_file"))["problem"]
        live(e, 20)
        await ws.send_json({"type": "open_file", "name": "One.tonglands", "file": got["file"]})
        said = await answer(ws, "save_state")
        assert said["loaded"] == "One (2)" and said["tick"] == saved == e.world.tick and said["info"]["alive"] == 6
        assert sorted(s["name"] for s in saves.listing()) == ["One", "One (2)"]
        now = e.world
        for bad in ("?", text(b"nothing")):
            await ws.send_json({"type": "open_file", "name": "Bad", "file": bad})
            assert "damaged" in (await answer(ws, "save_state"))["problem"]
        assert e.world is now and len(saves.listing()) == 2

    serve(e, talk)


def test_kept_in_the_browser_nothing_is_written_here(folder):
    e = small(**NO_MODEL)
    base = load()
    base["saves"]["keep_in"] = "browser"
    (folder / ".autosave").parent.mkdir(parents=True, exist_ok=True)
    (folder / ".autosave").touch()  # from when the folder was used
    saves.write(saves.path_for("old"), *saves.snapshot(e, "old"))
    live(e, 60)

    async def talk(ws):
        first = await answer(ws, "saves")
        assert first["keep_in"] == "browser" and first["saves"] == [] and not (await answer(ws, "autosave"))["on"]
        await ws.send_json({"type": "download", "ref": 1, "as": "Mine"})
        got = await answer(ws, "world_file")
        assert got["name"] == "Mine" and got["info"]["tick"] == e.world.tick
        await ws.send_json({"type": "download", "ref": 2, "auto": True})
        assert (await answer(ws, "world_file"))["name"].startswith("autosave, seed 42")
        await ws.send_json({"type": "download", "ref": 3, "as": "../no"})
        assert "a name has" in (await answer(ws, "world_file"))["problem"]
        await ws.send_json({"type": "download", "ref": 4, "name": "old"})
        assert "no save" in (await answer(ws, "world_file"))["problem"]
        live(e, 20)
        await ws.send_json({"type": "open_file", "name": "Mine", "file": got["file"]})
        assert (await answer(ws, "save_state"))["loaded"] == "Mine" and e.world.tick == got["info"]["tick"]
        await ws.send_json({"type": "save", "name": "Mine"})
        assert "kept in the browser" in (await answer(ws, "save_state"))["problem"]
        live(e, 20)  # and none when it stops, either

    serve(e, talk, base_cfg=base)
    assert [p.name for p in folder.glob("*.npz")] == ["old.npz"]

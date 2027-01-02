"""Keeps a world running and answers the pages that show it and steer it: what they ask for, what is new, saves, other worlds.
How messages get here and back isn't its business: over a WebSocket they come through server.py; in a browser, where the world can run
beside the page, it is another way. A page is whatever can be sent text and bytes."""

import asyncio
import base64
import contextlib
import copy
import json
import random
import sys
import threading
import time
import traceback
from typing import Protocol

from . import difficulty, fresh, keys, protocol, saves, tuning
from .config import ROOT, derive, load
from .agents import avatar, models, system  # noqa: F401  system is only used at the first tick, but must be as old as the settings: read later, newer code could look for some that aren't there
from .agents.models import patience
from .agents.body import populate
from .agents.attempts import AttemptLog
from .agents.chronicle import Chronicler
from .agents.mind import AgentRuntime
from .engine import Engine
from .landscapes import kind_of
from .leap import leap
from .systems.block import corner
from .systems.monster import MOST, summon
from .systems.climate import settle
from .systems.clock import keeping_time
from .systems.seasons import turn_to
from .systems.water import pour
from .systems.weather import strike
from .terrain import generate

TUNED = ROOT / "config" / "tuned.toml"  # where "Save" in the tuning panel writes
FRAME_INTERVAL = 0.1  # at most 10 frames per second per viewer
CHAT_HISTORY = 100  # lines of speech a newly opened viewer gets
EVENT_HISTORY = 30  # and of everything else that has happened
TALKED_OF = {"monster_came", "monster_struck", "monster_turned", "monster_left", "monster_died", "said", "called", "born", "died", "gave", "traded", "attack", "stole", "lightning_hit", "caught_fire", "fire_out", "entered", "left", "learned", "forgot"}
AVATAR_LOOKS = 20  # times a second that a person's being is looked after between the ticks
AVATAR_ALONE = 60  # seconds without any viewer after which it leaves
SMALLEST, LARGEST = 16, 256  # cells along each side of a new world
SPEEDS = {0, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100}
THREADS = sys.platform != "emscripten"  # a browser has none for Python: there everything waits for what takes long


class Page(Protocol):
    """Who shows the world: a WebSocket, for example."""

    closed: bool

    async def send_str(self, text: str) -> None: ...

    async def send_bytes(self, data: bytes) -> None: ...


class Host:
    def __init__(self, engine: Engine, base_cfg: dict | None = None, loaded: saves.Loaded | None = None, config: str | None = None, play: bool = False, goes_on: bool = False):
        """`loaded` is a save to begin with; `base_cfg` then the settings from the config file, which is at `config`. `play`: it
        runs at once, instead of waiting for somebody to start it. `goes_on`: nobody has asked for a new world, so that a page which keeps
        worlds may put its last one in its place."""
        self.engine, self.loaded, self.config, self.play = engine, loaded, config, play
        self.base_cfg = copy.deepcopy(base_cfg or engine.world.cfg)  # for "Defaults" in the tuning panel
        self.clients: dict[Page, dict] = {}  # open pages -> what they look at, and what they know already
        self.shows: dict[Page, asyncio.Task] = {}
        self.save_lock = asyncio.Lock()
        self.saving: set = set()  # saves under way
        self.autosaved: dict = {}  # the last autosave: of which world, when, and how it went
        self.making: set = set()  # worlds being made
        self.telling: set = set()  # messages on their way
        self.tuned: dict = {}  # (section, key) -> what somebody has set in the tuning panel since the open world was loaded, or Tonglands started
        self.usual: dict[str, float] = {}  # settings that new worlds begin with, "section.key" -> value: a page has kept them
        self.first = None if loaded else (engine.world, engine.world.tick)  # the world this began with by itself, as long as it is new
        self.goes_on = goes_on and loaded is None
        self.tasks: list[asyncio.Task] = []
        self.deals = models.replace_missing  # what is done in a loaded world whose models aren't all there

    async def start(self) -> None:
        engine = self.engine
        engine.log_errors = True
        engine.runtime = AgentRuntime(engine)
        engine.chronicler = Chronicler(engine)
        engine.chronicler.changed = lambda: tell_later(self, engine.chronicler.state())
        if self.loaded is not None:
            saves.put(engine, self.loaded)
            engine.runtime.missing = self.deals  # when it begins to run: until then a page may hand in the keys that are missing
        engine.running = engine.running or self.play
        knock(self)
        ac = engine.world.cfg["agents"]
        engine.attempts = AttemptLog(ac["attempts_file"], model=lambda name="": engine.runtime.runs(name), failures=ac["failures_file"])
        self.tasks = [asyncio.create_task(work) for work in (keep_autosaving(self), engine.run(), engine.runtime.run(), mind_avatar(self))]

    def wait_no_longer(self) -> None:
        """It is about to stop: whoever waits for a new world needn't any more."""
        for made in self.making:
            if not made.done():
                made.set_result(None)

    async def stop(self) -> None:
        if self.saving:  # a save that was asked for is still written
            await asyncio.wait(set(self.saving), timeout=10)
        for task in self.tasks:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        if autosave_due(self, 0):  # what has happened since the last one
            await autosave(self)
        await self.engine.runtime.close()
        await self.engine.chronicler.close()


async def beside(work, *args):
    """What takes a moment, such as writing a file, without everything else waiting for it, where that is possible."""
    return await asyncio.get_running_loop().run_in_executor(None, work, *args) if THREADS else work(*args)


def world_meta(host: Host) -> dict:
    """What a viewer has to know about the world, and how the config file says right now that it should look."""
    view = host.base_cfg.get("view", {})
    with contextlib.suppress(OSError, ValueError):  # gone, or being edited: as it was at the start
        view = load(host.config).get("view", view)
    return {**protocol.meta(host.engine.world), "outdated": fresh.program_is_old(), "guide": guide_facts(host.engine.world.cfg), "look": view, "starts": host.base_cfg["time"]["start"], "founders": int(host.base_cfg["agents"]["count"]), "leaps": True, "summons": True, "cut": corner(host.engine.world)}


def set_own(host: Host) -> str | None:
    """What the config file says right now of a person's own being: so one can try something else without starting anew."""
    try:
        now, cfg = load(host.config), host.engine.world.cfg
        cfg["avatar"] = now.get("avatar", {})
        for kind in ("lengths", "rates"):  # its lifespan and speed
            cfg[kind]["avatar"] = now[kind].get("avatar", {})
        derive(cfg)
    except ValueError as e:  # being edited, or a slip of the pen
        return f"the config can't be read: {e}"
    except OSError:
        pass  # gone: as it was at the start
    return None


def guide_facts(cfg: dict) -> dict:
    """The numbers in the guide for players (frontend/src/ui/chapters.ts), as they hold in this world."""
    hours = lambda ticks: ticks / cfg["time"]["day_ticks"] * 24
    life = cfg["genes"]["lifespan"]["mean"] / cfg["time"]["day_ticks"]
    return {
        "year": int(cfg.get("year", {}).get("days", 0)),
        "life": round(life),
        "grown": round(life * cfg["life"]["adult_share"]),
        "most": int(cfg["life"]["max_population"]),
        "shelter": int(cfg["shelter"]["wood_needed"]),
        "house": [int(cfg["house"][k]) for k in ("wood", "clay", "stone", "shelter_saves")],
        "housed": round(cfg["house"]["sleep"]),
        "spear": int(cfg["spear"]["wood"]),
        "bow": [int(cfg["bow"][k]) for k in ("wood", "arrow_wood", "arrows", "range")],
        "boat": [int(cfg["boat"]["wood"]), round(cfg["boat"]["lasts"])],
        "clay": int(cfg["pot"]["clay"]),
        "metal": int(cfg["axe"]["metal"]),
        "axe": int(cfg["axe"]["wood"]),
        "pickaxe": [int(cfg["pickaxe"]["metal"]), int(cfg["pickaxe"]["wood"])],
        "sprouts": round(10 * cfg["plants"]["stump_sprouts"]),
        "burns": round(hours(cfg["campfire"]["ticks_per_wood"])),
        "sleep": round(cfg["tiredness"]["sleep_needed"]),
        "sheltered": round(cfg["tiredness"]["sleep_sheltered"]),
        "wild": round(cfg["tiredness"]["sleep_wild"]),
        "cycle": round(cfg["tiredness"]["cycle"]),
        "mellows": bool(cfg["deer"]["enabled"]),
        "snarls": bool(cfg["wolves"]["enabled"]),
        "monster": bool(cfg["monster"]["enabled"]),
    }


async def welcome(host: Host, page: Page) -> None:
    """A page has opened: it is told how everything stands, and from now on what is new."""
    engine = host.engine
    await page.send_str(json.dumps(world_meta(host)))
    await page.send_str(json.dumps(tuning.describe(engine.world.cfg, host.base_cfg)))
    await page.send_str(json.dumps(saves_state(host)))
    await page.send_str(json.dumps(autosave_state(host)))
    await page.send_str(json.dumps(keys.told(greets=True)))
    knock(host)  # a local model may have been started meanwhile
    host.clients[page] = {
        "view": {"x": 0, "y": 0, "w": engine.world.w, "h": engine.world.h, "max_dim": 1024, "layers": []},
        "dirty": True, "tick": -1, "event_id": engine.next_event_id - 1, "word_id": engine.next_word_id - 1,
    }
    # What was said before this one opened; later lines arrive with the frames.
    await page.send_str(json.dumps(conversation(engine)))
    await page.send_str(json.dumps(engine.chronicler.state()))

    async def shows():
        with contextlib.suppress(ConnectionResetError):  # it has just gone
            await show(host, page)

    host.shows[page] = asyncio.create_task(shows())


def farewell(host: Host, page: Page) -> None:
    """It has gone."""
    if page in host.shows:
        host.shows.pop(page).cancel()
    host.clients.pop(page, None)


async def show(host: Host, page: Page) -> None:
    """Everything that is new, as long as it is there."""
    engine, state = host.engine, host.clients[page]
    while not page.closed:
        # Who is still thinking changes while the tick stands still: that is told by itself, a whole frame would be too much.
        thinks = sorted(engine.runtime.awaited(engine.world)) if engine.waiting and engine.runtime else []
        if thinks != state.get("thinks", []):
            state["thinks"] = thinks
            await page.send_str(json.dumps({"type": "thinks", "left": thinks}))
        # Also when it starts or stops waiting for minds: the tick stands still then.
        if state["dirty"] or state["tick"] != engine.world.tick or state.get("waiting") != engine.waiting or engine.next_event_id - 1 > state["event_id"] or engine.next_word_id - 1 > state["word_id"]:
            state["dirty"], state["tick"], state["waiting"] = False, engine.world.tick, engine.waiting
            events = engine.events_after(state["event_id"])[-50:]
            if events:
                state["event_id"] = events[-1]["id"]
            words, state["word_id"] = engine.words_after(state["word_id"]), engine.next_word_id - 1
            await page.send_bytes(protocol.encode_frame(engine, state["view"], events, words))
        await asyncio.sleep(FRAME_INTERVAL)


async def handle(host: Host, page: Page, data: dict) -> None:
    """What a page asks for or wants done."""
    engine = host.engine
    state = host.clients[page]
    kind = data.get("type")
    world = engine.world  # may have been replaced by a reset
    if kind == "view":
        state["view"].update({k: data[k] for k in ("x", "y", "w", "h", "max_dim", "layers") if k in data})
        state["dirty"] = True
    elif kind == "control" and data.get("action") == "reset":
        await reset_world(host, data.get("seed"), data.get("size"), bool(data.get("any")), data.get("hour"), data.get("count"))
    elif kind == "control":
        handle_control(engine, data)
        state["dirty"] = True
    elif kind == "summon":
        wanted = max(1, min(MOST, int(data.get("many", 1))))
        await page.send_str(json.dumps({"type": "summoned", "wanted": wanted, "came": summon(world, engine, wanted)}))
        mark_dirty(host)
    elif kind == "ignite":
        x, y = int(data["x"]) % world.w, int(data["y"]) % world.h
        strike(world, engine, x, y, cause="ignite", log=bool(data.get("log", True)))
        state["dirty"] = True
    elif kind == "pour":
        x, y = int(data["x"]) % world.w, int(data["y"]) % world.h
        amount = max(0.0, min(4.0, float(data.get("amount", 0.5))))
        radius = max(0, min(8, int(data.get("radius", 1))))
        pour(world, x, y, amount, radius)
        if data.get("log", True):
            engine.emit("pour", x=x, y=y)
        state["dirty"] = True
    elif kind == "set_time":
        leap(world, float(data["hour"]))
        mark_dirty(host)
    elif kind == "set_day":
        turn_to(world, int(data["day"]))
        settle(world, weather_before(world))  # snow and ice as they would be by then
        mark_dirty(host)
    elif kind == "set_param" and data.get("section") == "difficulty":
        base = host.base_cfg
        keeping_time(world, lambda: difficulty.put(world.cfg, base, float(data["value"])))
        for name in difficulty.names(base):  # what was set by hand before gives way
            host.tuned.pop(tuple(name.rsplit(".", 1)), None)
        host.tuned["difficulty", "level"] = float(data["value"])
        mark_dirty(host)
        await broadcast(host, tuning.describe(world.cfg, base))
    elif kind == "set_param":
        done = []
        keeping_time(world, lambda: done.append(tuning.apply(world.cfg, data["section"], data["key"], data["value"])))
        if done[0]:
            host.tuned[data["section"], data["key"]] = data["value"]
            mark_dirty(host)
            await broadcast(host, tuning.describe(world.cfg, host.base_cfg))
    elif kind == "default_params":
        keeping_time(world, lambda: tuning.defaults(world.cfg, host.base_cfg))
        host.tuned.clear()
        mark_dirty(host)
        await broadcast(host, tuning.describe(world.cfg, host.base_cfg))
    elif kind == "usual":
        values = data.get("values")
        host.usual = {str(name): float(v) for name, v in (values if isinstance(values, dict) else {}).items() if isinstance(v, (int, float))}
        if untouched(host):
            keeping_time(world, lambda: begin_with(world.cfg, host.base_cfg, host.usual))
            mark_dirty(host)
            await broadcast(host, tuning.describe(world.cfg, host.base_cfg))
    elif kind == "save_params":  # by the technical viewer; the page keeps them itself
        TUNED.write_text(tuning.to_toml(world.cfg, host.base_cfg))
        await page.send_str(json.dumps({"type": "saved", "path": str(TUNED.relative_to(ROOT))}))
    elif kind == "save":
        # Not awaited here: it may have to wait for thoughts, and Pause must still work.
        task = asyncio.create_task(answer(page, save_world(host, str(data.get("name") or ""), bool(data.get("overwrite")))))
        host.saving.add(task)
        task.add_done_callback(host.saving.discard)
    elif kind == "autosave":
        if not in_browser(host):
            saves.autosaves(bool(data.get("on")))
        await broadcast(host, autosave_state(host))
        if data.get("on") and not in_browser(host):  # at once, so that one sees that it works
            task = asyncio.create_task(autosave(host))
            host.saving.add(task)
            task.add_done_callback(host.saving.discard)
    elif kind == "load":
        await answer(page, load_world(host, str(data.get("name") or "")))
    elif kind == "download":
        task = asyncio.create_task(hand_out(host, page, data))
        host.saving.add(task)
        task.add_done_callback(host.saving.discard)
    elif kind == "open_file":
        await answer(page, open_file(host, str(data.get("name") or ""), str(data.get("file") or "")))
    elif kind == "delete_save":
        await answer(page, delete_save(host, str(data.get("name") or "")))
    elif kind == "chronicle":
        await page.send_str(json.dumps(engine.chronicler.state()))
    elif kind == "chronicle_now":
        engine.chronicler.ask(str(data.get("length") or ""), str(data.get("model") or ""))
    elif kind == "avatar":
        # While the world is paused nobody can do anything, and a person no more than the others: only come and go.
        # What they choose is done when it goes on.
        problem = set_own(host) if data.get("do") == "enter" else None
        problem = problem or avatar.command(world, engine, data, paused=not engine.running)
        mark_dirty(host)
        await page.send_str(json.dumps({**me_now(engine), **({"problem": problem} if problem else {})}))
    elif kind == "avatar_state":
        await page.send_str(json.dumps(me_now(engine)))
    elif kind == "avatar_options":
        await page.send_str(json.dumps(avatar.options(world, data)))
    elif kind == "agent":
        await page.send_str(json.dumps(protocol.agent_detail(world, str(data.get("id")))))
    elif kind == "model":
        if models.switch(world, str(data.get("id")), str(data.get("name") or "")):
            knock(host)
            mark_dirty(host)
        await page.send_str(json.dumps(protocol.agent_detail(world, str(data.get("id")))))
    elif kind == "connect":  # the provider may take its time, and nobody waits for it
        task = asyncio.create_task(connect(host, page, str(data.get("provider")), str(data.get("key") or "")))
        host.telling.add(task)
        task.add_done_callback(host.telling.discard)
    elif kind == "count_anew":  # what has been spent so far no longer counts towards the limit
        engine.runtime.before -= engine.runtime.spent
        mark_dirty(host)
    elif kind == "deal_models":
        await engine.runtime.knock(world)  # a server may have been started, or stopped, since
        if world is engine.world:
            engine.runtime.deal(world, models.deal_anew)
        mark_dirty(host)
    elif kind == "inspect":
        await page.send_str(json.dumps(protocol.inspect(world, data["x"], data["y"])))
    elif kind == "sides":
        block = [int(data[k]) for k in ("x", "y", "w", "h")]
        block[2:] = [max(1, min(size, n)) for size, n in zip((world.w, world.h), block[2:])]
        await page.send_str(json.dumps(protocol.sides(world, *block)))
    elif kind == "section":
        await page.send_str(json.dumps(protocol.section(world, data.get("axis", "row"), data["index"])))


def conversation(engine: Engine) -> dict:
    """What was said before a viewer came; `all` has what happened between the beings as well,
    `events` the latest of everything but speech."""
    return {
        "type": "chat",
        "lines": [e for e in engine.events if e["kind"] == "said"][-CHAT_HISTORY:],
        "all": [e for e in engine.events if e["kind"] in TALKED_OF][-2 * CHAT_HISTORY:],
        "events": [e for e in engine.events if e["kind"] not in ("said", "overrun")][-EVENT_HISTORY:],
    }


async def answer(page, work) -> None:
    """Tell the viewer that asked for a save or a load how it went."""
    try:
        said = await work
    except saves.SaveError as e:
        said = {"problem": str(e)}
    except OSError as e:  # disk full, no rights
        said = {"problem": f"that didn't work: {e.strerror or e}"}
    except Exception as e:  # ours to fix, but the viewer mustn't wait for ever
        print("".join(traceback.format_exception(e)))
        said = {"problem": f"that didn't work: {type(e).__name__}: {e}"[:300]}
    if not page.closed:
        await page.send_str(json.dumps({"type": "save_state", **said}))


async def save_world(host: Host, name: str = "", overwrite: bool = False) -> dict:
    """Save the state at a quiet moment: thoughts that are under way are finished first, no new ones start."""
    if in_browser(host):
        raise saves.SaveError("worlds are kept in the browser: [saves] keep_in in the config")
    engine: Engine = host.engine
    path = saves.path_for(name or saves.default_name(engine.world))
    async with host.save_lock:
        if path.exists() and not overwrite:
            return {"exists": path.stem}
        shot = await quiet(engine, path.stem)
        await beside(saves.write, path, *shot)
    await broadcast(host, saves_state(host))
    return {"saved": path.stem, "tick": shot[0]["tick"]}


async def quiet(engine: Engine, name: str) -> tuple[dict, dict, dict]:
    """A snapshot once nobody thinks any more."""
    engine.hold = True
    try:
        until = time.monotonic() + patience(engine.world.cfg) + 5
        while any(a.thinking for a in engine.world.agents.values()) and time.monotonic() < until:
            await asyncio.sleep(0.02)
        return saves.snapshot(engine, name)
    finally:
        engine.hold = False


def in_browser(host: Host) -> bool:
    """Whether the pages keep the worlds, each browser its own, instead of the folder of saves."""
    return host.base_cfg.get("saves", {}).get("keep_in") == "browser"


async def hand_out(host: Host, page, data: dict) -> None:
    """A world as a file, for a page: the one kept as `name`, or without that the present one, which is to be called `as`.
    `auto`: at once and under its usual name for that, without waiting for thoughts. `ref` comes back with it."""
    engine: Engine = host.engine
    try:
        async with host.save_lock:
            if data.get("name"):
                path = saves.path_for(str(data["name"]))
                if in_browser(host) or not path.exists():
                    raise saves.SaveError(f"there is no save called “{path.stem}”")
                name, info, file = path.stem, None, await beside(path.read_bytes)
            else:
                auto = bool(data.get("auto"))
                name = saves.path_for(saves.autosave_name(engine.world) if auto else str(data.get("as") or "") or saves.default_name(engine.world)).stem
                shot = saves.snapshot(engine, name) if auto else await quiet(engine, name)
                info, file = shot[0], await beside(lambda: saves.packed(*shot))
        said = {"name": name, "info": info, "file": base64.b64encode(file).decode()}
    except (saves.SaveError, OSError) as e:
        said = {"problem": str(e)}
    except Exception as e:
        print("".join(traceback.format_exception(e)))
        said = {"problem": f"that didn't work: {type(e).__name__}: {e}"[:300]}
    if not page.closed:
        await page.send_str(json.dumps({"type": "world_file", "ref": data.get("ref"), **said}))


async def open_file(host: Host, name: str, text: str) -> dict:
    """Goes on from a file that somebody has sent. It is kept with the others, under a name that is free, unless the page does that."""
    name = saves.fitting(name)
    try:
        file = base64.b64decode(text, validate=True)
    except ValueError:
        raise saves.SaveError(f"“{name}” has arrived damaged") from None
    async with host.save_lock:
        loaded = saves.read(file, host.base_cfg, name)
        if not in_browser(host):
            path = saves.path_for(saves.free(name, lambda n: saves.path_for(n).exists()))
            path.parent.mkdir(parents=True, exist_ok=True)
            await beside(path.write_bytes, file)
            name = path.stem
        said = await go_on_from(host, loaded)
    await broadcast(host, saves_state(host))
    return {**said, "loaded": name, "info": loaded.info}


def untouched(host: Host) -> bool:
    """Whether the world that is open is the one this began with by itself, and nothing has happened in it yet."""
    return host.first is not None and host.first[0] is host.engine.world and host.first[1] == host.engine.world.tick


def begin_with(cfg: dict, base: dict, usual: dict) -> None:
    """The settings of a new world: those of the config, but for what somebody has kept as their own."""
    if "difficulty.level" in usual:
        difficulty.put(cfg, base, usual["difficulty.level"])
    for name, value in usual.items():
        section, _, key = name.rpartition(".") if not name.startswith("minds.") else ("minds", ".", name.removeprefix("minds."))
        if section != "difficulty":
            tuning.apply(cfg, section, key, value)


async def hand_over(host: Host) -> None:
    """It is about to stop. If the pages keep the worlds, they get this one as it is now, and those that save by themselves do."""
    engine = host.engine
    if not in_browser(host) or untouched(host) or not host.clients:
        return
    try:
        info, *rest = saves.snapshot(engine, saves.path_for(saves.autosave_name(engine.world)).stem)
        file = await beside(saves.packed, info, *rest)
        await broadcast(host, {"type": "world_file", "ref": 0, "name": info["name"], "info": info, "file": base64.b64encode(file).decode()})
    except Exception as e:  # it stops all the same
        print(f"The last moments couldn't be saved: {type(e).__name__}: {e}")


def saves_state(host: Host) -> dict:
    """`deletes`: this version can delete them, which older ones can't. `files`: the same for downloading and opening them."""
    kept = in_browser(host)
    return {"type": "saves", "saves": [] if kept else saves.listing(), "deletes": True, "files": True, "keep_in": "browser" if kept else "folder", **({"goes_on": True} if kept and host.goes_on and untouched(host) else {})}


async def delete_save(host: Host, name: str) -> dict:
    path = saves.path_for(name)
    async with host.save_lock:  # not while one is being written or read
        saves.delete(path)
    print(f"Deleted the save “{path.stem}”")
    await broadcast(host, saves_state(host))
    return {"deleted": path.stem}


def autosave_state(host: Host) -> dict:
    """What the viewer shows of it: whether it is on, and the last one of this world, or what went wrong."""
    last = host.autosaved
    return {"type": "autosave", "on": not in_browser(host) and saves.autosaves(), "minutes": host.base_cfg["autosave"]["minutes"], **({k: last[k] for k in ("tick", "at", "problem") if k in last} if last.get("world") is host.engine.world else {})}


async def autosave(host: Host) -> None:
    """Nothing is held up for it: a thought that is under way is thought again after loading."""
    engine: Engine = host.engine
    async with host.save_lock:
        world = engine.world
        host.autosaved = last = {"world": world, "when": time.monotonic(), "seen": world.tick}
        try:
            path = saves.path_for(saves.autosave_name(world))
            shot = saves.snapshot(engine, path.stem)
            await beside(saves.write, path, *shot)
            last.update(tick=shot[0]["tick"], at=shot[0]["saved"])
        except Exception as e:  # disk full, say: the world goes on, and one is told
            last["problem"] = f"{getattr(e, 'strerror', None) or e}"[:200]
            print(f"Autosave failed: {type(e).__name__}: {e}")
    await broadcast(host, saves_state(host))
    await broadcast(host, autosave_state(host))


def autosave_due(host: Host, wait: float) -> bool:
    """Whether it is on, something has happened in this world since the last one, and that was long enough ago."""
    last, world = host.autosaved, host.engine.world
    if in_browser(host):  # the page does it
        return False
    if last.get("world") is not world:  # another one: it counts from now, and untouched it isn't kept
        host.autosaved = {"world": world, "when": time.monotonic(), "seen": world.tick}
        return False
    return world.tick != last["seen"] and time.monotonic() - last["when"] >= wait and saves.autosaves()


async def keep_autosaving(host: Host) -> None:
    while True:
        if autosave_due(host, 60 * float(host.base_cfg["autosave"]["minutes"])):
            await autosave(host)
        await asyncio.sleep(1.0)


async def load_world(host: Host, name: str) -> dict:
    """Put a saved state in place of the present one, and tell every viewer."""
    async with host.save_lock:
        return await go_on_from(host, saves.read(saves.path_for(name), host.base_cfg))


async def go_on_from(host: Host, loaded: saves.Loaded) -> dict:
    engine: Engine = host.engine
    saves.put(engine, loaded)
    host.tuned.clear()
    dealt = engine.runtime.deal(engine.world, host.deals)
    knock(host)
    print(f"Loaded “{loaded.info['name']}”: tick {loaded.info['tick']}, saved {loaded.info['saved']}")
    for state in host.clients.values():
        state["dirty"], state["event_id"] = True, engine.next_event_id - 1
    for message in (
        world_meta(host),
        tuning.describe(engine.world.cfg, host.base_cfg),
        conversation(engine),
        engine.chronicler.state(),
        me_now(engine),
    ):
        await broadcast(host, message)
    return {"loaded": loaded.info["name"], "tick": loaded.info["tick"], **({"dealt": dealt} if dealt else {})}


async def connect(host: Host, page: Page, provider: str, key: str) -> None:
    """Somebody has entered a key, or wants it to be forgotten: keys.py. The page is told whether it works; one that doesn't isn't taken."""
    if provider not in keys.PROVIDERS:
        return
    runtime, state, said = host.engine.runtime, "gone", ""
    if key:
        state, said = await models.check(runtime.openai.wire, provider, key) if keys.usable(key) else ("refused", "That doesn't look like a key")
    if state != "refused":
        keys.take(provider, key)
        world, names = host.engine.world, {m["name"] for m in models.listed(host.engine.world.cfg) if m["provider"] == provider}
        for name in names:  # what went wrong with the one before says nothing about this one
            runtime.line(name).begin_anew()
        # Nobody has thought yet: all begin with the models there are now. Later on only those get one who have none.
        fresh = bool(key) and not any(done["calls"] for done in world.minds.values())
        runtime.deal(world, models.deal_anew if fresh else models.deal_connected)
        if key and not fresh and not any(a.model in names for a in world.agents.values() if a.alive):
            runtime.say(world, f"{models.listing(sorted(names))} can be used now. To have Tonglings think with it, deal the models anew under Tuning, or choose it in a Tongling's panel.")
        knock(host)  # without a key a local model may be needed again
        mark_dirty(host)
        await broadcast(host, keys.told())
    if not page.closed:
        await page.send_str(json.dumps({"type": "connected", "provider": provider, "state": state, "said": said}))


def knock(host: Host) -> None:
    """Whether the local models are there: found out beside everything else."""
    engine = host.engine
    task = asyncio.create_task(engine.runtime.knock(engine.world))
    host.telling.add(task)
    task.add_done_callback(lambda t: (host.telling.discard(t), mark_dirty(host)))  # what it has found out is shown


def weather_before(world) -> float:
    """How much weather a world has behind it when one first sees it like that: less for a large one, which takes long."""
    return float(world.cfg["climate"]["settle_days"]) * min(1.0, 128 / max(world.w, world.h))


def most_founders(side: int, cfg: dict) -> int:
    """How many beings a new world can begin with (as in frontend/src/ui/founders.ts): half as many as it has cells along each side,
    so that there is land for them, and none too many for the sky, which strikes above max_population."""
    return max(1, min(side // 2, int(cfg["life"]["max_population"])))


def fresh_world(cfg: dict, any_seed: bool = False):
    """A new world with its first agents. With `any_seed`, if there isn't enough land for all of them, one from another seed."""
    dice = random.Random(cfg["world"]["seed"])
    for _ in range(40):
        world = generate(cfg, float(cfg["time"]["start"]), kind_of(cfg))
        populate(world)
        if not any_seed or not cfg["agents"]["enabled"] or len(world.agents) >= cfg["agents"]["count"]:
            break
        cfg = copy.deepcopy(cfg)
        cfg["world"]["seed"] = dice.randrange(1_000_000)
    now = time.localtime()
    world.begun = f"{now.tm_mday}.{now.tm_mon}.{now.tm_year} {now.tm_hour:02}.{now.tm_min:02}.{now.tm_sec:02}"
    settle(world, weather_before(world))
    return world


async def make_aside(host: Host, make, *args):
    """What `make` returns, worked out in a thread so that everything else goes on. None if Tonglands is stopped
    meanwhile: nobody needs it then, so nobody waits for it."""
    if not THREADS:
        await asyncio.sleep(0.05)  # so that a page can say that one is being made
        return make(*args)
    loop = asyncio.get_running_loop()
    made = loop.create_future()

    def finish(result, error):
        if made.done():
            return
        if error is None:
            made.set_result(result)
        else:
            made.set_exception(error)

    def work():
        result, error = None, None
        try:
            result = make(*args)
        except Exception as e:
            error = e
        with contextlib.suppress(RuntimeError):  # stopped by now
            loop.call_soon_threadsafe(finish, result, error)

    host.making.add(made)
    try:
        threading.Thread(target=work, daemon=True).start()
        return await made
    finally:
        host.making.discard(made)


async def reset_world(host: Host, seed=None, size=None, any_seed: bool = False, hour=None, count=None) -> None:
    """Generate a fresh world (optionally with another seed, size, hour to begin at and number of beings) and tell every viewer. Its settings
    are those of the config, with what has been tuned since; not those of the open world, which may be from an old save."""
    engine: Engine = host.engine
    cfg = copy.deepcopy(host.base_cfg)
    # As hard as somebody wants it to be from now on, or else as the one that is open.
    level = host.tuned.get(("difficulty", "level"), host.usual.get("difficulty.level", difficulty.level(engine.world.cfg)))
    begin_with(cfg, host.base_cfg, {**host.usual, "difficulty.level": level})
    for (section, key), value in host.tuned.items():
        if section != "difficulty":
            tuning.apply(cfg, section, key, value)
    now = engine.world.cfg
    cfg["world"].update({k: now["world"][k] for k in ("seed", "width", "height")})
    cfg["time"]["start"], cfg["agents"]["count"] = now["time"]["start"], now["agents"]["count"]
    derive(cfg)
    if seed is not None:
        cfg["world"]["seed"] = int(seed)
    if size is not None:
        cfg["world"]["width"] = cfg["world"]["height"] = max(SMALLEST, min(LARGEST, int(size)))
    if hour is not None:
        cfg["time"]["start"] = float(hour) % 24
    if count is not None:
        cfg["agents"]["count"] = max(1, min(most_founders(min(cfg["world"]["width"], cfg["world"]["height"]), cfg), int(count)))
    engine.running = False
    t0 = time.perf_counter()
    world = await make_aside(host, fresh_world, cfg, any_seed)
    if world is None:  # Tonglands is being stopped
        return
    engine.reset(world)
    if engine.chronicler:
        engine.chronicler.reset()
    print(f"Reset: seed {world.cfg['world']['seed']}, {world.w} x {world.h}, generated in {(time.perf_counter() - t0) * 1000:.0f} ms")
    meta = json.dumps(world_meta(host))
    for page, state in list(host.clients.items()):
        state["dirty"] = True
        state["event_id"] = engine.next_event_id - 1
        if not page.closed:
            await page.send_str(meta)
    await broadcast(host, tuning.describe(world.cfg, host.base_cfg))  # it may begin with others than the one before had
    await broadcast(host, engine.chronicler.state())


def mark_dirty(host: Host) -> None:
    """Have every viewer get a frame, even while the world waits or is paused."""
    for state in host.clients.values():
        state["dirty"] = True


def awaited(engine: Engine) -> list[str]:
    """For whom a person waits who has had their deed for this tick, or is on their way."""
    me = avatar.avatar_of(engine.world)
    return sorted(engine.runtime.awaited(engine.world)) if me and (avatar.waits(engine.world, me) or avatar.walks(me)) and engine.runtime else []


def me_now(engine: Engine) -> dict:
    return avatar.state(engine.world, awaited(engine))


async def mind_avatar(host: Host) -> None:
    """The avatar walks with every tick, as everybody does. In between it does what it has walked up to, and what the person
    has chosen while it had to wait. They hear at once when it has to, and for whom. While the world is paused it does
    nothing, like all of them. When nobody has watched for a while, it leaves."""
    engine: Engine = host.engine
    watched = time.monotonic()
    told, walked = (False, False, False, [], ""), -1
    while True:
        await asyncio.sleep(1.0 / AVATAR_LOOKS)
        try:
            if host.clients:
                watched = time.monotonic()
            elif time.monotonic() - watched > AVATAR_ALONE:
                avatar.leave(engine.world, engine)
            if engine.running and engine.world.tick == walked and avatar.advance(engine.world, engine):
                mark_dirty(host)
            walked = engine.world.tick
            done, problem = avatar.take_turn(engine.world, engine) if engine.running else (False, None)
            if done:
                mark_dirty(host)
            me = avatar.avatar_of(engine.world)
            now = (avatar.waits(engine.world, me), avatar.walks(me), me.is_sleeping(engine.world.tick), awaited(engine), avatar.comes_next(me)) if me else (False, False, False, [], "")
            if now != told or problem:
                told = now
                await broadcast(host, {**me_now(engine), **({"problem": problem} if problem else {})})
        except Exception as e:
            engine.report(e, "avatar")


async def broadcast(host: Host, message: dict) -> None:
    text = json.dumps(message)
    for page in list(host.clients):
        if not page.closed:
            with contextlib.suppress(ConnectionResetError):  # it has just gone
                await page.send_str(text)


def tell_later(host: Host, message: dict) -> None:
    """The same from where one can't wait for it."""
    task = asyncio.get_running_loop().create_task(broadcast(host, message))
    host.telling.add(task)
    task.add_done_callback(host.telling.discard)


def handle_control(engine: Engine, data: dict) -> None:
    action = data.get("action")
    if action == "play":
        engine.play(without=bool(data.get("without")))
    elif action == "pause":
        engine.running = False
    elif action == "step":
        engine.running = False
        for _ in range(max(1, min(10_000, int(data.get("count", 1))))):
            engine.step()
    if "speed" in data and float(data["speed"]) in SPEEDS:
        engine.speed = float(data["speed"])

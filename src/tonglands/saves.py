"""Saving the whole simulation to a file, and going on from it later.

A save holds everything the future depends on: the world's fields, every being with its memory,
notebook and genome, the animals, the settings, the state of all random generators, and what the
viewer and the chronicler still need (events, reports). A loaded world goes on exactly as the
original would have; only the minds may decide differently, because the model draws at random.

One file per save, saves/<name>.npz: the arrays, and one JSON text with the rest. Downloaded it is called <name>.tonglands, and
is the same; with [saves] keep_in = "browser" the pages keep them, and nothing is written here (frontend/src/net/keeper.ts). No pickle, so a
file can't run code, and a save survives changes to the program: what it lacks gets its default,
what the program no longer knows is left out. Settings the save doesn't have come from the config
the server was started with, and so do those that belong to the machine (MACHINE).
"""

import copy
import dataclasses
import io
import json
import math
import os
import re
import time
import zipfile
from collections import deque
from pathlib import Path

import numpy as np

from .beasts import MELLOW, SNARL, renamed
from .agents import axes, pickaxes
from .agents.avatar import make_mortal
from .agents.body import Agent, maturity
from .agents.character import fill
from .agents.genome import dress
from .agents.knowledge import rename, tell_of, tell_some
from .agents.names import name_reasons
from .config import derive
from .systems.clock import days
from .config import ROOT
from .systems.deer import Deer
from .systems.monster import Monster
from .systems.wolves import Wolf
from .world import World

SAVES = ROOT / "saves"
FORMAT = 1
CLASSES = {c.__name__: c for c in (Agent, Deer, Wolf, Monster)}
EXTRA = ("landmarks",)  # kept on the world without being one of its fields
MACHINE = [("agents", k) for k in ("llm_url", "slots", "think_timeout", "attempts_file", "failures_file")] + [("minds", k) for k in ("models", "spend_limit", "stake_near", "stake_cold")] + [("saves", "keep_in")]
LARGEST = 50_000_000  # bytes a file from elsewhere may have,
UNPACKED = 1_000_000_000  # and when it is unpacked


class SaveError(Exception):
    """Something the person can do something about; its text is shown to them."""


# ---------- turning state into JSON and arrays ----------

def _pack(v, arrays: dict):
    """JSON has fewer types than Python: the others are written as {"!": type, "v": value}."""
    if v is None or isinstance(v, (bool, str)) or type(v) in (int, float):
        return v
    if isinstance(v, np.ndarray):
        name = f"a{len(arrays)}"
        arrays[name] = v.copy()
        return {"!": "array", "v": name}
    if isinstance(v, np.generic):
        return {"!": "number", "t": v.dtype.str, "v": v.item()}
    if isinstance(v, np.random.Generator):
        return {"!": "random", "v": _pack(v.bit_generator.state, arrays)}
    if isinstance(v, list):
        return [_pack(x, arrays) for x in v]
    if isinstance(v, deque):
        return {"!": "deque", "max": v.maxlen, "v": [_pack(x, arrays) for x in v]}
    if isinstance(v, (tuple, set)):
        return {"!": type(v).__name__, "v": [_pack(x, arrays) for x in v]}
    if isinstance(v, dict):
        if all(isinstance(k, str) for k in v) and "!" not in v:
            return {k: _pack(x, arrays) for k, x in v.items()}
        return {"!": "dict", "v": [[_pack(k, arrays), _pack(x, arrays)] for k, x in v.items()]}
    if type(v).__name__ in CLASSES:
        return {"!": type(v).__name__, "v": {f.name: _pack(getattr(v, f.name), arrays) for f in dataclasses.fields(v)}}
    raise TypeError(f"can't save a {type(v).__name__}")  # better than a save with a hole in it


def _unpack(v, arrays):
    if isinstance(v, list):
        return [_unpack(x, arrays) for x in v]
    if not isinstance(v, dict):
        return v
    kind = v.get("!")
    if kind is None:
        return {k: _unpack(x, arrays) for k, x in v.items()}
    if kind == "array":
        return arrays[v["v"]]
    if kind == "number":
        return np.dtype(v["t"]).type(v["v"])
    if kind == "random":
        state = _unpack(v["v"], arrays)
        bits = getattr(np.random, state["bit_generator"])()
        bits.state = state
        return np.random.Generator(bits)
    if kind == "deque":
        return deque((_unpack(x, arrays) for x in v["v"]), maxlen=v["max"])
    if kind in ("tuple", "set"):
        return {"tuple": tuple, "set": set}[kind](_unpack(x, arrays) for x in v["v"])
    if kind == "dict":
        return {_unpack(k, arrays): _unpack(x, arrays) for k, x in v["v"]}
    return _build(CLASSES[kind], v["v"], arrays)


def _build(cls, values: dict, arrays):
    known = {f.name for f in dataclasses.fields(cls)}
    return cls(**{k: _unpack(x, arrays) for k, x in values.items() if k in known})


# ---------- a snapshot of a running engine ----------

def snapshot(engine, name: str) -> tuple[dict, dict, dict]:
    """Everything, copied at this moment: (what the list of saves shows, the state, its arrays)."""
    world, arrays = engine.world, {}
    fields = {f.name: _pack(getattr(world, f.name), arrays) for f in dataclasses.fields(World)}
    for agent_id, a in fields["agents"].items():
        if a["v"]["thinking"]:  # its answer is not in yet: it will think that thought again
            agent = world.agents[agent_id]
            asleep = agent.is_sleeping(world.tick)
            a["v"].update({"thinking": False, "writing_at_sleep": asleep} if asleep else {"thinking": False, "wake": True})
    for section, key in MACHINE:  # isn't read again anyway, and is nobody's business who gets the file
        fields["cfg"].get(section, {}).pop(key, None)
    state = {
        "world": fields,
        "extra": {k: _pack(getattr(world, k), arrays) for k in EXTRA if hasattr(world, k)},
        "engine": _pack({"events": list(engine.events), "next_event_id": engine.next_event_id, "speed": engine.speed}, arrays),
    }
    c = engine.chronicler
    if c is not None:
        state["chronicler"] = _pack({"decisions": list(c.decisions), "reports": c.reports, "last_tick": c.last_tick, "last_event_id": c.last_event_id, "previous": list(c.previous or ())}, arrays)
    info = {
        "format": FORMAT,
        "beasts": f"{MELLOW}s and {SNARL}s",
        "name": name,
        "saved": time.strftime("%Y-%m-%d %H:%M:%S"),
        "tick": world.tick,
        "day": round(days(world), 1),
        "seed": int(world.cfg["world"]["seed"]),
        "size": [world.w, world.h],
        "alive": sum(a.alive for a in world.agents.values()),
        "generation": max((a.generation for a in world.agents.values() if a.alive), default=0),
    }
    return info, state, arrays


def _write(f, info: dict, state: dict, arrays: dict) -> None:
    text = lambda d: np.frombuffer(json.dumps(d, ensure_ascii=False).encode(), np.uint8)
    np.savez_compressed(f, info=text(info), state=text(state), **arrays)


def packed(info: dict, state: dict, arrays: dict) -> bytes:
    """What `write` writes, for whoever keeps it somewhere else."""
    f = io.BytesIO()
    _write(f, info, state, arrays)
    return f.getvalue()


def write(path: Path, info: dict, state: dict, arrays: dict) -> None:
    """Written under another name first, so that a save is never half there."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f".{path.name}.part")
    try:
        with part.open("wb") as f:
            _write(f, info, state, arrays)
        os.replace(part, path)
    finally:
        part.unlink(missing_ok=True)


def delete(path: Path) -> None:
    """Takes a save away for good."""
    try:
        path.unlink()
    except FileNotFoundError:
        raise SaveError(f"there is no save called “{path.stem}”") from None


@dataclasses.dataclass
class Loaded:
    """A save that has been read, but isn't in an engine yet."""
    info: dict
    world: World
    engine: dict
    chronicler: dict | None


def _check(file: bytes, name: str) -> None:
    """A file from elsewhere can be anything: whether it is a saved world, and none that would fill the memory."""
    if len(file) > LARGEST:
        raise SaveError(f"“{name}” is too large")
    try:
        with zipfile.ZipFile(io.BytesIO(file)) as z:
            inside = {i.filename: i.file_size for i in z.infolist()}
    except (zipfile.BadZipFile, OSError, ValueError):
        inside = {}
    if not {"info.npy", "state.npy"} <= set(inside):
        raise SaveError(f"“{name}” isn't a saved world, or is damaged")
    if sum(inside.values()) > UNPACKED:
        raise SaveError(f"“{name}” is too large")


def read(path: Path | bytes, base_cfg: dict, name: str = "") -> Loaded:
    """Read a save file, or what is in one, which is called `name`. `base_cfg` are the settings the server was started with."""
    if isinstance(path, bytes):
        _check(path, name)
        path, file = Path(f"{name}.npz"), io.BytesIO(path)
    else:
        file = path
    try:
        with np.load(file, allow_pickle=False) as data:
            info, state = (json.loads(data[k].tobytes()) for k in ("info", "state"))
            if "beasts" not in info:  # from when Mellows and Snarls were deer and wolves
                state = renamed(state)
            arrays = {k: data[k] for k in data.files if k not in ("info", "state")}
        if info["format"] > FORMAT:
            raise SaveError(f"“{path.stem}” was written by a newer version of Tonglands")
        world = _build(World, state["world"], arrays)
        for k, v in state["extra"].items():
            if k in EXTRA:
                setattr(world, k, _unpack(v, arrays))
        if "minds" not in state["world"]:  # from before a world counted what it costs: it does from now on
            world.minds_from = world.tick
        if "creep" not in world.cfg.get("ground", {}) and world.cfg.get("climate", {}).get("soil_drain") == 0.0003:
            del world.cfg["climate"]["soil_drain"]  # from when all of it sank at once: with what creeps now, it would be too much
        if world.cfg.get("plants", {}).get("fertility_recovery") == 0.00005:
            del world.cfg["plants"]["fertility_recovery"]  # from when a field took a whole life to recover
        stoneless, houseless, bowless, boatless = ("pickaxe" not in world.cfg, "house" not in world.cfg, "bow" not in world.cfg, "boat" not in world.cfg)
        if "cycle" not in (tc := world.cfg.get("tiredness", {})):  # from when they slept every day: the usual limits of then don't fit any more
            for key, usual in (("tired_after", 14), ("exhausted_after", 20), ("drops_after", 30)):
                if tc.get(key) == usual:
                    del tc[key]
        ageless = "year" not in world.cfg  # from before there were seasons: its year begins now, as in a new world
        world.cfg = derive(merged(base_cfg, derive(world.cfg)))
        if ageless:
            world.year_shift = -float(math.floor(days(world)))
        make_mortal(world)
        fill(world)
        dress(world)
        rename(world.agents.values())
        name_reasons(world.agents.values())
        if "next_lying" not in state["world"]:  # from before there were axes: some of the grown get one
            axes.equip(world, [a for a in world.agents.values() if a.alive and maturity(world, a) >= 1], knowing=True)
        if stoneless:  # from before there were pickaxes: the same
            pickaxes.equip(world, [a for a in world.agents.values() if a.alive and maturity(world, a) >= 1], knowing=True)
        grown = [a for a in world.agents.values() if a.alive and maturity(world, a) >= 1]
        if houseless:
            tell_of("houses", grown, "shelters", 1 / 3)
        if bowless:
            tell_of("bows", grown, "spears", 1 / 4)
        if boatless:
            tell_of("rowboats", grown, "fishing", 1 / 6)
        if "next_monster" not in state["world"]:  # from before there was a monster: some have heard of it
            tell_some(world.cfg, [a for a in world.agents.values() if a.alive and maturity(world, a) >= 1])
        return Loaded(info, world, _unpack(state["engine"], arrays), _unpack(state.get("chronicler"), arrays))
    except FileNotFoundError:
        raise SaveError(f"there is no save called “{path.stem}”") from None
    except SaveError:
        raise
    except Exception as e:
        raise SaveError(f"“{path.stem}” can't be read: {type(e).__name__}: {e}"[:300]) from e


def put(engine, loaded: Loaded) -> None:
    """Make a loaded state the engine's own. It is paused then."""
    kept, chronicle = loaded.engine, loaded.chronicler
    engine.reset(loaded.world)
    engine.tick_seconds = float(loaded.world.cfg["time"]["tick_seconds"])
    # Event ids go on counting for the viewers that are open, so the old events move behind them.
    shift = engine.next_event_id - (kept["events"][0]["id"] if kept["events"] else kept["next_event_id"])
    engine.events.extend({**e, "id": e["id"] + shift} for e in kept["events"])
    engine.next_event_id = kept["next_event_id"] + shift
    engine.speed = kept["speed"]
    c = engine.chronicler
    if c is not None:
        c.reset()
        if chronicle:
            c.decisions.extend(tuple(d) for d in chronicle["decisions"])
            c.reports.extend(chronicle["reports"])
            c.last_tick, c.last_event_id = chronicle["last_tick"], chronicle["last_event_id"] + shift
            if chronicle.get("previous"):  # not in older saves
                c.previous = (chronicle["previous"][0], chronicle["previous"][1] + shift)


def merged(base: dict, saved: dict) -> dict:
    """The saved settings, on top of those the server has: new ones since then get their present value."""
    out = copy.deepcopy(base)
    for k, v in saved.items():
        out[k] = merged(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else copy.deepcopy(v)
    for section, key in MACHINE:
        if key in base.get(section, {}):
            out[section][key] = base[section][key]
    if "difficulty" in base:  # what easy and hard mean, the present config says; how hard it is, the world
        out["difficulty"] = {**copy.deepcopy(base["difficulty"]), "level": saved.get("difficulty", {}).get("level", 0.5)}
    if "view" in base:  # how it looks is up to who looks at it
        out["view"] = copy.deepcopy(base["view"])
    if "avatar" in base:  # and one's own being is up to oneself
        out["avatar"] = copy.deepcopy(base["avatar"])
        for kind in ("lengths", "rates"):
            out.get(kind, {}).pop("avatar", None)
            if own := base.get(kind, {}).get("avatar"):
                out[kind]["avatar"] = copy.deepcopy(own)
    return out


# ---------- files ----------

def default_name(world) -> str:
    return f"seed {world.cfg['world']['seed']}, day {days(world):.1f}"


LONGEST = 60  # characters in the name of a save


def autosave_name(world) -> str:
    """One for each world, written over again and again. Two with the same seed are told apart by when they were begun."""
    name = f"autosave, seed {world.cfg['world']['seed']}, {world.w} x {world.h}"
    if not world.begun:  # from an older version
        return name
    whole = f"{name}, {world.begun}"
    return whole if len(whole) <= LONGEST else f"autosave, {world.begun}"  # with a very long seed


def autosaves(on: bool | None = None) -> bool:
    """Whether autosave is on, as it is until somebody switches it off; with `on`, switch it. Remembered beside the saves, for the next start."""
    mark = SAVES / ".autosave"
    if on is not None:
        SAVES.mkdir(parents=True, exist_ok=True)
        mark.write_text("on" if on else "off", encoding="utf-8")
    try:
        return mark.read_text(encoding="utf-8").strip() != "off"
    except OSError:
        return True


def path_for(name: str, folder: Path = None) -> Path:
    """The file of a save. Names are words, not paths."""
    name = " ".join(name.split()).removesuffix(".npz")
    if not re.fullmatch(rf"[\w\-][\w\-., ()]{{0,{LONGEST - 1}}}", name) or name.endswith("."):
        raise SaveError("a name has up to 60 letters, digits, spaces, dots, commas, hyphens or brackets")
    return (folder or SAVES) / f"{name}.npz"


def fitting(name: str) -> str:
    """The name of a file from elsewhere, as far as it can be one here."""
    name = re.sub(r"[^\w\-., ()]+", " ", re.sub(r"\.(npz|tonglands)$", "", name.strip(), flags=re.IGNORECASE))
    return " ".join(name.split())[:60].lstrip(" .,()").rstrip(" .,") or "a world"


def free(name: str, taken) -> str:
    """The name, or the next one that nothing has yet: "name (2)". `taken`: whether there is one of that name."""
    n, out = 1, name
    while taken(out):
        n += 1
        out = f"{name[:60 - len(f' ({n})')].rstrip()} ({n})"
    return out


def listing(folder: Path = None) -> list[dict]:
    """What there is, latest first."""
    out = []
    for path in (folder or SAVES).glob("*.npz"):
        try:
            with np.load(path, allow_pickle=False) as data:
                info = json.loads(data["info"].tobytes())
            out.append({**info, "name": path.stem, "megabytes": round(path.stat().st_size / 1e6, 1), "at": path.stat().st_mtime})
        except Exception:  # not one of ours, or damaged: it mustn't hide the others
            continue
    return sorted(out, key=lambda s: -s["at"])

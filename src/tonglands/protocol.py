"""What the viewer gets: metadata, binary frames of a viewport, cell inspection, cross-sections.

The world wraps around: viewports may start anywhere and cross the seam.

A frame is one binary WebSocket message:
    uint32 little-endian header length | JSON header | layer bytes
Every layer is uint8, one byte per sampled cell. Fields are quantised to 0..255
between the min and max given in the metadata. The layers in FINE are for the 3D view, where
256 heights would show as steps: uint16, little-endian, with their range in the layer's header.
"""

import json
import math
import struct

import numpy as np

from . import things
from .agents import character, hearts, models, pots, tiredness
from .agents import sight
from .agents.body import ability, appearance, build, figure, in_days, looks, not_yet, stage
from .agents.knowledge import all_of, known, lesson_ticks, stands_still, teacher_of
from .agents.names import everybody
from .agents.calls import standing
from .agents.perception import thoughts_left
from .agents.relations import history
from .materials import MAT_COLORS, VEG_COLORS, Mat, Veg, legend
from .systems import houses
from .systems.climate import capacity
from .systems.clock import tick_at
from .systems.deer import size
from .systems.seasons import ICE_MOST, leaves, snow_share
from .systems.shelters import drop
from .systems.structures import NAMES


def _fields(world) -> dict:
    max_h = float(world.cfg["terrain"]["max_height"])
    return {
        # name: (label, unit, min, max, getter)
        "elev": ("Elevation", "layers", 0.0, max_h, lambda w: w.elev),
        "water": ("Water depth", "layers, square-root scale", 0.0, 4.0, lambda w: w.water),
        "gw_depth": ("Depth to groundwater", "layers", 0.0, 16.0, lambda w: w.elev - w.groundwater),
        "moisture": ("Moisture", "", 0.0, 1.0, lambda w: w.moisture),
        "heat": ("Heat", "", 0.0, 1.0, lambda w: w.heat),
        "fuel": ("Fuel", "", 0.0, 1.0, lambda w: w.fuel),
        "fertility": ("Fertility", "", 0.0, 1.0, lambda w: w.fertility),
        "flow": ("Catchment", "log10 cells", 0.0, 5.0, lambda w: np.log10(np.maximum(w.flow, 1.0))),
        "ash": ("Ash", "", 0.0, 1.0, lambda w: w.ash),
        "temperature": ("Temperature", "°C", -20.0, 40.0, lambda w: w.temperature),
        "humidity": ("Humidity", "of capacity", 0.0, 1.2, lambda w: w.vapour / capacity(w)),
        "cloud": ("Cloud", "layers", 0.0, 0.1, lambda w: w.cloud),
        "rain": ("Rain", "layers/tick", 0.0, 0.004, lambda w: w.rain),
        "snow": ("Snow", "of deep snow", 0.0, 1.0, snow_share),
        "ice": ("Ice", "thickness, from 0.6 on closed", 0.0, ICE_MOST, lambda w: w.ice),
        "leaves": ("Leaves on trees and bushes", "", 0.0, 1.0, leaves),
        "soil": ("Soil water", "layers", 0.0, 0.4, lambda w: w.soil),
        "food": ("Food", "units", 0.0, 2.0, lambda w: w.food),
        "growth": ("Plant growth", "", 0.0, 1.0, lambda w: w.growth),
        "fish": ("Fish", "", 0.0, 1.0, lambda w: w.fish),
        "broken": ("Broken trees", "", 0.0, 1.0, lambda w: w.broken),
        "felled": ("Felled trees", "", 0.0, 1.0, lambda w: w.felled),
        "vigor": ("Plant vigor", "", 0.0, 1.0, lambda w: w.vigor),
    }


CATEGORICAL = {
    "surface": lambda w: w.surface_material(),
    "veg": lambda w: w.veg,
    "springs": lambda w: w.springs.astype(np.uint8),
    "burning": lambda w: w.burning.astype(np.uint8),
    "river": lambda w: w.river.astype(np.uint8),  # the beds of rivers, also where one has dried up
}


# name: (max, getter); 0 is always the minimum
FINE = {
    "elev16": (lambda w: float(w.cfg["terrain"]["max_height"]), lambda w: w.elev),
    "water16": (lambda w: 16.0, lambda w: w.water),
}


def meta(world) -> dict:
    return {
        "type": "meta",
        "seed": world.cfg["world"]["seed"],
        "landscape": world.landscape,  # "" in worlds from before there were kinds
        "width": world.w,
        "height": world.h,
        "depth": world.depth,
        "max_height": float(world.cfg["terrain"]["max_height"]),
        "day_ticks": world.cfg["time"]["day_ticks"],
        "began": tick_at(world.cfg["time"]["start"], int(world.cfg["time"]["day_ticks"])),  # at which tick
        "fields": [
            {"name": name, "label": label, "unit": unit, "min": lo, "max": hi}
            for name, (label, unit, lo, hi, _) in _fields(world).items()
        ],
        "materials": legend(Mat, MAT_COLORS),
        "vegetation": legend(Veg, VEG_COLORS),
    }


def view_grid(world, view: dict):
    """Sampled cell indices for a requested viewport.

    The world wraps around, so x and y may be any integer (also negative) and the
    viewport may cross the seam. Width and height are capped at one map period.
    """
    x, y = int(view.get("x", 0)), int(view.get("y", 0))
    w = max(1, min(world.w, int(view.get("w", world.w))))
    h = max(1, min(world.h, int(view.get("h", world.h))))
    max_dim = max(64, min(2048, int(view.get("max_dim", 1024))))
    step = max(1, math.ceil(max(w, h) / max_dim))
    ys = (y + np.arange(0, h, step)) % world.h
    xs = (x + np.arange(0, w, step)) % world.w
    return x, y, w, h, step, ys, xs


def quantise(a: np.ndarray, lo: float, hi: float) -> np.ndarray:
    return np.clip((a - lo) * (255.0 / (hi - lo)), 0, 255).astype(np.uint8)


def hillshade(world, ys: np.ndarray, xs: np.ndarray, step: int, exaggeration: float = 2.0) -> np.ndarray:
    """0..255 shading for light from the north-west, on the sampled grid.

    Samples one extra row and column on each side (wrapping) so the slope is
    correct at the viewport edges too.
    """
    ys_p = np.concatenate([[ys[0] - step], ys, [ys[-1] + step]]) % world.h
    xs_p = np.concatenate([[xs[0] - step], xs, [xs[-1] + step]]) % world.w
    e = world.elev[ys_p[:, None], xs_p[None, :]]
    gx = (e[1:-1, 2:] - e[1:-1, :-2]) / (2 * step)
    gy = (e[2:, 1:-1] - e[:-2, 1:-1]) / (2 * step)
    nx, ny = -gx * exaggeration, -gy * exaggeration
    nz = np.ones_like(nx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    lx, ly, lz = -0.5, -0.5, 0.7071  # x right, y down: north-west and 45 degrees up
    shade = (nx * lx + ny * ly + nz * lz) / norm
    return np.clip(shade * 255, 0, 255).astype(np.uint8)


def encode_frame(engine, view: dict, events: list | None = None, words: list | None = None) -> bytes:
    world = engine.world
    x, y, w, h, step, ys, xs = view_grid(world, view)
    sel = (ys[:, None], xs[None, :])
    fields = _fields(world)

    layers, chunks, offset = [], [], 0
    for name in view.get("layers", []):
        if name in CATEGORICAL:
            data = np.ascontiguousarray(CATEGORICAL[name](world)[sel], dtype=np.uint8)
        elif name == "shade":
            data = hillshade(world, ys, xs, step)
        elif name == "water":
            # Square-root scale so thin streams still show up: 1 mm is visible, 4 layers is full.
            data = quantise(np.sqrt(world.water[sel]), 0.0, 2.0)
        elif name in FINE:
            top, get = FINE[name][0](world), FINE[name][1]
            raw = np.clip(np.round(get(world)[sel] * (65535.0 / top)), 0, 65535).astype("<u2").tobytes()
            layers.append({"name": name, "offset": offset, "length": len(raw), "bits": 16, "max": top})
            chunks.append(raw)
            offset += len(raw)
            continue
        elif name in fields:
            _, _, lo, hi, get = fields[name]
            data = quantise(get(world)[sel], lo, hi)
        else:
            continue
        raw = data.tobytes()
        layers.append({"name": name, "offset": offset, "length": len(raw)})
        chunks.append(raw)
        offset += len(raw)

    rows, cols = len(ys), len(xs)
    header = json.dumps({
        "type": "frame",
        "x": x, "y": y, "w": w, "h": h, "step": step, "cols": cols, "rows": rows,
        "layers": layers,
        "status": engine.status(),
        "events": events or [],
        **({"words": words} if words else {}),  # what will be said at the next tick
        "agents": agents_summary(world),
        "campfires": [[int(sx), int(sy), int(world.campfire[sy, sx]), round(float(world.damp[sy, sx]), 2)] for sy, sx in np.argwhere(world.campfire > 0)],
        "cold_fires": [[int(sx), int(sy), int(world.cold_fire[sy, sx]), round(float(world.damp[sy, sx]), 2)] for sy, sx in np.argwhere(world.cold_fire > 0)],
        "crops": crops(world),
        "deer": [[d.id, d.x, d.y, d.doing, round(size(world, d), 2), round(d.health, 2), round(d.food, 1), *([things.remains(world, d)] if not d.alive else [])] for d in world.deer.values()],
        "wolves": [[o.id, o.x, o.y, things.snarl_doing(world, o), round(o.health, 2), *([things.remains(world, o)] if not o.alive else [[], o.bit] if o.bit else [])] for o in world.wolves.values()],
        **({"monsters": [monster_summary(world, m) for m in world.monsters.values()]} if world.monsters else {}),
        "spears": [[s["x"], s["y"]] for s in world.spears.values()],
        **({"boats": [[b["id"], b["x"], b["y"], round(b["state"], 2), b["in"]] for b in world.boats.values()]} if world.boats else {}),
        "lying": [[t["x"], t["y"], t["kind"], round(pots.inside(t) if t["kind"] == "pot" else t["amount"], 1)] for t in world.lying.values()],
        "ditches": [[int(sx), int(sy)] for sy, sx in np.argwhere(world.top > 0)],
        "structures": [[int(sx), int(sy), int(world.structure[sy, sx]), round(float(world.structure_state[sy, sx]), 2)] for sy, sx in np.argwhere(world.structure > 0)],
        "shelters": [[int(sx), int(sy), round(float(world.shelter[sy, sx]), 2)] for sy, sx in np.argwhere((world.shelter > 0) & (world.house == 0))],
        **({"houses": [house_summary(world, *site) for site in world.houses]} if world.houses else {}),
    }).encode()
    return struct.pack("<I", len(header)) + header + b"".join(chunks)


def house_summary(world, x: int, y: int) -> list:
    """Where it is, how much of it is to be seen, and what it looks like. A finished one looks whole until it is in a bad state; then it loses
    its roof first."""
    h, state = world.houses[(x, y)], float(world.shelter[y, x])
    seen = 0.94 * houses.progress(world, x, y) if world.house[y, x] == houses.BEGUN else min(1.0, 0.55 + 0.9 * state)
    return [int(x), int(y), round(seen, 2), h["form"], h["walls"], h["roof"], h["paint"]]


def monster_summary(world, m) -> dict:
    return {
        "id": m.id, "x": m.x, "y": m.y, "doing": things.monster_doing(world, m), "health": round(m.health, 3),
        # When it struck and roared last, and where: so that whoever watches sees and hears each of them once.
        **({"strike": m.strike} if m.strike else {}),
        **({"roared": m.roared} if m.roared >= 0 else {}),
        **({} if m.alive else {"dead": True, "remains": things.remains(world, m)}),
    }


def crops(world) -> list[list]:
    """Every plant sown by agents: [x, y, species, growth, food on it, soil moisture]."""
    return [
        [int(x), int(y), int(world.veg[y, x]), round(float(world.growth[y, x]), 2), round(float(world.food[y, x]), 2), round(float(world.moisture[y, x]), 2)]
        for y, x in np.argwhere(world.tended > 0)
    ]


def decode_frame(buf: bytes) -> tuple[dict, dict]:
    """Inverse of encode_frame, for tests."""
    (n,) = struct.unpack_from("<I", buf)
    header = json.loads(buf[4:4 + n])
    base = 4 + n
    data = {
        l["name"]: np.frombuffer(buf[base + l["offset"]:base + l["offset"] + l["length"]], "<u2" if l.get("bits") == 16 else np.uint8).reshape(header["rows"], header["cols"])
        for l in header["layers"]
    }
    return header, data


def inspect(world, x: int, y: int) -> dict:
    x, y = int(x) % world.w, int(y) % world.h
    values = {name: round(float(get(world)[y, x]), 3) for name, (_, _, _, _, get) in _fields(world).items()}
    return {
        "type": "inspect",
        "x": x,
        "y": y,
        "values": values,
        "things": things.describe(world, x, y),
        "nature": things.nature(world, x, y),
        "beings": everybody(world),  # whose names may stand in there
        "slope": {"falls": round(drop(world, x, y), 2), "most": float(world.cfg["structures"]["steepest"])},  # layers across the cell, and what one can build on
        "groundwater": round(float(world.groundwater[y, x]), 3),
        "surface": Mat(int(world.surface_material()[y, x])).name.lower(),
        "veg": Veg(int(world.veg[y, x])).name.lower(),
        "spring": bool(world.springs[y, x]),
        "burning": bool(world.burning[y, x]),
        "structure": NAMES.get(int(world.structure[y, x])),
        "shelter": round(float(world.shelter[y, x]), 2),
        **({"house": houses.called(world, x, y)} if world.house[y, x] else {}),
        "plant": {
            "tended": round(float(world.tended[y, x]), 2),
            "age_days": round(float(world.age[y, x]) / world.cfg["time"]["day_ticks"], 2),
            "genome": {
                "yield": round(float(world.g_yield[y, x]), 3),
                "drought": round(float(world.g_drought[y, x]), 3),
                "speed": round(float(world.g_speed[y, x]), 3),
            },
        },
        "river": bool(world.river[y, x]),
        "flow": int(world.flow[y, x]),
        "column": [Mat(m).name.lower() for m in world.column(x, y)],
    }


def section(world, axis: str, index: int) -> dict:
    """A vertical slice along one row ("row") or column ("col")."""
    if axis == "col":
        index = int(index) % world.w
        sel = (slice(None), index)
        under = world.under[:, :, index]
    else:
        axis, index = "row", int(index) % world.h
        sel = (index, slice(None))
        under = world.under[:, index, :]
    return {
        "type": "section",
        "axis": axis,
        "index": index,
        "elev": np.round(world.elev[sel], 2).tolist(),
        "water": np.round(world.water[sel], 2).tolist(),
        "groundwater": np.round(world.groundwater[sel], 2).tolist(),
        "top": world.top[sel].tolist(),
        "veg": world.veg[sel].tolist(),
        "under": under.T.tolist(),  # one list of layer ids per position
    }


def sides(world, x: int, y: int, w: int, h: int) -> dict:
    """What a block cut out of the world shows on its four sides: per cell along the edge the
    remaining layers of the ground, top first, and how high the groundwater stands."""
    ys, xs = (y + np.arange(h)) % world.h, (x + np.arange(w)) % world.w
    edges = {"north": (np.full(w, ys[0]), xs), "south": (np.full(w, ys[-1]), xs), "west": (ys, np.full(h, xs[0])), "east": (ys, np.full(h, xs[-1]))}
    return {
        "type": "sides", "x": x, "y": y, "w": w, "h": h,
        **{
            name: {"layers": [world.column(int(cx), int(cy)) for cy, cx in zip(ey, ex)], "groundwater": np.round(world.groundwater[ey, ex], 2).tolist()}
            for name, (ey, ex) in edges.items()
        },
    }


def _carries(agent) -> dict:
    """What one sees an agent carry: wood, metal, tools, and the food it has most of."""
    food: dict = {}
    for item in agent.carrying:
        food[item["kind"]] = food.get(item["kind"], 0.0) + item["food"]
    most = max(food, key=food.get, default=None)
    return {
        **({"wood": agent.wood} if agent.wood else {}),
        **({"spears": agent.spears} if agent.spears else {}),
        **({"axe": True} if agent.axe else {}),
        **({"bow": True} if agent.bow else {}),
        **({"arrows": agent.arrows} if agent.arrows else {}),
        **({"metal": agent.metal} if agent.metal else {}),
        **({"pickaxe": True} if agent.pickaxe else {}),
        **({"clay": agent.clay} if agent.clay else {}),
        **({"stone": agent.stone} if agent.stone else {}),
        **({"pot": "wet"} if agent.plan and agent.plan["kind"] == "pottery" else {"pot": "done"} if agent.pots else {}),
        **({"food": most} if most and food[most] >= 0.05 else {}),
    }


def _state(world, a) -> str:
    """What it is doing, in a word or two. "Idle" says nothing: it may wait because it chose to, or have just done something."""
    state = a.state(world.tick)
    if state == "teaching" and stands_still(a):
        return "waiting"
    if state != "idle":
        return state
    if a.plan:
        return "making a pot"  # the only plan that body.py calls idle
    if (teacher := teacher_of(world, a)) and not stands_still(teacher):
        return "learning"
    if (a.last_action or {}).get("action") == "wait":
        return "waiting"
    return "sitting" if a.boat else "standing"


def _lesson(world, a) -> dict | None:
    """What it is being taught right now, and by whom."""
    teacher = teacher_of(world, a) if a.alive else None
    return {"from": teacher.id, "chapter": teacher.plan["chapter"], **({"still": True} if stands_still(teacher) else {})} if teacher else None


def _teaches(world, a) -> dict | None:
    """Whom it teaches, about what, and how much of that the other one has heard, 0 to 1. Nobody while the lesson stands still."""
    if stands_still(a) or not (a.alive and a.plan and a.plan["kind"] == "teach") or not (pupil := world.agents.get(a.plan["agent"])) or not pupil.alive:
        return None
    chapter = a.plan["chapter"]
    return {"who": pupil.id, "about": chapter, "done": round(min(1.0, pupil.lessons.get(chapter, 0) / max(1, lesson_ticks(world.cfg))), 2)}


def agents_summary(world) -> list[dict]:
    """Every agent's position and state, small enough to send with each frame."""
    out = []
    for a in world.agents.values():
        carries = _carries(a)
        action = a.last_action.get("action") if a.last_action else None
        out.append({
            "id": a.id,
            "x": a.x,
            "y": a.y,
            "alive": a.alive,
            "energy": round(a.energy),
            "state": _state(world, a),
            "action": action,
            "target": a.last_action.get("target") if a.last_action else None,
            "lineage": a.lineage or a.id,
            "generation": a.generation,
            **({"human": True} if a.human else {}),
            **({"spear": True} if a.spears else {}),
            **({"boat": a.boat} if a.boat else {}),
            **({"fishes": [int(a.plan["x"]), int(a.plan["y"])]} if a.alive and a.plan and a.plan["kind"] == "fish" else {}),
            **({"teaches": t} if (t := _teaches(world, a)) else {}),
            **({"carries": carries} if carries else {}),
            # For its face: what it has been told itself.
            **({"starving": True} if a.alive and thoughts_left(world, a) is not None else {}),
            **({"ablaze": a.ablaze["how"]} if a.alive and a.ablaze else {}),
            **({"calls": c["need"]} if (c := standing(world, a)) else {}),
            # Whoever has feelings shows in its face what it feels (mood): the brave stay calm beside a wildfire. The others are scared of it.
            **({"fire": True} if a.alive and a.warned_of_fire is not None and (a.human or not world.cfg["character"]["enabled"]) else {}),
            **({"mood": m} if (m := character.mood(world, a)) else {}),
            **stage(world, a),
            **({"build": build(world, a)} if a.genome else {}),
            **({"look": look} if (look := appearance(a)) else {}),
            # A body: how much of the time it lies there has passed.
            **({} if a.alive or a.died is None else {"lain": round(min(1.0, (world.tick - a.died) / max(1, world.cfg["life"]["corpse_ticks"])), 3)}),
        })
    return out


def agent_detail(world, agent_id: str) -> dict:
    a = world.agents.get(agent_id)
    if a is None:
        return {"type": "agent", "id": agent_id, "missing": True}
    return {
        "type": "agent",
        "id": a.id,
        "x": a.x,
        "y": a.y,
        "alive": a.alive,
        "state": _state(world, a),
        **({"ablaze": a.ablaze["how"]} if a.alive and a.ablaze else {}),
        "energy": round(a.energy, 1),
        **({"calls": c["need"]} if (c := standing(world, a)) else {}),
        "age_ticks": a.age(world),
        **({"tired": tiredness.word(world, a)} if a.alive and world.cfg["tiredness"]["enabled"] else {}),
        "looks": looks(world, a),
        "figure": ", ".join(figure(world, a)),
        "too_young_for": sorted(not_yet(world, a)),
        # In steps: how far it sees where no fire burns, how far away it hears others talk and they hear it, and how far a call for help carries.
        "now": {"sight": float(sight.now(world, a)), "hearing": int(world.cfg["agents"]["hearing"]), "calling": int(world.cfg["agents"]["call_reach"]), "speed": round(ability(world, a, "speed"), 2)},
        "carrying": [{"kind": i["kind"], "food": round(i["food"], 2)} for i in a.carrying],
        **({"thoughts_left": int(a.energy / cost)} if (cost := a.last_tokens * world.cfg["agents"]["energy_per_token"]) > 0 else {}),
        "thought": a.last_thought,
        **({"goal": {"text": a.goal["text"], "tick": a.goal["tick"]}} if a.goal else {}),
        "thoughts": list(a.thoughts),
        "action": a.last_action,
        # What the id it acts on stood for, such as f1 for a berry bush.
        **({"target_is": is_} if (is_ := a.labels.get(str((a.last_action or {}).get("target") or ""))) else {}),
        "plan": a.plan and {k: v for k, v in a.plan.items() if k not in ("started", "known", "path")},
        **({"lesson": lesson} if (lesson := _lesson(world, a)) else {}),
        "memory": list(a.results),
        "notebook": [{"day": in_days(world, n["tick"] - a.born), "text": n["text"]} for n in a.notebook],
        "bonds": [{"id": i, "history": h, **({"fond": f} if (f := hearts.words(world, a, i)) else {})} for i in dict.fromkeys([*a.bonds, *a.fond]) if (h := history(a, i)) or hearts.words(world, a, i)],
        "places": [{k: p[k] for k in ("name", "x", "y", "from")} for p in a.places],
        "log": list(a.log)[-30:],
        "stats": {"calls": a.calls, "tokens": a.tokens_used, "food_eaten": round(a.food_eaten, 2)},
        **({} if a.human else {"model": (models.of(world.cfg, a.model) or {"name": a.model})["name"], **({"stands_in_for": own["name"]} if a.own_model is not None and (own := models.of(world.cfg, a.own_model)) else {}), **({"fills": a.fills} if a.fills is not None else {})}),
        "generation": a.generation,
        "lineage": a.lineage or a.id,
        "parents": a.parents,
        "children": a.children,
        "genome": a.genome,
        **({"traits": a.traits, "told": character.pronounced(world.cfg, a), "feels": [words for _, words in character.feelings(world, a)] if a.alive else []} if a.traits else {}),
        "skills": {k: round(v, 2) for k, v in a.skills.items()},
        **({"knows": known(world.cfg, a), "knows_not": [c for c in all_of(world.cfg) if c not in known(world.cfg, a)], "forgotten": [c for c in a.forgotten if c not in known(world.cfg, a)], "lessons": {c: round(min(1.0, t / max(1, lesson_ticks(world.cfg))), 2) for c, t in a.lessons.items()}} if int(world.cfg["agents"]["knowledge"]) else {}),
        "wood": a.wood,
        "spears": a.spears,
        **({"boat": a.boat} if a.boat else {}),
        **({"treads": True} if a.treads else {}),
        "bow": a.bow,
        "arrows": a.arrows,
        "axe": a.axe,
        "pickaxe": a.pickaxe,
        "metal": a.metal,
        "clay": a.clay,
        "stone": a.stone,
        "pots": [{"id": p["id"], "holds": [{"kind": i["kind"], "food": round(i["food"], 2)} for i in p["holds"]]} for p in a.pots],
        "water": round(a.water, 2),
        "seeds": {k: a.seed_count(k) for k in a.seeds if a.seed_count(k)},
        "died": a.died,
        "cause": a.cause,
        "last_prompt": a.last_prompt,
        "last_reply": a.last_reply,
    }

"""Instincts: the few actions every body can do, and how the world carries them out.

A mind answers with one decision, constrained by schema(cfg):
    {"thought": "...", "action": "move_to", "target": "f1", "text": "..."}
`apply_decision` turns it into either an immediate result or a plan that `step_plan`
carries out over several ticks. Every result goes into the agent's working memory and
wakes it, so the next thought sees what happened.
"""

import math
import re
from functools import lru_cache
from collections import deque

from ..materials import FUNGI, POISONOUS, Veg
from ..systems.campfires import dry_in, light, sides_in_water, too_wet
from ..systems.deer import startle, wound
from ..systems.fish import density, far_out, land_fish
from ..systems.seasons import on_ice, too_thick
from ..systems.ground import has_clay, has_metal, has_stone, dig_cell, pour_out, scoop, why_not_dig
from ..systems.plants import WOODY, can_sow, cut_wood, harvest, plant_seed
from ..systems import houses
from ..systems.shelters import add_to_shelter, can_build, is_free
from ..systems.structures import NAMES, WALL, kind_at, put_up, take_down
from ..systems import monster as huge
from ..systems.wolves import wound_wolf
from .body import DIRS, WEARS, ability, appetite, carries_most, fills, food_room, heard_words, looks, most_wood, not_ready_because, not_yet, occupied_cells, steps, strength, walkable, wrap_delta
from .condense import said_before
from .materials import within
from .names import everybody
from .notes import may_write_at_sleep, read, write
from .places import find_place, made_place, name_place, tell_places
from . import ablaze, axes, belongings, boats, bows, calls, character, goals, hearts, knowledge, labels, materials, models, outcomes, pickaxes, pots, relations, search, spears, stores, swimming, tiredness, ways
from .perception import FOOD_NAMES, FROM_PLANTS, SEED_NAMES, in_sight, shelter_state, soil_words
from .sight import by_day, now as sight_now, sees
from .skills import attack_chance, care, dig_length, fish_chance, hunt_chance, per_wood, portion, practise, seeds_at_once, skill, sprout_chance

ACTIONS = ["move_to", "swim", "row", "search", "take", "eat", "put", "plant", "pour", "build", "dig", "fish", "give", "trade", "steal", "attack", "say", "call_for_help", "name", "write", "read", "wait", "sleep", "reproduce", "teach", "try"]


def allowed_actions(cfg: dict) -> list[str]:
    """The instincts this world has: `attack`, `steal` and `try` can be switched off. Deer can be hunted either way."""
    switch = {"teach": "knowledge", "try": "can_try"}
    return [a for a in ACTIONS if a not in ("attack", "steal", *switch) or int(cfg["agents"][switch.get(a, a)]) or (a == "attack" and cfg["deer"]["enabled"])]


# The most characters each may have. The rules ask for fewer words than fit (mind.py): a model that writes on is cut off right there.
MOST_THOUGHT, MOST_TEXT = 300, 320
_THOUGHT = {"type": "string", "maxLength": MOST_THOUGHT}
_GOAL = {"type": "string", "maxLength": goals.LONGEST}  # goals.py

WORDY = ("say", "call_for_help", "name", "write")


def whole(text: str, most: int, clause: bool = False) -> str:
    """What was cut off at its longest, up to where it still makes sense: the end of a sentence, or of a part of one (`clause`), or else of a word."""
    text = text.strip()
    if len(text) < most - 2 or text.endswith((".", "!", "?", "…", '"', "'", ")")):
        return text
    end = max(text.rfind(mark) for mark in (". ", "! ", "? "))
    if end >= most * 0.4:
        return text[: end + 1]
    if clause:
        # Where a part of it ends, but not one within brackets: half a list is worse than none.
        parts = [text[: m.start()] for m in re.finditer(r"[,;:](?= |$)| (?:and|then) | \(", text)]
        if done := next((part for part in reversed(parts) if len(part) >= most * 0.3 and part.count("(") == part.count(")")), None):
            return done.rstrip(" ,;:")
    words = text.rsplit(" ", 1)[0].rstrip(" ,;:-–—(")
    return words if clause else words[: most - 1] + "…"


def finished(decision: dict) -> dict:
    """The same decision without loose ends."""
    longest = {"thought": (MOST_THOUGHT, False), "text": (MOST_TEXT, False), "goal": (goals.LONGEST, True)}
    return {k: whole(v, *longest[k]) if k in longest and isinstance(v, str) else v for k, v in decision.items()}


# Speaking, naming and writing have their own shape: they need words, and they can only go in `text`. With one
# shape for all actions the small model sometimes left the words out or put them in `target`.
def schema(cfg: dict, too_young_for: set = frozenset(), asked: bool = False, chapters: list | None = None) -> dict:
    """`asked`: somebody wants a child with it. If it agrees, it says what the child is called. `chapters`: what it can teach."""
    can = [a for a in allowed_actions(cfg) if a not in too_young_for]
    naming = asked and cfg["agents"]["names"] and "reproduce" in can
    shapes = {
        "anyOf": [
            {
                "type": "object",
                "properties": {
                    "thought": _THOUGHT,
                    "action": {"type": "string", "enum": [a for a in can if a not in (*WORDY, "trade", "build", "teach") and not (naming and a == "reproduce")]},
                    "target": {"type": "string", "maxLength": 40},
                    "text": {"type": "string", "maxLength": MOST_TEXT},
                },
                "required": ["thought", "action"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "thought": _THOUGHT,
                    "action": {"type": "string", "enum": [a for a in WORDY if a in can]},
                    "text": {"type": "string", "minLength": 1, "maxLength": MOST_TEXT},
                },
                "required": ["thought", "action", "text"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "thought": _THOUGHT,
                    "action": {"type": "string", "enum": ["trade"]},
                    "target": {"type": "string", "minLength": 1, "maxLength": 40},
                    "give": {"type": "string", "minLength": 1, "maxLength": 40},
                    "want": {"type": "string", "minLength": 1, "maxLength": 40},
                },
                "required": ["thought", "action", "target", "give", "want"],
                "additionalProperties": False,
            },
            {
                "type": "object",
                "properties": {
                    "thought": _THOUGHT,
                    "action": {"type": "string", "enum": ["build"]},
                    "what": {"type": "string", "minLength": 1, "maxLength": 60},
                    "target": {"type": "string", "maxLength": 40},
                },
                "required": ["thought", "action", "what"],
                "additionalProperties": False,
            },
        ],
    }
    if "teach" in can and (topics := knowledge.all_of(cfg) if chapters is None else chapters):
        shapes["anyOf"].append({
            "type": "object",
            "properties": {
                "thought": _THOUGHT,
                "action": {"type": "string", "enum": ["teach"]},
                "target": {"type": "string", "minLength": 1, "maxLength": 40},
                "text": {"type": "string", "enum": topics},
            },
            "required": ["thought", "action", "target", "text"],
            "additionalProperties": False,
        })
    if naming:
        shapes["anyOf"].append({
            "type": "object",
            "properties": {
                "thought": _THOUGHT,
                "action": {"type": "string", "enum": ["reproduce"]},
                "target": {"type": "string", "minLength": 1, "maxLength": 40},
                "child": {"type": "string", "pattern": "^[A-Z][a-z]{1,11}$"},
            },
            "required": ["thought", "action", "target", "child"],
            "additionalProperties": False,
        })
    if cfg["goals"]["enabled"]:
        # Between thought and action, and always: a small model writes them in this order, and what it does then follows from it.
        for shape in shapes["anyOf"]:
            shape["properties"] = {"thought": _THOUGHT, "goal": _GOAL, **shape["properties"]}
            shape["required"] = ["thought", "goal", *shape["required"][1:]]
    return {"anyOf": [s for s in shapes["anyOf"] if any(a in can for a in s["properties"]["action"]["enum"])]}


FOOD_KIND = {Veg.BERRY: "berries", Veg.FRUIT_TREE: "fruit", Veg.GRAIN: "grain", Veg.ROOTS: "roots", Veg.MUSHROOM: "pink mushrooms", Veg.TOADSTOOL: POISONOUS}


def result(world, agent, text: str) -> None:
    """What comes of it. If it didn't work, who answers is decided once the action is over: outcomes.settle()."""
    if outcomes.failed(text):
        agent.outcome = text
    else:
        outcomes.tell(world, agent, text)


def resolve(world, agent, target: str):
    """A target from a decision: an id from the last perception, an agent id, a place it
    remembers, or a direction.

    Returns ("cell", x, y), ("plant", x, y), ("animal", x, y, id), ("spear", x, y, id),
    ("lying", x, y, id), ("agent", id) or None.
    """
    t = target.strip()
    if t in agent.targets:
        return _as_it_is_now(world, agent.targets[t])
    if (low := t.lower().replace(" ", "")) in agent.targets:  # "Mellow4", "mellow 4"
        return _as_it_is_now(world, agent.targets[low])
    if re.fullmatch(r"(?:the |a )?(?:patch of )?clay(?: ?\d+| in the ground)?", t, re.IGNORECASE) and "k1" in agent.targets and t.lower() not in world.lying:
        return agent.targets["k1"]
    if t in world.agents and t != agent.id:
        return ("agent", t)
    named = next((a.id for a in world.agents.values() if a is not agent and a.id.lower() == t.lower()), None)
    if named:
        return ("agent", named)
    place = find_place(agent, t, exact=True)
    if place is not None:
        return ("cell", place["x"], place["y"])
    plant = _spear_by_name(world, agent, t) or _lying_by_name(world, agent, t) or _plant_by_name(world, agent, t) or _animal_by_name(world, agent, t)
    if plant is not None:
        return plant
    if re.fullmatch(r"(?:the |a |some )?(?:bare |grey |gray |hard )*(?:rocks?|stones?)", t, re.IGNORECASE) and "r1" in agent.targets:
        return agent.targets["r1"]
    d = t.upper().replace("NORTH", "N").replace("SOUTH", "S").replace("EAST", "E").replace("WEST", "W").replace("-", "").replace(" ", "")
    if d in DIRS:
        dx, dy = DIRS[d]
        n = min(int(world.cfg["agents"]["walk_steps"]), (min(world.w, world.h) - 1) // 2)  # see stride()
        return ("cell", (agent.x + dx * n) % world.w, (agent.y + dy * n) % world.h)
    place = find_place(agent, t)  # last, so "E" and "grain" don't mean "home" and "my grain field"
    return ("cell", place["x"], place["y"]) if place is not None else None


def _direction(target: str) -> str:
    return target.strip().upper().replace("NORTH", "N").replace("SOUTH", "S").replace("EAST", "E").replace("WEST", "W").replace("-", "").replace(" ", "")


def _only_a_direction(agent, target: str) -> bool:
    return target.strip() not in agent.targets and find_place(agent, target.strip(), exact=True) is None and _direction(target) in DIRS


FOOD_WORDS = {
    Veg.BERRY: ("berry", "berries", "bush"),
    Veg.FRUIT_TREE: ("fruit", "tree", "apple"),
    Veg.GRAIN: ("grain", "wheat", "seed"),
    Veg.ROOTS: ("root", "roots", "tuber"),
    Veg.MUSHROOM: ("mushroom", "fungus", "fungi"),
    Veg.TOADSTOOL: ("mushroom", "toadstool", "fungus", "fungi"),
    Veg.TREE: ("wood",),
}


def _plant_by_name(world, agent, text: str):
    """"grain", "berry bush" ...: the nearest plant of that kind among those last seen."""
    words = text.lower()
    best = None
    for tid, where in agent.targets.items():
        if where[0] != "plant":
            continue
        species = Veg(int(world.veg[where[2], where[1]]))
        if not any(w in words for w in FOOD_WORDS.get(species, ())):
            continue
        if species in FUNGI and _other_kind(species, words):
            continue
        dx, dy = wrap_delta(world, agent.x, agent.y, where[1], where[2])
        if best is None or steps(dx, dy) < best[0]:
            best = (steps(dx, dy), where)
    return best[1] if best else None


def _other_kind(species, words: str) -> bool:
    """"The white mushrooms" are not the pink ones; just "mushrooms" may be either."""
    white, pink = any(w in words for w in ("white", "dot", "spot")), "pink" in words
    return white != pink and white != (species == Veg.TOADSTOOL)


def _as_it_is_now(world, where):
    """Deer don't stay where they were seen, wood drifts, and spears get picked up. What is gone altogether is no target any more."""
    if where[0] == "spear":
        return ("spear", s["x"], s["y"], s["id"]) if (s := world.spears.get(where[3])) else None
    if where[0] == "lying":
        return ("lying", t["x"], t["y"], where[3]) if (t := world.lying.get(where[3])) else None
    if where[0] != "animal":
        return where
    animal = world.animal(where[3])
    return ("animal", animal.x, animal.y, animal.id) if animal else None


def _spear_by_name(world, agent, text: str):
    """"my spear": the nearest one seen on the ground."""
    if "spear" not in text.lower():
        return None
    seen = [w for w in agent.targets.values() if w[0] == "spear" and w[3] in world.spears]
    return _nearest_now(world, agent, seen)


def _nearest_now(world, agent, seen: list):
    now = [w for w in (_as_it_is_now(world, s) for s in seen) if w]
    return min(now, key=lambda w: steps(*wrap_delta(world, agent.x, agent.y, w[1], w[2])), default=None)


def _lying_by_name(world, agent, text: str):
    """"the axe", "metal on the ground": the nearest such thing. Wood and food mostly mean what grows, unless they say so."""
    words = text.lower()
    seen = [(w, world.lying[w[3]]["kind"]) for w in agent.targets.values() if w[0] == "lying" and w[3] in world.lying]
    ground = "ground" in words or "lying" in words
    named = lambda kind: bool(re.search(rf"\b{kind}", words.replace("pick axe", "pickaxe"))) if kind in WEARS else kind.split()[0].rstrip("s") in words
    fits = [w for w, kind in seen if (kind in (*WEARS, "metal", "stone", "arrows") or ground) and named(kind)]
    return _nearest_now(world, agent, fits)


def _animal_by_name(world, agent, text: str):
    """"the deer", "a wolf", "meat": the nearest one of those last seen, alive or dead as the word means it."""
    words = text.lower()
    if not any(w in words for w in ("mellow", "snarl", "deer", "wol", "meat", "venison", "carcass", "animal", "monster", "huge", "antler", "skull")):
        return None
    seen = [o for w in agent.targets.values() if w[0] == "animal" and (o := world.animal(w[3]))]
    gentle, fierce = "mellow" in words or "deer" in words, "snarl" in words or "wol" in words
    if gentle or fierce:
        seen = [o for o in seen if o.kind == ("deer" if gentle else "wolf")]
    elif any(w in words for w in ("monster", "huge", "antler", "skull")):
        seen = [o for o in seen if o.kind == "monster"]
    dead = any(w in words for w in ("meat", "venison", "carcass", "dead"))
    if not seen:
        return None
    d = min(seen, key=lambda d: (d.alive == dead, steps(*wrap_delta(world, agent.x, agent.y, d.x, d.y))))
    return ("animal", d.x, d.y, d.id)


def _walk_to_animal_then(world, agent, deer, decision: dict | None, near: int = 1) -> None:
    until = world.tick + int(world.cfg["agents"]["chase_ticks"])
    agent.plan = {"kind": "move", "animal": deer.id, "near": near, "label": deer.id, "started": world.tick, "until": until, "then": decision}


def _walk_then(world, agent, where, label: str, decision: dict) -> None:
    """Out of reach: walk to it first, then do what was decided, without another thought."""
    agent.plan = {"kind": "move", "x": where[1], "y": where[2], "near": 1, "label": label, "started": world.tick, "then": decision}


POINTED_AT = "there"  # the one cell a person has clicked on (avatar.py, choices.py)


def _pointed_at(agent, target: str):
    """The cell a person means. Their being walks up to it, and what it does it does to that very cell."""
    return agent.targets.get(POINTED_AT) if agent.human and target.strip() == POINTED_AT else None


def apply_decision(world, engine, agent, decision: dict, thought_before: bool = False) -> None:
    """`thought_before`: it only does now what it decided earlier, before it walked there."""
    if not thought_before:
        goals.decide(world, engine, agent, decision)
    lesson = agent.plan if agent.plan and agent.plan["kind"] == "teach" else None
    _do(world, engine, agent, decision, thought_before)
    if lesson and agent.plan is None and decision.get("action") in ("say", "call_for_help", "name", "write", "read", "wait", "eat"):
        agent.plan = lesson  # one can talk, or eat what one has, while one teaches
    elif lesson and agent.plan is not lesson:
        knowledge.stop_lesson(world, agent, lesson)
    outcomes.settle(world, engine, agent, decision)


def deed_price(world, me) -> float:
    """What a person's deed costs; kept as the size of its last thought, by which the world counts how long its energy lasts."""
    ac = world.cfg["agents"]
    me.last_tokens = round(ac["deed_cost"] / ac["energy_per_token"]) if ac["energy_per_token"] > 0 else 0
    return float(ac["deed_cost"])


def person_pays(world, me) -> None:
    """For what they have decided, as the others do for a thought: for a deed, or for setting out."""
    me.calls += 1
    me.energy -= deed_price(world, me)


def person_does(world, engine, me, decision: dict, thought_before: bool = False, paid: bool = False) -> None:
    """The same for a person, who has one deed a tick and pays for each as they decide on it. As long as it only walks there,
    it hasn't been done."""
    apply_decision(world, engine, me, decision, thought_before)
    if not paid:
        person_pays(world, me)
    if me.plan and me.plan.get("then"):
        me.plan["paid"] = True
    else:
        me.acted = world.tick


def words_of(world, agent, decision: dict) -> tuple[str, str] | None:
    """What others will hear when this is carried out: the kind of event and its words, just as _do() has them; None if nothing."""
    action, text = decision.get("action"), str(decision.get("text") or "").strip()
    if not agent.alive or agent.ablaze or swimming.helpless(agent):
        return None
    if action == "say":
        text = labels.in_words(world, agent, text)
        return ("said", text) if text else None
    if action == "call_for_help":
        need = labels.in_words(world, agent, text) or labels.in_words(world, agent, str(decision.get("target") or "")) or "help"
        return ("called", need) if calls.is_new(world, agent, need) else None
    return None


def _do(world, engine, agent, decision: dict, thought_before: bool) -> None:
    action = decision.get("action")
    target = str(decision.get("target") or "")
    text = str(decision.get("text") or "").strip()
    # Small models like to narrate in `text`. Outside say and try it is reasoning, so keep it as the thought.
    if action not in ("say", "call_for_help", "try", "give", "put", "take", "name", "write", "read", "steal", "teach") and text and not decision.get("thought"):
        decision = {**decision, "thought": text}
        decision.pop("text", None)
    agent.last_action = decision
    agent.last_thought = str(decision.get("thought") or "")
    if agent.last_thought and not thought_before:
        reasoned = "\n".join(labels.in_words(world, agent, line) for line in agent.reasoned.split("\n"))
        agent.thoughts.append({"tick": world.tick, "text": labels.in_words(world, agent, agent.last_thought), **({"reasoning": reasoned, **({"stake": agent.stake} if agent.stake else {})} if reasoned else {})})  # for whoever watches
        agent.reasoned = agent.stake = ""
    agent.log.append({"tick": world.tick, "kind": "decision", "decision": decision})
    if action in ("say", "call_for_help") and not agent.human:  # nobody else knows what its f1 is
        text = labels.in_words(world, agent, text)
        target = labels.in_words(world, agent, target) if action == "call_for_help" else target
    fishing = agent.plan if agent.plan and agent.plan["kind"] == "fish" else None
    lesson = agent.plan if agent.plan and agent.plan["kind"] == "teach" else None
    baking = agent.plan if agent.plan and agent.plan["kind"] == "pottery" else None
    swimming_ = agent.plan if swimming.crosses(agent) else None
    agent.plan = None
    agent.idle_since = world.tick
    if swimming_ and action != "swim":  # only a person comes here in the middle of it: they can talk, but not stop
        agent.plan = swimming_
        if action not in ("say", "call_for_help", "name", "write", "read"):
            return
    if baking and action in ("say", "call_for_help", "name", "write", "read", "wait", "eat"):
        agent.plan = baking  # one can talk, or eat, while one sits by the fire
        if action == "wait":
            return
    elif baking:
        agent.remember(world.tick, "you leave the fire before the pot is done; you keep the clay")
    if fishing and action in ("say", "call_for_help", "name", "write", "read", "wait", "fish"):
        agent.plan = fishing  # one can talk or think with a line in the water
        if action in ("wait", "fish"):
            return
    elif fishing:
        agent.remember(world.tick, "you stop fishing before anything bites")

    known = re.match(r"(?:to )?build (?:an? |the )?(.+)", text or target, re.IGNORECASE) if action == "try" else None
    if action == "try" and (small := outcomes.too_small_to(text or target, not_yet(world, agent))):  # it has seen others do it
        return result(world, agent, f"{small}: you are still too small for that")
    if action != "reproduce" and ("build" if known else action) in not_yet(world, agent):  # not among its actions, but it may think of it
        return result(world, agent, f"{'build' if known else action}: you are still too small for that")

    if action == "row" and agent.boat and not agent.human:
        action = "move_to"  # it sits in one already
    if action == "row" and agent.boat:  # a person wants to get out
        where = _pointed_at(agent, target)
        return None if boats.step_out(world, agent, where[1:3] if where else None) else result(world, agent, "you can't get out here: nobody can stand beside the boat")
    if agent.boat and action in boats.NOT_IN_BOAT - {"swim"}:
        boats.step_out(world, agent)  # where one can stand it does so standing
    if boats.afloat(agent) and action in (boats.NOT_IN_BOAT if agent.boat else boats.NOT_IN_WATER) and not (action == "row" and boats.beside(world, agent)):
        return result(world, agent, f"{action}: you can't do that {'in a rowboat' if agent.boat else 'in deep water'}; go ashore first (move_to)")
    if action == "row":
        boat = boats.beside(world, agent)
        if boat is None:
            return result(world, agent, "row: there is no empty rowboat within a step of you")
        boats.get_in(world, engine, agent, boat)
        if not target.strip() or target.strip() == boat["id"]:
            return result(world, agent, "you sit in the rowboat")
        agent.remember(world.tick, "you get into the rowboat")
        action = "move_to"

    if action == "move_to":
        where = resolve(world, agent, target)
        if boats.afloat(agent) and where is not None and where[0] == "cell" and _only_a_direction(agent, target):
            where = ("cell", *boats.ahead(world, agent, *DIRS[_direction(target)], min(int(world.cfg["agents"]["walk_steps"]), (min(world.w, world.h) - 1) // 2)))
        if where is None:
            return result(world, agent, f"move_to {target or '?'}: you see nothing like that{_in_the_dark(world, agent)}")
        if where[0] == "agent":
            agent.plan = {"kind": "move", "agent": where[1], "near": 1, "label": target}
        elif where[0] == "animal":
            _walk_to_animal_then(world, agent, world.animal(where[3]), None)
        else:
            near = 1 if where[0] == "plant" or boats.at(world, where[1], where[2]) or not walkable(world, where[1], where[2]) and not (boats.afloat(agent) and swimming.deep(world, where[1], where[2])) else 0
            agent.plan = {"kind": "move", "x": where[1], "y": where[2], "near": near, "label": target}
        agent.plan["started"] = world.tick
        t = target.strip()
        if re.fullmatch(r"h\d+", t):
            agent.plan["label"] = f"the {agent.labels.get(t, 'place far away').removeprefix('the ')}"  # h1 is something else next time
        if where[0] == "cell" and (re.fullmatch(r"h\d+", t) or (t not in agent.targets and find_place(agent, t) is None)):
            agent.plan["known"] = in_sight(world, agent)  # into the unknown: stop for whatever is new
        return

    if action == "swim":
        where = resolve(world, agent, target)
        if where is None:
            return result(world, agent, f"swim {target or '?'}: you see nothing like that{_in_the_dark(world, agent)}")
        spot = (world.agents[where[1]].x, world.agents[where[1]].y) if where[0] == "agent" else (where[1] % world.w, where[2] % world.h)
        t = target.strip()
        # Towards the water, or only in a direction: to whatever shore there is beyond it. A person can also mean the very place in the water.
        heading = bool(re.fullmatch(r"w\d+", t)) or where[0] == "cell" and _only_a_direction(agent, t) or str(decision.get("what") or "") == "across"
        if outcome := swimming.begin(world, agent, t, spot, heading):
            result(world, agent, outcome)
        return

    if action == "search":
        if outcome := search.begin(world, agent, target or text):
            result(world, agent, outcome)
        return

    if action == "take":
        if asked := stores.asked(world, agent, target, text):
            return _at_the_store(world, engine, agent, "take", target, *asked)
        where = resolve(world, agent, target)
        if where is not None and where[0] == "agent" and where[1] in world.agents:
            return _take_from(world, engine, agent, world.agents[where[1]])
        if where is not None and where[0] == "animal":
            return _take_meat(world, engine, agent, world.animal(where[3]))
        boat = world.boats.get(target.strip())
        if boat is None and where is not None and where[0] == "cell" and target.strip() == POINTED_AT:
            boat = boats.at(world, where[1], where[2]) if text == "boat" else None
        if boat is None and where is None and re.search(r"\bboat\b|\browboat\b", target.lower()):
            boat = boats.next_to(world, agent)
        if boat is not None and boat["id"] == agent.boat and not boats.step_out(world, agent):
            return result(world, agent, f"take {boat['id']}: you sit in it, and can't stand beside it here")
        if boat is not None:
            if steps(*wrap_delta(world, agent.x, agent.y, boat["x"], boat["y"])) > 1:
                return _walk_then(world, agent, ("cell", boat["x"], boat["y"]), boat["id"], {"action": "take", "target": boat["id"], "thought": ""})
            if agent.boat:
                return result(world, agent, f"take {boat['id']}: you can't take a boat apart from another one; go ashore first (move_to)")
            return result(world, agent, boats.take_apart(world, engine, agent, boat))
        if where is None and re.fullmatch(r"boat\d+", target.strip()):
            return result(world, agent, f"take {target}: it is not there any more")
        if where is not None and where[0] == "spear":
            if steps(*wrap_delta(world, agent.x, agent.y, where[1], where[2])) > 1:
                return _walk_then(world, agent, where, where[3], {"action": "take", "target": where[3], "thought": ""})
            return result(world, agent, spears.pick_up(world, engine, agent, world.spears[where[3]]))
        if where is not None and where[0] == "lying":
            if steps(*wrap_delta(world, agent.x, agent.y, where[1], where[2])) > 1:
                return _walk_then(world, agent, where, where[3], {"action": "take", "target": where[3], **({"text": text} if text else {}), "thought": ""})
            if world.lying[where[3]]["kind"] == "pot":
                return result(world, agent, pots.take(world, engine, agent, world.lying[where[3]], text))
            return result(world, agent, belongings.pick_up(world, engine, agent, world.lying[where[3]]))
        if where is None and (pot := pots.meant(world, agent, target)) and pot in agent.pots:
            return result(world, agent, pots.take(world, engine, agent, pot, text))
        if where is not None and where[0] == "cell" and (target.strip().startswith(("m1", "k1", "r1")) or "clay" in target.lower() or _means_rock(target) and has_stone(world, *where[1:3])):
            return _dig(world, engine, agent, target)  # they mean the metal, the clay or the stone
        if where is None and re.fullmatch(r"(spear|axe|pickaxe|bow|arrows|metal|wood|food|seeds|clay|stone|pot)\d+", target.strip()):
            return result(world, agent, f"take {target}: it is not there any more")
        if where is None and "water" in target.lower():
            where = agent.targets.get("w1")
        if where is not None and where[0] == "cell" and not kind_at(world, where[1], where[2]) and world.water[where[2], where[1]] > world.cfg["water"]["wet_depth"]:
            return _take_water(world, engine, agent, target, where, decision.get("pour_on"))
        if where is not None and where[0] == "cell" and kind_at(world, where[1], where[2]):
            return _take_down(world, engine, agent, target, where)
        if where is None or where[0] != "plant":
            return result(world, agent, f"take {target or '?'}: you see nothing like that{_in_the_dark(world, agent)}")
        _, x, y = where
        dx, dy = wrap_delta(world, agent.x, agent.y, x, y)
        if steps(dx, dy) > 1:
            return _walk_then(world, agent, where, target, decision)
        if world.veg[y, x] == Veg.TREE:
            return _take_wood(world, engine, agent, target, x, y)
        if world.veg[y, x] == Veg.FRUIT_TREE and (target.strip() == "t1" or wood_meant(target, text)):
            return _take_wood(world, engine, agent, target, x, y, how_many(text) or how_many(target))
        room = food_room(world, agent)
        if room <= 0.01:
            return result(world, agent, f"take {target}: your hands are full")
        species = Veg(int(world.veg[y, x]))
        got = _gather(world, agent, x, y, min(room, portion(world, agent)))
        if not got:
            return result(world, agent, f"take {target}: there is nothing on it")
        kind = FOOD_KIND.get(species, got["species"])
        agent.carrying.append({"kind": kind, "food": got["food"]})
        practise(world, agent, "take")
        engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what=kind, amount=round(got["food"], 2))
        return result(world, agent, f"you take {got['food']:.2f} {kind} from the {FOOD_NAMES.get(species, 'plant')}{got['around']}{got['kept']}")

    if action == "eat":
        return _eat(world, engine, agent, target)

    if action == "put":
        return _put(world, engine, agent, target, text)

    if action == "plant":
        return _plant(world, engine, agent, target)

    if action == "pour":
        return _pour(world, engine, agent, target)

    if action == "build":
        return _build(world, engine, agent, target, str(decision.get("what") or text))

    if action == "fish":
        return _fish(world, engine, agent, target)

    if action == "dig":
        return _dig(world, engine, agent, target)

    if action == "say":
        if not text:
            return result(world, agent, "you open your mouth but say nothing")
        before = said_before(agent.results, text, world.tick - NEWS_TICKS, beings=everybody(world))
        heard_by = _say(world, engine, agent, text)
        if before and not agent.human:
            return result(world, agent, f'you say "{text}" (this was said {before} time{"s" if before > 1 else ""} before; nobody takes notice)')
        return result(world, agent, f'you say "{text}"' + (f" ({heard_by} could hear it)" if heard_by else " (nobody is near enough to hear)"))

    if action == "call_for_help":
        return result(world, agent, calls.call(world, engine, agent, text or target or "help"))

    if action == "name":
        outcome = name_place(world, agent, text or target)
        if outcome.startswith("you"):
            engine.emit("named", agent=agent.id, x=agent.x, y=agent.y, text=outcome)
        return result(world, agent, outcome)

    if action == "write":
        before = agent.notebook
        outcome = write(world, agent, text or target)
        if agent.notebook is not before:
            engine.emit("wrote", agent=agent.id, x=agent.x, y=agent.y, text=agent.notebook[-1]["text"])
        return result(world, agent, outcome)

    if action == "read":
        outcome = read(world, agent, text or target)
        if agent.reading:
            engine.emit("read", agent=agent.id, x=agent.x, y=agent.y, about=text or target, entries=len(agent.reading))
        return result(world, agent, outcome)

    if action == "wait":
        return  # no outcome to think about: idle until something happens or patience runs out (system.py)

    if action == "sleep":
        agent.sleeping_until = world.tick + max(round(world.cfg["agents"]["sleep_ticks"] / tiredness.faster(world, agent)), tiredness.ticks_to_rest(world, agent))
        agent.plan = {"kind": "sleep", "started": world.tick}
        agent.writing_at_sleep = may_write_at_sleep(world, agent)
        return

    if action == "give":
        return _give(world, engine, agent, target, text)

    if action == "trade" or (action == "steal" and world.cfg["agents"]["steal"]):
        return _deal_with(world, engine, agent, decision)

    if action == "attack":
        return _attack(world, engine, agent, target)

    if action == "reproduce":
        return _reproduce(world, engine, agent, target, str(decision.get("child") or ""))

    if action == "teach" and int(world.cfg["agents"]["knowledge"]):
        if lesson and target.strip().lower() == lesson["agent"].lower() and knowledge.meant(text, [lesson["chapter"]]):
            agent.plan = lesson  # it goes on
            return
        return _teach(world, engine, agent, target, text)

    if known:
        return _build(world, engine, agent, "", known[1])  # there is an action for that

    if action == "try":
        engine.emit("attempt", agent=agent.id, x=agent.x, y=agent.y, text=text or target)
        return result(world, agent, f"you try: {text or target}. Nothing happens.")

    return result(world, agent, "you hesitate")


def _eat(world, engine, agent, target: str) -> None:
    ac = world.cfg["agents"]
    item = None
    kept = ""
    t = target.strip().lower()
    if "seed" in t and any(i["kind"].split()[0][:4] in t for i in agent.carrying):
        t = next(i["kind"] for i in agent.carrying if i["kind"][:4] in t)  # "fruit seeds", with fruit in hand
    if "seed" in t:
        return result(world, agent, f"eat {target}: seeds are too small to fill you")
    hungry = appetite(world, agent)
    if hungry <= 0:
        return result(world, agent, f"eat {target or 'something'}: you are full and can't eat anything more now")
    knows = "mushrooms" in knowledge.known(world.cfg, agent)
    for i in agent.carrying:
        if not t and knows and i["kind"] == POISONOUS and len({c["kind"] for c in agent.carrying}) > 1:
            continue  # "eat something" isn't meant for these
        if not t or t in i["kind"] or i["kind"] in t:
            item = i
            break
    pot = None if item is not None else _pot_to_eat_from(world, agent, target)
    if item is not None:
        food, what = _bite(world, agent, item["kind"])
    elif isinstance(pot, str):
        return result(world, agent, pot)
    elif pot is not None:
        if pot not in agent.pots and steps(*wrap_delta(world, agent.x, agent.y, pot["x"], pot["y"])) > 1:
            return _walk_then(world, agent, ("lying", pot["x"], pot["y"], pot["id"]), pot["id"], {"action": "eat", "target": target, "thought": ""})
        what = _what_of(pot, t, knows)
        food = pots.bite(world, agent, pot, what, min(ac["meal"], appetite(world, agent, what)))
        kept = f"; {pot['id']} holds {pots.holds_words(pot)} now"
    elif isinstance(site := stores.to_eat_from(world, agent, target), str):
        return result(world, agent, site)
    elif site is not None:
        if steps(*wrap_delta(world, agent.x, agent.y, *site)) > 1:
            return _walk_then(world, agent, ("cell", *site), target, {"action": "eat", "target": target, "thought": ""})
        food, what = stores.bite(world, agent, site, target, ac["meal"])
        kept = f"; the {houses.called(world, *site)} holds {stores.holds_words(world, site)} now"
    else:
        # Eat straight from a plant within reach.
        where = resolve(world, agent, target) if target else None
        if where is not None and where[0] == "agent":
            return _eat_with(world, engine, agent, world.agents[where[1]])
        if where is not None and where[0] == "animal":
            return _eat_deer(world, engine, agent, world.animal(where[3]))
        if where is None or where[0] != "plant":
            return result(world, agent, f"eat {target or '?'}: you have nothing like that")
        _, x, y = where
        dx, dy = wrap_delta(world, agent.x, agent.y, x, y)
        if steps(dx, dy) > 1:
            return _walk_then(world, agent, where, target, {"action": "eat", "target": target, "thought": ""})
        species = Veg(int(world.veg[y, x]))
        got = _gather(world, agent, x, y, min(ac["portion"], appetite(world, agent, FOOD_KIND.get(species, ""))))
        if not got:
            return result(world, agent, f"eat {target}: there is nothing on it")
        food, kept = got["food"], got["kept"]
        what = FOOD_KIND.get(species, got["species"])
    return _eaten(world, engine, agent, food, what, kept)


def _what_of(pot: dict, words: str, knows: bool) -> str | None:
    """What somebody eats out of a pot who names it, or not."""
    kinds = [i["kind"] for i in pot["holds"]]
    named = next((k for k in kinds if words and (k in words or words in k)), None)
    return named or next((k for k in kinds if not (knows and k == POISONOUS)), kinds[0] if kinds else None)


def _pot_to_eat_from(world, agent, target: str):
    """The pot that is meant, or one of its own at hand with that food in it. A sentence if there is nothing in it."""
    if pot := pots.meant(world, agent, target):
        return pot if pot["holds"] else f"eat {target}: there is nothing in {pot['id']}"
    t = target.strip().lower()
    if target.strip() in agent.targets:
        return None  # a plant, an animal ...
    own = [p for p in pots.within_reach(world, agent) if p["holds"] and p.get("owner", agent.id) == agent.id]
    return next((p for p in own if not t or t == "food" or any(i["kind"] in t or t in i["kind"] for i in p["holds"])), None)


def _put(world, engine, agent, target: str, text: str) -> None:
    """Put something down, or into a shelter, or food into a pot; to one that stands further away, walk first."""
    if spot := _pointed_at(agent, target):
        if steps(*wrap_delta(world, agent.x, agent.y, *spot[1:3])) > 1:
            return _walk_then(world, agent, spot, "the place to put it down", {"action": "put", "target": target, "text": text, "thought": ""})
        return result(world, agent, pots.put_at(world, engine, agent, text, *spot[1:3]))
    if asked := stores.asked(world, agent, target, text):
        return _at_the_store(world, engine, agent, "put", target, *asked)
    outcome = pots.put(world, engine, agent, target, text)
    if isinstance(outcome, tuple):
        pot = outcome[1]
        return _walk_then(world, agent, ("lying", pot["x"], pot["y"], pot["id"]), pot["id"], {"action": "put", "target": pot["id"], "text": text, "thought": ""})
    return result(world, agent, outcome)


def _at_the_store(world, engine, agent, action: str, target: str, site: tuple[int, int], words: str) -> None:
    """Put something into a shelter or take it out, from within a step."""
    if steps(*wrap_delta(world, agent.x, agent.y, *site)) > 1:
        return _walk_then(world, agent, ("cell", *site), target, {"action": action, "target": target, "text": words, "thought": ""})
    return result(world, agent, (stores.put if action == "put" else stores.take)(world, engine, agent, site, words))


def _bite(world, agent, kind: str) -> tuple[float, str]:
    """A meal out of all the pieces of one food an agent carries, not just the first crumb."""
    return _use_up(agent, kind, min(world.cfg["agents"]["meal"], appetite(world, agent, kind))), kind


def eat_to_live(world, engine, agent) -> bool:
    """A reflex: whoever would starve this very moment eats what it has in its hands, or in a pot of its own at hand. Whether that saved it. Mushrooms it
    doesn't know it eats as well, and may die of them."""
    knows, most = "mushrooms" in knowledge.known(world.cfg, agent), world.cfg["agents"]["meal"]
    before = agent.energy
    while agent.energy <= 0 and not agent.hurt_by:
        own = [None, *(p for p in pots.within_reach(world, agent) if p in agent.pots or p.get("owner") == agent.id)]
        best = next(((p, m[0]) for p in own if (m := pots.meal_of(agent.carrying if p is None else p["holds"], knows))), None)
        if best is None:
            break
        pot, kind = best
        food = _use_up(agent, kind, most) if pot is None else pots.bite(world, agent, pot, kind, most)
        if food <= 0:
            break
        _eaten(world, engine, agent, food, kind, " and would have starved without it")
    if agent.energy > before:
        agent.wake_up("you nearly starved")
    return agent.energy > 0


def _eat_with(world, engine, agent, other) -> None:
    """Agents name another being when they want to eat together, or eat what a dead one carried."""
    if agent.carrying:
        return _eaten(world, engine, agent, *_bite(world, agent, agent.carrying[0]["kind"]))
    if other.alive:
        return result(world, agent, f"eat {other.id}: you carry no food, and what {other.id} has belongs to {other.id}")
    if not other.carrying:
        return result(world, agent, f"eat {other.id}: {other.id} carries no food")
    if steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y)) > 1:
        return _walk_to_agent_then(world, agent, other, {"action": "eat", "target": other.id, "thought": ""})
    item = other.carrying[0]
    food = min(item["food"], appetite(world, agent, item["kind"]))
    item["food"] -= food
    if item["food"] < 0.02:
        other.carrying.remove(item)
    engine.emit("looted", agent=agent.id, of=other.id, x=other.x, y=other.y, what=item["kind"], amount=round(food, 2))
    return _eaten(world, engine, agent, food, item["kind"])


def _meat_within_reach(world, engine, agent, deer, action: str) -> bool:
    """Is it dead and close enough? If not, hunts it, walks there or says so."""
    if deer.alive and deer.kind == "deer" and "attack" not in not_yet(world, agent):
        _hunt(world, engine, agent, deer)  # that is what they mean: told that it is alive, they only tried to take it again
    elif deer.alive:
        result(world, agent, f"{action} {deer.id}: it is alive; only a dead animal is meat")
    elif steps(*wrap_delta(world, agent.x, agent.y, deer.x, deer.y)) > 1:
        _walk_to_animal_then(world, agent, deer, {"action": action, "target": deer.id, "thought": ""})
    elif deer.food < 0.05:  # somebody was quicker
        result(world, agent, f"{action} {deer.id}: {_meat_left(deer)}")
    else:
        return True
    return False


def _take_meat(world, engine, agent, deer) -> None:
    if not _meat_within_reach(world, engine, agent, deer, "take"):
        return
    got = min(portion(world, agent), deer.food, food_room(world, agent))
    if got <= 0.01:
        return result(world, agent, f"take {deer.id}: your hands are full")
    deer.food -= got
    agent.carrying.append({"kind": "meat", "food": got})
    practise(world, agent, "take")
    engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what="meat", amount=round(got, 2))
    return result(world, agent, f"you take {got:.2f} meat from {deer.id}; {_meat_left(deer)}")


def _eat_deer(world, engine, agent, deer) -> None:
    if not _meat_within_reach(world, engine, agent, deer, "eat"):
        return
    food = min(world.cfg["agents"]["meal"], deer.food, appetite(world, agent))
    deer.food -= food
    return _eaten(world, engine, agent, food, "meat", f"; {_meat_left(deer)}")


def _meat_left(deer) -> str:
    return f"{deer.food:.1f} is left on it" if deer.food >= 0.05 else "nothing is left on it"


def _eaten(world, engine, agent, food: float, what: str, kept: str = "") -> None:
    ac = world.cfg["agents"]
    agent.food_eaten += food
    if what == POISONOUS:
        return _poisoned(world, engine, agent, food, what)
    if agent.energy < hearts.STARVED and food >= 0.3:
        hearts.cheered(world, agent, "you have something to eat again after great hunger", 0.6)
    agent.energy += food * fills(world.cfg, what)
    engine.emit("ate", agent=agent.id, x=agent.x, y=agent.y, what=what, amount=round(food, 2))
    return result(world, agent, f"you eat {food:.2f} {what}; you feel stronger{kept}")


def _poisoned(world, engine, agent, food: float, what: str) -> None:
    """It costs energy instead of giving some. Whoever sees it, remembers what it came from."""
    lost = min(food, 1.0) * world.cfg["agents"]["poison"]  # however large a meal is ([agents] meal)
    agent.energy -= lost
    if agent.energy <= 0:
        agent.hurt_by = "poisoned by mushrooms"
    engine.emit("ate", agent=agent.id, x=agent.x, y=agent.y, what=what, amount=round(food, 2), sick=True)
    for w in relations.onlookers(world, agent):
        w.remember(world.tick, f"you see {agent.id} eat {what} and get sick from them")
        w.wake_up("someone near you gets sick")
    return result(world, agent, f"you eat {food:.2f} {what} and get very sick from them: you lose {round(lost)} energy")


COUNTED = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5}


def wood_meant(*words: str) -> bool:
    """A fruit tree gives fruit, unless wood is asked for and no fruit: nobody loses a tree by accident."""
    said = re.sub(r"\b(?:fruit|apple)[- ]?trees?\b", "tree", " ".join(words).lower())
    return bool(re.search(r"\b(?:fire)?wood\b|\bbranch(?:es)?\b", said)) and not re.search(r"\bfruits?\b|\bapples?\b", said)


def how_many(words: str) -> int | None:
    """"1 wood", "two pieces of wood", "a branch"; None if no number is said."""
    said = words.lower()
    if m := re.search(r"\b(\d+|" + "|".join(COUNTED) + r")\s+(?:more\s+)?(?:pieces?\s+(?:of\s+)?)?(?:(?:fire)?wood|branch(?:es)?|pieces?)\b", said):
        return max(1, COUNTED.get(m[1]) or int(m[1]))
    if m := re.search(r"\bwood\W+x?(\d+)\b", said):
        return max(1, int(m[1]))
    return 1 if re.search(r"\ba (?:piece|branch)\b", said) else None


def _take_wood(world, engine, agent, target: str, x: int, y: int, asked: int | None = None) -> None:
    room = most_wood(world, agent) - agent.wood
    if room <= 0:
        return result(world, agent, f"take {target}: you can't carry more wood")
    by_hand = round(world.cfg["agents"]["wood_by_hand"] * (1.0 + world.cfg["skills"]["take_bonus"] * skill(agent, "take")))
    had, planted, bears = agent.axe, world.tended[y, x] > 0, world.veg[y, x] == Veg.FRUIT_TREE
    got, did = axes.cut(world, agent, x, y, room, by_hand, asked)
    if not got:
        only = axes.pieces(world, x, y, 1) > 0
        return result(world, agent, f"take {target}: " + ("only the trunk is left, which takes an axe" if only else "there is no wood on it"))
    agent.wood += got
    practise(world, agent, "take")
    felled = world.veg[y % world.h, x % world.w] not in WOODY
    if planted:
        relations.cut_planted_tree(world, agent, x, y, felled)
    if felled:
        world.fellers[(int(x % world.w), int(y % world.h))] = agent.id
    engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what="wood", amount=got, **({"felled": [int(x % world.w), int(y % world.h)]} if felled else {}), **({"axe": True} if agent.axe != had else {}))
    return result(world, agent, f"{did}{'; it bears no fruit until it has grown back' if bears and not felled else ''}; you carry {agent.wood} wood")


def _take_water(world, engine, agent, target: str, where, pour_on: str | None = None) -> None:
    """Scoop up water; with `pour_on`, on the way to pouring it there (one intention, one thought)."""
    room = world.cfg["agents"]["max_water"] - agent.water
    if room < 0.05:
        return result(world, agent, f"take {target}: you can't carry more water")
    if steps(*wrap_delta(world, agent.x, agent.y, where[1], where[2])) > 1:
        return _walk_then(world, agent, where, target, {"action": "take", "target": target, "pour_on": pour_on, "thought": ""})
    got = scoop(world, where[1], where[2], room)
    if got < 0.02:
        agent.water += got
        if too_thick(world, where[1], where[2]):
            return result(world, agent, f"take {target}: the water is frozen, and the ice is too thick for a hole")
        return result(world, agent, f"take {target}: there is too little water here")
    agent.water += got
    engine.emit("took", agent=agent.id, x=agent.x, y=agent.y, what="water", amount=round(got, 2))
    outcome = f"you take water; you carry {agent.water:.2f} water"
    if pour_on is None:
        return result(world, agent, outcome)
    agent.remember(world.tick, outcome)
    return _pour(world, engine, agent, pour_on)


def _pour(world, engine, agent, target: str) -> None:
    """Pour all the water carried on something, or on the ground here. Without water, fetch some first."""
    if target.strip() in ("w1", "d1") and "p1" in agent.targets:
        target = "p1"  # they name where the water comes from, but mean the crop
    if agent.water < 0.02:
        if "w1" not in agent.targets:
            return result(world, agent, "pour: you carry no water and see none")
        return _take_water(world, engine, agent, "w1", agent.targets["w1"], pour_on=target)
    where = resolve(world, agent, target) if target.strip() else ("cell", agent.x, agent.y)
    if where is not None and where[0] == "agent":
        other = world.agents[where[1]]
        if steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y)) > 1:  # they may be moving
            return _walk_to_agent_then(world, agent, other, {"action": "pour", "target": other.id, "thought": ""})
        where = ("cell", other.x, other.y)
    if where is None or target.strip().upper() in DIRS:
        where = ("cell", agent.x, agent.y)
    x, y = where[1], where[2]
    if steps(*wrap_delta(world, agent.x, agent.y, x, y)) > 1:
        return _walk_then(world, agent, where, target, {"action": "pour", "target": target, "thought": ""})
    around = [((x + sx) % world.w, (y + sy) % world.h) for sx in (-1, 0, 1) for sy in (-1, 0, 1)]
    crops = sum(world.tended[b, a] > 0 for a, b in around)
    amount, agent.water = agent.water, 0.0
    put_out = pour_out(world, x, y, amount)
    if crops:
        relations.watered_field(world, agent, x, y)
    engine.emit("watered", agent=agent.id, x=x, y=y, crops=int(crops), fires=put_out)
    did = [f"the fire on {i} goes out" for i in ablaze.douse(world, engine, agent, around)]
    if put_out:
        did.append("the fire there goes out")
    if crops:
        did.append(f"the soil of {crops} planted plant{'s' if crops > 1 else ''} is {soil_words(float(world.moisture[y, x]))} now")
    return result(world, agent, "you pour out your water" + (": " + " and ".join(did) if did else "; the ground there is wet now"))


BUILDABLE = {
    "pickaxe": ("pickaxe", "pick axe", "pick-axe"),  # before the axe that is in its name
    "axe": ("axe", "hatchet"),
    "spear": ("spear", "javelin", "lance", "harpoon", "weapon"),
    "campfire": ("campfire", "camp fire", "bonfire", "fire", "hearth"),  # before "camp", which is a shelter
    "house": ("house", "cabin", "cottage"),
    "shelter": ("shelter", "hut", "home", "roof", "tent", "nest", "camp"),
    "wall": ("wall", "fence", "barrier", "barricade", "palisade"),
}


def _build(world, engine, agent, target: str, what: str = "") -> None:
    """Build what is wanted. What agents don't know how to build is kept as an attempt: a wish."""
    from .goods import kind_named

    words = what.lower()
    if pots.NAMED.search(words):
        return _build_pot(world, agent)
    if (made := kind_named(words)) in ("bow", "arrows"):  # whole words, or a bowl would be one
        # Whoever has a bow and builds another one, or "bow and arrows", is out of arrows.
        arrows = made == "arrows" or agent.bow and "arrow" in words
        had = agent.arrows + 100 * agent.bow
        outcome = (bows.make_arrows if arrows else bows.make)(world, engine, agent)
        if agent.arrows + 100 * agent.bow > had:
            practise(world, agent, "build")
        return result(world, agent, outcome)
    if re.search(r"\b(?:row ?)?boats?\b|\bcanoe|\braft", words):
        where = resolve(world, agent, target) if target.strip() else None
        cell = (where[1] % world.w, where[2] % world.h) if where is not None and where[0] == "cell" and not _only_a_direction(agent, target) else None
        if cell and boats.floats(world, *cell) and steps(*wrap_delta(world, agent.x, agent.y, *cell)) > 1:
            return _walk_then(world, agent, where, target, {"action": "build", "target": target, "what": what, "thought": ""})
        outcome = boats.make(world, engine, agent, cell)
        if outcome.startswith("you "):
            practise(world, agent, "build")
        return result(world, agent, outcome)
    kind = next((k for k, names in BUILDABLE.items() if any(n in words for n in names)), None)
    if kind is None and words.strip():
        engine.emit("attempt", agent=agent.id, x=agent.x, y=agent.y, text=f"build {what.strip()}")
        return result(world, agent, f"build: you don't know how to build {what.strip()}{knowledge.instead(world.cfg, agent)}")
    if kind in WEARS:
        had = getattr(agent, kind)
        outcome = (axes if kind == "axe" else pickaxes).make(world, engine, agent)
        if getattr(agent, kind) > had:
            practise(world, agent, "build")
        return result(world, agent, outcome)
    if kind == "spear":
        had = agent.spears
        outcome = spears.make(world, engine, agent)
        if agent.spears > had:
            practise(world, agent, "build")
        return result(world, agent, outcome)
    if kind == "house":
        # Whoever has never heard of houses, and has only wood, means a shelter.
        if "houses" in knowledge.known(world.cfg, agent) or agent.human or within(world, agent, "clay") or within(world, agent, "stone"):
            return _build_house(world, engine, agent, target)
        kind = "shelter"
    if kind == "wall":
        return _build_wall(world, engine, agent, target)
    if kind == "campfire":
        return _build_campfire(world, engine, agent, target)
    return _build_shelter(world, engine, agent, target)


def _build_pot(world, agent) -> None:
    """With clay, and beside a fire: it goes to the one it sees first."""
    if within(world, agent, "clay") >= world.cfg["pot"]["clay"] and not pots.fires_near(world, agent):
        fire = agent.targets.get("c1")
        if fire and world.campfire[fire[2], fire[1]] > 0 and steps(*wrap_delta(world, agent.x, agent.y, fire[1], fire[2])) > 1:
            return _walk_then(world, agent, fire, "c1", {"action": "build", "what": "pot", "thought": ""})
    if why := pots.begin(world, agent):
        return result(world, agent, why)


BY_WATER = "there is water right beside that place; a fire needs one a step further from the water"


def _build_campfire(world, engine, agent, target: str) -> None:
    """Light a campfire next to the agent, put wood on the one meant or close by, or light a cold one again."""
    if (spot := _pointed_at(agent, target)) and not world.fireplace[spot[2], spot[1]] and spot[1:] != (agent.x, agent.y):
        return _new_campfire_at(world, engine, agent, target, spot)
    where = resolve(world, agent, target) if target.strip() and target.strip().upper() not in DIRS else None
    fire = where if where and where[0] == "cell" and world.fireplace[where[2], where[1]] else None
    if fire is not None and steps(*wrap_delta(world, agent.x, agent.y, fire[1], fire[2])) > 1:
        if within(world, agent, "wood", fire[1:3]) > 0 or world.cold_fire[fire[2], fire[1]] > 0:
            return _walk_then(world, agent, fire, target, {"action": "build", "what": "campfire", "target": target, "thought": ""})
        fire = None
    around = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx, sy in DIRS.values()]
    if fire is None:
        # One that burns, or else a cold one that is dry enough.
        there = [c for c in around if world.campfire[c[1], c[0]] > 0] or [c for c in around if world.cold_fire[c[1], c[0]] > 0 and not too_wet(world, *c)]
        fire = ("cell", *there[0]) if there else None
    cold = fire is not None and world.campfire[fire[2], fire[1]] <= 0
    if cold and too_wet(world, fire[1], fire[2]):
        return result(world, agent, f"build campfire: the wood in this cold fireplace is still too wet to light{_dry_when(world, fire[1], fire[2])}")
    has = _firewood(world, agent, *((fire[1:3],) if fire else ()))
    if has <= 0 and not cold:
        if wet := next((c for c in around if world.cold_fire[c[1], c[0]] > 0), None):
            return result(world, agent, f"build campfire: you have no wood, and what lies in the cold fireplace here is still too wet to light{_dry_when(world, *wet)}")
        tree = _nearest_tree(world, agent)
        return result(world, agent, f"build campfire: you have no wood, in your hands or within a step; take some from a tree first{tree}")
    there_already = fire is not None
    if not there_already:
        taken = occupied_cells(world)
        free = [c for c in around if can_build(world, *c) and c not in taken]
        if not free:
            return result(world, agent, f"build campfire: {_no_room(world, agent, [c for c in around if c not in taken])}")
        if not (ashore := [c for c in free if not sides_in_water(world, *c)]):
            return result(world, agent, f"build campfire: {BY_WATER}; you keep your wood")
        free = ashore
        dry = [c for c in free if not too_wet(world, *c)]
        if not dry:
            best = min(free, key=lambda c: world.damp[c[1], c[0]])
            return result(world, agent, f"build campfire: it is too wet around you to light a fire{_dry_when(world, *best)}; you keep your wood")
        fire = ("cell", *dry[int(world.rng.integers(len(dry)))])
    _, x, y = fire
    used = light(world, x, y, has)
    if not used and not cold:
        return result(world, agent, "build campfire: the fire here burns high and needs no more wood")
    materials.use(world, agent, "wood", used, (agent.x, agent.y), (x, y))
    if there_already:
        relations.fed_fire(world, agent, x, y)
    world.credit(x, y, agent.id, new=not there_already)
    engine.emit("campfire", agent=agent.id, x=x, y=y, wood=used, new=not there_already, **({"again": True} if cold else {}))
    made_place(world, agent, x, y, "campfire", "my campfire")
    lasts = f"it will burn for about {int(world.campfire[y, x])} ticks"
    if cold:
        return result(world, agent, f"you light the cold fireplace again{f', with {used} more wood' if used else ' with the wood that lay there'}; {lasts}")
    return result(world, agent, (f"you put {used} wood on the campfire; {lasts}" if there_already else f"you light a campfire with {used} wood; {lasts}"))


def _firewood(world, agent, *site) -> int:
    """All it carries; with empty hands a single piece of what lies ready, or a fire would eat up a whole pile."""
    return agent.wood or min(1, within(world, agent, "wood", (agent.x, agent.y), *site))


def _new_campfire_at(world, engine, agent, target: str, spot) -> None:
    """On the very cell a person has pointed at."""
    _, x, y = spot
    if steps(*wrap_delta(world, agent.x, agent.y, x, y)) > 1:
        return _walk_then(world, agent, spot, "the place for the fire", {"action": "build", "what": "campfire", "target": target, "thought": ""})
    if (has := _firewood(world, agent, (x, y))) <= 0:
        return result(world, agent, f"build campfire: you have no wood, in your hands or within a step; take some from a tree first{_nearest_tree(world, agent)}")
    if there := occupied_cells(world).get((x, y)):
        return result(world, agent, f"build campfire: {there} is in the way")
    if not can_build(world, x, y):
        return result(world, agent, "build campfire: there is no free, flat ground there any more")
    if sides_in_water(world, x, y):
        return result(world, agent, f"build campfire: {BY_WATER}; you keep your wood")
    if too_wet(world, x, y):
        return result(world, agent, f"build campfire: it is too wet there to light a fire{_dry_when(world, x, y)}; you keep your wood")
    used = light(world, x, y, has)
    materials.use(world, agent, "wood", used, (agent.x, agent.y), (x, y))
    world.credit(x, y, agent.id, new=True)
    engine.emit("campfire", agent=agent.id, x=x, y=y, wood=used, new=True)
    made_place(world, agent, x, y, "campfire", "my campfire")
    return result(world, agent, f"you light a campfire with {used} wood; it will burn for about {int(world.campfire[y, x])} ticks")


def _dry_when(world, x: int, y: int) -> str:
    n = dry_in(world, x, y)
    return f"; it will be dry enough about {n} ticks after the rain stops" if world.rain[y % world.h, x % world.w] > 0 else f"; it will be dry enough in about {n} ticks if it doesn't rain"


def _build_wall(world, engine, agent, target: str) -> None:
    """Cell by cell in one direction, as far as the wood goes; where a person points, it is one piece."""
    spot = _pointed_at(agent, target)
    where = resolve(world, agent, target) if target.strip() else None
    if where is None:
        return result(world, agent, "build wall: name the direction it should go")
    has = min(within(world, agent, "wood", (agent.x, agent.y), *((where[1:3],) if spot else ())), max(agent.wood, most_wood(world, agent)))
    if has <= 0:
        tree = _nearest_tree(world, agent)
        return result(world, agent, f"build wall: you have no wood, in your hands or within a step; take some from a tree first{tree}")
    tx, ty = (world.agents[where[1]].x, world.agents[where[1]].y) if where[0] == "agent" else where[1:]
    dx, dy = wrap_delta(world, agent.x, agent.y, tx, ty)
    if spot and steps(dx, dy) > 1:
        return _walk_then(world, agent, spot, "the place to build", {"action": "build", "what": "wall", "target": target, "thought": ""})
    side = _dir(dx, dy)
    if side == "here":
        return result(world, agent, "build wall: name the direction it should go")
    sx, sy = DIRS[side]
    taken = occupied_cells(world, except_id=agent.id)
    each = 1.0 + world.cfg["skills"]["build_bonus"] * skill(agent, "build")  # cells per piece of wood
    can, done, stopped, x, y = int(has * each), 0, None, agent.x, agent.y
    for _ in range(1 if spot else 40):
        x, y = (x + sx) % world.w, (y + sy) % world.h
        there = kind_at(world, x, y)
        if there == WALL and world.structure_state[y, x] > 0.7:
            continue  # it goes on from what stands there already
        stopped = in_the_way(world, x, y, taken)
        if stopped or done >= can:
            break
        put_up(world, x, y, WALL)
        world.credit(x, y, agent.id, new=True)
        done += 1
    if not done:
        return result(world, agent, f"build wall: {stopped or 'nothing'} is in the way to the {side}")
    used = math.ceil(done / each - 1e-6)
    materials.use(world, agent, "wood", used, (agent.x, agent.y), *((where[1:3],) if spot else ()))
    practise(world, agent, "build")
    engine.emit("raised", agent=agent.id, x=(agent.x + sx) % world.w, y=(agent.y + sy) % world.h, what="wall", cells=done, dir=side)
    end = f". {stopped[0].upper() + stopped[1:]} stops you there" if stopped else ""
    return result(world, agent, f"you build a wall {done} step{'s' if done > 1 else ''} long to the {side} with {used} wood{end}")


def in_the_way(world, x: int, y: int, taken: dict) -> str | None:
    """What keeps a wall from standing there."""
    if (x, y) in taken:
        return taken[(x, y)]
    if world.burning[y, x]:
        return "fire"
    if world.fireplace[y, x]:
        return "a campfire"
    other = kind_at(world, x, y)
    if other and other != WALL:
        return f"a {NAMES[other]}"
    wet = world.water[y, x] > world.cfg["water"]["wet_depth"]
    if other:
        return None
    if world.tended[y, x] > 0:
        return "a planted field"
    if can_build(world, x, y):
        return None
    if is_free(world, x, y):
        return "a steep slope"
    return "water" if wet else f"a {houses.called(world, x, y)}" if world.shelter[y, x] > 0 else "a plant"


def _take_down(world, engine, agent, target: str, where) -> None:
    """Anyone can take a wall apart again; it gives back a piece of wood. So do the bridges in older saves."""
    _, x, y = where
    if steps(*wrap_delta(world, agent.x, agent.y, x, y)) > 1:
        return _walk_then(world, agent, where, target, {"action": "take", "target": target, "thought": ""})
    if agent.wood >= most_wood(world, agent):
        return result(world, agent, f"take {target}: you can't carry more wood")
    name = NAMES[take_down(world, x, y)]
    agent.wood += 1
    engine.emit("took_down", agent=agent.id, x=x, y=y, what=name)
    return result(world, agent, f"you take a piece of the {name} apart; you carry {agent.wood} wood")


def _why_not_sow(world, agent) -> str:
    """Why nothing can be planted here, and where it could."""
    around = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx in (-1, 0, 1) for sy in (-1, 0, 1)]
    wet = sum(bool(world.water[y, x] > world.cfg["water"]["wet_depth"]) for x, y in around)
    grown = sum(bool(world.veg[y, x] not in (Veg.NONE, Veg.GRASS)) for x, y in around)
    why = [w for w in ("water" * (wet > 0), "other plants" * (grown > 0)) if w]
    taken = f": {' and '.join(why)} cover{'s' if why == ['water'] else ''} it" if why else ""
    return f"there is no free ground around you{taken}{_nearest_free(world, agent, fits=lambda w, x, y: can_sow(w, x, y, clear_grass=True))}"


def _nearest_tree(world, agent) -> str:
    return " (t1 is the nearest)" if "t1" in agent.targets else f"; you see none from here{_in_the_dark(world, agent)}"


def _in_the_dark(world, agent) -> str:
    """Added to "you see nothing like that": by night that means little."""
    dim, far = sight_now(world, agent), by_day(world, agent)
    return f"; in the dark you see only {dim} steps far" if dim < 0.8 * far else ""


def _no_room(world, agent, around: list) -> str:
    """Why nothing can be built on any of these cells, and where it could."""
    if any(is_free(world, *c) for c in around):
        return f"the ground around you is too steep to build on{_nearest_free(world, agent).replace('the nearest', 'the nearest that is free and flat enough')}"
    return f"there is no free ground around you{_nearest_free(world, agent)}"


def _nearest_free(world, agent, reach: int = 10, fits=can_build) -> str:
    """Where the next dry, open ground is, in words."""
    for r in range(2, reach + 1):
        ring = [(sx, sy) for sx in range(-r, r + 1) for sy in range(-r, r + 1) if max(abs(sx), abs(sy)) == r]
        free = [c for c in ring if fits(world, agent.x + c[0], agent.y + c[1])]
        if free:
            sx, sy = min(free, key=lambda c: c[0] ** 2 + c[1] ** 2)
            return f"; the nearest is {r} steps to the {_dir(sx, sy)}"
    return ""


def _place_there(agent, cell: tuple[int, int], else_: str) -> str:
    """What it calls the place where something of its own stands."""
    return next((p["name"] for p in agent.places if (p["x"], p["y"]) == tuple(cell)), else_)


def _site_meant(world, agent, target: str):
    """The shelter or house somebody names as target, or None."""
    site = agent.targets.get(target.strip()) if target.strip().startswith("s") else None
    if site is None and (place := find_place(agent, target)) is not None:
        site = ("cell", place["x"], place["y"])
    return site if site is not None and world.shelter[site[2], site[1]] > 0 else None


def _build_house(world, engine, agent, target: str) -> None:
    """Build in all one has of what a house still takes: the one meant, or else one close by that is being built
    or needs repair, on the shelter meant, or a new one here."""
    me, site = (agent.x, agent.y), _site_meant(world, agent, target)
    if site is None and (there := goals.site(world, agent, "house")):
        site, target = ("cell", *there), _place_there(agent, there, "my house")
    around = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx, sy in ((0, 0), *DIRS.values())]
    if site is not None:
        x, y = site[1], site[2]
        if steps(*wrap_delta(world, *me, x, y)) > 1:
            return _walk_then(world, agent, site, target, {"action": "build", "what": "house", "target": target, "thought": ""})
    elif spot := _pointed_at(agent, target):
        x, y = spot[1:]
    elif begun := [c for c in around if world.house[c[1], c[0]] == houses.BEGUN]:
        x, y = begun[0]
    elif worn := [c for c in around if world.house[c[1], c[0]] and world.shelter[c[1], c[0]] < 0.9]:
        x, y = worn[0]
    else:
        fits = [c for c in around if can_build(world, *c)]
        free = [c for c in fits if not houses.no_way_in(world, *c)]
        if not free:
            return result(world, agent, f"build house: {houses.no_way_in(world, *fits[0]) if fits else _no_room(world, agent, around)}")
        x, y = free[0] if free[0] == me else free[int(world.rng.integers(len(free)))]
    has = {k: within(world, agent, k, me, (x, y)) for k in houses.PIECES}
    if world.house[y, x] == houses.FINISHED:
        return _repair_house(world, engine, agent, x, y, has)
    new = not world.house[y, x]
    if new:
        if world.shelter[y, x] == 0 and not can_build(world, x, y):
            return result(world, agent, f"build house: {_no_room(world, agent, [(x, y)])}")
        if why := houses.no_way_in(world, x, y):
            return result(world, agent, f"build house: {why}")
    takes = houses.needs(world, x, y)
    pieces = {k: min(n, has[k]) for k, n in takes.items() if has[k] > 0}
    if not pieces:
        return result(world, agent, f"build house: it {'takes' if new else 'still takes'} {houses.listed(takes)}; you have none of that, in your hands or within a step")
    upon = new and world.shelter[y, x] > 0
    if new:
        houses.begin(world, x, y, agent)
    done = houses.lay(world, x, y, pieces, skill(agent, "build"))
    ready = [materials.use(world, agent, k, n, me, (x, y)) for k, n in pieces.items()]
    practise(world, agent, "build")
    world.credit(x, y, agent.id, new=new and not upon)
    engine.emit("built", agent=agent.id, x=x, y=y, what="house", **{"wood": 0, **pieces}, state=round(houses.progress(world, x, y), 2), new=new)
    if not new or upon:
        relations.helped_with_shelter(world, agent, x, y, "house")
    if done:
        hearts.cheered(world, agent, "you have finished a house", 0.8, "pride")
        hearts.first(world, agent, "house", "you have finished your first house")
    did = f"you begin a house{' on the shelter, whose wood goes into it,' if upon else ''}" if new else "you work on the house"
    made_place(world, agent, x, y, "shelter", "my house")
    left = "it is finished" if done else f"it still takes {houses.listed(houses.needs(world, x, y))}"
    return result(world, agent, f"{did} with {houses.listed(pieces)}; {left}{materials.lay_ready(ready)}")


def _repair_house(world, engine, agent, x: int, y: int, has: dict) -> None:
    """Anything it is made of will do: first what one has most of."""
    state = float(world.shelter[y, x])
    if state >= 0.98:
        return result(world, agent, "build: the house here is in good order and needs nothing")
    kind = max(has, key=has.get)
    if not has[kind]:
        return result(world, agent, "build: to repair the house takes wood, clay or stone; you have none of that, in your hands or within a step")
    share = houses.per_piece(world, skill(agent, "build"))
    n = min(has[kind], math.ceil((1.0 - state) / share - 1e-6))
    after = add_to_shelter(world, x, y, n * share, quality=skill(agent, "build"))
    ready = materials.use(world, agent, kind, n, (agent.x, agent.y), (x, y))
    practise(world, agent, "build")
    world.credit(x, y, agent.id)
    engine.emit("built", agent=agent.id, x=x, y=y, what="house", **{"wood": 0, kind: n}, state=round(after, 2), new=False, repaired=True)
    relations.helped_with_shelter(world, agent, x, y, "house")
    return result(world, agent, f"you repair the house with {n} {kind}; it is {shelter_state(after)}{materials.lay_ready([ready])}")


def _build_shelter(world, engine, agent, target: str) -> None:
    """Put all the wood it takes into the shelter meant or close by, or start one here."""
    site = _site_meant(world, agent, target)
    if site is None and (there := goals.site(world, agent, "shelter")):
        site, target = ("cell", *there), _place_there(agent, there, "my shelter")
    if site is not None and world.house[site[2], site[1]]:
        return _build_house(world, engine, agent, target)
    if site is not None:
        x, y = site[1], site[2]
        if steps(*wrap_delta(world, agent.x, agent.y, x, y)) > 1:
            return _walk_then(world, agent, site, target, {"action": "build", "what": "shelter", "target": target, "thought": ""})
    else:
        around = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx, sy in ((0, 0), *DIRS.values())]
        if spot := _pointed_at(agent, target):
            around = [spot[1:]]  # a new one, even beside another
        x, y = max(around, key=lambda c: 0.0 if world.house[c[1], c[0]] else world.shelter[c[1], c[0]])
        if world.shelter[y, x] == 0 or world.house[y, x]:
            free = [c for c in around if can_build(world, *c)]
            if not free:
                return result(world, agent, f"build: {_no_room(world, agent, around)}")
            x, y = free[0] if free[0] == (agent.x, agent.y) else free[int(world.rng.integers(len(free)))]
    state = float(world.shelter[y, x])
    if state >= 0.98:
        return result(world, agent, "build: the shelter here is solid and needs no more wood")
    has = within(world, agent, "wood", (agent.x, agent.y), (x, y))
    if has <= 0:
        tree = _nearest_tree(world, agent)
        return result(world, agent, f"build: you have no wood, in your hands or within a step; take some from a tree first{tree}")
    share = per_wood(world, agent)
    n = min(has, math.ceil((1.0 - state) / share - 1e-6))
    after = add_to_shelter(world, x, y, n * share, quality=skill(agent, "build"))
    ready = materials.use(world, agent, "wood", n, (agent.x, agent.y), (x, y))
    practise(world, agent, "build")
    world.credit(x, y, agent.id, new=state == 0)
    engine.emit("built", agent=agent.id, x=x, y=y, wood=n, state=round(after, 2), new=state == 0)
    if state > 0:
        relations.helped_with_shelter(world, agent, x, y)
    if after >= 0.98:
        hearts.cheered(world, agent, "you have finished a shelter", 0.6, "pride")
    did = "you start a shelter" if state == 0 else "you work on the shelter"
    made_place(world, agent, x, y, "shelter", "my shelter")
    return result(world, agent, f"{did} with {n} wood; it is {shelter_state(after)}{materials.lay_ready([ready])}")


def _fish(world, engine, agent, target: str) -> None:
    """Put a line into the water within reach, from a boat right where it is. What comes of it shows after a while (step_plan)."""
    where = resolve(world, agent, target) if target.strip() and target.strip().upper() not in DIRS else None
    deep = lambda w: w is not None and w[0] == "cell" and world.water[w[2], w[1]] >= world.cfg["fish"]["min_depth"]
    if agent.boat:
        where = ("cell", agent.x, agent.y)
        if not deep(where):
            return result(world, agent, "fish: the water is too shallow for fish here; row further out")
    elif not deep(where) or too_thick(world, where[1], where[2]):
        near = [w for t in ("w1", "w2") if deep(w := agent.targets.get(t))]
        where = next((w for w in near if not too_thick(world, w[1], w[2])), where if deep(where) else near[0] if near else None)
    if where is None:
        return result(world, agent, "fish: you see no water deep enough for fish")
    if too_thick(world, where[1], where[2]):
        return result(world, agent, "fish: the water is frozen, and the ice is too thick for a hole")
    if food_room(world, agent) < 0.3:
        return result(world, agent, "fish: your hands are full; eat or give something first")
    if steps(*wrap_delta(world, agent.x, agent.y, where[1], where[2])) > 1:
        return _walk_then(world, agent, where, target or "the water", {"action": "fish", "target": target, "thought": ""})
    agent.plan = {"kind": "fish", "x": where[1], "y": where[2], "started": world.tick}
    agent.remember(world.tick, "you make a hole in the ice and start fishing" if on_ice(world, where[1], where[2]) else "you start fishing")


def _pull_in(world, engine, agent, plan: dict) -> None:
    """The end of a round of fishing: a catch, or not."""
    x, y = plan["x"], plan["y"]
    if too_thick(world, x, y):
        return result(world, agent, "you stop fishing: the ice has become too thick")
    large = float(world.cfg["fish"]["far_out"]) if far_out(world, x, y) else 1.0
    lo, hi = (large * size for size in world.cfg["agents"]["fish_size"])
    full = density(world, x, y)
    caught = 0.0
    if world.rng.random() < fish_chance(world, agent, full):
        room = food_room(world, agent)
        caught = land_fish(world, x, y, min(room, lo + (hi - lo) * float(world.rng.random())))
    practise(world, agent, "fish")
    if caught < 0.05:
        caught = 0.0
    engine.emit("fished", agent=agent.id, x=agent.x, y=agent.y, amount=round(caught, 2))
    if not caught:
        return result(world, agent, "you fish for a while and catch nothing" + ("; there are hardly any fish here" if full < 0.05 else ""))
    agent.carrying.append({"kind": "fish", "food": caught})
    hearts.first(world, agent, "fish", "you have caught your first fish")
    return result(world, agent, f"you catch {caught:.2f} fish" + ("; they are larger out here" if large > 1 and caught > lo / large else ""))


def _dig(world, engine, agent, target: str) -> None:
    """Dig a ditch from where the agent stands in a direction, or towards something it can name. What a person points at is that
    one cell: their being walks up to it and digs there."""
    where = resolve(world, agent, target) if target.strip() else None
    if where is None:
        return result(world, agent, f"dig {target or '?'}: name a direction, or something to dig towards")
    tx, ty = (world.agents[where[1]].x, world.agents[where[1]].y) if where[0] == "agent" else where[1:3]
    dx, dy = wrap_delta(world, agent.x, agent.y, tx, ty)
    if where[0] == "cell" and has_metal(world, tx, ty):
        return _dig_metal(world, engine, agent, target, where)
    if where[0] == "cell" and has_clay(world, tx, ty) and (target.strip() == "k1" or "clay" in target.lower()):
        return _dig_clay(world, engine, agent, target, where)
    if where[0] == "cell" and has_stone(world, tx, ty) and (target.strip() == "r1" or _means_rock(target)):
        return _break_stone(world, engine, agent, target, where)
    if _pointed_at(agent, target) and steps(dx, dy) > 1:
        return _walk_then(world, agent, where, "the place to dig", {"action": "dig", "target": target, "thought": ""})  # and dig up nothing on the way
    side = _dir(dx, dy)
    if side == "here":
        return result(world, agent, f"dig {target}: you stand on it; name a direction")
    sx, sy = DIRS[side]
    taken = occupied_cells(world, except_id=agent.id)
    # Towards something, the last step before it still counts; it isn't dug up itself.
    is_direction = target.strip().upper() in DIRS
    length = dig_length(world, agent) if is_direction else min(dig_length(world, agent), max(1, steps(dx, dy) - 1))
    dug, stopped, metal, clay = [], None, 0, 0
    x, y = agent.x, agent.y
    for _ in range(length):
        if not is_direction:  # bend towards it, so the ditch really gets there
            rx, ry = wrap_delta(world, x, y, tx, ty)
            sx, sy = (rx > 0) - (rx < 0), (ry > 0) - (ry < 0)
        x, y = (x + sx) % world.w, (y + sy) % world.h
        stopped = taken.get((x, y)) or why_not_dig(world, x, y)
        if stopped:
            break
        metal += int(has_metal(world, x, y))
        clay += int(has_clay(world, x, y))
        dig_cell(world, x, y)
        world.credit(x, y, agent.id, new=world.top[y, x] == 1)
        dug.append((x, y))
    if not dug:
        return result(world, agent, f"dig {side}: {stopped} is in the way")
    agent.energy -= world.cfg["agents"]["dig_cost"] * len(dug)
    practise(world, agent, "dig")
    depth = max(int(world.top[y, x]) for x, y in dug)
    found = _metal_words(world, agent, metal, dug[-1]) + pots.takes_clay(world, agent, clay * int(world.cfg["pot"]["clay_per_dig"]), dug[-1])
    engine.emit("dug", agent=agent.id, x=dug[0][0], y=dug[0][1], dir=side, cells=len(dug), depth=depth, **({"metal": metal} if metal else {}))
    flows = any(
        world.water[(y + b) % world.h, (x + a) % world.w] > world.cfg["water"]["wet_depth"]
        and world.elev[(y + b) % world.h, (x + a) % world.w] + world.water[(y + b) % world.h, (x + a) % world.w] > world.elev[y, x]
        for x, y in dug for a, b in DIRS.values()
    )
    text = f"you dig a ditch {len(dug)} step{'s' if len(dug) > 1 else ''} to the {side}, {depth} deep"
    text += ("; water flows into it" if flows else "; it is dry") + found
    return result(world, agent, text + (f". {stopped[0].upper() + stopped[1:]} stops you there" if stopped else ""))


def _dig_metal(world, engine, agent, target: str, where) -> None:
    """Dig up a rock with metal in it: that one cell, one layer at a time."""
    x, y = where[1], where[2]
    if steps(*wrap_delta(world, agent.x, agent.y, x, y)) > 1:
        return _walk_then(world, agent, where, target, {"action": "dig", "target": target, "thought": ""})
    if stopped := why_not_dig(world, x, y):
        return result(world, agent, f"dig {target}: {stopped} is in the way")
    dig_cell(world, x, y)
    agent.energy -= world.cfg["agents"]["dig_cost"]
    practise(world, agent, "dig")
    engine.emit("dug", agent=agent.id, x=x, y=y, dir=_dir(*wrap_delta(world, agent.x, agent.y, x, y)), cells=1, depth=int(world.top[y, x]), metal=1)
    more = "; there is more below" if has_metal(world, x, y) and not why_not_dig(world, x, y) else "; there is no more in this place"
    return result(world, agent, f"you dig into the reddish rock{_metal_words(world, agent, 1, (x, y))}{more}")


def _dig_clay(world, engine, agent, target: str, where) -> None:
    """Dig up clay: that one cell, one layer at a time."""
    x, y = where[1], where[2]
    if steps(*wrap_delta(world, agent.x, agent.y, x, y)) > 1:
        return _walk_then(world, agent, where, target, {"action": "dig", "target": target, "thought": ""})
    if agent.clay >= world.cfg["pot"]["carry_clay"]:
        return result(world, agent, f"dig {target}: you can't carry more clay (you have {agent.clay})")
    if stopped := why_not_dig(world, x, y):
        return result(world, agent, f"dig {target}: {stopped} is in the way")
    dig_cell(world, x, y)
    agent.energy -= world.cfg["agents"]["dig_cost"]
    practise(world, agent, "dig")
    engine.emit("dug", agent=agent.id, x=x, y=y, dir=_dir(*wrap_delta(world, agent.x, agent.y, x, y)), cells=1, depth=int(world.top[y, x]), clay=1)
    return result(world, agent, f"you dig in the clay{pots.takes_clay(world, agent, int(world.cfg['pot']['clay_per_dig']), (x, y))}")


def _means_rock(target: str) -> bool:
    return bool(re.search(r"\b(?:rocks?|stones?)\b", target.lower())) and "reddish" not in target.lower()


def _break_stone(world, engine, agent, target: str, where) -> None:
    """Break stone out of bare rock: that one cell, one layer at a time."""
    x, y = where[1], where[2]
    if why := pickaxes.why_not(world, agent, x, y):  # before it walks all the way
        return result(world, agent, f"dig {target}: {why}")
    if steps(*wrap_delta(world, agent.x, agent.y, x, y)) > 1:
        return _walk_then(world, agent, where, target, {"action": "dig", "target": target, "thought": ""})
    outcome = pickaxes.strike(world, engine, agent, x, y, _dir(*wrap_delta(world, agent.x, agent.y, x, y)))
    practise(world, agent, "dig")
    return result(world, agent, outcome)


def _metal_words(world, agent, n: int, at: tuple[int, int]) -> str:
    """Takes up the metal that was dug out; what is too much stays there."""
    if not n:
        return ""
    got = max(0, min(n, int(world.cfg["axe"]["carry_metal"]) - agent.metal))
    agent.metal += got
    if n > got:
        belongings.put(world, "metal", n - got, *at)
    return (f" and get {got} metal; you carry {agent.metal} metal" if got else " and get metal") + ("; you can't carry more, the rest lies there" if n > got else "")


def _seeds_named(agent, words: str) -> str | None:
    """The species of the seeds an agent carries that the words mean, or its first ones."""
    have = [s for s in agent.seeds if agent.seed_count(s) >= 1]
    named = [s for s in have if any(w in words.lower() for w in (s, SEED_NAMES[s].split()[0]))]
    return (named or have or [None])[0]


def seeds_in(world, species: str) -> float:
    """As how many seeds one food of a kind counts: as many as one keeps when harvesting it."""
    return world.cfg["species"][species]["seed_share"] * world.cfg["plants"]["seeds_per_unit"]


def can_plant(world, agent) -> list[tuple[str, str | None, int]]:
    """What it carries that would grow: species, the food it is or None for seeds, and as how many seeds it counts. Seeds first: they cost no meal."""
    seeds = [(s, None, agent.seed_count(s)) for s in agent.seeds]
    food = [(s, kind, int(seeds_in(world, s) * sum(i["food"] for i in agent.carrying if i["kind"] == kind) + 1e-6)) for kind, s in FROM_PLANTS.items()]
    return [o for o in seeds + food if o[2] >= 1]


def _to_plant(world, agent, target: str) -> tuple[str, str | None, int] | None:
    """What of it is meant: by its name, or by a plant in sight of the same kind. If nothing of that is there, whatever there is."""
    spot = agent.targets.get(target.strip())
    words = Veg(int(world.veg[spot[2], spot[1]])).name.lower() if spot and spot[0] == "plant" else target.lower()
    have = can_plant(world, agent)
    meant = [o for o in have if any(w in words for w in (o[0], o[1] or o[0], SEED_NAMES[o[0]].split()[0]))]
    return (meant or have or [None])[0]


def _plant(world, engine, agent, target: str) -> None:
    """Put seeds into the ground under and around the agent, clearing grass, or food from plants, which is then gone. Not all come up."""
    found = _to_plant(world, agent, target)
    if found is None:
        return result(world, agent, "plant: you carry no seeds")
    species, kind, count = found
    cells = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx in (-1, 0, 1) for sy in (-1, 0, 1)]
    cells = [c for c in cells if can_sow(world, *c, clear_grass=True)]
    if not cells:
        return result(world, agent, f"plant {kind or SEED_NAMES[species]}: {_why_not_sow(world, agent)}")
    n = min(count, seeds_at_once(world, agent), len(cells))
    genome = None if kind else agent.seeds[species]["genome"]
    came_up = 0
    order = list(world.rng.permutation(len(cells)))
    if agent.human and (agent.x, agent.y) in cells:  # a person has clicked on that very cell: it comes first
        order.sort(key=lambda i: cells[i] != (agent.x, agent.y))
    for i in order[:n]:
        if world.rng.random() < sprout_chance(world, agent):
            if plant_seed(world, *cells[i], species, genome, tended=care(world, agent), clear_grass=True):
                came_up += 1
                world.credit(*cells[i], agent.id, new=True)
    if kind:
        used = _use_up(agent, kind, n / seeds_in(world, species))
    else:
        agent.seeds[species]["amount"] -= n
        if agent.seeds[species]["amount"] < 1e-6:
            del agent.seeds[species]
    practise(world, agent, "plant")
    if came_up:
        made_place(world, agent, agent.x, agent.y, "field", f"my {SEED_NAMES[species].split()[0]} field")
    engine.emit("planted", agent=agent.id, x=agent.x, y=agent.y, what=species, seeds=n, came_up=came_up, **({"food": kind, "amount": round(used, 2)} if kind else {}))
    put = f"{used:.2f} {kind}, as much as {n} seed{'s' if n > 1 else ''}," if kind else f"{n} {SEED_NAMES[species]}"
    return result(world, agent, f"you put {put} into the ground around you")


def _use_up(agent, kind: str, amount: float) -> float:
    """Takes so much food of a kind out of its hands, or all there is. Returns how much."""
    left = amount
    for item in [i for i in agent.carrying if i["kind"] == kind]:
        part = min(item["food"], left)
        item["food"] -= part
        left -= part
        if item["food"] < 0.02:  # crumbs
            agent.carrying.remove(item)
    return amount - left


def _teach(world, engine, agent, target: str, text: str) -> None:
    """Pass on a chapter of what one knows (knowledge.py)."""
    where = resolve(world, agent, target)
    other = world.agents.get(where[1]) if where and where[0] == "agent" else None
    if other is None:
        return result(world, agent, f"teach {target or '?'}: there is no such being here")
    mine = knowledge.known(world.cfg, agent)
    chapter = knowledge.meant(text, mine)
    if chapter is None:
        return result(world, agent, f"teach {other.id}: you know nothing about {text.strip() or 'that'} yourself" + (f"; you know about {', '.join(mine)}" if mine else ""))
    if other.alive and chapter in knowledge.known(world.cfg, other):
        return result(world, agent, f"teach {other.id}: {other.id} knows about {chapter} already")
    if steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y)) > 2:
        return _walk_to_agent_then(world, agent, other, {"action": "teach", "target": other.id, "text": chapter, "thought": ""}, near=2)
    if not other.alive:
        return result(world, agent, f"teach {other.id}: {other.id} is dead")
    if other.is_sleeping(world.tick):
        return result(world, agent, f"teach {other.id}: {other.id} is asleep")
    if (busy := knowledge.teacher_of(world, other)) and busy is not agent:
        return result(world, agent, f"teach {other.id}: {busy.id} is teaching {other.id} right now")
    if mine_too := knowledge.teacher_of(world, agent):
        return result(world, agent, f"teach {other.id}: {mine_too.id} is teaching you right now")
    if outcome := knowledge.begin_lesson(world, engine, agent, other, chapter):
        result(world, agent, outcome)


def _give(world, engine, agent, target: str, what: str) -> None:
    """Hand something you carry to a being within reach. text names what (or the first thing)."""
    where = resolve(world, agent, target)
    other = world.agents.get(where[1]) if where and where[0] == "agent" else None
    if other is None:
        return result(world, agent, f"give {target or '?'}: there is no such being here")
    from .goods import PIECES, kind_named

    tool = kind_named(what) if what.strip() else None
    tool = tool if tool in (*WEARS, *PIECES, "pot") and (agent.pots if tool == "pot" else getattr(agent, tool)) else None
    if tool is None and not (agent.carrying or agent.wood or agent.spears or agent.water >= 0.02 or agent.seeds):
        tool = next((k for k in (*WEARS, *PIECES) if getattr(agent, k)), "pot" if agent.pots else None)  # nothing else to give
    seeds = _seeds_named(agent, what) if "seed" in what.lower() or not agent.carrying else None
    wood = agent.wood > 0 and ("wood" in what.lower() or not (agent.carrying or seeds))
    water = agent.water >= 0.02 and ("water" in what.lower() or not (agent.carrying or seeds or wood))
    spear = agent.spears > 0 and ("spear" in what.lower() or not (agent.carrying or seeds or wood or water))
    if not agent.carrying and seeds is None and not wood and not water and not spear and not tool:
        return result(world, agent, f"give {other.id}: you carry nothing")
    dx, dy = wrap_delta(world, agent.x, agent.y, other.x, other.y)
    if steps(dx, dy) > 1:
        return _walk_to_agent_then(world, agent, other, {"action": "give", "target": other.id, "text": what, "thought": ""})
    if not other.alive:
        return result(world, agent, f"give {other.id}: {other.id} is dead and takes nothing")
    if tool in WEARS:
        if getattr(other, tool):
            return result(world, agent, f"give {other.id}: {other.id} has {'an' if tool == 'axe' else 'a'} {tool} already")
        setattr(other, tool, getattr(agent, tool))
        setattr(agent, tool, 0)
        return _handed_over(world, engine, agent, other, 1, tool)
    if tool in PIECES:
        amount = min(getattr(agent, tool), carries_most(world, tool) - getattr(other, tool))
        if amount <= 0:
            return result(world, agent, f"give {other.id}: {other.id} can't carry more {tool}")
        setattr(agent, tool, getattr(agent, tool) - amount)
        setattr(other, tool, getattr(other, tool) + amount)
        return _handed_over(world, engine, agent, other, amount, tool)
    if tool == "pot":
        if len(other.pots) >= int(world.cfg["pot"]["carry"]):
            return result(world, agent, f"give {other.id}: {other.id} carries a pot already")
        pot = agent.pots.pop(0)
        other.pots.append(pot)
        return _handed_over(world, engine, agent, other, 1, f"pot with {pots.holds_words(pot)}")
    if spear:
        if other.spears >= world.cfg["spear"]["max"]:
            return result(world, agent, f"give {other.id}: {other.id} can't carry more spears")
        agent.spears -= 1
        other.spears += 1
        return _handed_over(world, engine, agent, other, 1, "spear")
    if water:
        amount = min(agent.water, world.cfg["agents"]["max_water"] - other.water)
        if amount < 0.02:
            return result(world, agent, f"give {other.id}: {other.id} can't carry more water")
        agent.water -= amount
        other.water += amount
        return _handed_over(world, engine, agent, other, round(amount, 2), "water")
    if wood:
        amount = min(agent.wood, most_wood(world, other) - other.wood)
        if amount <= 0:
            return result(world, agent, f"give {other.id}: {other.id} can't carry more wood")
        agent.wood -= amount
        other.wood += amount
        return _handed_over(world, engine, agent, other, amount, "wood")
    if seeds is not None:
        amount, kind = agent.seed_count(seeds), SEED_NAMES[seeds]
        bag = agent.seeds.pop(seeds)
        other.add_seeds(seeds, bag["amount"], bag["genome"])
        return _handed_over(world, engine, agent, other, amount, kind)
    want = what.strip().lower()
    item = next((i for i in agent.carrying if want and (want in i["kind"] or i["kind"] in want)), agent.carrying[0])
    room = food_room(world, other)
    if room < item["food"] - 1e-6:
        return result(world, agent, f"give {other.id}: {other.id} has no hand free")
    agent.carrying.remove(item)
    other.carrying.append(item)
    return _handed_over(world, engine, agent, other, round(item["food"], 2), item["kind"])


def _handed_over(world, engine, agent, other, amount, kind: str) -> None:
    engine.emit("gave", agent=agent.id, to=other.id, x=agent.x, y=agent.y, what=kind, amount=amount)
    other.remember(world.tick, f"{agent.id} gives you {amount} {kind}")
    relations.note(other, agent.id, "helped" if calls.standing(world, other) else "gave")
    if calls.standing(world, other):
        hearts.good(world, other, agent.id, "helped")
    hearts.given(world, agent, other, kind, food=any(i["kind"] == kind for i in other.carrying))
    character.made_up(world, other, agent.id)
    relations.note(agent, other.id, "i_gave")
    for w in relations.onlookers(world, agent, other):
        relations.note(w, agent.id, "saw_give")
    if other.is_sleeping(world.tick):
        other.sleeping_until = world.tick  # being handed something wakes you
    other.wake_up("someone gives you something")
    return result(world, agent, f"you give {amount} {kind} to {other.id}")


def _deal_with(world, engine, agent, decision: dict) -> None:
    """Trade with or steal from a being: walk there if needed, then see goods.py."""
    from . import goods

    action, target = decision["action"], str(decision.get("target") or "")
    where = resolve(world, agent, target)
    other = world.agents.get(where[1]) if where and where[0] == "agent" else None
    if other is None:
        return result(world, agent, f"{action} {target or '?'}: there is no such being here")
    if action == "trade" and (why := goods.no_goods(other, str(decision.get("give") or ""), str(decision.get("want") or ""))):
        return result(world, agent, why)
    if steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y)) > 1:
        return _walk_to_agent_then(world, agent, other, {**decision, "target": other.id, "thought": ""})
    if action == "trade":
        outcome = goods.trade(world, engine, agent, other, str(decision.get("give") or ""), str(decision.get("want") or ""))
    else:
        outcome = goods.steal(world, engine, agent, other, str(decision.get("text") or ""))
    return result(world, agent, outcome)


def _attack(world, engine, agent, target: str) -> None:
    """Strike a being within reach. It costs the attacker some energy and can miss. The energy
    the victim loses is gone: nobody gains it. Whoever sees it, remembers it."""
    ac = world.cfg["agents"]
    where = resolve(world, agent, target)
    if where and where[0] == "animal":
        return _hunt(world, engine, agent, world.animal(where[3]))
    other = world.agents.get(where[1]) if where and where[0] == "agent" else None
    if other is None:
        return result(world, agent, f"attack {target or '?'}: there is no such being here")
    if not ac["attack"]:
        return result(world, agent, f"attack {other.id}: attacking does nothing to beings")
    if not other.alive:
        return result(world, agent, f"attack {other.id}: {other.id} is dead")
    dist = steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y))
    if dist > (reach := bows.reach(world, agent, being=True)):
        return _walk_to_agent_then(world, agent, other, {"action": "attack", "target": other.id, "thought": ""}, near=reach)

    force, by = strength(world, agent), bows.weapon(world, agent, dist, being=True)
    agent.energy -= ac["attack_cost"] * force
    lands = bool(world.rng.random() < attack_chance(world, agent) * tiredness.alert(world, agent) * bows.aim(world, by, dist))
    lies = spears.throw(world, agent, other.x, other.y, lands) if by == bows.SPEAR and dist > 1 else ""
    left = bows.shoot(agent) if by == bows.BOW else ""
    unseen = bool(left) and not sees(world, other, agent.x, agent.y)  # an arrow can come out of the dark
    practise(world, agent, "attack")
    relations.note(agent, other.id, "i_attacked")
    if lands:
        damage = ac["attack_damage"] * force * bows.force(world, by, being=True)
        other.energy -= damage
        other.hurt_by = f"killed by {agent.id}"  # the cause of death if this was the last of its energy
    engine.emit("attack", agent=agent.id, to=other.id, x=other.x, y=other.y, landed=lands, **_flew(lies, left, dist))

    if lands and other.is_sleeping(world.tick):
        other.sleeping_until = world.tick
    if not other.is_sleeping(world.tick):  # a blow that misses a sleeper goes unnoticed
        did = "somebody you can't see shoots an arrow at you" if unseen else f"{agent.id} throws a spear at you" if lies else f"{agent.id} shoots an arrow at you" if left else f"{agent.id} attacks you"
        other.remember(world.tick, f"{did}: you lose {round(damage)} energy" if lands else f"{did} and misses")
        if not unseen:
            relations.note(other, agent.id, "attacked")
            character.wronged(world, other, agent.id, f"{agent.id} attacked you", 0.8 if lands else 0.6)
        character.frightened(world, other, "somebody shot at you" if unseen else f"{agent.id} attacked you", 0.7 if lands else 0.4)
        other.wake_up("someone attacks you" if lands else "someone attacks you and misses")
    for witness in world.agents.values():
        if witness.id in (agent.id, other.id) or not witness.alive or witness.is_sleeping(world.tick):
            continue
        if sees(world, witness, other.x, other.y) and left and not sees(world, witness, agent.x, agent.y):
            character.frightened(world, witness, f"somebody shot at {other.id}", 0.35)
            witness.remember(world.tick, f"you see an arrow fly at {other.id}{' and hit' if lands else ''}; you can't see who shot it")
            witness.wake_up("someone is attacked near you")
        elif sees(world, witness, other.x, other.y):
            relations.note(witness, agent.id, "saw_attack")
            character.frightened(world, witness, f"{agent.id} attacked {other.id}", 0.35)
            if other.id in witness.children or other.id in witness.parents:
                character.wronged(world, witness, agent.id, f"{agent.id} attacked {other.id}, your {'child' if other.id in witness.children else 'parent'}", 0.8)
            elif hearts.feels(world, witness) and hearts.fondness(world, witness, other.id) >= hearts.FOND:
                character.wronged(world, witness, agent.id, f"{agent.id} attacked {other.id}, whom you are fond of", 0.6)
            witness.remember(world.tick, f"you see {agent.id} {'throw a spear at' if lies else 'shoot an arrow at' if left else 'attack'} {other.id}{'' if lands else ' and miss'}")
            witness.wake_up("someone is attacked near you")
    if lies:
        return result(world, agent, f"you throw your spear at {other.id} from {dist} steps and {'hit' if lands else 'miss'}; {lies}")
    if left:
        return result(world, agent, f"you shoot an arrow at {other.id} from {dist} steps and {'hit' if lands else 'miss'}; {left}")
    return result(world, agent, f"you attack {other.id}" if lands else f"you attack {other.id} and miss")


def _flew(lies: str, left: str, dist: int) -> dict:
    """For those who watch: whether a spear or an arrow flew, and how far."""
    return {"thrown": dist} if lies else {"shot": dist} if left else {}


def _hunt(world, engine, agent, deer) -> None:
    """Strike a deer or a wolf within reach, or go after it. What they do then: systems/deer.py and wolves.py."""
    ac = world.cfg["agents"]
    if not deer.alive:
        return result(world, agent, f"attack {deer.id}: it is dead already; there is {deer.food:.1f} meat on it")
    if deer.kind == "monster":
        return _fight(world, engine, agent, deer)
    dist = steps(*wrap_delta(world, agent.x, agent.y, deer.x, deer.y))
    # A wolf that is coming anyway is met with the spear in hand: thrown at it, it would mostly be gone.
    comes = deer.kind == "wolf" and world.packs[deer.pack]["prey"] == agent.id
    reach = bows.reach(world, agent, being=False, keeps_spear=comes)
    if dist > reach:
        return _walk_to_animal_then(world, agent, deer, {"action": "attack", "target": deer.id, "thought": ""}, near=reach)
    force, by = strength(world, agent), bows.weapon(world, agent, dist, being=False, keeps_spear=comes)
    agent.energy -= ac["attack_cost"] * force
    lands = bool(world.rng.random() < hunt_chance(world, agent) * tiredness.alert(world, agent) * bows.aim(world, by, dist) * (1.0 if deer.kind == "deer" else 1.0 - world.cfg["wolves"]["dodge"]))
    lies = spears.throw(world, agent, deer.x, deer.y, lands) if by == bows.SPEAR and dist > 1 else ""
    left = bows.shoot(agent) if by == bows.BOW else ""
    practise(world, agent, "hunt")
    damage = ac["attack_damage"] * force * bows.force(world, by, being=False)
    if deer.kind == "deer":
        killed = lands and wound(world, engine, deer, damage / world.cfg["deer"]["health"], agent.id)
    else:
        killed = lands and wound_wolf(world, engine, deer, damage / world.cfg["wolves"]["health"], agent.id)
    engine.emit("hunted", agent=agent.id, animal=deer.id, x=deer.x, y=deer.y, landed=lands, killed=killed, **_flew(lies, left, dist))
    if (lies or left) and not lands and deer.kind == "deer":
        startle(world, deer)
    wounded = "it is wounded" + (" and runs off" if deer.kind == "wolf" else "")
    if lies and not killed:
        return result(world, agent, f"you throw your spear at {deer.id} from {dist} steps and {'hit; ' + wounded if lands else 'miss'}; {lies}")
    if left and not killed:
        return result(world, agent, f"you shoot an arrow at {deer.id} from {dist} steps and {'hit; ' + wounded if lands else 'miss'}; {left}")
    if not killed:
        return result(world, agent, f"you hit {deer.id}; {wounded}" if lands else f"you strike at {deer.id} and miss")
    helpers = [i for i in deer.hunters if i != agent.id and i in world.agents]
    for i in helpers:  # those who hit it before share the deed
        relations.note(world.agents[i], agent.id, "hunted" if deer.kind == "deer" else "fought_wolf")
        relations.note(agent, i, "hunted" if deer.kind == "deer" else "fought_wolf")
        for one, two in ((world.agents[i], agent.id), (agent, i)):
            hearts.good(world, one, two, "hunted" if deer.kind == "deer" else "fought_wolf")
    hearts.first(world, agent, deer.kind, f"you have killed your first {deer.called}")
    for w in relations.onlookers(world, agent):
        w.remember(world.tick, f"you see {agent.id} kill {deer.id}, a {deer.called}" + (" you had wounded" if w.id in helpers else ""))
        w.wake_up(f"someone kills a {deer.called} near you")
    after = f", which {' and '.join(helpers)} had wounded" if helpers else ""
    how = f" with your spear from {dist} steps" if lies else f" with an arrow from {dist} steps" if left else ""
    return result(world, agent, f"you kill {deer.id}{how}{after}; there is {deer.food:.1f} meat on it" + (f"; {lies or left}" if lies or left else ""))


def _fight(world, engine, agent, m) -> None:
    """Something huge. It takes a spear; arrows only scratch it. What it does then: systems/monster.py."""
    ac = world.cfg["agents"]
    dist = steps(*wrap_delta(world, agent.x, agent.y, m.x, m.y))
    # Whoever has a spear goes close enough to throw it.
    if dist > (reach := spears.reach(world, agent, being=False) if agent.spears else bows.reach(world, agent, being=False)):
        return _walk_to_animal_then(world, agent, m, {"action": "attack", "target": m.id, "thought": ""}, near=reach)
    force, by = strength(world, agent), bows.weapon(world, agent, dist, being=False)
    agent.energy -= ac["attack_cost"] * force
    lands = bool(world.rng.random() < hunt_chance(world, agent) * tiredness.alert(world, agent) * bows.aim(world, by, dist))
    lies = spears.throw(world, agent, m.x, m.y, lands) if by == bows.SPEAR and dist > 1 else ""
    left = bows.shoot(agent) if by == bows.BOW else ""
    if by == bows.HANDS:
        engine.emit("hunted", agent=agent.id, animal=m.id, x=m.x, y=m.y, landed=False, killed=False)
        return result(world, agent, f"you {'hit' if lands else 'strike at'} {m.id} with your bare hands{', and it does not even seem to feel it' if lands else ' and miss'}")
    practise(world, agent, "hunt")
    killed = lands and huge.wound(world, engine, m, ac["attack_damage"] * force * bows.force(world, by, being=False) * (world.cfg["bow"]["on_monster"] if left else 1.0), agent.id)
    engine.emit("hunted", agent=agent.id, animal=m.id, x=m.x, y=m.y, landed=lands, killed=killed, **_flew(lies, left, dist))
    did = f"you throw your spear at {m.id} from {dist} steps" if lies else f"you shoot an arrow at {m.id} from {dist} steps" if left else f"you thrust your spear at {m.id}"
    where = f"; {lies or left}" if lies or left else ""
    hurt = "it is only scratched" if left else "it is wounded"
    if not killed:
        for w in relations.onlookers(world, agent):
            w.remember(world.tick, f"you see {agent.id} {'throw a spear' if lies else 'shoot an arrow' if left else 'thrust a spear'} at {m.id}{f'; {hurt}' if lands else ' and miss'}")
            w.wake_up(f"{agent.id} attacks {m.id}")
        return result(world, agent, f"{did} and {f'hit; {hurt}' + (' and makes off' if m.leaving else ' and turns on you') if lands else 'miss'}{where}")
    helpers = [i for i in m.hunters if i != agent.id and i in world.agents]
    for i in helpers:
        for one, two in ((world.agents[i], agent.id), (agent, i)):
            relations.note(one, two, "fought_huge")
            hearts.good(world, one, two, "fought_huge")
    hearts.cheered(world, agent, f"you have brought down {m.id}", 0.9, "pride")
    for w in relations.onlookers(world, agent):
        w.remember(world.tick, f"you see {agent.id} kill {m.id}, {huge.LOOKS}" + (", which you had wounded" if w.id in helpers else ""))
        w.wake_up(f"{agent.id} has killed {m.id}")
    return result(world, agent, f"{did} and kill it" + (f"; {' and '.join(helpers)} had wounded it" if helpers else "") + f". There is {m.food:.0f} meat on it{where}")


def _take_from(world, engine, agent, other) -> None:
    """Take what a dead being carried. The living hold on to their things."""
    if other.alive:
        return result(world, agent, f"take {other.id}: {other.id} holds on to everything")
    seeds = _seeds_named(other, "")
    if not other.carrying and seeds is None and not other.wood and not other.spears:
        return result(world, agent, f"take {other.id}: {other.id} carries nothing any more; what was left lay around the body")
    dx, dy = wrap_delta(world, agent.x, agent.y, other.x, other.y)
    if steps(dx, dy) > 1:
        return _walk_to_agent_then(world, agent, other, {"action": "take", "target": other.id, "thought": ""})
    if not other.carrying and seeds is None and other.spears and agent.spears < world.cfg["spear"]["max"]:
        other.spears -= 1
        agent.spears += 1
        engine.emit("looted", agent=agent.id, of=other.id, x=other.x, y=other.y, what="spear", amount=1)
        return result(world, agent, f"you take a spear from {other.id}, who is dead")
    if not other.carrying and seeds is None:
        amount = min(other.wood, most_wood(world, agent) - agent.wood)
        if amount <= 0:
            return result(world, agent, f"take {other.id}: you can't carry more wood")
        other.wood -= amount
        agent.wood += amount
        engine.emit("looted", agent=agent.id, of=other.id, x=other.x, y=other.y, what="wood", amount=amount)
        return result(world, agent, f"you take {amount} wood from {other.id}, who is dead")
    if not other.carrying:
        amount, kind = other.seed_count(seeds), SEED_NAMES[seeds]
        bag = other.seeds.pop(seeds)
        agent.add_seeds(seeds, bag["amount"], bag["genome"])
        engine.emit("looted", agent=agent.id, of=other.id, x=other.x, y=other.y, what=kind, amount=amount)
        return result(world, agent, f"you take {amount} {kind} from {other.id}, who is dead")
    room = food_room(world, agent)
    item = next((i for i in other.carrying if i["food"] <= room + 1e-6), None)
    if item is None:
        return result(world, agent, f"take {other.id}: your hands are full")
    other.carrying.remove(item)
    agent.carrying.append(item)
    amount = round(item["food"], 2)
    engine.emit("looted", agent=agent.id, of=other.id, x=other.x, y=other.y, what=item["kind"], amount=amount)
    return result(world, agent, f"you take {amount} {item['kind']} from {other.id}, who is dead")


def _walk_to_agent_then(world, agent, other, decision: dict, near: int = 1) -> None:
    agent.plan = {"kind": "move", "agent": other.id, "near": near, "label": other.id, "started": world.tick, "then": decision}


def _reproduce(world, engine, agent, target: str, name: str = "") -> None:
    """`name`: what the child is to be called. Only whoever agrees to the other's wish gets to choose."""
    why = not_ready_because(world, agent)
    if why:
        return result(world, agent, f"reproduce: {why}")
    t = target.strip()
    if not t or t.lower() in ("alone", "self", "none", "me", agent.id.lower()):
        if not world.cfg["life"]["alone"]:
            return result(world, agent, "reproduce: you can't have a child on your own")
        cell = _room_for_child(world, [agent])
        if cell is None:
            return result(world, agent, "reproduce: there is no room for a child next to you")
        child, problem = _birth(world, engine, [agent], cell, name)
        return result(world, agent, f"you bear a child alone: {child.id}{problem}. It takes much of your strength.")

    where = resolve(world, agent, t)
    partner = world.agents.get(where[1]) if where and where[0] == "agent" else None
    if partner is None:
        return result(world, agent, f"reproduce {t}: there is no such being here")
    if not partner.alive:
        return result(world, agent, f"reproduce {partner.id}: {partner.id} is dead")
    if looks(world, partner) == "young":
        # Anyone can see that. Asked all the same, a child could only say yes, which does nothing, and both went on for ever.
        return result(world, agent, f"reproduce {partner.id}: {partner.id} is still too young to have a child")
    dx, dy = wrap_delta(world, agent.x, agent.y, partner.x, partner.y)
    if steps(dx, dy) > 2:
        return _walk_to_agent_then(world, agent, partner, {"action": "reproduce", "target": partner.id, "thought": "", "child": name})

    offered = partner.offers.get(agent.id)
    if offered is not None and world.tick - offered <= world.cfg["life"]["offer_ticks"]:
        why = not_ready_because(world, partner)
        if why:
            theirs = why.replace("your body", f"{partner.id}'s body").replace("you are", "is")
            return result(world, agent, f"reproduce {partner.id}: {partner.id} is willing, but {theirs}")
        cell = _room_for_child(world, [agent, partner])
        if cell is None:
            return result(world, agent, f"reproduce {partner.id}: {partner.id} is willing, but there is no room for a child next to you")
        partner.offers.pop(agent.id, None)
        child, problem = _birth(world, engine, [agent, partner], cell, name)
        named = bool(name) and not problem
        result(world, partner, f"you and {agent.id} have a child: {child.id}" + (f", as {agent.id} named it" if named else ""))
        return result(world, agent, f"you and {partner.id} have a child" + (f"; you name it {child.id}" if named else f": {child.id}{problem}"))

    agent.offers[partner.id] = world.tick
    partner.remember(world.tick, f"{agent.id} wants to have a child with you")
    partner.wake_up("someone wants to have a child with you")
    engine.emit("offered", agent=agent.id, partner=partner.id, x=agent.x, y=agent.y)
    return result(world, agent, f"you show {partner.id} that you want a child together; {partner.id} has not agreed (yet)")


def _room_for_child(world, parents: list) -> tuple[int, int] | None:
    """A free, dry cell next to one of the parents."""
    taken = occupied_cells(world)
    for p in parents:
        for sx, sy in DIRS.values():
            x, y = (p.x + sx) % world.w, (p.y + sy) % world.h
            if walkable(world, x, y) and not world.burning[y, x] and (x, y) not in taken:
                return x, y
    return None


def _birth(world, engine, parents: list, cell: tuple[int, int], name: str = ""):
    """The child, and if it couldn't be called what its parent wished, why not. The first parent is the one who names it."""
    from .body import Agent
    from .genome import founder, inherit
    from .names import next_name

    lc = world.cfg["life"]
    first = parents[0]
    a = first.genome or founder(world.cfg, world.rng)
    b = (parents[1].genome or founder(world.cfg, world.rng)) if len(parents) > 1 else None
    genome = inherit(world.cfg, world.rng, a, b)
    share = (lc["child_energy"] + lc["reproduce_cost"]) / len(parents)
    for p in parents:
        p.energy -= share
        p.last_birth = world.tick
    x, y = cell
    child_id, problem = next_name(world, name if world.cfg["agents"]["names"] else "")
    named = bool(name) and not problem and world.cfg["agents"]["names"]
    ids = [p.id for p in parents]
    child = Agent(
        id=child_id, x=x, y=y, energy=float(lc["child_energy"]), born=world.tick, genome=genome,
        generation=max(p.generation for p in parents) + 1, lineage=first.lineage or first.id, parents=ids,
        wake_reasons=["you are born"], last_tokens=first.last_tokens,
    )
    child.results = deque(maxlen=int(genome["memory"]))
    child.remember(world.tick, "you are born; your parent" + ("s are " if len(ids) > 1 else " is ") + " and ".join(ids) + (f"; {ids[0]} named you {child_id}" if named else f"; you are called {child_id}" if world.cfg["agents"]["names"] else ""))
    for p in parents:
        p.children.append(child_id)
        for q in parents:
            relations.note(p, q.id, "child")
            if q is not p:
                hearts.good(world, p, q.id, "had_child")
    child.knows = []  # nobody is born with it
    child.model = models.inherit(world.cfg, parents, child_id)
    child.traits = character.inherit(world, parents, child_id)
    world.agents[child_id] = child
    for p in parents:
        hearts.family(world, p, child_id, "child")
        hearts.family(world, child, p.id, "parent")
        hearts.cheered(world, p, f"your child {child_id} is born", 0.9)
    engine.emit("born", agent=child_id, parents=ids, x=x, y=y, generation=child.generation, **({"named_by": ids[0]} if named else {}))
    return child, f" ({problem})" if problem else ""


def _gather(world, agent, x: int, y: int, want: float) -> dict | None:
    """Harvest up to `want` food: first the target plant, then plants of the same kind
    within the agent's reach. One action gathers a portion instead of a single bite."""
    species = int(world.veg[y, x])
    cells = [(x, y)] + [
        ((agent.x + sx) % world.w, (agent.y + sy) % world.h)
        for sx in (-1, 0, 1) for sy in (-1, 0, 1)
    ]
    total, seeds, genome, plants = 0.0, 0.0, None, 0
    sown = None  # the first cell that somebody planted
    seen = set()
    for cx, cy in cells:
        if (cx, cy) in seen or total >= want - 1e-6:
            continue
        seen.add((cx, cy))
        if int(world.veg[cy, cx]) != species or world.food[cy, cx] <= 0:
            continue
        share = min(1.0, (want - total) / float(world.food[cy, cx]))
        sown = sown or (cx, cy) if world.tended[cy, cx] > 0 else sown
        got = harvest(world, cx, cy, share=share)
        if not got:
            continue
        total += got["food"]
        seeds += got["seeds"]
        genome = genome or got["genome"]
        plants += 1
    if total <= 0:
        return None
    if sown:
        relations.took_from_field(world, agent, *sown)
    around = f" and {plants - 1} more nearby" if plants > 1 else ""
    # Seeds are kept, whether the food is carried or eaten on the spot.
    name = Veg(species).name.lower()
    before = agent.seed_count(name)
    agent.add_seeds(name, seeds * world.cfg["plants"]["seeds_per_unit"], genome)
    new = agent.seed_count(name) - before
    kept = f"; you keep {new} {SEED_NAMES[name]}" if new else ""
    return {"species": name, "food": total, "around": around, "kept": kept}


NEWS_TICKS = 300  # for so long, the same words are no news


MOST_HEARD = 6  # lines an agent keeps in its ear until its next thought, if none of them interrupts it


def meant_for(world, agent, text: str) -> list[str]:
    """Whom it speaks to."""
    to = [i for i in addressed(text, everybody(world)) if i in world.agents and i != agent.id]
    # A person is meant wherever its name is mentioned.
    return to + [a.id for a in world.agents.values() if a.human and a is not agent and a.id not in to and re.search(rf"\b{re.escape(a.id)}\b", text, re.IGNORECASE)]


def _say(world, engine, agent, text: str) -> int:
    reach = int(world.cfg["agents"]["hearing"])
    heard = []
    to = meant_for(world, agent, text)
    for other in world.agents.values():
        if other.id == agent.id or not other.alive:
            continue
        dx, dy = wrap_delta(world, other.x, other.y, agent.x, agent.y)
        if steps(dx, dy) > reach:
            continue
        other.log.append({"tick": world.tick, "kind": "heard", "text": f'{agent.id}: "{text}"'})
        # Words it has only just heard (or said) are noise: they don't wake it or make it think.
        # Otherwise one sentence goes round a group for ever. A person's words always count.
        known = [*other.results, *(f"t{world.tick}: {heard_words(h)}" for h in other.heard)]
        stale = not agent.human and said_before(known, text, world.tick - NEWS_TICKS, names=other.id in to, beings=everybody(world))
        if stale:
            other.results.append(f't{world.tick}: {agent.id} says "{text}"')  # remembered, but nothing new
        else:
            meant = {"to": " and ".join("you" if i == other.id else i for i in sorted(to, key=lambda i: i != other.id))} if to else {}
            other.talked = agent.talked = world.tick
            other.heard.append({"from": agent.id, **meant, "dir": _dir(dx, dy), "dist": steps(dx, dy), "text": text})
            if tiredness.fast_asleep(world, other):
                pass  # it hears nothing of it until it wakes up
            elif not to or other.id in to or world.cfg["agents"]["overheard_wakes"]:
                if other.is_sleeping(world.tick):
                    other.sleeping_until = world.tick  # a voice nearby wakes you
                other.wake_up(f"{agent.id} speaks to you" if other.id in to else "someone speaks")
            elif len(other.heard) > MOST_HEARD:  # a long talk between others: the older lines are memories by now
                h = other.heard.pop(0)
                other.results.append(f"t{world.tick}: {heard_words(h)}")
                other.new_memories += 1
        tell_places(world, agent, other, text)
        heard.append(other.id)
    engine.emit("said", agent=agent.id, x=agent.x, y=agent.y, text=text, to=to, heard_by=heard)
    return len(heard)


GREETINGS = r"hello|hi|hey|dear|okay|ok|yes|no|thanks|thank you|sorry|please|good (?:morning|evening|night)"


# "@A8 let's go", "A8, let's go", "Hello A1!", "Let's rest, A3." but not "How is A7 doing?"
def _address(names: tuple[str, ...]) -> re.Pattern:
    # The names as they are written, or what somebody is called could be an ordinary word: "hope, rest, ..."
    who = "|".join([r"[Aa]\d+", *(re.escape(n) for n in sorted(names, key=len, reverse=True))])
    any_case = rf"(?i:{who})"
    return re.compile(
        rf"@({any_case})\b"  # said outright
        rf"|(?:^|[.!?]\s+)({who})(?=\s*(?:[,.!?:;]|$|and\s+(?:{who})\b))"  # opens a sentence, then a pause
        rf"|\b(?i:{GREETINGS})[\s,]+({who})\b"
        rf"|(?:,|\band)\s+({who})(?=\s*(?:[,.!?:;]|$))",  # set off by a comma, or the second of two
    )


_address = lru_cache(maxsize=8)(_address)


def addressed(text: str, names=()) -> list[str]:
    """Whom a line speaks to. Everyone near hears it, but those it is meant for are told so. An @
    says it outright; without one it is a guess from the wording. Merely mentioning a being isn't enough."""
    as_written = {n.lower(): n for n in names}
    found = [next(g for g in m.groups() if g) for m in _address(tuple(names)).finditer(text)]
    return list(dict.fromkeys(as_written.get(f.lower(), f.upper()) for f in found))


def _dir(dx, dy) -> str:
    from .body import compass

    return compass(dx, dy)


def step_plan(world, engine, agent) -> None:
    """Advance an agent's plan by one tick."""
    _step(world, engine, agent)
    outcomes.settle(world, engine, agent, agent.last_action or {})


def _step(world, engine, agent) -> None:
    plan = agent.plan
    if plan is None:
        return
    if plan["kind"] == "sleep":
        if not agent.is_sleeping(world.tick):
            agent.plan = None
            brought, better = round(plan.get("brought", 0.0)), tiredness.faster(world, agent)
            wet = houses.flooded(world, agent.x, agent.y) >= 0.3
            how = f"; you slept badly, with water in the {houses.around(world, agent.x, agent.y)}" if wet and better < 1.0 else f"; you slept well in the {houses.around(world, agent.x, agent.y)} and are rested sooner than you would be outside" if better > 1.1 else "; you slept badly out in the open, and it took long" if better < 0.9 else ""
            how += f". It gave you {brought} energy" if brought >= 5 else f". It cost you {-brought} energy" if brought <= -5 else ""
            result(world, agent, f"you wake up after {world.tick - plan['started']} ticks of sleep{how}")
        return
    if plan["kind"] == "fish":
        if world.tick - plan["started"] >= world.cfg["agents"]["fish_ticks"]:
            agent.plan = None
            if steps(*wrap_delta(world, agent.x, agent.y, plan["x"], plan["y"])) <= 1:
                _pull_in(world, engine, agent, plan)
        return
    if plan["kind"] == "pottery":
        if outcome := pots.bake(world, engine, agent):
            result(world, agent, outcome)
        return
    if plan["kind"] == "teach":
        if outcome := knowledge.teach_on(world, engine, agent):
            result(world, agent, outcome)
        return
    if plan["kind"] == "swim":
        if outcome := swimming.step(world, engine, agent):
            result(world, agent, outcome)
        return
    if plan["kind"] == "search":
        if outcome := search.step(world, agent, _next_step):
            result(world, agent, outcome)
        return
    if plan["kind"] != "move":
        return

    if "agent" in plan:
        other = world.agents.get(plan["agent"])
        if other is None:
            agent.plan = None
            return result(world, agent, f"move_to {plan['label']}: you lost sight of {plan['label']}")
        tx, ty = other.x, other.y
    elif "animal" in plan:
        deer = world.animal(plan["animal"])
        away = steps(*wrap_delta(world, agent.x, agent.y, deer.x, deer.y)) if deer else 0
        # A person sees the whole world and doesn't lose sight of anything.
        if deer is None or not agent.human and not (huge.in_sight(world, agent, deer) if deer.kind == "monster" and deer.alive else sees(world, agent, deer.x, deer.y)):
            agent.plan = None
            return result(world, agent, f"you lose sight of {plan['label']}" if deer else f"{plan['label']} is gone")
        if deer.alive and world.tick >= plan["until"] and away > plan["near"]:
            agent.plan = None
            where = _dir(*wrap_delta(world, agent.x, agent.y, deer.x, deer.y))
            state = " and out of breath" if deer.breath <= 0.1 else " and running" if deer.doing == "running" else ""
            return result(world, agent, f"you go after {deer.id} for {world.tick - plan['started']} ticks and don't reach it; it is {away} steps to the {where} now{state}")
        tx, ty = deer.x, deer.y
    else:
        tx, ty = plan["x"], plan["y"]

    by_water = boats.afloat(agent)
    agent.move_acc += ability(world, agent, "speed") * (boats.pace(world, agent) if by_water else 1.0)
    while agent.move_acc >= 1.0 and boats.afloat(agent) == by_water:  # ashore it goes on at another pace
        agent.move_acc -= 1.0
        dx, dy = wrap_delta(world, agent.x, agent.y, tx, ty)
        if steps(dx, dy) <= plan["near"] and not (by_water and plan.get("ashore")):
            break
        if plan.get("fetch"):
            nxt = boats.step_to_it(world, engine, agent)
            if nxt is None:
                continue
        else:
            nxt = boats.next_cell(world, agent, tx, ty) if by_water else _next_step(world, agent, tx, ty)
        if nxt is None and by_water:
            agent.plan, agent.move_acc = None, 0.0
            return result(world, agent, f"move_to {plan['label']}: there is no way there from the water")
        if nxt is None and steps(dx, dy) == 1 and not plan.get("then") and (there := occupied_cells(world).get((tx % world.w, ty % world.h))):
            # Somebody stands on that very spot. Right beside it is as close as one gets; a shelter covers both.
            agent.plan, agent.move_acc = None, 0.0
            return result(world, agent, f"you arrive at {plan['label']}; {there} stands in it, you are right beside it")
        if nxt is None:
            why = _blocked_by(world, agent, tx, ty)
            if why == "deep water" and boats.fetch(world, agent, tx, ty):
                continue
            agent.plan = None
            agent.move_acc = 0.0
            return result(world, agent, f"move_to {plan['label']}: the way is blocked by {why}" + (swimming.would_take(world, agent, tx, ty, plan["near"]) if why == "deep water" else "") + (f"; from here you see a way on foot, {n} steps" if (n := ways.long_way(world, agent, tx, ty)) and why.startswith(("deep water", "a ", "fire")) else ""))
        agent.x, agent.y = nxt
        if by_water:
            boats.moved(world, agent)
        spears.regain(world, engine, agent)
        plan["walked"] = True
        if "known" in plan:
            plan["steps"] = plan.get("steps", 0) + 1
            if plan["steps"] % LOOK_EVERY == 0 and (new := in_sight(world, agent) - plan["known"]):
                agent.plan = None
                agent.move_acc = 0.0
                names = sorted(n if n in world.agents or n in ("water", "roots") or "mushrooms" in n else f"a {n}" for n in new)
                return result(world, agent, f"on your way to {plan['label']} you stop after {plan['steps']} steps: you see {' and '.join(names)}")

    dx, dy = wrap_delta(world, agent.x, agent.y, tx, ty)
    if steps(dx, dy) <= plan["near"] and not (boats.afloat(agent) and plan.get("ashore")):
        if agent.human and plan.get("then") and plan.get("walked") and "animal" not in plan and "agent" not in plan:
            plan["pause"] = plan.get("pause", SEEN_THERE) - 1
            if plan["pause"] > 0:
                return
        if agent.human and plan.get("then") and agent.acted == world.tick:
            return  # it has had its deed: this one has to wait for the next tick
        took = world.tick - plan["started"]
        agent.plan = None
        agent.move_acc = 0.0
        arrived = f"you arrive at {plan['label']} after {took} ticks" if took > 0 else f"you are already next to {plan['label']}; moving there changes nothing"
        if (boat := boats.beside(world, agent)) and boat["id"] == plan["label"]:
            arrived = f"you are right beside {boat['id']}; with row you get in"
        if took <= 0 and agent.human:  # a person walks on while the world waits for the others: it has come here all the same
            arrived = f"you arrive at {plan['label']}"
        if plan["near"] > 1:
            arrived = f"you get within {steps(dx, dy)} steps of {plan['label']} after {took} ticks"
        if not plan.get("then"):
            result(world, agent, arrived)
        else:  # it came to do something: no need to think again before that is done
            agent.remember(world.tick, arrived)
            follow = {**plan["then"], "thought": plan["then"].get("thought") or agent.last_thought}
            if not agent.human:
                return apply_decision(world, engine, agent, follow, thought_before=True)
            person_does(world, engine, agent, follow, thought_before=True, paid=plan.get("paid", False))
            if agent.plan and agent.plan.get("then") and "wish" in plan:
                agent.plan["wish"] = plan["wish"]


SEEN_THERE = 8  # a person sees their being walk a little later than it does: it waits for so many steps before it sets to work, 20 a second (host.py)
LOOK_EVERY = 3  # steps between looks around on a walk into the unknown


def _key(world, x: int, y: int, tx: int, ty: int) -> tuple[int, int]:
    """How far a cell is from the target; smaller is closer."""
    dx, dy = wrap_delta(world, x, y, tx, ty)
    return steps(dx, dy), dx * dx + dy * dy


def _next_step(world, agent, tx: int, ty: int):
    """The next cell on the way to the target, or None if there is no way closer.

    Straight towards the target where nothing but other beings lies in between. Otherwise the shortest way is searched
    as far as it sees (ways.py), and walked to its end, which is always closer to the target than where it began, so
    nobody circles.
    """
    taken = occupied_cells(world, except_id=agent.id)

    def free(x, y):
        return walkable(world, x, y) and (x, y) not in taken and not world.burning[y, x]

    plan = agent.plan
    detour = plan.get("detour")
    if detour and plan.get("detour_to") == (tx, ty) and free(*detour[0]):
        return detour.pop(0)
    plan.pop("detour", None)

    here = _key(world, agent.x, agent.y, tx, ty)
    around = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx, sy in DIRS.values()]
    ahead = [(key, cell) for cell in around if free(*cell) and (key := _key(world, *cell, tx, ty)) < here]
    if ahead and here[0] > ways.sees(world, agent):
        return min(ahead)[1]  # what lies there, it will see when it is closer
    if ahead and (plan.get("straight") == (tx, ty) or ways.straight(world, agent, tx, ty)):
        plan["straight"] = (tx, ty)
        return min(ahead)[1]

    plan.pop("straight", None)
    if not agent.human and plan.pop("ends", None) == [agent.x, agent.y] and ways.long_way(world, agent, tx, ty):
        return None  # as close as it could get, as it was told. Whether it goes the way it only sees from here, it decides itself
    path = ways.path(world, agent, tx, ty, taken)
    if not path:
        return None
    if here[0] <= ways.sees(world, agent) and _key(world, *path[-1], tx, ty)[0] > 1:
        plan["ends"] = list(path[-1])
    plan["detour"], plan["detour_to"] = path[1:], (tx, ty)
    return path[0]


def _blocked_by(world, agent, tx: int, ty: int) -> str:
    """Who or what stands between the agent and its target, in words."""
    taken = occupied_cells(world, except_id=agent.id)
    here = _key(world, agent.x, agent.y, tx, ty)
    ahead = [((agent.x + sx) % world.w, (agent.y + sy) % world.h) for sx, sy in DIRS.values()]
    # A boat only where one could walk otherwise.
    beings = [taken[c] for c in ahead if c in taken and _key(world, *c, tx, ty) < here and (taken[c] not in world.boats or not swimming.deep(world, *c))]
    if beings:  # without them, would it get there? Or do they only stand where it ends anyway?
        return ways.in_the_way(world, agent, tx, ty) or " and ".join(beings)
    if any(kind_at(world, *c) == WALL and _key(world, *c, tx, ty) < here for c in ahead):
        return "a wall"
    if any(world.fireplace[y, x] and _key(world, x, y, tx, ty) < here for x, y in ahead):
        return "a campfire"
    return "fire" if any(world.burning[y, x] and _key(world, x, y, tx, ty) < here for x, y in ahead) else "deep water"

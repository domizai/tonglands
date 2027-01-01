"""What comes of an action: the way there, the answer of the rules, and that of the game master."""

import asyncio
import json

import numpy as np
import pytest

from tonglands import tuning
from tonglands.agents.actions import apply_decision
from tonglands.agents.attempts import AttemptLog
from tonglands.agents.body import DIRS, Agent, compass, wrap_delta
from tonglands.agents.mind import AgentRuntime, system_prompt
from tonglands.agents.outcomes import failed, too_small_to
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.materials import Mat, Veg
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS
from tonglands.systems.deer import Deer


def scene(*beings, size=32, **over):
    """Dry, bare earth at noon, equally warm everywhere."""
    w = fresh_world(load(overrides={"climate.belt_amplitude": 0.0, "climate.lapse_rate": 0.0, "world.width": size, "world.height": size, "climate.settle_days": 0.0, "time.start": 12.0, "deer.enabled": False, "wolves.enabled": False, "weather.lightning_per_day": 0.0, "terrain.rock_outcrops": 0, **over}))
    w.agents = {a.id: a for a in beings}
    w.water[:] = w.food[:] = w.shelter[:] = 0
    w.veg[:] = Veg.NONE
    w.under[0] = Mat.SOIL
    w.springs[:] = False
    w.brim[:] = 0
    return w, Engine(w, SYSTEMS)


def being(id="Ann", x=16, y=16, **kw):
    return Agent(**{"id": id, "x": x, "y": y, "energy": 9000, "wake": False, **kw})


def eyes(sight):
    """Grown, quick, and with short sight."""
    return {"born": -4000, "genome": {**{k: g["mean"] for k, g in load()["genes"].items()}, "lifespan": 14000, "sight": sight, "speed": 1.0}}


def do(w, e, a, ticks=200, **decision):
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "x", **decision})
    for _ in range(ticks):
        if a.plan is None:
            break
        e.step()
    return a.results[-1].split(": ", 1)[1] if a.results else ""


# ---------- the faults the attempts have shown ----------

@pytest.mark.parametrize("size", [16, 32, 40, 64])
@pytest.mark.parametrize("way", DIRS)
def test_north_is_north_however_small_the_world(size, way):
    a = being(x=size // 2, y=size // 2, wood=1)
    w, e = scene(a, size=size)
    start = a.x, a.y
    do(w, e, a, action="build", what="wall", target=way)
    ys, xs = np.nonzero(w.structure)
    assert compass(*wrap_delta(w, *start, int(xs[0]), int(ys[0]))) == way
    w.structure[:] = 0
    do(w, e, a, ticks=6, action="move_to", target=way)
    assert (a.x, a.y) != start and compass(*wrap_delta(w, *start, a.x, a.y)) == way


def test_the_rules_say_how_far_a_direction_goes():
    text = lambda n: system_prompt(load(overrides={"world.width": n, "world.height": n}))
    assert "takes you 15 steps" in text(32) and "takes you 20 steps" in text(64)


def test_beside_a_shelter_somebody_stands_in_one_has_arrived():
    a, b = being(x=10), being("Bob", x=14)
    w, e = scene(a, b)
    w.shelter[16, 14] = 1.0
    assert "you arrive at s1" in do(w, e, a, action="move_to", target="s1") and "Bob stands in it" in a.results[-1]
    assert "you are in a shelter" in " ".join(perceive(w, a)[0]["self"]["situation"])


def test_planting_says_what_is_in_the_way_and_where_it_is_not():
    a = being(seeds={"grain": {"amount": 2, "genome": None}})
    w, e = scene(a)
    w.water[13:20, 13:20] = 0.3
    assert do(w, e, a, action="plant", target="grain seeds").startswith("plant grain seeds: there is no free ground around you: water covers it; the nearest is 4 steps to the ")
    w.water[:] = 0
    w.veg[14:19, 14:19] = Veg.BUSH
    assert "other plants cover it; the nearest is 3 steps" in do(w, e, a, action="plant", target="grain seeds")


@pytest.mark.parametrize("seed", range(1, 40, 3))
def test_every_landscape_has_wood(seed):
    w = fresh_world(load(overrides={"world.width": 32, "world.height": 32, "world.seed": seed, "climate.settle_days": 0.0}))
    assert ((w.veg == Veg.TREE) & (w.growth >= 0.2)).sum() >= 8


# ---------- search ----------

def test_a_search_ends_where_it_comes_into_sight():
    a = being(x=4, y=4, **eyes(6))
    w, e = scene(a, size=64, **{"tiredness.enabled": False})  # it takes longer than anybody can stay awake
    w.veg[30, 20:26], w.growth[30, 20:26] = Veg.TREE, 1.0
    w.cfg["agents"]["search_steps"] = 900
    said = do(w, e, a, 4500, action="search", target="trees for wood")
    assert said.startswith("you look for trees for wood and find it after") and "a tree, " in said
    assert "t1" in perceive(w, a)[1]
    assert "see it from where you stand: a tree" in do(w, e, a, action="search", target="tree")


def test_a_search_gives_up_and_the_next_one_goes_on_elsewhere():
    a = being(**eyes(5))
    w, e = scene(a, size=64)
    assert do(w, e, a, action="search", target="a tree") == "search a tree: you see nothing like that after 40 steps"
    first = [tuple(p) for p in a.searched]
    do(w, e, a, action="search", target="a tree")
    assert len(set(first)) == len(first) and not set(first) & {tuple(p) for p in a.searched[len(first) + 1:]}
    assert do(w, e, a, action="search", target="") == "search: name what you look for"


def test_a_search_for_ground_somebody_or_the_unknown():
    a = being(**eyes(6))
    w, e = scene(a, being("Bob", x=26, y=16), size=64)
    w.water[10:23, 10:23] = 0.3
    assert "free ground, " in do(w, e, a, action="search", target="dry soil to plant my grain seeds")
    w.water[:] = 0
    w.cfg["agents"]["search_steps"] = 400
    assert "Bob, " in do(w, e, a, 2000, action="search", target="Bob")
    a.x, a.y = 50, 50
    w.structure[50, 38:42], w.structure_state[50, 38:42] = 1, 1.0
    assert "you see wall" in do(w, e, a, 2000, action="search", target="something strange")


def test_on_an_island_a_search_ends():
    a = being(**eyes(3))
    w, e = scene(a)
    w.water[:] = 2.0
    w.water[15:18, 15:18] = 0
    apply_decision(w, e, a, {"action": "search", "target": "tree"})
    for _ in range(60):
        if a.plan:
            from tonglands.agents.actions import step_plan
            step_plan(w, e, a)
    assert a.plan is None and ("no way on" in a.results[-1] or "nothing like that" in a.results[-1])


# ---------- the record ----------

def test_failures_are_told_from_what_worked():
    for text in ("take f1: there is nothing on it", "build campfire: you carry no wood", "you try: fly. Nothing happens.", "write: your notebook is full", "you go after mellow1 for 100 ticks and don't reach it", "search tree: you see nothing like that after 40 steps"):
        assert failed(text), text
    for text in ("you take 0.5 berries from the berry bush", 'you say "take care: Snarls"', "you arrive at s1 after 4 ticks", "you attack Bob and miss", "you fish for a while and catch nothing", "you name it: Luma"):
        assert not failed(text), text


def test_failed_actions_are_recorded_apart_from_attempts(tmp_path):
    a = being()
    w, e = scene(a)
    e.attempts = AttemptLog(tmp_path / "attempts.jsonl", failures=tmp_path / "failures.jsonl")
    do(w, e, a, action="plant", target="seeds")
    do(w, e, a, action="try", text="fly over the lake")
    do(w, e, a, action="build", what="a cart")
    do(w, e, a, action="say", text="hello")
    read = lambda name: [json.loads(line) for line in (tmp_path / name).read_text().splitlines()]
    (one,) = read("failures.jsonl")
    assert (one["text"], one["decision"]["action"], one["by"], one["told"]) == ("plant: you carry no seeds", "plant", "rules", "plant: you carry no seeds")
    assert [r["text"] for r in read("attempts.jsonl")] == ["fly over the lake", "build a cart"]


# ---------- the game master ----------

def judged(w, e, a, verdict, decision, ticks=80):
    """What `a` is told if the game master answers this. Returns that and what the master was asked."""
    asked = []

    async def llm(messages, options):
        asked.append((messages, options["schema"]))
        if isinstance(verdict, Exception):
            raise verdict
        return json.dumps(verdict), {}

    async def run():
        e.runtime = AgentRuntime(e, llm=llm)
        _, a.targets = perceive(w, a)
        a.last_prompt = json.dumps(perceive(w, a)[0])
        apply_decision(w, e, a, {"thought": "I am hungry", **decision})
        if e.cases:
            assert a.thinking and not a.wake and e.minds_busy()  # the world waits
        e.runtime._start_thoughts()
        while e.runtime._tasks:
            await asyncio.sleep(0)
        for _ in range(ticks):
            e.step()
            if a.wake:
                break

    asyncio.run(run())
    return [r.split(": ", 1)[1] for r in a.results], asked


def test_the_master_finds_the_action_that_was_meant():
    a, b = being(), being("Bob", x=17, carrying=[{"kind": "berries", "food": 0.4, "seeds": 0, "genome": None}])
    w, e = scene(a, b, **{"agents.game_master": 1, "agents.steal_chance": 1.0})
    told, asked = judged(w, e, a, {"action": "steal", "target": "Bob", "text": "berries"}, {"action": "try", "text": "take food from Bob"})
    assert told[0] == 'you try: take food from Bob. That is "steal"' and "you steal" in told[-1] and a.carrying
    system, user = (m["content"] for m in asked[0][0])
    assert "- steal:" in system and "- try:" not in system
    sent = json.loads(user)
    assert sent["wanted"] == "take food from Bob" and sent["thought"] == "I am hungry" and "right beside it: Bob" in sent["facts"]
    assert "try" not in json.dumps(asked[0][1]) and not a.thinking


def test_the_master_says_why_nothing_comes_of_it():
    a = being()
    w, e = scene(a, **{"agents.game_master": 1})
    told, _ = judged(w, e, a, {"action": "nothing", "because": "you have no wings"}, {"action": "try", "text": "fly over the lake"})
    assert told == ["you try: fly over the lake. You have no wings."] and a.wake


def test_failures_only_go_to_the_master_if_one_wants_that():
    for mode, asks in ((0, 0), (1, 0), (2, 1)):
        a = being(seeds={"grain": {"amount": 2, "genome": None}})
        w, e = scene(a, **{"agents.game_master": mode})
        w.water[:] = 0.3
        told, asked = judged(w, e, a, {"action": "nothing", "because": "Seeds rot under water."}, {"action": "plant", "target": "grain seeds"})
        assert len(asked) == asks and told[0].startswith("plant grain seeds: there is no free ground around you: water covers it")
        assert told[0].endswith("Seeds rot under water.") == bool(asks)  # what the rules say stays


def test_without_a_verdict_the_rules_answer():
    for verdict in (OSError("down"), {"action": "nothing"}, {"action": "teleport"}, {"action": "take", "target": "f1"}):
        a = being()
        w, e = scene(a, **{"agents.game_master": 2})
        told, asked = judged(w, e, a, verdict, {"action": "take", "target": "f1"})
        assert asked and told == ["take f1: you see nothing like that"] and a.wake and not a.thinking


def test_one_verdict_for_every_thought():
    a = being()
    w, e = scene(a, **{"agents.game_master": 2})
    told, asked = judged(w, e, a, {"action": "eat", "target": "berries"}, {"action": "try", "text": "chew berries"})
    assert len(asked) == 1 and told[-1] == "eat berries: you have nothing like that"  # that failed as well: the rules answer


def test_the_master_is_a_choice_in_the_tuning_panel():
    cfg = load()
    assert cfg["agents"]["game_master"] == 0
    param = next(p for p in tuning.describe(cfg, cfg)["params"] if p["key"] == "game_master")
    assert len(param["choices"]) == 3 and param["integer"] and tuning.apply(cfg, "agents", "game_master", 7)
    assert cfg["agents"]["game_master"] == 2


# ---------- what the first comparison has shown ----------

def test_children_hear_that_they_are_too_small():
    small = {"plant", "pour", "build", "dig", "fish", "trade", "name", "steal", "attack", "reproduce"}
    for text, action in {
        "Plant some of my grain seeds in the wet soil near p2": "plant", "plant 10 of my grain seeds in the ground near p1": "plant",
        "I kneel down and push my grain seeds into the ground, one by one": "plant", "try to catch fish in the shallow water like Wuki is doing": "fish",
        "reach into the shallow water and try to catch a fish with my hands": "fish", "light a small fire": "build", "water the grain": "pour", "hunt mellow2": "attack",
    }.items():
        assert too_small_to(text, small) == action, text
        assert too_small_to(text, set()) is None
    for text in ("Look around carefully to see what just happened", "Check if any grain seeds were planted near p2 and look at the ground", "ask Bob to plant my seeds", "make my way to the fire", "swap places with Bob", "fly over the lake", "take the fish from Pip"):
        assert too_small_to(text, small) is None, text


def test_a_child_that_tries_to_plant_is_told_so_and_the_master_not_asked():
    a = being(**{**eyes(10), "born": 700}, seeds={"grain": {"amount": 2, "genome": None}})
    w, e = scene(a, **{"agents.game_master": 2})
    told, asked = judged(w, e, a, {"action": "nothing", "because": "There is no planting."}, {"action": "try", "text": "plant my grain seeds in the soil near p1"})
    assert told == ["plant: you are still too small for that"] and not asked
    told, asked = judged(w, e, a, {"action": "nothing", "because": "You have no wings."}, {"action": "try", "text": "fly"})
    system, user = (m["content"] for m in asked[0][0])
    assert "- plant:" in system and "still too small to attack, build" in json.loads(user)["facts"][0] and '"plant"' not in json.dumps(asked[0][1])


def test_to_take_a_living_deer_is_to_hunt_it():
    a = being(**eyes(12))
    w, e = scene(a)
    w.deer = {"mellow1": Deer(number=1, x=17, y=16, herd=1, born=w.tick - 4000, lifespan=20000)}
    w.herds = {1: {"x": 17, "y": 16, "until": 10**9}}
    w.cfg["skills"]["hunt_chance"] = 1.0
    _, a.targets = perceive(w, a)
    apply_decision(w, e, a, {"thought": "meat", "action": "take", "target": "mellow1"})
    assert "you hit mellow1" in a.results[-1] and any(ev["kind"] == "hunted" for ev in e.events)
    a.born = w.tick - 700  # half grown: it can't hunt yet
    apply_decision(w, e, a, {"thought": "meat", "action": "take", "target": "mellow1"})
    assert a.results[-1].endswith("take mellow1: it is alive; only a dead animal is meat")


def test_reading_is_offered_once_there_is_something_to_read():
    a = being(**eyes(10))
    w, e = scene(a)
    seen = []

    async def llm(messages, options):
        seen.append(("- read:" in messages[0]["content"], '"read"' in json.dumps(options["schema"])))
        return json.dumps({"thought": "", "action": "wait"}), {}

    async def think():
        r = AgentRuntime(e, llm)
        r._slots, r._write_log = asyncio.Semaphore(1), lambda entry: None
        await r.think(w, a)
        a.notebook = [{"tick": 1, "text": "berries in the north"}]
        await r.think(w, a)

    asyncio.run(think())
    assert seen == [(False, False), (True, True)]


def test_without_try_they_neither_have_it_nor_hear_of_it():
    from tonglands.agents.actions import allowed_actions, schema
    from tonglands.agents.mind import system_prompt

    for on in (True, False):
        cfg = load(overrides={"agents.can_try": on})
        rules = system_prompt(cfg)
        assert ("try" in allowed_actions(cfg)) is on and ('"try"' in json.dumps(schema(cfg))) is on and ("- try:" in rules) is on
        assert ("read, teach, try, otherwise" in rules) is on and ("read, teach, otherwise" in rules) is not on and "{" not in rules.replace('{"thought"', "")

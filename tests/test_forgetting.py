"""What no longer fits into its model a being forgets: what it has needed least first, and only then."""
import asyncio
import json

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer
from test_deer import being, do, scene

from tonglands import saves
from tonglands.agents import knowledge
from tonglands.agents.knowledge import MONSTER, all_of, forget, known, learn, learn_from_deeds, least_needed, lesson_ticks, meet
from tonglands.agents.mind import AgentRuntime, system_prompt
from tonglands.agents.perception import perceive
from tonglands.config import load
from tonglands.protocol import agent_detail

LETTERS = 4  # to a token, for the stand-in


async def llama(holds, asked, tells=True):
    """A llama-server that counts, and that refuses what is too long, as the real one does."""
    whole = lambda messages: "".join(m["content"] for m in messages)

    async def chat(request):
        body = await request.json()
        long = len(whole(body["messages"])) // LETTERS
        asked.append({**body, "long": long})
        if long + body["max_tokens"] > holds:
            return web.json_response({"error": {"type": "exceed_context_size_error"}}, status=400)
        return web.json_response({"model": "m.gguf", "choices": [{"message": {"content": json.dumps({"thought": "", "action": "wait"})}}], "usage": {"prompt_tokens": long, "completion_tokens": 5}})

    async def props(request):
        return web.json_response({"default_generation_settings": {"n_ctx": holds}} if tells else {})

    async def template(request):
        return web.json_response({"prompt": whole((await request.json())["messages"])})

    async def tokenize(request):
        return web.json_response({"tokens": [0] * (len((await request.json())["content"]) // LETTERS)})

    app = web.Application()
    app.router.add_post("/v1/chat/completions", chat)
    app.router.add_get("/props", props)
    app.router.add_post("/apply-template", template)
    app.router.add_post("/tokenize", tokenize)
    server = TestServer(app)
    await server.start_server()
    return server


def think(w, e, a, holds, tells=True, times=1, reasoning=0):
    asked = []

    async def run():
        server = await llama(holds, asked, tells)
        w.cfg["agents"]["llm_url"] = str(server.make_url("/v1/chat/completions"))
        w.cfg["minds"] = {**w.cfg.get("minds", {}), "models": [{"name": "Q", "provider": "local", "share": 1, "reasoning": reasoning}]}
        rt = AgentRuntime(e)
        rt._write_log = lambda entry: None
        rt._slots = asyncio.Semaphore(2)
        e.runtime = rt
        try:
            for _ in range(times):
                await rt.think(w, a)
        finally:
            await rt.close()
            await server.close()
        return rt

    return asyncio.run(run()), asked


def wise(**kw):
    """Somebody who knows everything."""
    a = being(**kw)
    a.knows = list(all_of(load()))
    w, e = scene(a)
    return w, e, a


def size(w, e, a):
    """Tokens of a thought of its, as it is now."""
    _, asked = think(w, e, a, 10**6)
    return asked[0]["long"]


def test_as_long_as_all_of_it_fits_nothing_is_forgotten():
    w, e, a = wise()
    before = list(a.knows)
    long = size(w, e, a)
    rt, asked = think(w, e, a, long + 60 + int(w.cfg["agents"]["max_tokens"]))
    assert a.knows == before and rt.status["errors"] == 0 and not [x for x in e.events if x["kind"] == "forgot"]
    assert 0.8 < a.fills < 1 and agent_detail(w, a.id)["fills"] == a.fills


def test_what_it_needed_least_goes_first_and_no_more_than_has_to():
    w, e, a = wise()
    a.used = {c: 100 + i for i, c in enumerate(a.knows)}
    a.used["farming"], a.used["walls"] = 3, 2
    long = size(w, e, a)
    rt, asked = think(w, e, a, long - 60 + int(w.cfg["agents"]["max_tokens"]))
    assert rt.status["errors"] == 0 and len(asked) == 1
    assert [x["what"] for x in e.events if x["kind"] == "forgot"] == ["walls"]
    assert "walls" not in known(w.cfg, a) and "farming" in known(w.cfg, a)
    assert "* walls:" not in asked[0]["messages"][0]["content"] and "* farming:" in asked[0]["messages"][0]["content"]
    assert any("you have forgotten most of what you knew about walls" in r for r in a.results)
    assert think(w, e, a, long - 60 + int(w.cfg["agents"]["max_tokens"]), times=3)[0].status["errors"] == 0
    assert len([x for x in e.events if x["kind"] == "forgot"]) <= 2  # what it is told of it takes a little room as well


@pytest.mark.parametrize("tells", [True, False])
def test_whoever_has_a_model_that_doesnt_say_how_much_it_holds_forgets_nothing(tells):
    w, e, a = wise()
    before = list(a.knows)
    rt, _ = think(w, e, a, 2500, tells=tells)
    assert (len(a.knows) < len(before)) == tells
    if not tells:
        assert rt.status["errors"] == 1  # as before: the server refuses it


def test_if_nothing_is_left_to_forget_it_says_what_is_wrong():
    w, e, a = wise()
    rt, asked = think(w, e, a, 400)
    assert known(w.cfg, a) == [] and not asked and "larger -c" in rt.status["last_error"]


def test_reasoning_gives_way_before_knowledge_does():
    w, e, a = wise()
    before, most = list(a.knows), int(w.cfg["agents"]["max_tokens"])
    long = size(w, e, a)
    _, asked = think(w, e, a, long + most + 150, reasoning=500)
    assert a.knows == before and 50 < asked[0]["reasoning_budget_tokens"] < 150
    _, asked = think(w, e, a, long + most + 1500, reasoning=500)
    assert asked[0]["reasoning_budget_tokens"] == 500


def test_whatever_it_has_to_do_with_stays_fresh():
    w, e, a = wise(spears=1, axe=5)
    w.tick, w.cfg["monster"]["enabled"] = 500, True
    a.knows = list(all_of(w.cfg))
    e.emit("fished", agent="A", x=a.x, y=a.y, amount=0)  # caught nothing
    e.emit("watered", agent="A", x=a.x, y=a.y, crops=2, fires=0)
    learn_from_deeds(w, e, 0)
    assert {c for c, t in a.used.items() if t == 500} == {"fishing", "farming", "water and ditches"}
    p, _ = perceive(w, a)
    p["seen"] += [{"id": "huge1", "kind": "something huge", "dist": 9}, {"id": "s1", "kind": "house", "dist": 1}, {"id": "s2", "kind": "shelter", "dist": 6}]
    w.tick = 600
    meet(w, a, p)
    fresh = {c for c, t in a.used.items() if t == 600}
    assert {"spears", "metal and axes", MONSTER, "houses"} <= fresh and not {"shelters", "bows", "winter", "pottery"} & fresh
    unused = [c for c in known(w.cfg, a) if c not in a.used]
    assert least_needed(w, a) == "walls" and {"walls", "fire", "shelters"} <= set(unused)  # of those the one there is least to know about


def test_what_is_forgotten_at_once_is_told_at_once():
    w, e, a = wise()
    long = size(w, e, a)
    think(w, e, a, long - 500 + int(w.cfg["agents"]["max_tokens"]))
    gone = [x["what"] for x in e.events if x["kind"] == "forgot"]
    lines = [r for r in a.results if "your head is full" in r]
    assert len(gone) >= 3 and len(lines) == 1 and all(c in lines[0] for c in gone)
    assert {"shelters", "fire"} <= set(known(w.cfg, a))  # there is much to know about those


def test_teaching_keeps_it_fresh_and_a_second_time_it_takes_half_as_long():
    a, b = being(), being("B", 51)
    a.knows, b.knows = ["fire", "walls"], ["walls"]
    w, e = scene(a, b)
    w.cfg["agents"]["lesson_ticks"] = 20
    forget(w, e, b, "walls")
    assert b.knows == [] and b.lessons == {"walls": 10} and agent_detail(w, "B")["forgotten"] == ["walls"]
    began = w.tick
    do(w, e, a, "teach", "B", text="walls")
    while "walls" not in b.knows and w.tick < began + 40:
        e.step()
    assert "walls" in b.knows and 9 <= w.tick - began <= 13
    assert a.used["walls"] > began and least_needed(w, a) == "fire"
    assert b.lessons == {} and agent_detail(w, "B")["forgotten"] == [] and b.used["walls"] == a.used["walls"]


def test_it_finds_out_again_what_it_does_again():
    w, e, a = wise()
    forget(w, e, a, "fire")
    assert "fire" not in known(w.cfg, a) and learn(w, e, a, "fire", "you have found out about fire by yourself")
    assert "fire" in known(w.cfg, a) and "fire" not in a.lessons and "fire" not in a.watched


def test_saves_keep_what_was_used_and_whoever_knew_everything_can_forget_too(tmp_path):
    w, e, a = wise()
    a.knows, a.used, a.fills = None, {"fire": 7}, 0.5  # None: from before there was a manual
    forget(w, e, a, "walls")
    assert known(w.cfg, a) == [c for c in all_of(w.cfg) if c != "walls"]
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    again = saves.read(tmp_path / "a.npz", load()).world.agents["A"]
    assert (again.used, again.fills, "walls" in again.knows) == ({"fire": 7}, 0.5, False)
    w.cfg["agents"]["knowledge"] = 0  # everybody knows everything
    assert least_needed(w, a) is None and lesson_ticks(w.cfg) and "* walls:" in system_prompt(w.cfg, set(), known(w.cfg, a))
    assert set(knowledge._OWNED.values()) <= set(all_of(load()))


def test_the_longest_thought_is_kept_as_long_as_it_would_have_been():
    w, e, a = wise()
    long, most = size(w, e, a), int(w.cfg["agents"]["max_tokens"])
    rt, _ = think(w, e, a, 10**5, reasoning=500)
    assert rt.line().most >= long + most + 500 and rt.report(w)[0]["holds"] == 10**5
    w, e, a = wise()
    holds = long - 300 + most
    rt, asked = think(w, e, a, holds, times=2)
    told = rt.report(w)[0]
    assert told["holds"] == holds and long + most - 20 <= told["most"] <= long + most + 20 and told["most"] > holds  # it didn't fit
    assert asked[-1]["long"] + most <= holds and a.fills <= 1  # what was left of it did

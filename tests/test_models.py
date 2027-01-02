"""Tonglings with different models: who gets which, how Claude is asked, what it costs, and what happens without a key or money."""

import asyncio
import json
from collections import Counter

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from tonglands import config, saves, tuning
from tonglands.agents import models
from tonglands.agents.body import Agent, not_yet, populate
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.models import Claude
from tonglands.agents.steady import read
from tonglands.engine import Engine
from tonglands.protocol import agent_detail
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate


# Not from the config, where one may be switched off.
QWEN = {"name": "Qwen", "provider": "local", "share": 1}
HAIKU = {"name": "Haiku 5.5", "provider": "anthropic", "model": "claude-haiku-5-5", "effort": "low", "price": [0.10, 0.50, 0.01], "share": 1}


def load(*args, **kw):
    """The settings, with both models equally likely, whatever the config says just now."""
    cfg = config.load(*args, **kw)
    cfg["minds"]["models"] = [dict(QWEN), dict(HAIKU)]
    return cfg


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")


def world(**over):
    w = generate(load(overrides={"world.width": 64, "world.height": 64, "agents.count": 2, **over}))
    populate(w)
    assert w.agents
    return w, Engine(w, SYSTEMS)


def reply(answer, stop="end_turn", **usage):
    content = [{"type": "thinking", "thinking": "", "signature": "x"}] + ([{"type": "text", "text": json.dumps({"answer": answer})}] if answer is not None else [])
    return {
        "id": "msg_1", "type": "message", "role": "assistant", "model": "claude-haiku-5-5", "content": content, "stop_reason": stop, "stop_sequence": None,
        "usage": {"input_tokens": 1000, "output_tokens": 200, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 2000, **usage},
    }


async def anthropic_stand_in(answers, asked):
    """A server on this machine that answers like Anthropic's. An answer is a message, or (status, error)."""
    async def messages(request):
        asked.append(({k.lower(): v for k, v in request.headers.items()}, await request.json()))
        answer = answers[min(len(asked), len(answers)) - 1]
        if isinstance(answer, tuple):
            return web.json_response({"type": "error", "error": {"type": "error", "message": answer[1]}}, status=answer[0])
        return web.json_response(answer)

    app = web.Application()
    app.router.add_post("/v1/messages", messages)
    server = TestServer(app)
    await server.start_server()
    return server


def thinking(w, e, answers, times=1, who=None):
    """Lets one of them think with Haiku, against the stand-in. Returns the runtime and what was asked."""
    from anthropic import AsyncAnthropic

    asked = []

    async def run():
        server = await anthropic_stand_in(answers, asked)
        rt = AgentRuntime(e)
        rt.claude = Claude(AsyncAnthropic(api_key="sk-test", base_url=str(server.make_url("/")).rstrip("/"), max_retries=0))
        rt._write_log = lambda entry: None
        e.runtime = rt
        a = who or next(iter(w.agents.values()))
        a.model = HAIKU["name"]
        try:
            for _ in range(times):
                await rt.think(w, a)
        finally:
            await rt.close()
            await server.close()
        return rt, a

    return *asyncio.run(run()), asked


def test_without_a_key_everybody_thinks_with_the_local_model(key, monkeypatch):
    many = [models.draw(load(), f"A{i}") for i in range(200)]
    assert set(many) == {"Qwen", "Haiku 5.5"} and 70 < Counter(many)["Qwen"] < 130
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    assert {models.draw(load(), f"A{i}") for i in range(50)} == {"Qwen"}


def test_shares_count(key):
    cfg = load()
    cfg["minds"]["models"][0]["share"] = 0
    assert {models.draw(cfg, f"A{i}") for i in range(50)} == {"Haiku 5.5"}


def test_founders_draw_and_children_inherit(key):
    w, e = world(**{"agents.count": 6})
    assert {a.model for a in w.agents.values()} <= {"Qwen", "Haiku 5.5"} and all(a.model for a in w.agents.values())
    a, b, me = Agent(id="A", x=0, y=0, energy=1, model="Haiku 5.5"), Agent(id="B", x=0, y=0, energy=1, model="Qwen"), Agent(id="Me", x=0, y=0, energy=1, human=True)
    assert {models.inherit(w.cfg, [a, b], f"C{i}") for i in range(40)} == {"Qwen", "Haiku 5.5"}
    assert {models.inherit(w.cfg, [a, a], f"C{i}") for i in range(10)} == {"Haiku 5.5"}
    assert {models.inherit(w.cfg, [me, a], f"C{i}") for i in range(10)} == {"Haiku 5.5"}  # a person has none to pass on


def test_the_model_changes_nothing_else_in_a_world(monkeypatch):
    before, _ = world()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    after, _ = world()
    assert [(a.id, a.x, a.y, a.genome, a.knows) for a in before.agents.values()] == [(a.id, a.x, a.y, a.genome, a.knows) for a in after.agents.values()]
    assert before.rng.random() == after.rng.random()


def test_keys_come_from_a_file_that_is_not_in_git(tmp_path, monkeypatch):
    import os

    file = tmp_path / ".env"
    file.write_text("# mine\nexport ANTHROPIC_API_KEY='sk-abc'\nPATH=nonsense\n")
    path = os.environ["PATH"]
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")  # so that it is taken away again afterwards
    models.read_keys(file)
    assert os.environ["ANTHROPIC_API_KEY"] == "sk-abc" and os.environ["PATH"] == path
    file.write_text("ANTHROPIC_API_KEY=other")
    models.read_keys(file)
    assert os.environ["ANTHROPIC_API_KEY"] == "sk-abc"
    models.read_keys(tmp_path / "none")
    assert ".env" in (models.ROOT / ".gitignore").read_text().splitlines()


def test_what_claude_is_asked_and_what_becomes_of_the_answer(key):
    w, e = world()
    rt, a, asked = thinking(w, e, [reply({"thought": "x" * 400, "action": "say", "text": "hi"})])
    headers, body = asked[0]
    assert headers["authorization"] == "Bearer sk-test" and body["model"] == "claude-haiku-5-5" and body["output_config"]["effort"] == "low"
    assert "temperature" not in body and "thinking" not in body  # it refuses the one, and does the other by itself
    assert body["system"][0]["cache_control"] == {"type": "ephemeral"} and "You are a being" in body["system"][0]["text"]
    assert [m["role"] for m in body["messages"]] == ["user"] and "self" in read(body["messages"])
    sent = json.dumps(body["output_config"]["format"]["schema"])
    assert '"maxLength":' not in sent and '"minLength":' not in sent and body["output_config"]["format"]["schema"]["type"] == "object"
    assert "Haiku" not in json.dumps(body["messages"]) and "Haiku" not in body["system"][0]["text"]  # nobody tells it
    who, decision = w.intents[-1]
    assert who == a.id and decision["text"] == "hi" and len(decision["thought"]) == 300 and decision["thought"].endswith("…")


def test_children_can_not_choose_what_they_are_too_small_for(key):
    def choices(born):
        w, e = world()
        a = next(iter(w.agents.values()))
        a.born = w.tick - born
        rt, a, asked = thinking(w, e, [reply({"thought": "", "action": "wait"})])
        shapes = asked[0][1]["output_config"]["format"]["schema"]["properties"]["answer"]["anyOf"]
        return {x for s in shapes for x in s["properties"]["action"]["enum"]}, not_yet(w, a)

    (newborn, too_much), (grown, nothing) = choices(0), choices(5000)
    assert {"plant", "fish", "trade", "reproduce"} <= too_much and not newborn & too_much and {"eat", "take", "say"} <= newborn
    assert not nothing and too_much <= grown


def test_it_pays_energy_by_what_it_reads_and_writes_and_for_what_it_reasons(key):
    w, e = world(**{"agents.energy_per_token": 1.0})
    a = next(iter(w.agents.values()))
    before = a.energy
    rt, a, asked = thinking(w, e, [reply({"thought": "", "action": "wait"}, output_tokens=2900, output_tokens_details={"thinking_tokens": 2500})])
    chars = sum(len(b["text"]) for b in asked[0][1]["messages"][0]["content"]) + len('{"thought": "", "action": "wait"}')
    assert before - a.energy == pytest.approx(chars / models.CHARS_PER_TOKEN + 2500, abs=1)
    assert a.reasoned == ""  # Anthropic keeps to itself what it was
    # 1000 read at $0.10, 2900 written at $0.50, 2000 from the cache at $0.01, for a million each
    assert rt.spent == pytest.approx((1000 * 0.10 + 2900 * 0.50 + 2000 * 0.01) / 1e6)


def test_at_the_limit_they_stop_and_the_world_goes_on(key):
    w, e = world(**{"minds.spend_limit": 0.0001})
    rt, a, asked = thinking(w, e, [reply({"thought": "", "action": "wait"})])
    assert rt.spent > 0.0001 and rt._why_not(w, a) == "spent"
    for other in w.agents.values():
        other.wake, other.model = other is a, other.model if other is a else "Qwen"
    assert a.wake and not rt.busy(w)
    assert next(m for m in rt.report(w) if m["name"] == "Haiku 5.5")["state"] == "spent"
    tuning.apply(w.cfg, "minds", "spend_limit", 10)
    assert rt._why_not(w, a) is None and rt.busy(w)


def test_no_decision_is_paid_for_once_and_not_asked_again(key):
    w, e = world()
    rt, a, asked = thinking(w, e, [reply(None, stop="refusal")])
    assert w.intents[-1] == (a.id, {"thought": "", "action": "wait"}) and rt.spent > 0 and "declined" in rt.status["last_error"]


@pytest.mark.parametrize("status, says, state", [(401, "invalid x-api-key", "refused"), (400, "Your credit balance is too low", "refused"), (429, "slow down", "busy"), (529, "overloaded", "unreachable")])
def test_when_claude_can_not_be_asked_only_its_tonglings_wait(key, status, says, state):
    w, e = world()
    rt, a, asked = thinking(w, e, [(status, says)])
    haiku = next(m for m in rt.report(w) if m["name"] == "Haiku 5.5")
    assert haiku["state"] == state and a.wake and (says in haiku["said"] or status != 400)
    others = [b for b in w.agents.values() if b is not a]
    for b in others:
        b.model, b.wake = "Qwen", False
    assert not rt.busy(w) and rt._why_not(w, a) == state
    others[0].wake = True
    assert rt.busy(w) and rt._why_not(w, others[0]) is None and "sk-test" not in json.dumps(rt.status)


def test_whoever_has_a_model_without_a_key_does_not_hold_up_the_world():
    w, e = world()
    for a in w.agents.values():
        a.model, a.wake = "Haiku 5.5", True
    rt = AgentRuntime(e)
    assert not rt.busy(w) and {rt._why_not(w, a) for a in w.agents.values()} == {"no key"}
    a.model = "Something of old"
    assert rt._why_not(w, a) == "isn't listed" and {m["name"] for m in rt.report(w)} == {"Qwen", "Haiku 5.5", "Something of old"}


def test_saves_keep_who_has_which_and_the_server_decides_what_there_is(tmp_path, key):
    w, e = world()
    a = next(iter(w.agents.values()))
    a.model = "Haiku 5.5"
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    now = load()
    now["minds"]["spend_limit"], now["minds"]["models"] = 1.0, now["minds"]["models"][:1]
    back = saves.read(tmp_path / "a.npz", now).world
    assert back.agents[a.id].model == "Haiku 5.5" and back.cfg["minds"]["spend_limit"] == 1.0 and len(back.cfg["minds"]["models"]) == 1
    assert agent_detail(w, a.id)["model"] == "Haiku 5.5"


def test_tuned_settings_can_be_read_again(tmp_path):
    cfg = load()
    (tmp_path / "t.toml").write_text(tuning.to_toml(cfg))
    assert config.load(tmp_path / "t.toml")["minds"] == cfg["minds"]


# ---------- several local models ----------

SMALL, LARGE = {"name": "Small", "provider": "local", "share": 1}, {"name": "Large", "provider": "local", "share": 1}


async def llama_stand_in(name, asked, slow=0.0, reasons="", written=5):
    async def chat(request):
        asked.append((name, await request.json()))
        most["now"] = most.get("now", 0) + 1
        most[name] = max(most.get(name, 0), most["now"])
        await asyncio.sleep(slow)
        most["now"] -= 1
        message = {"content": json.dumps({"thought": name, "action": "wait"}), **({"reasoning_content": reasons} if reasons else {})}
        return web.json_response({"model": f"models/{name}.gguf", "choices": [{"message": message}], "usage": {"prompt_tokens": 100, "completion_tokens": written}})

    most = {}
    app = web.Application()
    app.router.add_post("/v1/chat/completions", chat)
    server = TestServer(app)
    await server.start_server()
    return server, most


def with_local_models(run):
    """`run(world, runtime, asked, stop)`, with two llama-servers on this machine: Small at llm_url, Large at its own."""
    async def go():
        asked = []
        (small, _), (large, most) = await llama_stand_in("small", asked), await llama_stand_in("large", asked, slow=0.05)
        w, e = world(**{"agents.count": 6, "agents.slots": 2, "agents.llm_url": str(small.make_url("/v1/chat/completions"))})
        w.cfg["minds"]["models"] = [dict(SMALL), {**LARGE, "url": str(large.make_url("/v1/chat/completions"))}]
        rt = AgentRuntime(e)
        rt._write_log = lambda entry: None
        rt._slots = asyncio.Semaphore(2)
        e.runtime = rt
        try:
            return await run(w, rt, asked, large, most)
        finally:
            await rt.close()
            await small.close()
            await large.close()

    return asyncio.run(go())


def test_each_local_model_is_asked_at_its_own_address():
    async def run(w, rt, asked, large, most):
        a, b, c = list(w.agents.values())[:3]
        a.model, b.model, c.model = "Small", "Large", ""  # without a name, from older saves: the first
        for x in (a, b, c):
            await rt.think(w, x)
        assert [n for n, _ in asked] == ["small", "large", "small"]
        assert (rt.runs("Small"), rt.runs("Large"), rt.model_name) == ("small.gguf", "large.gguf", "small.gguf")
        assert (rt.line("Small").calls, rt.line("Large").calls) == (2, 1) and rt.line("") is rt.line("Small")
        states = {m["name"]: m["state"] for m in rt.report(w)}
        assert states["Small"] == states["Large"] == "online"
        told = {m["name"]: m for m in rt.report(w)}
        for name, calls in (("Small", 2), ("Large", 1)):  # what a local one has read and written counts, too
            assert (told[name]["read"], told[name]["written"]) == (calls * 100, calls * 5) and told[name]["world"] == {"calls": calls, "judged": 0, "reports": 0, "read": calls * 100, "written": calls * 5, "usd": 0.0}

    with_local_models(run)


def test_if_one_server_is_down_the_others_think_on():
    async def run(w, rt, asked, large, most):
        a, b = list(w.agents.values())[:2]
        a.model, b.model = "Small", "Large"
        await large.close()
        await rt.think(w, b)
        await rt.think(w, a)
        assert rt.line("Large").state == "unreachable" and rt.line("Small").state == "online" and rt.status["model"] == "online"
        for x in w.agents.values():
            x.wake = x is b
        assert not rt.busy(w)  # the world doesn't wait for whoever can't think
        a.wake = True
        assert rt.busy(w)

    with_local_models(run)


def test_each_server_has_slots_of_its_own():
    async def run(w, rt, asked, large, most):
        beings = list(w.agents.values())[:6]
        assert len(beings) == 6
        for x in beings:
            x.model = "Large"
        assert rt._slots_for(w, beings[0]) is not rt._slots
        await asyncio.gather(*(rt.think(w, x) for x in beings))
        assert len(asked) == 6 and most["large"] == 2

    with_local_models(run)


def test_one_server_with_several_models_is_told_which():
    async def run(w, rt, asked, large, most):
        w.cfg["minds"]["models"][0]["model"] = "qwen-4b"
        a, b = list(w.agents.values())[:2]
        a.model, b.model = "Small", "Large"
        await rt.think(w, a)
        await rt.think(w, b)
        assert asked[0][1]["model"] == "qwen-4b" and "model" not in asked[1][1]

    with_local_models(run)


def test_new_tonglings_draw_from_all_local_ones():
    cfg = load()
    cfg["minds"]["models"] = [dict(SMALL), {**LARGE, "url": "http://127.0.0.1:1/", "share": 3}]
    many = Counter(models.draw(cfg, f"A{i}") for i in range(400))
    assert set(many) == {"Small", "Large"} and 240 < many["Large"] < 360


def reasoned(tokens, reasons="", written=5):
    """One thought of somebody whose local model may reason for so many tokens: who it was, what was asked, what was logged and the energy it cost."""
    async def go():
        asked, logged = [], []
        server, _ = await llama_stand_in("small", asked, reasons=reasons, written=written)
        w, e = world(**{"agents.energy_per_token": 1.0, "agents.llm_url": str(server.make_url("/v1/chat/completions"))})
        w.cfg["minds"]["models"] = [{**SMALL, **({} if tokens is None else {"reasoning": tokens})}]
        rt = AgentRuntime(e)
        rt._write_log, rt._slots = logged.append, asyncio.Semaphore(1)
        a = next(iter(w.agents.values()))
        a.model, before = "Small", a.energy
        try:
            await rt.think(w, a)
            e.step()
        finally:
            await rt.close()
            await server.close()
        return a, asked[0][1], logged[0], before - a.energy, w.cfg

    return asyncio.run(go())


def test_a_local_model_may_reason_without_taking_from_its_answer_and_whoever_watches_can_read_it():
    text = "The lake is close.\n\nBut I am not thirsty. So I wait."
    a, asked, logged, _, cfg = reasoned(500, text, written=300)
    assert asked["chat_template_kwargs"] == {"enable_thinking": True} and asked["reasoning_budget_tokens"] == 500 and asked["reasoning_budget_message"]
    assert asked["max_tokens"] >= cfg["agents"]["max_tokens"] + 500 and asked["response_format"]["type"] == "json_schema"
    assert a.thoughts[-1]["text"] == "small" and a.thoughts[-1]["reasoning"] == text and logged["reasoning"] == text
    assert "reasoning" not in logged["usage"]
    # It remembers its thought at most, not how it came to it.
    assert "thirsty" not in " ".join(a.results) + json.dumps(list(a.log)) and a.reasoned == ""


def test_without_reasoning_everything_is_asked_as_before():
    for tokens in (None, 0):
        a, asked, logged, _, cfg = reasoned(tokens)
        assert asked["max_tokens"] == cfg["agents"]["max_tokens"] and not {"chat_template_kwargs", "reasoning_budget_tokens", "reasoning_budget_message"} & asked.keys()
        assert "reasoning" not in a.thoughts[-1] and "reasoning" not in logged


def test_to_reason_costs_energy_and_time():
    long, short = reasoned(500, "Hm.", written=400)[3], reasoned(0, written=20)[3]
    assert long - short == pytest.approx(380, abs=2)
    cfg = load()
    usual = cfg["agents"]["think_timeout"]
    cfg["minds"]["models"] = [{**SMALL, "reasoning": 500}, dict(LARGE), {**HAIKU, "reasoning": 9999}]
    assert models.patience(cfg) == usual + 50 and models.patience(cfg, 0) == usual  # a paid one has its effort instead
    assert models.reasoning(None) == 0


def test_what_was_reasoned_is_saved_with_the_thoughts():
    a = reasoned(500, "I am not thirsty.")[0]
    arrays = {}
    assert saves._unpack(saves._pack(a, arrays), arrays).thoughts[-1]["reasoning"] == "I am not thirsty."


def test_it_may_reason_for_longer_when_something_is_at_stake():
    both = {"name": "Small", "provider": "local", "reasoning": 100, "reasoning_at_stake": 700}
    assert (models.reasoning(both), models.reasoning(both, True)) == (100, 700)
    assert models.reasoning({**both, "reasoning_at_stake": 0}, True) == 0 and models.reasoning({**SMALL, "reasoning": 100}, True) == 100
    assert models.reasoning({**both, "provider": "anthropic"}, True) == 0
    cfg = load()
    cfg["minds"]["models"] = [both]
    assert models.patience(cfg) == cfg["agents"]["think_timeout"] + 70

    async def thoughts():
        asked, logged = [], []
        server, _ = await llama_stand_in("small", asked, reasons="Hm.")
        w, e = world(**{"agents.llm_url": str(server.make_url("/v1/chat/completions"))})
        w.cfg["minds"]["models"] = [both]
        rt = AgentRuntime(e)
        rt._write_log, rt._slots = logged.append, asyncio.Semaphore(1)
        a = next(iter(w.agents.values()))
        a.model, a.energy, a.wake_reasons = "Small", 9000.0, []
        w.wolves, w.temperature[:] = {}, 20
        try:
            await rt.think(w, a)
            e.step()
            a.energy, a.last_tokens, a.plan = 200.0, 2100, None
            await rt.think(w, a)
            e.step()
        finally:
            await rt.close()
            await server.close()
        assert [q["reasoning_budget_tokens"] for _, q in asked] == [100, 700] and [x.get("at_stake") for x in logged] == [None, "it is starving"]
        assert [t.get("stake") for t in list(a.thoughts)[-2:]] == [None, "it is starving"]

    asyncio.run(thoughts())


def test_how_long_a_thought_takes_is_the_average_of_the_last_hundred():
    runtime = AgentRuntime(Engine(generate(config.load(overrides={"world.width": 16, "world.height": 16, "agents.count": 0})), []))
    told = lambda: (runtime.status["avg_seconds"], runtime.status["avg_of"])
    assert told() == (0.0, 0)
    runtime._count(500, 2.0)
    runtime._count(500, 4.0)
    assert told() == (3.0, 2)
    runtime._count(500)  # a verdict of the game master is nobody's thought
    assert told() == (3.0, 2) and runtime.status["calls"] == 3 and runtime.status["tokens"] == 1500
    for _ in range(100):  # another model behind the same address
        runtime._count(500, 1.0)
    assert told() == (1.0, 100) and runtime.status["calls"] == 103


def of_world(rt, w, name="Haiku 5.5"):
    return next(m for m in rt.report(w) if m["name"] == name)["world"]


def test_a_world_keeps_what_it_has_cost_and_each_has_the_limit_to_itself(key, tmp_path):
    w, e = world()
    rt, a, _ = thinking(w, e, [reply({"thought": "", "action": "wait"})], times=2)
    mine = of_world(rt, w)
    assert mine["calls"] == 2 and (mine["read"], mine["written"]) == (2 * 3000, 2 * 200) == (rt.line("Haiku 5.5").read, rt.line("Haiku 5.5").written) and w.minds["Haiku 5.5"]["usd"] == pytest.approx(rt.spent) and rt.spent > 0
    assert w.minds_from == 0 and next(m for m in rt.report(w) if m["name"] == "Qwen")["world"] is None
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    paid = rt.spent
    w.cfg["minds"]["spend_limit"] = paid
    assert rt._why_not(w, a) == "spent"
    # Another world begins at nothing, also for the limit.
    e.reset(world()[0])
    e.world.cfg["minds"]["spend_limit"] = paid
    assert of_world(rt, e.world) is None and rt.spent == 0 and all(rt._why_not(e.world, b) is None for b in e.world.agents.values())
    # Tonglands is started anew, and the first one loaded.
    back = saves.read(tmp_path / "a.npz", load()).world
    again = AgentRuntime(Engine(back, SYSTEMS))
    assert again.spent == pytest.approx(paid, abs=1e-9) and of_world(again, back) == mine and back.minds_from == 0


def test_a_world_from_before_counts_from_where_it_is(key, tmp_path):
    w, e = world()
    w.tick = 5000
    info, state, arrays = saves.snapshot(e, "a")
    del state["world"]["minds"], state["world"]["minds_from"]
    saves.write(tmp_path / "a.npz", info, state, arrays)
    back = saves.read(tmp_path / "a.npz", load()).world
    assert back.minds == {} and back.minds_from == 5000


def test_what_an_answer_without_a_decision_cost_and_the_verdicts_count_too(key):
    w, e = world()
    rt, a, _ = thinking(w, e, [reply(None, stop="refusal")])
    mine = of_world(rt, w)
    assert mine["calls"] == 0 and (mine["read"], mine["written"]) == (3000, 200) and w.minds["Haiku 5.5"]["usd"] == pytest.approx(rt.spent) and rt.spent > 0
    rt._count(700)
    assert of_world(rt, w, "Qwen") == {"calls": 0, "judged": 1, "reports": 0, "read": 0, "written": 0, "usd": 0.0} and rt.line("Qwen").judged == 1 and rt.line("Qwen").calls == 0


def test_it_is_paid_for_the_world_that_asked_even_if_another_is_open_by_then(key):
    w, e = world()
    rt, other = AgentRuntime(e), world()[0]

    class Slow:
        async def ask(self, *a, **kw):
            e.reset(other)
            return "{}", {"usd": 0.5, "prompt_tokens": 10, "completion_tokens": 2}

        async def close(self):
            pass

    rt.claude = Slow()
    asyncio.run(rt._ask([{"role": "system", "content": ""}], {**w.cfg["agents"], "model": "Haiku 5.5", "schema": {}}))
    assert w.minds["Haiku 5.5"]["usd"] == 0.5 and not other.minds and rt.spent == 0 and rt.spent_in(w) == 0.5

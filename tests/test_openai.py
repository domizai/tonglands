"""GPT beside the others: how OpenAI's models are asked, what it costs, and what happens if they don't answer. Nothing goes out of this machine."""

import asyncio
import json
import ssl
from types import SimpleNamespace

import aiohttp
import pytest
import truststore
from aiohttp import web
from aiohttp.test_utils import TestServer

from tonglands import config
from tonglands.agents import models
from tonglands.agents.actions import schema
from tonglands.agents.body import populate
from tonglands.agents.chronicle import report_schema
from tonglands.agents.mind import AgentRuntime
from tonglands.agents.models import OpenAI, strict
from tonglands.agents.notes import sleep_schema
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
from tonglands.terrain import generate

QWEN = {"name": "Qwen", "provider": "local", "share": 0}
LUNA = {"name": "GPT-6 Luna", "provider": "openai", "model": "gpt-6-luna", "effort": "low", "price": [0.10, 0.50, 0.01], "share": 1}


def settings(**over):
    cfg = config.load(overrides={"world.width": 64, "world.height": 64, "agents.count": 2, **over})
    cfg["minds"]["models"] = [dict(QWEN), dict(LUNA)]
    return cfg


def world(**over):
    w = generate(settings(**over))
    populate(w)
    return w, Engine(w, SYSTEMS)


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-secret")


def reply(answer, status="completed", why=None, known=2000, kept=0, reasoned=0, written=200, part=None):
    text = part or {"type": "output_text", "text": answer if isinstance(answer, str) else json.dumps({"answer": answer}), "annotations": []}
    return {
        "id": "resp_1", "object": "response", "status": status, "incomplete_details": {"reason": why} if why else None, "model": "gpt-6-luna",
        "output": [{"type": "reasoning", "id": "rs_1", "summary": []}, {"type": "message", "role": "assistant", "content": [text]}],
        "usage": {"input_tokens": 3000 + kept, "input_tokens_details": {"cached_tokens": known, "cache_write_tokens": kept}, "output_tokens": written, "output_tokens_details": {"reasoning_tokens": reasoned}},
    }


def thinking(w, e, answer, headers=None):
    """Lets one of them think, against a server on this machine. An answer is a response, or (status, error)."""
    asked = []

    async def responses(request):
        asked.append((dict(request.headers), await request.json()))
        if isinstance(answer, tuple):
            return web.json_response({"error": answer[1]}, status=answer[0], headers=headers)
        return web.json_response(answer)

    async def run():
        app = web.Application()
        app.router.add_post("/v1/responses", responses)
        server = TestServer(app)
        await server.start_server()
        rt = AgentRuntime(e)
        rt.openai = OpenAI(str(server.make_url("/v1/responses")))
        rt._write_log = lambda entry: None
        e.runtime = rt
        a = next(iter(w.agents.values()))
        a.model = LUNA["name"]
        try:
            await rt.think(w, a)
        finally:
            await rt.close()
            await server.close()
        return rt, a

    return *asyncio.run(run()), asked


def test_with_a_key_they_get_it_and_without_one_the_viewer_is_told(key, monkeypatch):
    cfg = settings()
    assert {models.draw(cfg, f"A{i}") for i in range(20)} == {"GPT-6 Luna"}
    monkeypatch.delenv("OPENAI_API_KEY")
    assert {models.draw(cfg, f"A{i}") for i in range(20)} == {""}  # the local one
    w, e = world()
    told = {m["name"]: (m["state"], m["wanted"]) for m in AgentRuntime(e).report(w)}
    assert told["GPT-6 Luna"] == ("no key", True) and told["Qwen"][1] is False
    w.cfg["minds"]["models"][1]["provider"] = "opnai"
    assert next(m for m in AgentRuntime(e).report(w) if m["name"] == "GPT-6 Luna")["state"] == "no provider"


def test_a_key_for_one_provider_is_none_for_the_other(key):
    assert models.ready(LUNA) and not models.ready({**LUNA, "provider": "anthropic"})


def test_what_it_is_asked_and_what_becomes_of_the_answer(key):
    w, e = world()
    rt, a, asked = thinking(w, e, reply({"thought": "x" * 400, "goal": "", "action": "wait", "target": None, "text": None}))
    headers, body = asked[0]
    assert headers["Authorization"] == "Bearer sk-secret" and body["model"] == "gpt-6-luna" and body["reasoning"] == {"effort": "low"} and body["store"] is False
    rules, told = body["input"]
    assert rules["role"] == "developer" and "You are a being" in rules["content"][0]["text"] and rules["content"][0]["prompt_cache_breakpoint"] == {"mode": "explicit"}
    assert told["role"] == "user" and not any("prompt_cache_breakpoint" in c for c in told["content"]) and "Luna" not in json.dumps(body["input"])  # nobody tells it
    assert "temperature" not in body
    who, decision = w.intents[-1]
    assert who == a.id and decision["action"] == "wait" and "target" not in decision and "text" not in decision and len(decision["thought"]) == 300
    assert next(m for m in rt.report(w) if m["name"] == "GPT-6 Luna")["state"] == "online"


def shapes(s):
    if isinstance(s, dict):
        yield s
        for v in s.values():
            yield from shapes(v)
    elif isinstance(s, list):
        for v in s:
            yield from shapes(v)


def test_nothing_in_its_formats_may_be_left_out():
    cfg = settings()
    before = json.dumps(schema(cfg, set(), True))
    for s in (schema(cfg, set(), True), sleep_schema(cfg), report_schema("short", True), report_schema("highlights", False)):
        objects = [o for o in shapes(strict(s)) if o.get("type") == "object"]
        assert objects and all(o["required"] == list(o["properties"]) and o["additionalProperties"] is False for o in objects)
    assert before == json.dumps(schema(cfg, set(), True))
    free = strict({"type": "object", "properties": {"a": {"type": "string"}, "b": {"type": "string"}}, "required": ["a"]})
    assert free["properties"] == {"a": {"type": "string"}, "b": {"anyOf": [{"type": "string"}, {"type": "null"}]}}


def test_what_it_costs_in_dollars_and_in_energy(key):
    w, e = world(**{"agents.energy_per_token": 1.0})
    a = next(iter(w.agents.values()))
    before = a.energy
    rt, a, asked = thinking(w, e, reply({"thought": "", "action": "wait"}, known=2000, kept=500, reasoned=150))
    # of 3500 read, 2000 were known there, and 500 are kept from now on; 200 written
    assert rt.spent == pytest.approx((1000 * 0.10 + 500 * 0.125 + 2000 * 0.01 + 200 * 0.50) / 1e6)
    chars = sum(len(c["text"]) for c in asked[0][1]["input"][1]["content"]) + len('{"thought": "", "action": "wait"}')
    assert before - a.energy == pytest.approx(chars / models.CHARS_PER_TOKEN + 150, abs=1)


@pytest.mark.parametrize(("answer", "says"), [
    (reply("", part={"type": "refusal", "refusal": "I can't help with that."}), "declined"),
    (reply("", status="incomplete", why="content_filter"), "declined"),
    (reply('{"answer": {"tho', status="incomplete", why="max_output_tokens"), "too long"),
    (reply("no json"), "made no sense"),
])
def test_no_decision_is_paid_for_and_they_wait(key, answer, says):
    w, e = world()
    rt, a, _ = thinking(w, e, answer)
    assert w.intents[-1] == (a.id, {"thought": "", "action": "wait"}) and rt.spent > 0 and says in rt.status["last_error"]


@pytest.mark.parametrize(("status", "error", "after", "state", "says", "pause"), [
    (401, {"message": "Incorrect API key provided: sk-sec***ret", "code": "invalid_api_key"}, None, "refused", "OpenAI doesn't accept the key", 300),
    (404, {"message": "no such model", "code": "model_not_found"}, None, "refused", "OpenAI knows no model of that name", 300),
    (400, {"message": "Invalid schema for response_format", "code": "invalid_json_schema"}, None, "refused", "Invalid schema", 120),
    (429, {"message": "Slow down", "type": "rate_limit_error", "code": "slow_down"}, "7", "busy", "too many questions", 7),
    (429, {"message": "Rate limit reached", "type": "requests", "code": "rate_limit_exceeded"}, None, "busy", "too many questions", 20),
    (429, {"message": "Your credit balance is used up", "type": "insufficient_quota", "code": "credit_balance_exhausted"}, None, "refused", "credit balance", 120),
    (429, {"message": "The project has reached its limit", "code": "project_spend_limit_exceeded"}, None, "refused", "reached its limit", 120),
    (503, {"message": "overloaded", "code": "server_is_overloaded"}, None, "unreachable", "OpenAI has a problem", 10),
])
def test_when_it_does_not_answer_the_viewer_reads_why(key, status, error, after, state, says, pause):
    w, e = world()
    rt, a, _ = thinking(w, e, (status, error), headers={"Retry-After": after} if after else None)
    luna = next(m for m in rt.report(w) if m["name"] == "GPT-6 Luna")
    assert luna["state"] == state and says in luna["said"] and rt._why_not(w, a) == state and a.wake
    assert rt.spent == 0 and "sk-" not in json.dumps(rt.status)
    assert models.trouble(models._refusal("OpenAI", status, after, {"error": error}))[1] == pause


def test_out_of_reach_or_without_a_key_nothing_breaks(monkeypatch):
    async def ask():
        it = OpenAI("http://127.0.0.1:9/v1/responses")
        try:
            await it.ask(LUNA, [{"role": "system", "content": "a"}, {"role": "user", "content": "b"}], {"type": "object", "properties": {}}, 2.0)
        finally:
            await it.close()

    def why():
        with pytest.raises(models.Refused) as e:
            asyncio.run(ask())
        return models.trouble(e.value)

    assert why() == ("refused", 300.0, "there is no key for it")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-secret")
    assert why() == ("unreachable", 5.0, "OpenAI can't be reached")


def test_it_trusts_whom_the_system_trusts(key):
    """Python from python.org knows no certificates, and then no safe connection comes about."""
    async def trusts():
        it = OpenAI("http://127.0.0.1:9/v1/responses")
        with pytest.raises(models.Refused):
            await models._asked(it.wire, "OpenAI", it.url, {}, {}, 2.0)
        context = it.wire._session.connector._ssl
        await it.close()
        return context

    context = asyncio.run(trusts())
    assert isinstance(context, truststore.SSLContext) and context.check_hostname and context.verify_mode == ssl.CERT_REQUIRED


@pytest.mark.parametrize(("error", "says"), [
    (TimeoutError(), "within 9 seconds"), (OSError("down"), "can't be reached"), (aiohttp.ClientConnectorCertificateError(None, ssl.SSLCertVerificationError("no")), "certificate"),
])
def test_why_there_is_no_connection(key, monkeypatch, error, says):
    async def send():
        it = OpenAI()
        it.wire._session = SimpleNamespace(closed=False, request=lambda *a, **kw: Broken())
        await models._asked(it.wire, "OpenAI", it.url, {}, {}, 9.0)

    class Broken:
        async def __aenter__(self):
            raise error

        async def __aexit__(self, *a):
            pass

    with pytest.raises(models.Refused, match=says):
        asyncio.run(send())


def test_each_provider_is_asked_for_its_own():
    minds = SimpleNamespace(claude="Claude", openai="OpenAI")
    assert models.provider(minds, LUNA) == "OpenAI" and models.provider(minds, {**LUNA, "provider": "anthropic"}) == "Claude"

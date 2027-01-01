"""Anthropic asked without its package, as a browser has to: the same question as with it, and every answer understood."""

import asyncio
import json

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer
from anthropic import transform_schema

from tonglands.agents import models
from tonglands.agents.actions import schema
from tonglands.agents.chronicle import report_schema
from tonglands.agents.wire import Wire
from tonglands.config import load

HAIKU = {"name": "Haiku 5.5", "provider": "anthropic", "model": "claude-haiku-5-5", "effort": "low", "price": [0.1, 0.5, 0.01]}
MESSAGES = [{"role": "system", "content": "The rules."}, {"role": "user", "content": "You see a lake."}]
USAGE = {"input_tokens": 100, "output_tokens": 20, "cache_creation_input_tokens": None, "cache_read_input_tokens": 1000}


def whole(s):
    return {"type": "object", "properties": {"answer": s}, "required": ["answer"], "additionalProperties": False}


@pytest.mark.parametrize("which", ["decision", "first", "odd"])
def test_the_shapes_are_those_the_package_makes(which):
    cfg = load()
    s = {"decision": lambda: schema(cfg), "first": lambda: schema(cfg, set(), True), "odd": lambda: {"type": "array", "minItems": 0, "maxItems": 3, "description": "Some", "items": {"type": "integer", "minimum": 1}}}[which]()
    assert json.dumps(models.for_claude(whole(s))) == json.dumps(transform_schema(whole(s)))
    assert callable(report_schema)


def asks(answer, status=200, headers=None, key="sk-ant-good"):
    """What ClaudeFromBrowser makes of an answer, and what it asked."""
    asked = []

    async def hears(request):
        asked.append((dict(request.headers), await request.json()))
        return web.json_response(answer, status=status, headers=headers)

    async def go():
        app = web.Application()
        app.router.add_post("/v1/messages", hears)
        server = TestServer(app)
        await server.start_server()
        it = models.ClaudeFromBrowser(str(server.make_url("/v1/messages")))
        try:
            return await it.ask(HAIKU, MESSAGES, {"type": "object", "properties": {"text": {"type": "string", "maxLength": 5}}, "required": ["text"]}, 5.0)
        finally:
            await it.close()
            await server.close()

    try:
        return asyncio.run(go()), asked
    except Exception as e:
        return e, asked


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-good")


def test_it_asks_with_the_key_and_reckons_what_it_costs(key):
    (text, usage), [(headers, body)] = asks({"content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": '{"answer": {"text": "Hello there"}}'}], "stop_reason": "end_turn", "usage": USAGE})
    assert json.loads(text) == {"text": "Hello"} and usage["prompt_tokens"] == 1100 and usage["usd"] == pytest.approx((100 * 0.1 + 20 * 0.5 + 1000 * 0.01) / 1e6)
    assert headers["x-api-key"] == "sk-ant-good" and headers["anthropic-version"] == "2023-06-01" and headers["anthropic-dangerous-direct-browser-access"] == "true"
    assert body["model"] == "claude-haiku-5-5" and body["system"][0]["cache_control"] == {"type": "ephemeral"} and body["output_config"]["effort"] == "low" and "maxLength" in body["output_config"]["format"]["schema"]["properties"]["answer"]["properties"]["text"]["description"]


@pytest.mark.parametrize("status, answer, headers, state, says", [
    (401, {"error": {"type": "authentication_error", "message": "invalid x-api-key"}}, None, "refused", "doesn't accept the key"),
    (403, {"error": {}}, None, "refused", "doesn't accept the key"),
    (404, {}, None, "refused", "no model of that name"),
    (429, {"error": {"type": "rate_limit_error"}}, {"retry-after": "7"}, "busy", "too many questions"),
    (400, {"error": {"message": "Your credit balance is too low"}}, None, "refused", "credit balance"),
    (529, {"error": {"type": "overloaded_error"}}, None, "unreachable", "Anthropic has a problem"),
])
def test_why_there_is_no_answer(key, status, answer, headers, state, says):
    e, _ = asks(answer, status, headers)
    what = models.trouble(e)
    assert what[0] == state and says in what[2] and "sk-ant" not in what[2]


def test_an_answer_without_a_decision_is_paid_all_the_same(key):
    e, _ = asks({"content": [], "stop_reason": "refusal", "usage": USAGE})
    assert isinstance(e, models.NoAnswer) and "declined" in str(e) and e.usage["usd"] > 0


@pytest.mark.parametrize("status, state", [(200, "works"), (401, "refused"), (403, "unsure"), (500, "unsure")])
def test_whether_a_key_works_is_asked_without_a_model(monkeypatch, status, state):
    async def hears(request):
        assert request.method == "GET" and request.headers["Authorization"] == "Bearer sk-x"
        return web.json_response({}, status=status)

    async def go():
        app = web.Application()
        app.router.add_get("/v1/models", hears)
        server = TestServer(app)
        await server.start_server()
        monkeypatch.setattr(models, "OPENAI", str(server.make_url("/v1/responses")))
        wire = Wire()
        try:
            return await models.check(wire, "openai", "sk-x")
        finally:
            await wire.close()
            await server.close()

    got, said = asyncio.run(go())
    assert got == state and "sk-x" not in said and bool(said) == (state != "works")

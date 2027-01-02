"""Who thinks for whom: the models a Tongling can have, which one it gets, and how Claude and OpenAI's models are asked.

`[[minds.models]]` in the config lists them. Some are local, each behind a llama-server; the others are paid for and need a key,
which is never in the config but in `.env` in the project's folder (not in git) or in the environment. A model without
its key is never drawn. A founder's model is drawn by lot, a child has that of one of its parents. No Tongling is told
which it has.

    uv run tonglands-models

asks each of the paid ones for one thought, and says what came of it and what it cost.
"""

import json
import os
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

import numpy as np

from ..config import ROOT
from .wire import IN_BROWSER, Untrusted, Wire

LOCAL = {"name": "Local", "provider": "local", "share": 1}
SIGNED_OUT: set[str] = set()  # providers that somebody has disconnected in a page: a sign-in on this computer doesn't count for them (keys.py)
NOBODY = {"name": "No model", "provider": "none", "share": 0}  # where there is no local one either: [minds] local = false
KEYS = {"anthropic": ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"), "openai": ("OPENAI_API_KEY",)}
OPENAI = "https://api.openai.com/v1/responses"
ANTHROPIC = "https://api.anthropic.com/v1/messages"
MOST_WRITTEN = 3000  # tokens of one answer, with what the model thinks before it
SLOWEST = 10  # tokens a second that a local model writes at least, with all of its slots at work: so long one waits for its reasoning
# What a perception costs in energy with the local model: so many of its characters make a token (measured). Everybody pays by
# this, or whoever's model counts otherwise would starve sooner. What a model reasons before it answers comes on top, token by
# token: to think hard makes everybody hungry.
CHARS_PER_TOKEN = 4.1


class NoAnswer(Exception):
    """The model answered, and that is paid for, but there is no decision in it."""

    def __init__(self, why: str, usage: dict):
        super().__init__(why)
        self.usage = usage


# ---------- which there are ----------

def read_keys(path: Path | None = None) -> None:
    """Keys from `.env`: lines like NAME=value. What the environment has already is left alone."""
    try:
        lines = (path or ROOT / ".env").read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    known = {name for names in KEYS.values() for name in names}
    for line in lines:
        name, there, value = line.strip().removeprefix("export ").partition("=")
        value = value.strip().strip("\"'")
        if there and value and name.strip() in known and not os.environ.get(name.strip()):
            os.environ[name.strip()] = value


def listed(cfg: dict) -> list[dict]:
    return cfg.get("minds", {}).get("models") or [LOCAL]


def of(cfg: dict, name: str) -> dict | None:
    """The model of that name; without a name (older saves, tests) the first local one. None if it is no longer listed."""
    if not name:
        return next((m for m in listed(cfg) if m["provider"] == "local"), LOCAL if cfg.get("minds", {}).get("local", True) else NOBODY)
    return next((m for m in listed(cfg) if m["name"] == name), None)


def paid(model: dict) -> bool:
    return model["provider"] != "local"


def address(cfg: dict, model: dict | None) -> str:
    """Where a local model is asked: its own `url`, or else [agents] llm_url."""
    return (model or {}).get("url") or cfg["agents"]["llm_url"]


def reasoning(model: dict | None, stake: bool = False) -> int:
    """How many tokens a local model may reason before it decides; 0: it doesn't. `stake`: when something is at stake (stakes.py), as
    long as usual if the config doesn't say. Paid ones have their `effort` instead."""
    if not model or paid(model):
        return 0
    usual = model.get("reasoning", 0)
    return max(0, int(model.get("reasoning_at_stake", usual) if stake else usual))


def patience(cfg: dict, tokens: int | None = None) -> float:
    """Seconds until a thought is given up: longer for whoever reasons first. Without `tokens`, for the one that takes longest."""
    most = max((reasoning(m, stake) for m in listed(cfg) for stake in (False, True)), default=0) if tokens is None else tokens
    return float(cfg["agents"]["think_timeout"]) + most / SLOWEST


def ready(model: dict) -> bool:
    """Whether it could be asked: the paid ones only with a key, or signed in with Anthropic's `ant auth login`."""
    if not paid(model):
        return True
    if any(os.environ.get(k) for k in KEYS.get(model["provider"], ())):
        return True
    if model["provider"] in SIGNED_OUT:
        return False
    profiles = Path(os.environ.get("ANTHROPIC_CONFIG_DIR") or Path.home() / ".config" / "anthropic") / "credentials"
    return model["provider"] == "anthropic" and profiles.is_dir() and any(profiles.iterdir())


# ---------- who gets which ----------

def _dice(cfg: dict, name: str):
    return np.random.default_rng([int(cfg["world"]["seed"]), 7727, *name.encode()])  # its own: the world's fall as they would have


def draw(cfg: dict, name: str) -> str:
    """The model of somebody who comes into the world without parents."""
    there = [m for m in listed(cfg) if m.get("share", 1) > 0 and ready(m)]
    if not there:
        return ""
    shares = np.array([float(m.get("share", 1)) for m in there])
    return there[int(_dice(cfg, name).choice(len(there), p=shares / shares.sum()))]["name"]


def inherit(cfg: dict, parents: list, name: str) -> str:
    """A child thinks with the model of one of its parents. A person has none to pass on."""
    theirs = [p.model if p.own_model is None else p.own_model for p in parents if not p.human]
    if not theirs or not cfg.get("minds", {}).get("inherit", True):
        return draw(cfg, name)
    return theirs[int(_dice(cfg, name).integers(len(theirs)))]


def to_give(cfg: dict, absent=()) -> list[dict]:
    """Those that can be given to somebody. `absent`: the names of local ones that don't run, which nobody gets if there are others."""
    there = [m for m in listed(cfg) if m.get("share", 1) > 0 and ready(m)]
    return [m for m in there if m["name"] not in absent] or there


def deal(cfg: dict, many: int, rng, absent=()) -> list[str]:
    """Models for so many beings that are there already, by the shares: as close to them as it gets, so that of four with two models two get
    each. Which of them gets which is chance. Empty if there is none to give."""
    there = to_give(cfg, absent)
    if not there or not many:
        return []
    whole = sum(float(m.get("share", 1)) for m in there)
    given = dict.fromkeys((m["name"] for m in there), 0)
    for n in range(1, many + 1):
        owed = max(there, key=lambda m: float(m.get("share", 1)) / whole * n - given[m["name"]])
        given[owed["name"]] += 1
    out = [name for name, times in given.items() for _ in range(times)]
    rng.shuffle(out)
    return out


def _thinkers(world) -> list:
    return [a for a in world.agents.values() if a.alive and not a.human]


def _give(agent, name: str) -> None:
    agent.model, agent.own_model, agent.fills = name, None, None  # how much of the old one its thoughts took up says nothing about the new one


def replace_missing(world, rng, absent=()) -> str:
    """After a world has been loaded: whoever had a model that is no longer listed, or has no key, gets another one. Whether a
    local one runs is seen later (stand_in). Says what has been done, for the viewer; empty if there was nothing to do."""
    gone = [a for a in _thinkers(world) if (m := of(world.cfg, a.model)) is None or not ready(m)]
    if not gone:
        return ""
    had = Counter(a.model for a in gone)
    said = listing([f"{n} {'Tongling' if n == 1 and not i else 'Tonglings' if not i else ''} had {name}".replace("  ", " ") for i, (name, n) in enumerate(had.items())])
    said += f", which {'isn' if len(had) == 1 else 'aren'}'t available"
    new = deal(world.cfg, len(gone), rng, absent)
    if not new:
        return f"{said}, and no other model has a share. They can't think until they get one, in their panels or under Tuning."
    for a, name in zip(gone, new):
        _give(a, name)
    return f"{said}. Now {listing([f'{n} {"has" if n == 1 else "have"} {name}' for name, n in Counter(new).items()])}."


def stand_in(world, rng, out) -> None:
    """While the world runs: whoever has a model that is `out` thinks with another one, by the shares, as long as that lasts, and gets its own back
    afterwards. If there is no other one, they wait for theirs."""
    names, gone = {m["name"] for m in listed(world.cfg) if out(m)}, []
    for a in _thinkers(world):
        if a.own_model is not None and (own := of(world.cfg, a.own_model)) is not None and ready(own) and own["name"] not in names:
            _give(a, a.own_model)
        elif (now := of(world.cfg, a.model)) is not None and now["name"] in names:
            gone.append(a)
    if not gone or not any(m["name"] not in names for m in to_give(world.cfg)):
        return
    for a, name in zip(gone, deal(world.cfg, len(gone), rng, names)):
        own = a.model if a.own_model is None else a.own_model  # also if the one that stood in is out as well
        _give(a, name)
        a.own_model = own


def own_again(world) -> None:
    """Everybody has their own model, also if it is out: it is seen anew what is."""
    for a in world.agents.values():
        if a.own_model is not None:
            _give(a, a.own_model)


def deal_connected(world, rng, absent=()) -> str:
    """After a key has come or gone: whoever has no model of its own, or one that isn't available, gets one that is. If there is none, they are
    left with the local one, or with nobody."""
    without = [a for a in _thinkers(world) if not a.model or (m := of(world.cfg, a.model)) is None or not ready(m)]
    new = deal(world.cfg, len(without), rng, absent)
    for a, name in zip(without, new or [""] * len(without)):
        if a.model != name:
            _give(a, name)
    return f"{listing([f'{n} {"Tongling thinks" if n == 1 else "Tonglings think"} with {name}' for name, n in Counter(new).items()])} now." if new else ""


def deal_anew(world, rng, absent=()) -> str:
    """Everybody alive gets a model by the shares as they are now, whichever they had."""
    all_of_them = _thinkers(world)
    new = deal(world.cfg, len(all_of_them), rng, absent)
    if not new:
        return "No available model has a share, so nothing has changed." if all_of_them else "There is nobody to give a model to."
    for a, name in zip(all_of_them, new):
        _give(a, name)
    return f"Now {listing([f'{n} {"has" if n == 1 else "have"} {name}' for name, n in Counter(new).items()])}."


def switch(world, who: str, name: str) -> bool:
    """One of them thinks with another model from now on; its children will take after it. Any that is listed and has a key will do."""
    agent, model = world.agents.get(who), of(world.cfg, name) if name else None
    if agent is None or agent.human or not agent.alive or model is None or not ready(model):
        return False
    _give(agent, model["name"])
    return True


def listing(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else f"{', '.join(parts[:-1])} and {parts[-1]}"


class Refused(Exception):
    """A provider didn't answer. `what`: the state its model is in now, for how many seconds nobody asks it again, and what to say."""

    def __init__(self, state: str, pause: float, why: str):
        super().__init__(why)
        self.what = (state, pause, why)


# ---------- Claude ----------

def cost(model: dict, usage) -> float:
    """In dollars. `price`: of a million tokens read, written, and read again from the provider's memory. To be kept there for
    some minutes costs a quarter more than reading, with Anthropic as with OpenAI."""
    read, written, again = model["price"]
    kept, known = (getattr(usage, k, None) or 0 for k in ("cache_creation_input_tokens", "cache_read_input_tokens"))
    return (usage.input_tokens * read + kept * read * 1.25 + known * again + usage.output_tokens * written) / 1e6


def longest(schema) -> dict[str, int]:
    """How long each text may be. Claude's schemas can't say it, so its answers are cut."""
    out: dict[str, int] = {}
    if isinstance(schema, dict):
        for k, v in schema.get("properties", {}).items():
            if "maxLength" in v:
                out[k] = max(out.get(k, 0), v["maxLength"])
        for v in schema.values():
            for k, n in longest(v).items():
                out[k] = max(out.get(k, 0), n)
    elif isinstance(schema, list):
        for v in schema:
            for k, n in longest(v).items():
                out[k] = max(out.get(k, 0), n)
    return out


def tally(world, name: str) -> dict:
    """What a model has done in this world, all told and through every restart: it is saved with the world."""
    return world.minds.setdefault(name or of(world.cfg, "")["name"], {"calls": 0, "judged": 0, "reports": 0, "read": 0, "written": 0, "usd": 0.0})


def cost_of(world) -> float:
    """Dollars that all thoughts, verdicts and reports in this world have cost."""
    return sum(m.get("usd") or 0.0 for m in world.minds.values())


def pay(world, line, name: str, usage: dict, report: bool = False) -> None:
    """Counts what an answer took, whatever becomes of it: tokens read and written, what was reasoned among them, and dollars. It counts twice:
    for the model since Tonglands was started, and for the world that asked, which the spending limit goes by."""
    mine = tally(world, name)
    read, written, usd = usage.get("prompt_tokens") or 0, usage.get("completion_tokens") or 0, usage.get("usd") or 0.0
    line.read, line.written, line.usd = line.read + read, line.written + written, line.usd + usd
    mine["read"], mine["written"], mine["usd"] = mine["read"] + read, mine["written"] + written, mine["usd"] + usd
    if report:
        line.reports += 1
        mine["reports"] += 1


def _settled(text: str, messages: list[dict], schema: dict, usage: dict, reasoned: int) -> tuple[str, dict]:
    """The answer out of what a paid model wrote, and what it costs in energy."""
    try:
        answer = json.loads(text)["answer"]
    except (ValueError, KeyError, TypeError):
        raise NoAnswer("its answer made no sense", usage) from None
    limits = longest(schema)
    if isinstance(answer, dict):
        answer = {k: v[: limits[k]] if isinstance(v, str) and k in limits else v for k, v in answer.items() if v is not None}
    text = json.dumps(answer, ensure_ascii=False)
    usage["charged"] = round((sum(len(m["content"]) for m in messages if m["role"] != "system") + len(text)) / CHARS_PER_TOKEN) + reasoned
    return text, usage


class Said(SimpleNamespace):
    """What a provider answered, to be read like what Anthropic's package makes of it. What it doesn't say is None."""

    def __getattr__(self, name):
        return None

    @classmethod
    def of(cls, data):
        if isinstance(data, dict):
            return cls(**{k: cls.of(v) for k, v in data.items()})
        return [cls.of(v) for v in data] if isinstance(data, list) else data


def for_claude(schema: dict) -> dict:
    """The same shapes as Claude takes them. What it doesn't know, such as how long a text may be, is said in words. This is what
    transform_schema() in Anthropic's package makes of our schemas, for where that isn't there."""
    left, out = dict(schema), {}
    kind, choice = left.pop("type", None), left.pop("anyOf", None)
    if "enum" in left or "const" in left:
        out.update({k: left.pop(k) for k in ("enum", "const") if k in left})
        kind = None
    elif choice is not None:
        out["anyOf"] = [for_claude(s) for s in choice]
    else:
        out["type"] = kind
    out.update({k: left.pop(k) for k in ("description", "title") if k in left})
    if kind == "object":
        left.pop("additionalProperties", None)
        out.update(properties={k: for_claude(v) for k, v in left.pop("properties", {}).items()}, additionalProperties=False)
        if "required" in left:
            out["required"] = left.pop("required")
    if kind == "array":
        if "items" in left:
            out["items"] = for_claude(left.pop("items"))
        if left.get("minItems") in (0, 1):
            out["minItems"] = left.pop("minItems")
    if left:
        out["description"] = (f"{out['description']}\n\n" if "description" in out else "") + "{" + ", ".join(f"{k}: {v}" for k, v in left.items()) + "}"
    return out


class Claude:
    """Asks Anthropic's models. The rules at the beginning are remembered there for some minutes, which makes them cheaper."""

    def __init__(self, client=None):
        self._client, self._key = client, None

    def client(self):
        key = os.environ.get(KEYS["anthropic"][0]) or ""
        if self._client is None or (self._key is not None and key != self._key):  # it keeps the key it began with
            from anthropic import AsyncAnthropic

            self._client, self._key = AsyncAnthropic(max_retries=1), key
        return self._client

    async def ask(self, model: dict, messages: list[dict], schema: dict, timeout: float, most: int = MOST_WRITTEN) -> tuple[str, dict]:
        """The answer as JSON, and what it took, in the words of the local server: `usd` is what it cost, `charged` the tokens
        that the energy is reckoned by, with those it reasoned."""
        rules = next(m["content"] for m in messages if m["role"] == "system")
        told = [{"role": "user", "content": [{"type": "text", "text": m["content"]} for m in messages if m["role"] != "system"]}]
        # The schema of a decision is a choice of shapes, and a choice may only stand inside of something.
        whole = {"type": "object", "properties": {"answer": schema}, "required": ["answer"], "additionalProperties": False}
        response = await self._send({
            "model": model["model"],
            "max_tokens": most,
            "system": [{"type": "text", "text": rules, "cache_control": {"type": "ephemeral"}}],
            "messages": told,
            "output_config": {"effort": model.get("effort", "low"), "format": {"type": "json_schema", "schema": whole}},
        }, timeout)
        u = response.usage
        known = u.cache_read_input_tokens or 0
        usage = {
            "prompt_tokens": u.input_tokens + (u.cache_creation_input_tokens or 0) + known, "completion_tokens": u.output_tokens,
            "prompt_tokens_details": {"cached_tokens": known}, "usd": cost(model, u),
        }
        reasoned = int(getattr(getattr(u, "output_tokens_details", None), "thinking_tokens", 0) or 0)
        if reasoned:
            usage["reasoned"] = reasoned
        if response.stop_reason != "end_turn":
            raise NoAnswer({"refusal": "it declined to answer", "max_tokens": "its answer was too long"}.get(response.stop_reason, f"it stopped: {response.stop_reason}"), usage)
        text = next((b.text for b in reversed(response.content) if b.type == "text"), "")
        return _settled(text, messages, schema, usage, reasoned)

    async def _send(self, body: dict, timeout: float):
        from anthropic import transform_schema

        shape = body["output_config"]["format"]
        body["output_config"]["format"] = {**shape, "schema": transform_schema(shape["schema"])}
        return await self.client().with_options(timeout=timeout).messages.create(**body)

    async def close(self) -> None:
        if self._client is not None:
            await self._client.close()


class ClaudeFromBrowser(Claude):
    """The same without Anthropic's package, which can't run in a browser: straight from the page, with the key of whoever sits before it."""

    def __init__(self, url: str = ANTHROPIC):
        super().__init__()
        self.url, self.wire = url, Wire(safe=True)

    async def _send(self, body: dict, timeout: float):
        key = os.environ.get(KEYS["anthropic"][0])
        if not key:
            raise Refused("refused", 300.0, "there is no key for it")
        shape = body["output_config"]["format"]
        body["output_config"]["format"] = {**shape, "schema": for_claude(shape["schema"])}
        return Said.of(await _asked(self.wire, "Anthropic", self.url, body, headers_for("anthropic", key), timeout))

    async def close(self) -> None:
        await self.wire.close()


def headers_for(provider: str, key: str) -> dict:
    """How a provider wants to be shown the key. Anthropic wants to hear as well that one knows what it means to ask from a browser."""
    if provider == "openai":
        return {"Authorization": f"Bearer {key}"}
    return {"x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true"}


async def _asked(wire: Wire, who: str, url: str, body: dict, headers: dict, timeout: float) -> dict:
    """What a paid provider answers, or Refused with the reason."""
    try:
        a = await wire.send(url, body, headers, timeout)
        if a.status == 200 and isinstance(a.data, dict):
            return a.data
        raise _refusal(who, a.status, a.headers.get("retry-after"), a.data)
    except Untrusted:
        raise Refused("unreachable", 60.0, f"no safe connection to {who}: this computer doesn't trust its certificate") from None
    except TimeoutError:
        raise Refused("unreachable", 5.0, f"{who} hasn't answered within {timeout:.0f} seconds") from None
    except OSError:
        raise Refused("unreachable", 5.0, f"{who} can't be reached") from None


async def check(wire: Wire, provider: str, key: str, timeout: float = 15.0) -> tuple[str, str]:
    """Whether a provider knows a key, without asking a model, so that it costs nothing: "works", "refused", or "unsure" if it can't be told;
    and why."""
    who, url = {"anthropic": ("Anthropic", ANTHROPIC), "openai": ("OpenAI", OPENAI)}[provider]
    try:
        a = await wire.send(url.rsplit("/", 1)[0] + "/models", None, headers_for(provider, key), timeout)
    except (OSError, TimeoutError):
        return "unsure", f"{who} can't be reached right now"
    if a.status == 200:
        return "works", ""
    if a.status == 401:
        return "refused", f"{who} doesn't accept this key"
    if a.status == 403:  # known, but it may only do certain things: whether thinking is one of them, the first thought shows
        return "unsure", f"{who} knows this key, but doesn't let it do everything. The first thought will show whether it is enough"
    return "unsure", f"{who} answers with {a.status}. The first thought will show whether the key works"


# ---------- OpenAI ----------

def strict(schema):
    """The same shapes as OpenAI takes them: there nothing may be left out, only be null."""
    if isinstance(schema, list):
        return [strict(v) for v in schema]
    if not isinstance(schema, dict):
        return schema
    if schema.get("type") != "object":
        return {k: strict(v) for k, v in schema.items()}
    needed = schema.get("required", [])
    properties = {k: strict(v) if k in needed else {"anyOf": [strict(v), {"type": "null"}]} for k, v in schema["properties"].items()}
    return {**schema, "properties": properties, "required": list(properties), "additionalProperties": False}


class OpenAI:
    """Asks OpenAI's models, from GPT-5.6 on. As with Claude, only the rules at the beginning are remembered there."""

    def __init__(self, url: str = OPENAI):
        self.url, self.wire = url, Wire(safe=True)

    async def ask(self, model: dict, messages: list[dict], schema: dict, timeout: float, most: int = MOST_WRITTEN) -> tuple[str, dict]:
        """The same as Claude's."""
        key = os.environ.get(KEYS["openai"][0])
        if not key:
            raise Refused("refused", 300.0, "there is no key for it")
        rules = next(m["content"] for m in messages if m["role"] == "system")
        whole = {"type": "object", "properties": {"answer": strict(schema)}, "required": ["answer"], "additionalProperties": False}
        body = {
            "model": model["model"],
            "max_output_tokens": most,
            "store": False,
            "reasoning": {"effort": model.get("effort", "low")},
            "prompt_cache_options": {"mode": "explicit"},  # or what is new in each thought would be kept there as well, for a quarter more
            "input": [
                {"role": "developer", "content": [{"type": "input_text", "text": rules, "prompt_cache_breakpoint": {"mode": "explicit"}}]},
                {"role": "user", "content": [{"type": "input_text", "text": m["content"]} for m in messages if m["role"] != "system"]},
            ],
            "text": {"format": {"type": "json_schema", "name": "answer", "strict": True, "schema": whole}},
        }
        data = await _asked(self.wire, "OpenAI", self.url, body, headers_for("openai", key), timeout)
        u = data.get("usage") or {}
        known, kept = ((u.get("input_tokens_details") or {}).get(k) or 0 for k in ("cached_tokens", "cache_write_tokens"))
        read, written = u.get("input_tokens") or 0, u.get("output_tokens") or 0
        reasoned = int((u.get("output_tokens_details") or {}).get("reasoning_tokens") or 0)
        usage = {
            "prompt_tokens": read, "completion_tokens": written, "prompt_tokens_details": {"cached_tokens": known},
            "usd": cost(model, SimpleNamespace(input_tokens=read - known - kept, output_tokens=written, cache_creation_input_tokens=kept, cache_read_input_tokens=known)),
            **({"reasoned": reasoned} if reasoned else {}),
        }
        parts = [c for o in data.get("output") or [] if o.get("type") == "message" for c in o.get("content") or []]
        why = (data.get("incomplete_details") or {}).get("reason")
        if why == "content_filter" or any(c.get("type") == "refusal" for c in parts):
            raise NoAnswer("it declined to answer", usage)
        if data.get("status") != "completed":
            raise NoAnswer("its answer was too long" if why == "max_output_tokens" else f"it stopped: {why or data.get('status')}", usage)
        return _settled("".join(c.get("text", "") for c in parts if c.get("type") == "output_text"), messages, schema, usage, reasoned)

    async def close(self) -> None:
        await self.wire.close()


def _refusal(who: str, status: int, after: str | None, data) -> Refused:
    error = data.get("error") if isinstance(data, dict) else None
    error = error if isinstance(error, dict) else {}
    said = str(error.get("message") or f"{who} answers with {status}")[:160]
    if status == 401 or (status == 403 and who == "Anthropic"):
        return Refused("refused", 300.0, f"{who} doesn't accept the key")  # its own words have a part of the key in them
    if status == 404:
        return Refused("refused", 300.0, f"{who} knows no model of that name")
    try:
        wait = float(after or 20)
    except ValueError:
        wait = 20.0
    if status == 429 and (error.get("type") == "insufficient_quota" or str(error.get("code")).endswith(("exhausted", "limit_exceeded", "_quota"))) and error.get("code") != "rate_limit_exceeded":
        return Refused("refused", 120.0, said)  # no money left: it doesn't help to wait
    if status == 429:
        return Refused("busy", min(300.0, wait), "too many questions at once")
    if status >= 500 or status == 200:
        return Refused("unreachable", min(300.0, wait if after else 10.0), f"{who} has a problem")
    return Refused("refused", 120.0, said)


# ---------- both ----------

def provider(minds, model: dict):
    """Whoever is asked for this paid model. `minds`: the runtime (mind.py), which has one of each."""
    return minds.openai if model["provider"] == "openai" else minds.claude


def trouble(e: Exception) -> tuple[str, float, str] | None:
    """What an error of a provider means: the state its model is in now, for how many seconds nobody asks it again, and what
    to say. None if it is none of theirs."""
    import sys

    if isinstance(e, Refused):
        return e.what

    if "anthropic" not in sys.modules:
        return None
    import anthropic

    if isinstance(e, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
        return "refused", 300.0, "Anthropic doesn't accept the key"
    if isinstance(e, anthropic.NotFoundError):
        return "refused", 300.0, "Anthropic knows no model of that name"
    if isinstance(e, anthropic.RateLimitError):
        try:
            wait = float(e.response.headers.get("retry-after") or 20)
        except ValueError:
            wait = 20.0
        return "busy", min(300.0, wait), "too many questions at once, or the account's limit is reached"
    if isinstance(e, anthropic.APIConnectionError):
        return "unreachable", 5.0, "Anthropic can't be reached"
    if isinstance(e, anthropic.APIStatusError):
        if e.status_code >= 500:
            return "unreachable", 10.0, "Anthropic has a problem"
        error = e.body.get("error") if isinstance(e.body, dict) else None  # such as: your credit balance is too low
        return "refused", 120.0, str(error.get("message") if isinstance(error, dict) else e.message)[:160]
    if isinstance(e, anthropic.AnthropicError):
        return "refused", 300.0, "there is no key for it"
    return None


# ---------- trying them ----------

async def _try(say=print) -> None:
    from ..config import load
    from ..terrain import generate
    from .actions import schema
    from .body import populate
    from .mind import system_prompt
    from .perception import perceive

    cfg = load(overrides={"world.width": 32, "world.height": 32, "agents.count": 2})
    paid_ones = [m for m in listed(cfg) if paid(m)]
    if not paid_ones:
        return say("The config lists only the local model.")
    world = generate(cfg)
    populate(world)
    somebody = next(iter(world.agents.values()))
    messages = [{"role": "system", "content": system_prompt(cfg)}, {"role": "user", "content": json.dumps(perceive(world, somebody)[0], separators=(",", ":"))}]
    minds = SimpleNamespace(claude=Claude(), openai=OpenAI())
    try:
        for m in paid_ones:
            if not ready(m):
                say(f"{m['name']}: {f"no key. Put {KEYS[m['provider']][0]}=... into {ROOT / '.env'}" if m['provider'] in KEYS else f"there is no provider called {m['provider']}"}")
                continue
            try:
                text, usage = await provider(minds, m).ask(m, messages, schema(cfg, set(), True), float(cfg["agents"]["think_timeout"]))
            except NoAnswer as e:
                say(f"{m['name']}: {e} (${e.usage['usd']:.5f})")
            except Exception as e:
                if (what := trouble(e)) is None:
                    raise
                say(f"{m['name']}: {what[2]}")
            else:
                say(f"{m['name']} works. {somebody.id} decides: {text}\n  {usage['prompt_tokens']} tokens read, {usage['completion_tokens']} written, ${usage['usd']:.5f}")
    finally:
        await minds.claude.close()
        await minds.openai.close()


def main() -> None:
    import asyncio

    read_keys()
    asyncio.run(_try())


if __name__ == "__main__":
    main()

"""Reports: only when asked for, in three lengths, and about the right stretch of time."""

import asyncio
import json

import pytest

from tonglands import saves
from tonglands.agents import mind
from tonglands.agents.chronicle import LENGTHS, Chronicler, format_report, spread, whole
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.server import fresh_world
from tonglands.systems import SYSTEMS

ANSWERS = {
    "points": {"points": ["Pip is cold."]},
    "topics": {"topics": [{"title": "A quarrel", "text": "Pip hit Zuzu. Zuzu gave it ba"}]},
}


@pytest.fixture
def chron(tmp_path, monkeypatch):
    monkeypatch.setattr(mind, "_RUN_DIR", tmp_path)
    e = Engine(fresh_world(load(overrides={"world.width": 32, "world.height": 32, "climate.settle_days": 0.0})), SYSTEMS)
    c = e.chronicler = Chronicler(e)
    c.asked = []

    async def llm(messages, cc, url, schema):
        c.asked.append((messages, cc, schema))
        return json.dumps(ANSWERS["topics" if "topics" in schema["properties"] else "points"])

    c.llm = llm
    return c


def say(c, text, ticks=1):
    c.engine.world.tick += ticks
    c.engine.emit("said", agent="Pip", x=1, y=1, text=text, to=[], heard_by=[])


def written(c, length="short"):
    async def run():
        c.ask(length)
        if c._task:
            await c._task

    asyncio.run(run())
    c._task = None
    return c.reports[-1] if c.reports else None


def test_the_lengths_differ_and_the_format_enforces_them(chron):
    say(chron, "hello")
    short, long, brief = written(chron), written(chron, "detailed"), written(chron, "highlights")
    assert [r["length"] for r in (short, long, brief)] == ["short", "detailed", "highlights"]
    assert short["text"] == "- Pip is cold." and long["text"] == "## A quarrel\nPip hit Zuzu."  # what was cut off is left out
    schemas = [schema["properties"] for _, _, schema in chron.asked]
    assert schemas[0]["points"]["maxItems"] == 8 and schemas[1]["topics"]["maxItems"] == 5 and schemas[2]["points"]["maxItems"] == 3
    assert [cc["max_tokens"] for _, cc, _ in chron.asked] == [LENGTHS[n]["tokens"] for n in ("short", "detailed", "highlights")]


def test_nothing_new_tells_the_same_time_again_and_new_things_only_themselves(chron):
    began = chron.last_tick
    say(chron, "first")
    a, b = written(chron), written(chron, "detailed")
    assert (a["from_tick"], a["to_tick"]) == (b["from_tick"], b["to_tick"]) == (began, began + 1)
    assert all("first" in messages[1]["content"] for messages, *_ in chron.asked)
    say(chron, "second", 50)
    c = written(chron)
    assert (c["from_tick"], c["to_tick"]) == (began + 1, began + 51)
    assert "second" in chron.asked[-1][0][1]["content"] and "first" not in chron.asked[-1][0][1]["content"]


def test_without_anything_to_tell_the_model_is_not_asked(chron):
    assert written(chron) is None and "Nothing has happened" in chron.error and not chron.asked


def test_what_happens_while_the_model_writes_belongs_to_the_next_report(chron):
    say(chron, "before")
    quick = chron.llm

    async def slow(*args):
        assert chron.state()["writing"] == "short"
        say(chron, "meanwhile", 30)
        return await quick(*args)

    chron.llm = slow
    end = written(chron)["to_tick"]
    chron.llm = quick
    assert written(chron)["from_tick"] == end and "meanwhile" in chron.asked[-1][0][1]["content"]


@pytest.mark.parametrize("answer, said", [("{\"points\": [\"Pip is", "couldn't be read"), (OSError(), "Start llama-server"), (TimeoutError(), "longer than 120 seconds")])
def test_after_an_error_one_can_ask_for_the_same_again(chron, answer, said):
    say(chron, "hello")
    quick = chron.llm

    async def broken(*_):
        if isinstance(answer, str):
            return answer
        raise answer

    chron.llm = broken
    assert written(chron) is None and said in chron.error and not chron.state()["writing"]
    chron.llm = quick
    assert written(chron) and not chron.error and "hello" in chron.asked[-1][0][1]["content"]


def test_another_world_has_no_reports_and_drops_the_one_under_way(chron):
    say(chron, "hello")

    async def run():
        chron.ask("short")
        await asyncio.sleep(0)
        chron.reset()
        await asyncio.wait({chron._task})

    asyncio.run(run())
    assert not chron.reports and not chron.writing and chron.state()["again"] is None and chron.start() is None


def test_a_save_keeps_the_reports_and_where_they_begin(chron, tmp_path, monkeypatch):
    monkeypatch.setattr(saves, "SAVES", tmp_path)
    say(chron, "hello")
    first = written(chron)
    e = chron.engine
    path = saves.path_for("x")
    saves.write(path, *saves.snapshot(e, "x"))
    saves.put(e, saves.read(path, e.world.cfg))
    assert chron.reports == [first] and chron.previous
    again = written(chron, "detailed")
    assert again["from_tick"] == first["from_tick"] and "hello" in chron.asked[-1][0][1]["content"]


def test_of_a_long_time_the_model_sees_the_beginning_the_middle_and_the_end(chron):
    for i in range(400):
        say(chron, f"line {i}.")
    text = chron.material(chron.engine.world)[0]
    assert "line 0." in text and "line 399." in text and any(f"line {i}." in text for i in range(180, 220))
    assert spread([1, 2], 5) == [1, 2] and len(spread(list(range(99)), 7)) == 7


def test_sentences_that_were_cut_off():
    assert whole("One. Two. Thr") == "One. Two." and whole("Only half of") == "Only half of…" and whole('He said "no."') == 'He said "no."'
    assert format_report(json.dumps({"points": ["A is here.", "a is here."], "tried": ""})) == "- A is here."


# ---------- who writes it ----------

MODELS = [{"name": "Qwen", "provider": "local"}, {"name": "Haiku", "provider": "anthropic", "model": "claude-haiku-5-5", "price": [0.1, 0.5, 0.01]}]


class Minds:
    """The part of the runtime that asks the paid models."""

    def __init__(self, answer=None, error=None):
        self.asked, self.answer, self.error, self.spent, self.claude = [], answer or json.dumps(ANSWERS["points"]), error, 0.0, self
        self.lines = {}

    def line(self, name):
        return self.lines.setdefault(name, type("Line", (), {"usd": 0.0, "reports": 0, "read": 0, "written": 0})())

    async def ask(self, model, messages, schema, timeout, most):
        self.asked.append((model["name"], messages, most))
        if self.error:
            raise self.error
        return self.answer, {"usd": 0.002, "prompt_tokens": 9000, "completion_tokens": 300}


@pytest.fixture
def paid(chron, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    chron.engine.world.cfg["minds"]["models"] = [dict(m) for m in MODELS]
    chron.engine.runtime = Minds()
    return chron


def by(c, model, length="short"):
    async def run():
        c.ask(length, model)
        await c._task

    asyncio.run(run())
    c._task = None
    return c.reports[-1] if c.reports else None


def test_one_can_choose_who_writes_and_the_report_says_who_it_was(paid):
    say(paid, "hello")
    a, b, c = by(paid, "Haiku"), by(paid, "Qwen"), by(paid, "nobody by that name")
    assert [r["model"] for r in (a, b, c)] == ["Haiku", "Qwen", "Qwen"] and a["usd"] == 0.002 and "usd" not in b
    assert len(paid.engine.runtime.asked) == 1 and len(paid.asked) == 2 and paid.engine.runtime.line("Haiku").usd == 0.002
    assert paid.engine.world.minds["Haiku"] == {"calls": 0, "judged": 0, "reports": 1, "read": 9000, "written": 300, "usd": 0.002} and "Qwen" not in paid.engine.world.minds
    assert a["text"] == "- Pip is cold." and (mind.run_dir() / "chronicle.md").read_text().count("by Haiku") == 1


def test_the_config_says_who_writes_usually_and_only_those_with_a_key_are_offered(paid, monkeypatch):
    s = paid.state()
    assert s["models"] == [{"name": "Qwen", "paid": False}, {"name": "Haiku", "paid": True}] and s["model"] == "Qwen"
    paid.engine.world.cfg["chronicle"]["model"] = "Haiku"
    assert paid.state()["model"] == "Haiku"
    from tonglands.agents import models
    monkeypatch.setattr(models, "ready", lambda m: m["provider"] == "local")
    assert [m["name"] for m in paid.state()["models"]] == ["Qwen"] and paid.state()["model"] == "Qwen"
    say(paid, "hello")
    assert by(paid, "Haiku")["model"] == "Qwen"


def test_a_paid_model_reads_more_of_what_happened_and_all_of_it(paid):
    for i in range(300):
        say(paid, f"Line number {i} of a long conversation about where to find berries, wood and water before the winter comes")
        paid.note(paid.engine.world.tick, "Pip", {"action": "say", "thought": f"thought {i}"})
    paid.engine.world.cfg["chronicle"]["max_chars"] = 3000
    by(paid, "Qwen"), by(paid, "Haiku")
    small, large = paid.asked[-1][0][1]["content"], paid.engine.runtime.asked[-1][1][1]["content"]
    assert small.count("Line number") <= 40 and large.count("Line number") == 120
    assert "[log cut to fit]" in small and "[log cut to fit]" not in large and "thought 299" in large and "thought 299" not in small


def test_it_counts_to_the_spending_limit_and_errors_are_told(paid):
    from tonglands.agents.models import NoAnswer

    say(paid, "hello")
    paid.engine.runtime.spent = paid.engine.world.cfg["minds"]["spend_limit"]
    assert by(paid, "Haiku") is None and "the spending limit is reached" in paid.error and not paid.engine.runtime.asked
    paid.engine.runtime = Minds(error=NoAnswer("its answer was too long", {"usd": 0.004}))
    assert by(paid, "Haiku") is None and paid.error == "Haiku gave no report: its answer was too long. Try again." and paid.engine.runtime.line("Haiku").usd == 0.004
    assert paid.engine.world.minds["Haiku"] == {"calls": 0, "judged": 0, "reports": 0, "read": 0, "written": 0, "usd": 0.004}  # paid for, but no report
    paid.engine.runtime = Minds(error=OSError("no net"))
    assert by(paid, "Haiku") is None and paid.error == "Haiku can't be reached. Try again later."
    assert by(paid, "Qwen")["model"] == "Qwen" and paid.error == ""


def test_more_than_was_asked_for_is_left_out(paid):
    say(paid, "hello")
    paid.engine.runtime = Minds(answer=json.dumps({"points": [f"Point {i}." for i in range(9)]}))
    assert by(paid, "Haiku", "highlights")["text"].count("Point") == 3

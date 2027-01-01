"""The chronicler: a separate model call that reads what the agents did and writes a report, when somebody asks for one.

It gathers the decisions (thoughts and actions) and events since the last report, compresses them to fit the
model's context, and asks the model what was new or surprising, in one of three LENGTHS. If nothing has happened
since the last report, the new one is about the same time again, so that one can have it longer or shorter. It
doesn't affect the world, and the world doesn't wait for it. The attempts themselves are recorded in full by
attempts.py.

Reports are kept in memory for the viewer and appended to runs/<start>/chronicle.md.
"""

import asyncio
import collections
import json
import time
from collections import deque

from ..systems.houses import PIECES, listed
from ..systems.clock import days
from . import models
from .mind import record
from .wire import Rejected, Wire

# How long a report can be: at most so many points or topics, of so many characters; tokens are only a safety net.
LENGTHS = {
    "highlights": {"points": 3, "words": 15, "chars": 160, "tokens": 400},
    "short": {"points": 8, "words": 20, "chars": 200, "tokens": 1000},
    "detailed": {"topics": 5, "words": 80, "chars": 640, "tokens": 1900},
}
USUAL = "short"
THINKS = 4000  # tokens a paid model may use besides, for what it thinks before it writes
MORE = 3  # a paid model gets so many times as much of every kind of event, as it can take in more

SYSTEM_PROMPT = (
    "You observe a simulated world of small creatures called Tonglings and tell its builder what happened. You get a "
    "log of what they did, said and tried. Tell only what is new or surprising: bonds, conflicts, gossip, grief, odd "
    "ideas, Tonglings stuck in a loop. Skip routine eating, walking and sleeping. Births, deaths and the number of "
    "living Tonglings are already known to the builder, so don't list them.\n"
    "Answer with JSON. {form} {tried}\n"
    "Call them by their names, write plainly, and don't mention ticks or energy numbers. Only state what the log "
    "says; don't guess causes. {fewer}"
)
POINTS = "points: at most {points}, most important first, one sentence of up to {words} words each; combine related events and never repeat yourself."
TOPICS = (
    "topics: at most {topics}, most important first, each about one story, such as a friendship, a quarrel or something they built. "
    "title: up to 6 words. text: 3 to 5 sentences, up to {words} words together, telling in order who did what and what they said about it. "
    "Never tell the same thing twice."
)
TRIED = "tried: one sentence naming what the Tonglings wanted in the section Attempts."


def report_schema(length: str, with_tried: bool) -> dict:
    """The format enforces the length: small models ignore word limits and can loop."""
    of = LENGTHS[length]
    text = {"type": "string", "maxLength": of["chars"]}
    if "topics" in of:
        topic = {"type": "object", "properties": {"title": {"type": "string", "maxLength": 60}, "text": text}, "required": ["title", "text"], "additionalProperties": False}
        properties = {"topics": {"type": "array", "minItems": 1, "maxItems": of["topics"], "items": topic}}
    else:
        properties = {"points": {"type": "array", "minItems": 1, "maxItems": of["points"], "items": text}}
    if with_tried:
        properties["tried"] = {"type": "string", "maxLength": 160}
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


def facts(events: list[dict]) -> str:
    """Births and deaths, straight from the engine, so they are always complete and correct."""
    lines = []
    visitors = sorted({e["agent"] for e in events if e["kind"] in ("entered", "left") or e.get("visitor")})
    if visitors:
        lines.append(f"Visit: {', '.join(visitors)} (steered by a person)")
    born = [f"{e['agent']} (of {' and '.join(e['parents'])})" for e in events if e["kind"] == "born"]
    if born:
        lines.append(f"Born: {', '.join(born)}")
    causes = collections.defaultdict(list)
    for e in events:
        if e["kind"] == "died":
            causes[e["cause"]].append(e["agent"])
    if causes:
        lines.append("Died: " + "; ".join(f"{', '.join(ids)} ({cause})" for cause, ids in causes.items()))
    return "\n".join(lines)


def whole(text: str) -> str:
    """Without the sentence that was cut off where the format allowed no more."""
    text = " ".join(text.split())
    if not text or text[-1] in ".!?\"”’)":
        return text
    end = max(text.rfind(c) for c in (". ", "! ", "? "))
    return text[: end + 1] if end > 0 else f"{text}…"


def format_report(text: str, of: dict | None = None) -> str:
    """The model's JSON as bullet points or as paragraphs with titles, without repetitions. `of`: how many there may be, for those
    models whose answers can't be held to it."""
    of = of or {}
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        raise Unreadable from None
    lines, told = [], set()
    for point in data.get("points", [])[: of.get("points")]:
        point = whole(point)
        if point and point.lower() not in told:
            told.add(point.lower())
            lines.append(f"- {point}")
    for topic in data.get("topics", [])[: of.get("topics")]:
        body = whole(topic.get("text", ""))
        if body and body.lower() not in told:
            told.add(body.lower())
            lines.append(f"## {topic.get('title', '').strip()}\n{body}")
    if data.get("tried", "").strip():
        lines.append(f"- Tried: {whole(data['tried'])}")
    if not lines:
        raise Unreadable
    return "\n".join(lines)


class Unreadable(ValueError):
    """The model's answer was cut off or empty."""


def trouble(e: Exception, cc: dict, writer: str = "") -> str:
    """Why there is no report, for whoever asked for it. `writer`: the name of a paid model."""
    if writer and (what := models.trouble(e)) is not None:
        return f"{writer} can't write right now: {what[2] or what[0]}"[:200]
    if isinstance(e, models.NoAnswer):
        return f"{writer} gave no report: {e}. Try again."[:200]
    if isinstance(e, asyncio.TimeoutError):
        return f"The model took longer than {cc['timeout']} seconds. Try again, or a shorter report."
    if isinstance(e, Rejected):
        return f"The model server answered with an error: {e}"[:200]
    if isinstance(e, OSError):
        return f"{writer} can't be reached. Try again later." if writer else "The model server can't be reached. Start llama-server and try again."
    if isinstance(e, Unreadable):
        return "The model's answer couldn't be read. Try again."
    return f"{type(e).__name__}: {e}"[:200]


def spread(items: list, most: int) -> list:
    """At most so many of them, from the whole time and not only from its beginning."""
    if len(items) <= most:
        return items
    return [items[round(i * (len(items) - 1) / (most - 1))] for i in range(most)]


KINDS = ("monster_came", "monster_struck", "monster_broke", "monster_turned", "monster_left", "monster_died", "stalked", "bitten", "made", "hunted", "grazed", "entered", "left", "born", "died", "said", "called", "attempt", "offered", "gave", "offer", "traded", "stole", "attack", "looted", "planted", "built", "campfire", "rained_out", "flooded_out", "spark", "raised", "took_down", "dug", "watered", "fished", "wrote", "crossed_out", "named", "struck", "lightning_hit", "caught_fire", "fire_out", "ate", "took", "learned", "forgot", "swam", "rowed", "boat_gone", "boat_apart", "set_goal", "gave_up", "reached_goal")


class Chronicler:
    def __init__(self, engine, llm=None):
        self.engine = engine
        self.llm = llm or self._http_llm
        self.wire = Wire()
        self.decisions: deque = deque(maxlen=6000)  # (tick, agent id, decision)
        self.reports: list[dict] = []
        self.last_tick = engine.world.tick  # how far the last report goes
        self.last_event_id = 0
        self.previous: tuple[int, int] | None = None  # the same for the one before: where the last report begins
        self.writing = ""  # the length of the one under way
        self.writer = ""  # and who writes it
        self.error = ""
        self.changed = lambda: None  # set by the server, which tells the viewers
        self._task: asyncio.Task | None = None

    # --- collecting ---

    def note(self, tick: int, agent_id: str, decision: dict) -> None:
        self.decisions.append((tick, agent_id, decision))

    def reset(self) -> None:
        """For another world."""
        if self._task is not None:
            self._task.cancel()
        self.decisions.clear()
        self.reports.clear()
        self.last_tick = self.engine.world.tick
        self.last_event_id = self.engine.next_event_id - 1
        self.previous, self.error = None, ""

    def status(self) -> dict:
        return {"reports": len(self.reports), "writing": bool(self.writing), "error": self.error}

    def state(self) -> dict:
        """For the viewers: the latest reports, and from when on the next one tells. `again`: from when on if nothing is new."""
        first = max(0, len(self.reports) - 20)
        return {
            "type": "chronicle",
            "reports": [{**r, "id": first + i + 1} for i, r in enumerate(self.reports[first:])],
            "writing": self.writing,
            "writer": self.writer if self.writing else "",
            "models": [{"name": m["name"], "paid": models.paid(m)} for m in self.available()],
            "model": self.chosen("")["name"],
            "error": self.error,
            "since": self.last_tick,
            "again": self.previous[0] if self.previous else None,
        }

    # --- writing ---

    def _has_news(self, tick: int, event_id: int) -> bool:
        return any(t >= tick for t, *_ in self.decisions) or any(e["kind"] in KINDS for e in self.engine.events_after(event_id))

    def start(self) -> tuple[int, int] | None:
        """Where the next report begins (tick, last event before it), or None if there is nothing to tell."""
        last = (self.last_tick, self.last_event_id)
        if self.engine.world.tick > self.last_tick and self._has_news(*last):
            return last
        return self.previous if self.previous and self._has_news(*self.previous) else last if self._has_news(*last) else None

    def available(self) -> list[dict]:
        """The models that could write one: those the config lists, the paid ones with a key."""
        return [m for m in models.listed(self.engine.world.cfg) if models.ready(m)]

    def chosen(self, name: str) -> dict:
        """The model of that name, or else the one the config names for reports, or else the first local one."""
        cfg, there = self.engine.world.cfg, {m["name"]: m for m in self.available()}
        return there.get(name) or there.get(str(cfg["chronicle"].get("model") or "")) or models.of(cfg, "")

    def ask(self, length: str = USUAL, model: str = "") -> None:
        """Have a report written, unless one is under way already."""
        if self._task is not None and not self._task.done():
            return
        if self.start() is None:
            self.error = "Nothing has happened yet that could be told."
            return self.changed()
        self._task = asyncio.create_task(self.write(self.engine.world, length if length in LENGTHS else USUAL, model))

    async def write(self, world, length: str = USUAL, name: str = "") -> dict | None:
        cc, of, model = world.cfg["chronicle"], LENGTHS[length], self.chosen(name)
        self.writing, self.writer, self.error = length, model["name"], ""
        self.changed()
        try:
            start = self.start() or (self.last_tick, self.last_event_id)
            end = (world.tick, self.engine.next_event_id - 1)  # the world goes on while the model writes
            known = facts(self.engine.events_after(start[1]))
            material, span = self.material(world, start, paid=models.paid(model))
            with_tried = length != "highlights" and "\nAttempts (try):" in material
            system = SYSTEM_PROMPT.format(
                form=(TOPICS if "topics" in of else POINTS).format(**of), tried=TRIED if with_tried else "",
                fewer="Fewer topics are better than weak ones." if "topics" in of else "Fewer points are better than weak ones.",
            )
            messages = [{"role": "system", "content": system}, {"role": "user", "content": material}]
            t0 = time.perf_counter()
            form = report_schema(length, with_tried)
            if models.paid(model):
                text, usd = await self._paid(world, model, messages, form, of["tokens"])
            else:
                text, usd = await self.llm(messages, {**cc, "max_tokens": of["tokens"], "served": model.get("model")}, models.address(world.cfg, model), form), None
            report = {
                "from_tick": span[0],
                "to_tick": span[1],
                "day": round(days(world, span[1]), 2),
                "length": length,
                "text": "\n".join(x for x in (known, format_report(text, of)) if x),
                "model": model["name"],
                **({} if usd is None else {"usd": round(usd, 5)}),
                "seconds": round(time.perf_counter() - t0, 1),
            }
            self._save(report)
            self.reports.append(report)
            self.engine.emit("chronicle", from_tick=span[0], to_tick=span[1])
            # Only now: after an error one can ask for the same again.
            self.previous, (self.last_tick, self.last_event_id) = start, end
            while self.decisions and self.decisions[0][0] < start[0]:
                self.decisions.popleft()
            return report
        except asyncio.CancelledError:
            raise
        except Exception as e:
            self.error = trouble(e, cc, model["name"] if models.paid(model) else "")
            return None
        finally:
            self.writing = ""
            self.changed()

    async def _paid(self, world, model: dict, messages, form: dict, tokens: int) -> tuple[str, float]:
        """Asked of a paid model; what it costs counts to the same limit as thoughts do."""
        minds = self.engine.runtime
        if minds.spent >= world.cfg["minds"]["spend_limit"]:
            raise models.NoAnswer("the spending limit is reached; it can be raised under Tuning", {"usd": 0.0})
        line = minds.line(model["name"])
        try:
            text, usage = await models.provider(minds, model).ask(model, messages, form, float(world.cfg["chronicle"]["timeout"]), most=tokens + THINKS)
        except models.NoAnswer as e:
            models.pay(world, line, model["name"], e.usage)
            raise
        models.pay(world, line, model["name"], usage, report=True)
        return text, usage["usd"]

    def material(self, world, start: tuple[int, int] | None = None, paid: bool = False) -> tuple[str, tuple[int, int]]:
        """Compress decisions and events from `start` on into text that fits the model's context. `paid`: with room for more."""
        begin, after = start or (self.last_tick, self.last_event_id)
        cc = world.cfg["chronicle"]
        events = [e for e in self.engine.events_after(after) if e["kind"] in KINDS]
        if self.engine.events and self.engine.events[0]["id"] > after + 1:  # so long ago that the first ones are gone
            begin = max(begin, self.engine.events[0]["tick"])
        end = world.tick
        alive = [a for a in world.agents.values() if a.alive]
        gens = collections.Counter(a.generation for a in alive)
        lines = [
            f"Ticks {begin} to {end} (a day is {world.cfg['time']['day_ticks']} ticks).",
            f"Living now: {len(alive)}, by generation: {dict(sorted(gens.items()))}.",
        ]

        for name in sorted({e["agent"] for e in events if e.get("visitor")}):
            lines.append(f"{name} is steered by the builder, not one of the Tonglings. Report how they treat {name}.")

        def section(title, items, limit):
            limit *= MORE if paid else 1
            if items:
                left = f" ({limit} of {len(items)}, spread over the whole time)" if len(items) > limit else ""
                lines.append(f"\n{title}{left}:")
                lines.extend(spread(items, limit))

        section("Births", [f"t{e['tick']} {e['agent']} born to {' and '.join(e['parents'])}" for e in events if e["kind"] == "born"], 20)
        section("Deaths", [f"t{e['tick']} {e['agent']} died: {e['cause']}, lived {e.get('lived_days', '?')} days" + (f", leaving {', '.join(e['left'])}" if e.get("left") else "") for e in events if e["kind"] in ("died",)], 20)
        section("Got sick from mushrooms", [f"t{e['tick']} {e['agent']} ate {e['amount']} {e['what']}" for e in events if e["kind"] == "ate" and e.get("sick")], 15)
        section("Offers to have a child together", [f"t{e['tick']} {e['agent']} -> {e['partner']}" for e in events if e["kind"] == "offered"], 15)
        section("Calls for help", [f"t{e['tick']} {e['agent']}: {e['text'][:120]}" for e in events if e["kind"] == "called"], 20)
        section("Gifts", [f"t{e['tick']} {e['agent']} gave {e['amount']} {e['what']} to {e['to']}" for e in events if e["kind"] == "gave"], 20)
        section("Planting", [f"t{e['tick']} {e['agent']} planted {f"{e['amount']} {e['food']}" if e.get('food') else f"{e['seeds']} {e['what']} seeds"}, {e['came_up']} came up" for e in events if e["kind"] == "planted"], 20)
        section("Building", [f"t{e['tick']} {e['agent']} {'started' if e['new'] else 'worked on'} a {e.get('what', 'shelter')} with {listed({k: e[k] for k in PIECES if e.get(k)} or {'wood': e['wood']})}, now {round(100 * e['state'])}% complete" for e in events if e["kind"] == "built"], 20)
        section("Places named", [f"t{e['tick']} {e['agent']}: {e['text']}" for e in events if e["kind"] == "named"], 15)
        section("Written in notebooks", [f"t{e['tick']} {e['agent']}: {e['text'][:120]}" for e in events if e["kind"] == "wrote"], 25)
        section("Learned about the world", [f"t{e['tick']} {e['agent']} learned about {e['what']}" + (f", taught by {e['of']}" if e.get("of") else f" ({e['how']})") for e in events if e["kind"] == "learned"], 25)
        section("Swam across deep water", [f"t{e['tick']} {e['agent']}" + (f", leaving {e['left']} behind" if e.get("left") else "") for e in events if e["kind"] == "swam"], 15)
        section("Goals reached", [f"t{e['tick']} {e['agent']}: {e['text']} (after {e['days']} days)" for e in events if e["kind"] == "reached_goal"], 15)
        section("Goals given up", [f"t{e['tick']} {e['agent']}: {e['text']} (after {e['days']} days)" for e in events if e["kind"] == "gave_up" and e["days"] >= 0.2], 10)
        section("Goals set", [f"t{e['tick']} {e['agent']}: {e['text']}" for e in events if e["kind"] == "set_goal"], 15)
        section("Rowboats taken apart", [f"t{e['tick']} {e['agent']} took a rowboat apart" + (f" that {e['of']} built" if e.get("of") else "") for e in events if e["kind"] == "boat_apart"], 15)
        section("Rowboats taken", [f"t{e['tick']} {e['agent']} got into a rowboat" + (f" that {e['of']} built" if e.get("of") else "") for e in events if e["kind"] == "rowed"], 15)
        section("Forgotten", [f"t{e['tick']} {e['agent']} forgot about {e['what']}" for e in events if e["kind"] == "forgot"], 15)
        section("Trades", [f"t{e['tick']} {e['agent']} got {e['get']} from {e['to']} for {e['give']}" for e in events if e["kind"] == "traded"], 20)
        section("Trades offered", [f"t{e['tick']} {e['agent']} offered {e['to']} {e['give']} for {e['want']}" for e in events if e["kind"] == "offer"], 15)
        section("Thefts", [f"t{e['tick']} {e['agent']} {'stole' if e['landed'] else 'failed to steal'} {e['what']} from {e['of']}" for e in events if e["kind"] == "stole"], 20)
        section("Campfires", [f"t{e['tick']} " + (f"{e['agent']} {'lit a cold campfire again' if e.get('again') else 'lit a campfire' if e['new'] else 'fed a campfire'} with {e['wood']} wood" if e["kind"] == "campfire" else "the rain put out a campfire" if e["kind"] == "rained_out" else "rising water put out a campfire" if e["kind"] == "flooded_out" else "an unwatched campfire set the grass alight") for e in events if e["kind"] in ("campfire", "rained_out", "flooded_out", "spark")], 20)
        section("Walls", [f"t{e['tick']} {e['agent']} " + (f"built a {e['what']} {e['cells']} steps {e['dir']}" if e["kind"] == "raised" else f"took apart a piece of a {e['what']}") for e in events if e["kind"] in ("raised", "took_down")], 20)
        catches = collections.defaultdict(list)
        for e in events:
            if e["kind"] == "fished":
                catches[e["agent"]].append(e["amount"])
        section("Fishing", [f"{a}: {sum(c > 0 for c in cs)} catches in {len(cs)} tries, {sum(cs):.1f} food" for a, cs in catches.items()], 20)
        section("Made", [f"t{e['tick']} {e['agent']} made a {e['what']}" for e in events if e["kind"] == "made"], 15)
        hunts: dict = collections.defaultdict(lambda: [0, 0, set()])
        for e in events:
            if e["kind"] == "hunted":
                h = hunts[e["agent"]]
                h[0] += 1
                h[1] += e["landed"]
                h[2] |= {e["animal"]} if e["killed"] else set()
        section("Hunting", [f"{a}: {n} blows at animals, {hits} landed" + (f", killed {', '.join(sorted(dead))}" if dead else "") for a, (n, hits, dead) in hunts.items()], 20)
        section("Mellows in the fields", [f"t{e['tick']} {e['deer']} ate planted crops" for e in events if e["kind"] == "grazed"], 10)
        bites: dict = {}
        for e in events:
            if e["kind"] in ("stalked", "bitten"):
                b = bites.setdefault(e["agent"], [e["tick"], 0])
                b[1] += e.get("landed", 0)
        section("Snarls", [f"from t{t} Snarls went for {a} and bit {n} times" for a, (t, n) in bites.items()], 20)
        told = {
            "monster_came": lambda e: f"the monster came into the world from the {e['side']}",
            "monster_struck": lambda e: f"the monster {'struck' if e['landed'] else 'struck at'} {e['agent']}" + (f", who lost {e['lost']} energy" if e["landed"] else " and missed"),
            "monster_broke": lambda e: f"the monster {'damaged' if e.get('stands') else 'broke'} a {e['what']}",
            "monster_turned": lambda e: "the monster made off, badly wounded" if e["why"] == "wounds" else "fire made the monster turn back",
            "monster_left": lambda e: "the monster left the world" + (", wounded" if e["wounded"] else ""),
            "monster_died": lambda e: "the monster died" + (f", killed by {' and '.join(e['by'])}" if e["cause"] == "hunted" else ""),
        }
        section("The monster", [f"t{e['tick']} {told[e['kind']](e)}" for e in events if e["kind"] in told], 25)
        section("Struck by lightning", [f"t{e['tick']} {e['agent']} lost {e['lost']} energy" for e in events if e["kind"] == "lightning_hit"], 10)
        section("Tonglings on fire", [f"t{e['tick']} {e['agent']} caught fire from {e['why']}" + (" and ran around screaming" if e["screams"] else "") if e["kind"] == "caught_fire" else f"t{e['tick']} the fire on {e['agent']} went out: {e['by']}" for e in events if e["kind"] in ("caught_fire", "fire_out")], 30)
        section("Digging", [f"t{e['tick']} {e['agent']} dug {e['cells']} steps {e['dir']}, {e['depth']} deep" for e in events if e["kind"] == "dug"], 20)
        section("Water poured", [f"t{e['tick']} {e['agent']}: {e['crops']} crops watered, {e['fires']} burning cells put out" for e in events if e["kind"] == "watered"], 15)
        blows: dict = {}  # who -> whom: first tick, landed, missed
        for e in events:
            if e["kind"] == "attack":
                b = blows.setdefault((e["agent"], e["to"]), [e["tick"], 0, 0, 0, 0])
                b[1 if e["landed"] else 2] += 1
                b[3] += "thrown" in e
                b[4] += "shot" in e
        section("Violence", [f"from t{t} {a} attacked {b}: landed {n} times, missed {m} times" + (f", {s} of them with a thrown spear" if s else "") + (f", {k} of them with an arrow" if k else "") for (a, b), (t, n, m, s, k) in blows.items()], 20)
        section("Taken from the dead", [f"t{e['tick']} {e['agent']} took {e['amount']} {e['what']} from {e['of']}" for e in events if e["kind"] == "looted"], 20)
        section("Speech", [f"t{e['tick']} {e['agent']}: \"{e['text'][:140]}\"" for e in events if e["kind"] == "said"], 40)

        tries = collections.Counter()
        who = collections.defaultdict(set)
        for e in events:
            if e["kind"] == "attempt":
                key = e["text"][:120]
                tries[key] += 1
                who[key].add(e["agent"])
        section("Attempts (try)", [f"{n}x {', '.join(sorted(who[t]))}: {t}" for t, n in tries.most_common(40)], 40)

        counts = collections.defaultdict(collections.Counter)
        thoughts = collections.defaultdict(list)
        for tick, agent_id, d in self.decisions:
            if tick < begin:
                continue
            counts[agent_id][d.get("action", "?")] += 1
            if d.get("thought"):
                thoughts[agent_id].append(f"t{tick}: {d['thought'][:100]}")
        rows = []
        for agent_id in sorted(counts, key=lambda s: int(s[1:]) if s[1:].isdigit() else 0):
            a = world.agents.get(agent_id)
            state = "dead" if a is not None and not a.alive else (f"energy {round(a.energy)}" if a else "gone")
            acts = ", ".join(f"{k} {v}" for k, v in counts[agent_id].most_common())
            rows.append(f"{agent_id} ({state}): {acts}")
            rows.extend(f"   {t}" for t in thoughts[agent_id][-int(cc["thoughts_per_agent"]) * (MORE if paid else 1):])
        section("Each Tongling's actions and last thoughts", rows, 200)

        text = "\n".join(lines)
        limit = int(cc["max_chars_paid" if paid else "max_chars"])
        if len(text) > limit:
            text = text[:limit] + "\n[log cut to fit]"
        return text, (begin, end)

    async def _http_llm(self, messages, cc, url, schema) -> str:
        body = {
            "messages": messages,
            "temperature": cc["temperature"],
            "max_tokens": int(cc["max_tokens"]),
            **({"model": cc["served"]} if cc.get("served") else {}),  # for a server that has several
            "response_format": {"type": "json_schema", "json_schema": {"name": "report", "schema": schema}},
        }
        data = await self.wire.ask(url, body, timeout=float(cc["timeout"]))
        return data["choices"][0]["message"]["content"]

    def _save(self, report: dict) -> None:
        record("chronicle.md", f"\n# Ticks {report['from_tick']} to {report['to_tick']} (day {report['day']}), by {report['model']}\n\n{report['text']}\n")

    async def close(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.wait({self._task})
        await self.wire.close()

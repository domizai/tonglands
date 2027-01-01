"""The notebook: what an agent chooses to write down, for good.

Working memory is a list of recent events; the oldest drop out, however important they were.
What an agent writes stays. The latest entries and those about what is around it are in its
thoughts by themselves (`in_mind`); the rest it has to look up. What to write is its own
decision. Nobody checks the entries, so they can be wrong. They die with the agent, unless it
tells others.

Falling asleep, when nothing else is pressing, it gets one extra thought to tidy its notebook:
cross out what is no longer true or useful, merge what belongs together, add what it learnt.
"""

import json
import re
from difflib import SequenceMatcher

from .body import in_days
from .condense import condense
from .names import everybody

# Ids perception hands out anew in every thought; in a notebook they would point anywhere.
PASSING_LABEL = re.compile(r"\b[fwtsxpdbchlm]\d+\b", re.IGNORECASE)
_SMALL_WORDS = {"the", "and", "for", "what", "about", "how", "who", "where", "when", "are", "was", "did", "with", "that", "this", "from", "have", "notes", "entries", "read", "find"}


def write(world, agent, text: str) -> str:
    """Add an entry. Passing labels are written out as what they stood for. Returns the outcome."""
    nc = world.cfg["notes"]
    text = PASSING_LABEL.sub(lambda m: f"the {agent.labels.get(m[0].lower(), 'place')}", " ".join(text.split()))
    if not text:
        return "write: you wrote nothing"
    if any(e["text"].lower() == text.lower() for e in agent.notebook):
        return "write: that is already in your notebook"
    old = [e for e in agent.notebook if _alike(e["text"], text) >= nc["similar"]] if nc["similar"] < 1 else []
    if len(agent.notebook) - len(old) >= nc["entries"]:
        return "write: your notebook is full"
    agent.notebook = [e for e in agent.notebook if not any(e is o for o in old)] + [{"tick": world.tick, "text": text}]
    agent.notebook_used = world.tick
    n = len(agent.notebook)
    return f'you write in your notebook: "{text}" ({"in place of an older entry like it; " if old else ""}{n} entr{"y" if n == 1 else "ies"})'


def _alike(a: str, b: str) -> float:
    """Share of the same words in the same order. Entries about different beings are never alike."""
    a, b = (re.findall(r"[a-z]*\d[\d.]*|[a-z']+", t.lower()) for t in (a, b))
    beings = [{w for w in t if re.fullmatch(r"a\d+", w.rstrip("."))} for t in (a, b)]
    return SequenceMatcher(None, a, b).ratio() if beings[0] == beings[1] else 0.0


def read(world, agent, topic: str) -> str:
    """Open the notebook: entries that fit the topic, best first, or the latest ones. They are in
    the next thought once (`you_read`); only the fact of having read goes into memory."""
    if not agent.notebook:
        return "read: your notebook is empty"
    agent.notebook_used = world.tick
    shown = int(world.cfg["notes"]["shown"])
    words = {w for w in re.findall(r"\w+", topic.lower()) if (len(w) > 2 or re.fullmatch(r"a\d+", w)) and w not in _SMALL_WORDS}
    scored = [(sum(_fits(w, e["text"].lower()) for w in words), i) for i, e in enumerate(agent.notebook)]
    hits = sorted((s for s in scored if s[0]), reverse=True)[:shown]
    chosen = sorted(i for _, i in hits) if hits else range(max(0, len(agent.notebook) - shown), len(agent.notebook))
    agent.reading = [_line(world, agent, agent.notebook[i]) for i in chosen]
    if words and not hits:
        return f'you find nothing about "{topic.strip()}" in your notebook and read the latest {len(agent.reading)} entries'
    return f"you read {len(agent.reading)} of the {len(agent.notebook)} entries in your notebook" + (f' about "{topic.strip()}"' if hits else "")


def in_mind(world, agent, seen: list[dict]) -> list[str]:
    """The entries that come to mind by themselves: the latest few, and the ones that fit best what
    the agent sees and carries. Beings count most: what one knows about somebody matters when they are there."""
    nc = world.cfg["notes"]
    room = int(nc["in_mind"])
    book = agent.notebook
    if room <= 0 or not book:
        return []
    if len(book) <= room:
        chosen = range(len(book))
    else:
        beings = {s["id"].lower() for s in seen if s["kind"] == "being"}
        things = {w for s in seen if s["kind"] != "being" for w in re.findall(r"[a-z]+", s["kind"].lower())}
        things |= {w for i in agent.carrying for w in re.findall(r"[a-z]+", i["kind"].lower())}
        things -= _SMALL_WORDS | {"wild", "gives", "planted"}
        latest = set(range(len(book) - min(room, int(nc["in_mind_latest"])), len(book)))
        scored = []
        for i, e in enumerate(book):
            text = e["text"].lower()
            fit = 3 * sum(_fits(b, text) for b in beings) + sum(_fits(t, text) for t in things)
            if fit and i not in latest:
                scored.append((fit, i))
        fitting = [i for _, i in sorted(scored, reverse=True)[: room - len(latest)]]
        chosen = sorted(latest | set(fitting))
    lines = [_line(world, agent, book[i]) for i in chosen]
    return [x for x in lines if x not in agent.reading]


def _line(world, agent, entry: dict) -> str:
    return f"day {in_days(world, entry['tick'] - agent.born)}: {entry['text']}"


def notebook_facts(world, agent) -> list[str]:
    """What an agent couldn't notice by itself: that memories are going, and that its notebook lies unread."""
    nc = world.cfg["notes"]
    if not nc["facts"]:
        return []
    unused = world.tick - agent.notebook_used >= nc["unread_after"]
    facts = []
    if agent.results.maxlen and len(agent.results) == agent.results.maxlen and unused:
        facts.append("your memory is full: with everything new, you forget the oldest you remember")
    if len(agent.notebook) > nc["in_mind"] and unused:  # otherwise all of it is in its thoughts anyway
        n = len(agent.notebook)
        facts.append(f"your notebook has {n} entr{'y' if n == 1 else 'ies'} you have not looked at for {world.tick - agent.notebook_used} ticks")
    return facts


# ---------- falling asleep ----------

SLEEP_PROMPT = (
    "You are a being living in a world, and you are falling asleep. What you remember will fade; "
    "what is in your notebook stays for good.\n"
    "You get your notebook, numbered, and what you remember, oldest first (t is the time in ticks). "
    "entries: what you add. Best are lessons you can use again: what works and what doesn't, how long something takes, "
    "who helped or harmed you, plans and promises. Don't repeat what is already in your notebook, "
    "and leave out what changes all the time, like your energy, and greetings.\n"
    "cross_out: only entries that are wrong by now, or say the same as another one that stays. Give the number and why. "
    "Usually there are none or one. Everything you don't cross out stays, and an old lesson that is still true is worth keeping: "
    "you don't need to write it again.\n"
    "Labels like f1, w1, t1, s1, d1, b1, c1, h1 or p1 mean something else in every thought, so never write them down: "
    "name the thing instead, like berries or a shelter. Names of beings and of your places stay the same.\n"
    "At most {count} entries, each one short sentence; none if nothing is worth adding. Answer with JSON: entries, cross_out."
)


def sleep_schema(cfg: dict) -> dict:
    entry = {"type": "string", "minLength": 1, "maxLength": 160}
    entries = {"type": "array", "minItems": 0, "maxItems": int(cfg["notes"]["sleep_entries"]), "items": entry}
    # Asked for a reason, a small model crosses out far less at random.
    why = {"type": "string", "enum": ["no longer true", "says the same as another"]}
    one = {"type": "object", "properties": {"number": {"type": "integer"}, "why": why}, "required": ["number", "why"], "additionalProperties": False}
    cross_out = {"type": "array", "minItems": 0, "maxItems": int(cfg["notes"]["sleep_cross_out"]), "items": one}
    return {"type": "object", "properties": {"entries": entries, "cross_out": cross_out}, "required": ["entries", "cross_out"], "additionalProperties": False}


def may_write_at_sleep(world, agent) -> bool:
    """Only if enough has happened since the last time, and if the agent can afford the thought."""
    nc = world.cfg["notes"]
    if not nc["at_sleep"] or agent.new_memories < nc["min_new"]:
        return False
    return agent.energy > 5 * agent.last_tokens * world.cfg["agents"]["energy_per_token"]


def pages(world, agent) -> list[dict]:
    """The entries it goes through when falling asleep; their place in this list is their number, from 1."""
    return agent.notebook[-int(world.cfg["notes"]["sleep_pages"]):]


def sleep_messages(world, agent) -> list[dict]:
    material = {
        "you_are": agent.id,
        "your_places": [p["name"] for p in agent.places],
        "notebook": [f"{n}. {_line(world, agent, e)}" for n, e in enumerate(pages(world, agent), start=1)],
        "you_remember": condense(agent.results, everybody(world)),
    }
    return [
        {"role": "system", "content": SLEEP_PROMPT.format(count=int(world.cfg["notes"]["sleep_entries"]))},
        {"role": "user", "content": json.dumps(material, separators=(",", ":"))},
    ]


def tidy_at_sleep(world, agent, reply: str, gone_through: list[dict]) -> tuple[list[str], list[str]]:
    """Cross out and add what the reply says. `gone_through` are the entries it was shown.
    Returns the texts added and the texts crossed out."""
    answer = json.loads(reply)
    texts = [str(t) for t in answer["entries"][: int(world.cfg["notes"]["sleep_entries"])]]
    usable = [t for t in texts if t.strip() and not PASSING_LABEL.search(t)]
    numbers = {int(c["number"]) for c in answer.get("cross_out", [])[: int(world.cfg["notes"]["sleep_cross_out"])]}
    out = [e for n, e in enumerate(gone_through, start=1) if n in numbers]
    if len(usable) < len(texts):
        out = []  # an unusable entry may have been meant to replace the old ones: better keep them
    agent.notebook = [e for e in agent.notebook if not any(e is o for o in out)]
    added = []
    for text in usable:
        before = agent.notebook
        write(world, agent, text)
        if agent.notebook is not before:
            added.append(agent.notebook[-1]["text"])
            out += [e for e in before if not any(e is n for n in agent.notebook)]  # gave way to the new one
    crossed = [e["text"] for e in out if e["text"] not in added]
    added = [t for t in added if t not in {e["text"] for e in out}]  # crossed out and written again: nothing changed
    did = [f"wrote {len(added)} new entr{'y' if len(added) == 1 else 'ies'}"] * bool(added) + [f"crossed out {len(crossed)}"] * bool(crossed)
    if did:
        agent.remember(world.tick, f"falling asleep, you {' and '.join(did)} in your notebook")
    return added, crossed


def _fits(word: str, text: str) -> bool:
    """Whole words, forgiving a plural: berry fits berries, and berries fits berry."""
    stem = word[:-3] if len(word) > 5 and word.endswith("ies") else word[:-1] if len(word) > 3 and word[-1] in "sy" else word
    return re.search(rf"\b{re.escape(stem)}\w{{0,3}}\b", text) is not None if not re.fullmatch(r"a\d+", word) else re.search(rf"\b{word}\b", text) is not None

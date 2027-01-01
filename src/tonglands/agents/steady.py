"""What a being is told, in an order that changes as little as possible from one thought to the next.

A model reads a prompt from its beginning, and what it has read before it needn't read again, up to the first word that is
different. So what stays comes first: who it is, its notebook, its memories. How it is right now and what it sees comes last,
just before it decides. Nothing is left out, and nothing is added.

Memories only ever grow at the end; now and then all of them are gone through at once: the oldest are dropped, and what has
been said or done again and again becomes one line (condense.py). In between, a new line that repeats an old one says how
often it has been so by now, and the old one stays where it is.

Each new piece is a message of its own. Some models, such as Qwen 3.5, can't go back to any place in what they have read,
only to where llama-server has kept their state: at the beginning of the last message. That is where the next thought goes on.
"""

import json

from .condense import condense, keys

BLOCK = 16  # new lines after which the memories are gone through; fewer for whoever remembers little
WHO = ("you_are", "you_are_like", "you_look")


def memories(agent, beings=()) -> list[list[str]]:
    """Its memories, as they were when they were last gone through, and then piece by piece what has come since."""
    lines = list(agent.results)
    most = agent.results.maxlen or 50
    block = max(2, min(BLOCK, most // 3))
    at = next((i for i in range(len(lines) - 1, -1, -1) if lines[i] is agent.told_last), None) if agent.told else None
    new = lines[at + 1:] if at is not None else []
    if at is not None and not new:
        return agent.told
    if at is None or sum(map(len, agent.told[1:])) + len(new) > block:
        # As many as it can remember, on average: a few less now, a few more before the next time.
        agent.told = [condense(lines[-max(1, most - block // 2):], beings)]
    else:
        # What was said or done last stands last once the lines are merged, so these are the new ones, with their counts.
        fresh = len({key for key, *_ in keys(new, beings)})
        agent.told = [*agent.told, condense(lines, beings)[-fresh:]]
    agent.told_last = lines[-1] if lines else None
    return agent.told


def messages(agent, perception: dict, beings=()) -> list[dict]:
    """What it perceives, as messages: who it is and what it knows of before, each new memory, and the present."""
    first, *later = memories(agent, beings) or [[]]
    me = perception["self"]
    who = {"self": {k: me[k] for k in WHO if k in me}, **({"notebook": perception["notebook"]} if "notebook" in perception else {}), "recent": first}
    now = {
        "world": perception["world"],
        **({"your_places": perception["your_places"]} if "your_places" in perception else {}),
        "self": {k: v for k, v in me.items() if k not in WHO},
        **{k: v for k, v in perception.items() if k not in ("self", "world", "your_places", "notebook", "recent", "why_now")},
        "why_now": perception["why_now"],
    }
    return [{"role": "user", "content": json.dumps(p, separators=(",", ":"))} for p in (who, *({"recent": piece} for piece in later), now)]


def read(messages: list[dict]) -> dict:
    """The other way round: all that is in the messages to a model besides the rules, as one."""
    out: dict = {}
    for m in messages:
        if m["role"] == "system":
            continue
        parts = [m["content"]] if isinstance(m["content"], str) else [b["text"] for b in m["content"]]
        for piece in map(json.loads, parts):
            for k, v in piece.items():
                out[k] = {**out[k], **v} if k == "self" and k in out else [*out[k], *v] if k == "recent" and k in out else v
    return out

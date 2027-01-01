"""Working memory as the mind reads it: the same thing said or done again and again becomes one
line with a count.

Nothing is forgotten by this. But a small model that finds the same sentence five times in its
memory says it a sixth time, and everyone who hears it joins in.
"""

import re
from difflib import SequenceMatcher

_SPEECH = re.compile(r'^(?:(?P<who>\S+) says?|(?P<me>you) say) "(?P<text>.*)"(?: \(.*\))?$', re.DOTALL)
_ENTRY = re.compile(r"^t(\d+): (.*)$", re.DOTALL)


def _who(beings) -> str:
    """A pattern for whatever beings are called."""
    return r"\b(?:" + "|".join([r"a\d+", *(re.escape(b.lower()) for b in beings)]) + r")\b"


def _same(text: str, beings=()) -> str:
    """Two lines count as the same if only names, case or punctuation differ."""
    return " ".join(re.sub(r"[^a-z ]", "", re.sub(_who(beings), "", text.lower())).split())


def keys(lines, beings=()):
    """Every line with what makes it the same as another: (key, tick, text, the parts of what was said)."""
    for line in lines:
        m = _ENTRY.match(line)
        tick, text = (m[1], m[2]) if m else ("", line)
        said = _SPEECH.match(text)
        yield ("said", _same(said["text"], beings)) if said and _same(said["text"], beings) else ("did", re.sub(r"[\d.]+", "#", text) if said else text), tick, text, said


def condense(lines, beings=()) -> list[str]:
    """The lines in order of when each last happened, repetitions merged. `beings`: all names there are."""
    groups: dict = {}
    for key, tick, text, said in keys(lines, beings):
        g = groups.pop(key, {"n": 0, "who": []})  # popped and put back: it moves to its latest place
        g.update(n=g["n"] + 1, tick=tick, text=text, said=said["text"] if said else None)
        if said:
            who = said["who"] or "you"
            g["who"] = [w for w in g["who"] if w != who] + [who]
        groups[key] = g
    out = []
    for g in groups.values():
        text = g["text"]
        if g["said"] is not None and g["n"] > 1:
            who = g["who"]
            names = who[0] if len(who) == 1 else ", ".join(who[:-1]) + " and " + who[-1]
            text = f'{names} said "{g["said"]}" {g["n"]} times already'
        elif g["n"] > 1:
            text += f" ({g['n']} times by now)"
        out.append(f"t{g['tick']}: {text}" if g["tick"] else text)
    return out


def said_before(lines, text: str, since: int = 0, names: bool = False, beings=()) -> int:
    """How often (almost) these words were said by anyone in the lines since a tick. With `names`,
    only if they named the same beings: "A7, wake up" is news to A7 even after "A4, wake up"."""
    words, who = _same(text, beings).split(), _named(text, beings)
    if not words:
        return 0
    n = 0
    for line in lines:
        m = _ENTRY.match(line)
        said = _SPEECH.match(m[2]) if m and int(m[1]) >= since else None
        if said and SequenceMatcher(None, words, _same(said["text"], beings).split()).ratio() >= 0.85 and (not names or _named(said["text"], beings) == who):
            n += 1
    return n


def _named(text: str, beings=()) -> set:
    return set(re.findall(_who(beings), text.lower()))

"""Labels such as f1 or w1, put into words.

In every thought a being gets what it sees with labels, to say what it means: "take f1". They are given out anew each time,
and to each being its own, so in what it says to others they mean nothing. There they become what they stand for: "the berry
bush". If the sentence has named the thing already, it is told where it is: "eat the wild grain at f1" becomes "eat the wild
grain 4 steps to the W".
"""

import re

from .body import compass, steps, wrap_delta

ONE = r"[fwtsxpdbchlmk]\d+"
_AT = r"at|near|by|beside|next to"
_LABELS = re.compile(
    rf"(?P<open>\(\s*)?(?:\b(?P<prep>{_AT}|to|from|in|on|of|around|towards?|with)\s+)?(?:\b(?P<the>the|that|this|my|your|a|an)\s+)?"
    rf"\b(?P<labels>{ONE}(?:\s*(?:,|/|&|\band\b|\bor\b)\s*(?:and\s+|or\s+)?{ONE})*)\b(?P<close>\s*\))?",
    re.IGNORECASE,
)
# Words that only describe a thing.
_DESCRIBES = {"wild", "pink", "white", "with", "dots", "deep", "deeper", "shallow", "planted", "reddish", "land", "dead", "gives", "cold", "high", "ground", "young"}
_WAY = r"(?:north|south|east|west|[NS][EW]?|[EW])(?:-?(?:east|west))?"
_WAYS = re.compile(rf"\b{_WAY}\b[^.!?]{{0,14}}$")
_WAY_NEXT = re.compile(rf"\s*,?\s*(?:to|in) the {_WAY}\b")


def _names(words: str) -> set[str]:
    """The nouns in it, so that "berries" and "berry" are the same."""
    return {re.sub(r"(?:ies|y|s)$", "", w) for w in re.findall(r"[a-z]{4,}", words.lower()) if w not in _DESCRIBES}


def _where(world, agent, label: str) -> tuple[int, str] | None:
    target = agent.targets.get(label)
    if not target or len(target) < 3 or target[0] == "agent":
        return None
    dx, dy = wrap_delta(world, agent.x, agent.y, target[1], target[2])
    return steps(dx, dy), compass(dx, dy)


def _place(at: tuple[int, str], way_known: bool) -> str:
    n, way = at
    if n == 0:
        return "right here"
    return f"{n} step{'s' if n > 1 else ''} " + ("away" if way_known else f"to the {way}")


def in_words(world, agent, text: str) -> str:
    """`text` as others can understand it. Labels it doesn't know from its last look around are left out."""
    if not re.search(rf"\b{ONE}\b", text, re.IGNORECASE):
        return text
    anyway = _names(_LABELS.sub(" ", text))  # what it names without them
    things = _names(" ".join(agent.labels.values()))

    def words(m: re.Match) -> str:
        before = text[: m.start()]
        prep, the = m["prep"] or "", m["the"] or ""
        lead = f"{prep} " if prep else ""
        labels = [x.lower() for x in re.findall(ONE, m["labels"], re.IGNORECASE)]
        kinds = {x: agent.labels[x].removeprefix("the ") for x in labels if x in agent.labels}
        opened, closed = m["open"] or "", m["close"] or ""
        if not kinds:
            return f"{opened}{closed}".strip() if prep or (opened and closed) else f"{opened}{the or 'it'}{closed}"
        known = [x for x in kinds if _names(kinds[x]) & anyway]
        way_known = bool(_WAYS.search(before) or _WAY_NEXT.match(text[m.end():]))
        joint = " or " if re.search(r"\bor\b", m["labels"], re.IGNORECASE) else " and "
        if opened and closed:
            return "" if known else f"({lead}{_list(kinds.values(), the, joint)})"
        # "Wild grain at f3": it says what is there, right or wrong, so what is missing is only where.
        if re.fullmatch(_AT, prep, re.IGNORECASE) and _names(re.search(r"[^.!?;:]{0,32}$", before)[0]) & things:
            spots = list(dict.fromkeys(_place(at, way_known) for x in (known or kinds) if (at := _where(world, agent, x))))
            if spots:
                return f"{opened}{joint.join(spots)}{closed}"
        last = re.search(r"\w+(?:\s+nearby)?\s*$", before)
        if not prep and not the and last and _names(last[0]) & things:
            return f"{opened}{closed}"  # "berries f3"
        if (follows := re.match(r"\s+(\w+)", text[m.end():])) and _names(follows[1]) & things:
            return f"{opened}{lead}{the}"  # "at f3 berries"
        out = f"{opened}{lead}{_list([kinds[x] for x in (known or kinds)], the, joint)}{closed}"
        return out[0].upper() + out[1:] if not before.strip() or re.search(r"(?<!e\.g)(?<!i\.e)[.!?]\s+$", before) else out

    out = _LABELS.sub(words, text)
    out = re.sub(r"\(\s*\)", "", out)
    out = re.sub(r"\s+([,.;:!?)])", r"\1", out)
    return re.sub(r"\s{2,}", " ", out).strip()


def _list(kinds, the: str, joint: str) -> str:
    the = the if the and the.lower() not in ("a", "an") else "the"
    return joint.join(f"{the} {k}" for k in dict.fromkeys(kinds))

"""What a goal is about, from its words (goals.py).

It counts as a goal if it is definite: it names something one can do in this world and what with, or a being, or a place. "Build a house",
"go fishing", "become friends with Momo" and "see what lies in the north" are definite; "survive" and "be happy" aren't, as nobody could say
when they are reached, or what to do for them. "Find food" lies in between: it stands for picking, fishing, hunting and more, but it never
ends. It counts until there is a meal, and only as long as there is no other goal.

Of some of them the simulation can tell when they are reached (`do`, and `n`: with how many); of all others only the being itself.
"""

import re

# What can be built or made, by the words for it, and the chapter one has to know to be told what it takes.
THINGS = {
    "house": (r"houses?|cabins?|cottages?", "houses"), "shelter": (r"shelters?|huts?|homes?|tents?", "shelters"), "rowboat": (r"(?:row ?)?boats?|canoes?", "rowboats"),
    "pickaxe": (r"pick[- ]?axes?", "stone and pickaxes"), "axe": (r"axes?|hatchets?", "metal and axes"), "bow": (r"bows?", "bows"), "spear": (r"spears?", "spears"),
    "pot": (r"pots?|jars?", "pottery"), "wall": (r"walls?|fences?", "walls"), "campfire": (r"(?:camp)?fires?", "fire"),
}
_NAMED = re.compile("|".join(rf"(?P<{k}>\b(?:{words})\b)" for k, (words, _) in THINGS.items()))
_MAKING = re.compile(r"\b(?:build|building|make|making|finish|finishing|complete|completing|construct|craft|get|have|own|erect|light)\b")
# Whoever does one of these with a house doesn't build it.
_OTHER = re.compile(r"\b(?:find|collect|gather|fetch|bring|carry|take|repair|mend|protect|defend|explore|visit|reach|go|sleep|rest|store|stay|live|return|help|give|trade|steal|attack|hunt|look|search|keep|fill)\b")

_DO = re.compile(
    r"\b(?:build|mak|finish|complet|construct|craft|erect|light|dig|plant|sow|grow|farm|harvest|pick|fish|hunt|catch|collect|gather|take|fetch|bring|carry|find|search|look|give|share|trade|steal|teach|learn|attack|fight|kill|"
    r"store|put|water|pour|repair|mend|have|get|own|explor|visit|go|see|reach|name|write|row|swim|eat|protect|defend|guard|raise|help|prepare|tame|cross|sleep|live|move|return)\w*\b"
)
# What there is in this world; food, wealth and the like in general are too little.
_WHAT = re.compile(
    r"\b(?:house|cabin|shelter|hut|home|boat|rowboat|wall|fence|ditch|field|crop|farm|garden|campfire|fire|mellow|deer|snarl|wol[fv]|monster|animal|child|baby|babies|family|tree|forest|clay|stone|rock|metal|wood|water|seed|grain|wheat|berr|"
    r"fruit|root|mushroom|fish|meat|spear|bow|arrow|ax|pickax|tool|pot|jar|notebook|winter|soil|place|spot)\w*\b"
)
_WHERE = re.compile(r"\b(?:north|south|east|west|lake|river|shore|coast|island|mountain|hill|valley|desert|forest|edge of the world)\w*\b")

_LEARN = re.compile(r"\b(?:learn\w*|understand|study|find out about|know about)\b")
_TEACH = re.compile(r"\bteach\w*\b")
_CHILD = re.compile(r"\b(?:have|get|make|want)\b.*\b(child|baby|children|babies)\b")
_HUNT = re.compile(r"\b(?:hunt\w*|kill\w*|catch|slay)\b.*?\b(mellows?|mellow\d+|deer|snarls?|snarl\d+|wol(?:f|ves)|monster)\b")
_FISHES = re.compile(r"\b(?:catch\w*|get)\b.*\bfish\b|\bgo fishing\b|^fish\b")
_COLLECT = re.compile(r"\b(?:collect\w*|gather\w*|get|take|fetch|bring|find|have|carry|dig|break|pick)\b")
_FOOD = re.compile(r"\b(?:find|get|gather|collect|search|look|take|fetch|forage|hunt|secure|seek)\w*\b.*\b(?:food|meals?|something to eat)\b")
_NUMBERS = {w: n for n, w in enumerate(("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"), start=1)}
_MANY = rf"\d+|{'|'.join(_NUMBERS)}"
_PIECES = re.compile(rf"\b({_MANY})\s+(?:pieces?\s+of\s+|more\s+)?(wood|clay|stones?|metal|spears?|arrows?)\b")
_COUNT = re.compile(rf"\b({_MANY})\b")
_MATERIAL_FOR = re.compile(rf"\b(?:materials?|wood|clay|stones?|metal)\b[^;]*?\bfor\s+(?:\w+\s+){{0,2}}?({'|'.join(words for words, _ in THINGS.values())})\b")
_OPEN = re.compile(r"\b(?:several|many|more|some|and|then)\b")
BEASTS = {"mellow": "Mellow", "deer": "Mellow", "snarl": "Snarl", "wol": "Snarl", "monster": "monster"}


def _number(word: str) -> int:
    return int(word) if word.isdigit() else _NUMBERS[word]


def _how_many(w: str, plural: bool) -> int | None:
    """With how many it is reached: the number that is said, one if there is only one, or None if only the being can tell."""
    if m := _COUNT.search(w):
        return max(1, _number(m.group(1))) if not re.search(r"\band\b|\bthen\b", w) else None
    return None if plural or _OPEN.search(w) else 1


def _made(w: str) -> tuple[str, int | None] | None:
    """What is to be built or made."""
    if m := _MATERIAL_FOR.search(w):  # "collect wood and clay for the shelter"
        return _NAMED.search(w, m.start(1)).lastgroup, 1
    making, other = _MAKING.search(w), _OTHER.search(w)
    if other and (making is None or other.start() < making.start()) and not (making and _NAMED.search(w, making.end())):
        return None
    found = _NAMED.search(w, making.end() if making else 0)
    if found is None:
        return None
    kind = found.lastgroup
    # How many stands right before it; what else is to be done comes right after it, before any "to" or "for" that says what for.
    if m := re.search(rf"\b({_MANY})\s+(?:\w+\s+)?(?:pieces?\s+of\s+)?$", w[: found.start()]):
        return kind, _number(m.group(1))
    more = _OPEN.search(re.split(r"\b(?:to|for|so|because|by|with|near|beside)\b", w[found.end():])[0])
    return kind, None if kind == "wall" or more or found.group().endswith("s") else 1


def understood(text: str, names=(), places=(), chapters=()) -> dict | None:
    """{"do", "what", "who", "n"}; None if it isn't definite. `names`: of all other beings, `places`: those it knows, `chapters`: all there are to learn."""
    from .knowledge import CHAPTERS

    w = " ".join(text.lower().split())
    who = next((n for n in names if re.search(rf"\b{re.escape(n.lower())}\b", w)), "")
    about = [c for c in chapters if c.lower() in w or re.search(CHAPTERS[c][2], w)]
    aim = lambda do="", what="", n=None: {"do": do, "what": what, "who": who, "n": n}
    if _TEACH.search(w) and (who or about):
        return aim("teach", about[0] if about else "", 1)
    if m := _LEARN.search(w):
        if made := _made(w[: m.start()]):  # "build a shelter and learn farming"
            return aim("make", made[0])
        about = [c for c in about if c.lower() in w[m.end():] or re.search(CHAPTERS[c][2], w[m.end():])]
        if about:
            return aim("learn", about, 1)
    if made := _made(w):
        return aim("make", *made)
    if m := _CHILD.search(w):
        return aim("child", "", _how_many(w, m.group(1) in ("children", "babies")))
    if m := _HUNT.search(w):
        beast = next(called for start, called in BEASTS.items() if m.group(1).startswith(start))
        return aim("hunt", beast, _how_many(w, m.group(1) in ("mellows", "snarls", "wolves")))
    if "go hunting" in w:
        return aim("hunt", "", _how_many(w, False))
    if m := _FISHES.search(w):
        return aim("fish", "", _how_many(w, not re.search(r"\ba fish\b|go fishing|^fish\b", w)))
    if _COLLECT.search(w) and (pieces := _PIECES.findall(w)):
        return aim("collect", {k if k in ("wood", "clay", "metal") else k.rstrip("s") if k.startswith("stone") else k.rstrip("s") + "s": _number(n) for n, k in pieces}, 1)
    definite = who or _WHERE.search(w) or any(p.lower() in w for p in places) or _DO.search(w) and _WHAT.search(w)
    return aim() if definite else aim("food", "", 1) if _FOOD.search(w) else None

"""What the animals are called. Mellows are the gentle ones that graze in herds, Snarls the ones with the teeth.

In the code and the settings they are deer and wolves, after which their behaviour is modelled. Whatever a being or a
person reads says Mellow and Snarl. Saves from before that are put into the new words when they are read.
"""

import re

MELLOW, SNARL = "Mellow", "Snarl"
_ID = re.compile(r"\b(deer|wolf)(\d+)\b", re.IGNORECASE)
_ONE = re.compile(r"\b(an?|the|this|that|one|dead|young|each|every|another|wounded|lone) deer\b", re.IGNORECASE)


def in_new_words(text: str) -> str:
    text = _ID.sub(lambda m: ("mellow" if m[1].lower() == "deer" else "snarl") + m[2], text)
    text = _ONE.sub(lambda m: f"{m[1]} {MELLOW}", text)
    text = re.sub(r"\b[Dd]eer\b", f"{MELLOW}s", text)
    return re.sub(r"\b[Ww]ol(f|ves)\b", lambda m: SNARL + ("s" if m[1] == "ves" else ""), text)


def renamed(v, inside: str = ""):
    """The same for a whole saved state, as it stands in the file. Names of fields and types stay."""
    if isinstance(v, str):
        return in_new_words(v)
    if isinstance(v, list):
        return [renamed(x, inside) for x in v]
    if not isinstance(v, dict):
        return v
    out = {}
    for k, x in v.items():
        chapter = inside in ("watched", "lessons") and k == "wolves"
        key = f"{SNARL}s" if chapter else in_new_words(k) if _ID.fullmatch(k) else k
        out[key] = x if k in ("!", "cfg") else renamed(x, k)
    return out

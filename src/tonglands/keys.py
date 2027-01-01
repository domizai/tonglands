"""The keys for the providers of models, whether from .env or entered in a page. They are kept in the memory of this program and nowhere else:
never in a world, a save, a record or an answer to a page, which only gets to see the last letters."""

import os

from .agents import models

PROVIDERS = ("anthropic", "openai")
ENDS = 4  # letters by which one tells a key from another
_given: dict[str, str] = {}  # those the program was started with


def start_with() -> None:
    """What is there now was given along, by .env or the environment."""
    _given.clear()
    models.SIGNED_OUT.clear()
    _given.update({p: key for p in PROVIDERS if (key := now(p))})


def now(provider: str) -> str:
    return next((v for k in models.KEYS[provider] if (v := os.environ.get(k))), "")


def usable(key: str) -> bool:
    return 8 <= len(key) <= 400 and key.isascii() and key.isprintable() and " " not in key


def take(provider: str, key: str) -> None:
    """From now on; "": no longer, wherever it is from. One from .env, or a sign-in, is there again when the program is started the next time."""
    for name in models.KEYS[provider]:
        os.environ.pop(name, None)
    if key:
        models.SIGNED_OUT.discard(provider)
        os.environ[models.KEYS[provider][0]] = key
    else:
        models.SIGNED_OUT.add(provider)


def told(greets: bool = False) -> dict:
    """What a page may know: which providers there is a key for, how it ends, and whether it was given along. `greets`: the page has just opened,
    and may hand in those it has kept."""
    out = {}
    for p in PROVIDERS:
        if key := now(p):
            out[p] = {"ends": key[-ENDS:], **({"given": True} if key == _given.get(p) else {})}
        elif models.ready({"provider": p}):  # signed in with Anthropic's own program
            out[p] = {"ends": "", "given": True}
    return {"type": "connections", "there": out, **({"greets": True} if greets else {})}

"""How hard life is, as one number: 0 easy, 0.5 as the config has it, 1 hard. `[difficulty.easy]` and `[difficulty.hard]` in the config hold the
values at the ends, of anything that can be tuned; in between they go in a straight line to those in the middle, which are simply the
usual ones. What is named at one end only stays as usual towards the other. A world remembers how hard it is in cfg["difficulty"]["level"].

The usual values are never touched: they are those of the settings that Tonglands was started with (`base`)."""

from . import tuning
from .config import _neat, derive

USUAL = 0.5


def ends(base: dict) -> tuple[dict, dict]:
    """"section.key" -> the value there, easy and hard, as written in the config."""
    d = base.get("difficulty", {})
    return d.get("easy", {}), d.get("hard", {})


def _part(name: str) -> tuple[str, str]:
    section, _, key = name.rpartition(".")
    return section, key


def names(base: dict) -> list[str]:
    """All that depends on it."""
    easy, hard = ends(base)
    return [n for n in dict.fromkeys([*easy, *hard]) if _part(n) in tuning.SPEC]


def wrong(base: dict) -> list[str]:
    """What is written there but can't be changed while a world runs, or makes no sense."""
    out = [f"[difficulty] {n} is nothing that can be tuned" for end in ends(base) for n in end if _part(n) not in tuning.SPEC]
    out += [f"[difficulty] {n} must be a number" for end in ends(base) for n, v in end.items() if isinstance(v, bool) or not isinstance(v, (int, float))]
    return list(dict.fromkeys(out))


def level(cfg: dict) -> float:
    return min(1.0, max(0.0, float(cfg.get("difficulty", {}).get("level", USUAL))))


def value(base: dict, name: str, at: float) -> float:
    """What something is when life is that hard."""
    easy, hard = ends(base)
    usual = tuning.get(base, *_part(name))
    end = (easy if at < USUAL else hard).get(name, usual)
    v = usual + (end - usual) * abs(at - USUAL) / USUAL
    return usual if at == USUAL else round(v) if tuning.whole(base, *_part(name)) else _neat(float(f"{v:.6g}"))


def put(cfg: dict, base: dict, at: float) -> None:
    """Makes life that hard. Whatever else was changed by hand stays as it is."""
    at = min(1.0, max(0.0, float(at)))
    for name in names(base):
        tuning.apply(cfg, *_part(name), value(base, name, at))
    cfg.setdefault("difficulty", {})["level"] = at
    derive(cfg)


def by_hand(cfg: dict, base: dict) -> list[str]:
    """What is otherwise than this difficulty has it: changed by hand since, or from a world that began with other settings."""
    at = level(cfg)
    return [n for n in names(base) if abs((now := tuning.get(cfg, *_part(n))) - (meant := value(base, n, at))) > 1e-4 * max(1e-9, abs(now), abs(meant))]


def told(cfg: dict, base: dict) -> dict | None:
    """For the viewer; None if the config says nothing about it."""
    if not names(base):
        return None
    labels = {(s, k): label for s, k, label, *_ in tuning.TUNABLE}
    return {"level": level(cfg), "default": level(base), "sets": [labels[_part(n)] for n in names(base)], "by_hand": len(by_hand(cfg, base))}

"""The settings. In the config file, lengths of time are in hours or days of the world, and rates are per hour or day; the simulation counts in
ticks. `derive` turns the one into the other, whenever a world begins or somebody changes how many ticks an hour has. So with more ticks
everybody thinks and acts more often, but a day makes them as hungry, and a field grows as fast. How it looks in both:

    config file                        in the program
    [life] corpse_lasts = 2.5  # days  cfg["life"]["corpse_ticks"] == 1200, and cfg["lengths"]["life"]["corpse_ticks"] == 2.5
    [agents] metabolism = 4            # an hour  cfg["agents"]["metabolism"] == 0.2, and cfg["rates"]["agents"]["metabolism"] == 4

What takes turns, such as the blows in a fight, and what is worked out step by step, such as water, weather and wildfire, stays in ticks.
"""

import copy
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CONFIG = ROOT / "config" / "default.toml"

HOURS, DAYS = "hours", "days"
PLANTS = ("grass", "grain", "roots", "bush", "berry", "tree", "fruit_tree", "mushroom", "toadstool")
# Section -> the name in the program -> the name in the file, and what it is counted in there. 0 stays 0: never, or at once.
LENGTHS = {
    "plants": {"stumps_last": ("stumps_last", DAYS), "sprouts_after": ("sprouts_after", DAYS)},
    "agents": {"lesson_ticks": ("lesson_takes", HOURS), "fish_ticks": ("fish_takes", HOURS), "chase_ticks": ("chase_lasts", HOURS)},
    "avatar": {"lifespan": ("lifespan", DAYS)},
    "character": {
        "anger_lasts": ("anger_lasts", HOURS), "fear_lasts": ("fear_lasts", HOURS), "strange_for": ("strange_for", HOURS), "fond_lasts": ("fond_lasts", DAYS),
        "misses_after": ("misses_after", HOURS), "grief_lasts": ("grief_lasts", HOURS), "shaken_lasts": ("shaken_lasts", HOURS), "joy_lasts": ("joy_lasts", HOURS),
        "lonely_after": ("lonely_after", HOURS),
    },
    "life": {"cooldown": ("cooldown", HOURS), "offer_ticks": ("offer_lasts", HOURS), "corpse_ticks": ("corpse_lasts", DAYS)},
    "notes": {"unread_after": ("unread_after", HOURS)},
    "campfire": {"ticks_per_wood": ("hours_per_wood", HOURS), "max_ticks": ("max_hours", HOURS)},
    "deer": {
        "rots_after": ("rots_after", DAYS), "heals_in": ("heals_in", DAYS), "breath_back": ("breath_back", HOURS), "starves_after": ("starves_after", DAYS),
        "lifespan": ("lifespan", DAYS), "grown_after": ("grown_after", HOURS), "fawn_every": ("fawn_every", HOURS), "bite_every": ("bite_every", HOURS), "come_back_after": ("come_back_after", DAYS),
    },
    "wolves": {
        "heals_in": ("heals_in", DAYS), "breath_back": ("breath_back", HOURS), "starves_after": ("starves_after", DAYS), "gives_up": ("gives_up", HOURS),
        "calm_ticks": ("calm_for", HOURS), "afraid_ticks": ("afraid_for", HOURS), "lifespan": ("lifespan", DAYS), "grown_after": ("grown_after", HOURS),
        "pup_every": ("pup_every", HOURS), "come_back_after": ("come_back_after", DAYS),
    },
    "monster": {"stumps_last": ("stumps_last", DAYS), "waits": ("waits", HOURS), "anger": ("anger", HOURS), "rots_after": ("rots_after", DAYS)},
    "spear": {"lasts": ("lasts", DAYS)},
    "pot": {"ticks": ("takes", HOURS)},
    "belongings": {"wood_lasts": ("wood_lasts", DAYS), "seeds_last": ("seeds_last", DAYS), "food_lasts": ("food_lasts", DAYS)},
    "genes.lifespan": {k: (k, DAYS) for k in ("mean", "min", "max")},
    "genes.patience": {k: (k, HOURS) for k in ("mean", "min", "max")},
    **{f"species.{plant}": {"life": ("life", DAYS)} for plant in PLANTS},
}
# Section -> name -> per hour or per day, and for how many ticks at once the program has it.
RATES = {
    "year": {"fruit_falls": (DAYS, 1)},
    "plants": {k: (DAYS, 1) for k in ("vigor_rate", "fertility_recovery", "sprout", "mushrooms")},
    **{f"species.{plant}": {k: (DAYS, 1) for k in ("grow", "food_rate", "fertility_use", "spread")} for plant in PLANTS},
    "fish": {"growth": (DAYS, 1)},
    "agents": {k: (HOURS, 1) for k in ("metabolism", "cold_cost", "cold_bites", "drown_cost", "tread_cost", "swim")},
    "avatar": {"speed": (HOURS, 1)},
    "minds": {"stake_cold": (HOURS, 100)},
    "genes.speed": {k: (HOURS, 1) for k in ("mean", "min", "max")},
    "shelter": {"wear": (DAYS, 1)},
    "structures": {"wear": (DAYS, 1)},
    "campfire": {"spark": (HOURS, 1)},
    "deer": {k: (HOURS, 1) for k in ("walk", "run", "breed")},
    "wolves": {**{k: (HOURS, 1) for k in ("walk", "run", "breed")}, "mouthful": (HOURS, 10)},
    "monster": {k: (HOURS, 1) for k in ("walk", "charge")},
    "skills": {"fade": (DAYS, 1)},
}


def load(path: Path | None = None, overrides: dict | None = None) -> dict:
    """Load a TOML config. Overrides use dotted keys, e.g. {"world.width": 512}, and the names and ticks of the program."""
    with open(path or DEFAULT_CONFIG, "rb") as f:
        cfg = tomllib.load(f)
    if "ticks_per_hour" in cfg.get("time", {}):  # files from before have ticks everywhere, which `derive` takes as they are
        _read_times(cfg)
    for key, value in (overrides or {}).items():
        section, name = key.rsplit(".", 1)
        if (table := _table(cfg, section)) is None:
            table = cfg.setdefault(section, {})
        table[name] = value
        for kind in ("lengths", "rates"):
            cfg.get(kind, {}).get(section, {}).pop(name, None)
        if key in ("time.day_ticks", "time.minutes_per_tick"):
            cfg["time"].pop("ticks_per_hour", None)
        elif key == "agents.sleep_ticks":
            cfg["agents"].pop("sleep_hours", None)
    return derive(cfg)


def _table(cfg: dict, section: str) -> dict | None:
    for part in section.split("."):
        cfg = cfg.get(part)
        if not isinstance(cfg, dict):
            return None
    return cfg


def _read_times(cfg: dict) -> None:
    """Takes all lengths and rates out of a file, as they stand there."""
    for kind, all_names in (("lengths", LENGTHS), ("rates", RATES)):
        kept = cfg.setdefault(kind, {})
        for section, names in all_names.items():
            table = _table(cfg, section)
            for name, how in names.items():
                written = how[0] if kind == "lengths" else name
                if table and written in table:
                    kept.setdefault(section, {})[name] = table.pop(written)


def as_written(cfg: dict) -> dict:
    """The settings as they stand in a config file."""
    out = copy.deepcopy(cfg)
    kept = {"lengths": out.pop("lengths", {}), "rates": out.pop("rates", {})}
    out["time"].pop("day_ticks", None)
    for kind, all_names in (("lengths", LENGTHS), ("rates", RATES)):
        for section, names in all_names.items():
            table, those = _table(out, section), kept[kind].get(section, {})
            if table is None:
                continue
            for name in those:
                table.pop(name, None)
            table.update({names[name][0] if kind == "lengths" else name: _neat(value) for name, value in those.items()})
    return out


def _neat(value: float) -> float:
    """Without what reckoning has left at the very end, so that nothing drifts when it is turned to and fro."""
    neat = float(f"{value:.10g}")
    return int(neat) if neat == int(neat) and abs(neat) < 1e9 else neat


def _ticks(cfg: dict, unit: str) -> float:
    return cfg["time"]["day_ticks"] / (1 if unit == DAYS else 24)


def ticks_in(cfg: dict, value: float, unit: str) -> int:
    return max(1, round(value * _ticks(cfg, unit))) if value > 0 else 0


def derive(cfg: dict) -> dict:
    """What follows from other settings: how many ticks a day has, and all lengths of time in ticks. To be called when they have changed.
    Older settings only have the ticks; from them follows how long it is."""
    time, agents = cfg["time"], cfg["agents"]
    if "ticks_per_hour" not in time:
        an_hour = 60 / time["minutes_per_tick"] if "minutes_per_tick" in time else time["day_ticks"] / 24
        time["ticks_per_hour"] = int(round(an_hour)) if abs(an_hour - round(an_hour)) < 1e-6 else round(an_hour, 4)
    time.pop("minutes_per_tick", None)
    time["day_ticks"] = max(1, round(24 * time["ticks_per_hour"]))
    lengths, rates = cfg.setdefault("lengths", {}), cfg.setdefault("rates", {})
    for section, names in LENGTHS.items():
        if (table := _table(cfg, section)) is None:
            continue
        for name, (_, unit) in names.items():
            if name in lengths.get(section, {}):
                table[name] = ticks_in(cfg, lengths[section][name], unit)
            elif name in table:
                lengths.setdefault(section, {})[name] = _neat(table[name] / _ticks(cfg, unit))
    for section, names in RATES.items():
        if (table := _table(cfg, section)) is None:
            continue
        for name, (unit, per) in names.items():
            if name in rates.get(section, {}):
                table[name] = float(_neat(rates[section][name] * per / _ticks(cfg, unit)))
            elif name in table:
                rates.setdefault(section, {})[name] = _neat(table[name] / per * _ticks(cfg, unit))
    if "sleep_hours" in agents:
        agents["sleep_ticks"] = max(1, round(agents["sleep_hours"] / 24 * time["day_ticks"]))
    if "call_hours" in agents:
        agents["call_ticks"] = max(1, round(agents["call_hours"] / 24 * time["day_ticks"]))
    # Showers come and go with the warmth of the day: shorter days, shorter showers.
    fire = cfg.get("campfire", {})
    for hours, ticks in (("wet_hours", "wet_after"), ("dry_hours", "dry_after")):
        if hours in fire:
            fire[ticks] = max(1, round(fire[hours] / 24 * time["day_ticks"]))
    return cfg

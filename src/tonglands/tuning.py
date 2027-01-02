"""Parameters that can be changed while the world runs.

Systems read world.cfg every tick, so changing a value here takes effect on the next
tick. A new world keeps what was tuned in the one before (host.py); everything else it has from the config Tonglands was started with. `to_toml` writes the
whole config so a tuned world can be started again with --config.
"""

import copy
import re

from .agents import models
from .config import LENGTHS, RATES, as_written, derive
from .agents.knowledge import MODES as KNOWLEDGE
from .agents.outcomes import MODES

# (section, key, label, min, max, log scale)
TUNABLE = [
    ("time", "ticks_per_hour", "Ticks per hour (how often they can think)", 1, 60, False),
    ("climate", "base_temp", "Base temperature (°C)", -10.0, 35.0, False),
    ("climate", "day_amplitude", "Day/night swing (°C)", 0.0, 15.0, False),
    ("climate", "belt_amplitude", "Warm/cold belts (°C)", 0.0, 20.0, False),
    ("year", "colder", "Winter colder than summer (°C)", 0.0, 40.0, False),
    ("climate", "lapse_rate", "Colder per layer up (°C)", 0.0, 1.5, False),
    ("climate", "air_capacity", "Air capacity at 20 °C", 0.005, 0.3, True),
    ("climate", "capacity_per_degree", "Capacity growth per °C", 0.0, 0.15, False),
    ("climate", "evaporation_water", "Evaporation from water", 0.00001, 0.01, True),
    ("climate", "evaporation_cover_depth", "Full evaporation from depth", 0.001, 1.0, True),
    ("climate", "evaporation_soil", "Evaporation from soil", 0.000001, 0.001, True),
    ("climate", "cloud_speed", "Cloud speed", 0.0, 1.0, False),
    ("climate", "air_diffusion", "Cloud spreading", 0.0, 0.5, False),
    ("climate", "lift", "Clouds where air rises", 0.0, 0.9, False),
    ("climate", "condensation", "Condensation rate", 0.001, 0.5, True),
    ("climate", "rain_threshold", "Rain threshold (cloud)", 0.001, 0.2, True),
    ("climate", "rain_rate", "Rain rate", 0.001, 0.5, True),
    ("climate", "rain_until", "Showers end at (share of threshold)", 0.0, 0.95, False),
    ("climate", "soil_capacity", "Soil water capacity", 0.02, 2.0, True),
    ("climate", "soil_drain", "Soil water sinking to rivers", 0.000001, 0.01, True),
    ("water", "rate", "Flow rate", 0.01, 0.125, False),
    ("water", "substeps", "Flow passes per tick", 1, 12, False),
    ("water", "max_outflow", "Flow friction (share that can leave)", 0.02, 1.0, True),
    ("water", "friction_depth", "Shallow water slows below (depth)", 0.0, 2.0, False),
    ("water", "spring_flow", "Springs (layers per tick)", 0.0, 0.3, False),
    ("water", "river_speed", "Flow in riverbeds (share)", 0.05, 1.0, False),
    ("water", "min_depth", "Thinnest water film", 0.00001, 0.01, True),
    ("weather", "wind_strength", "Wind strength", 0.0, 3.0, False),
    ("weather", "wind_change", "Wind drift", 0.0, 0.1, False),
    ("weather", "lightning_per_day", "Lightning per day (storm)", 0.0, 10000.0, False),
    ("agents", "lightning_cost", "Energy lost when lightning strikes one", 0.0, 10000.0, False),
    ("weather", "storm_cloud", "Storm cloud density", 0.005, 0.3, True),
    ("fire", "pace", "Fire speed", 0.02, 2.0, True),
    ("fire", "spread", "Fire reach", 0.0, 0.3, False),
    ("fire", "cooling", "Heat kept per tick", 0.5, 0.99, False),
    ("fire", "ignite_chance", "Ignition chance", 0.0, 1.0, False),
    ("fire", "moisture_resist", "Moisture resists fire", 0.0, 2.0, False),
    ("fire", "burn_rate", "Burn rate", 0.001, 0.2, True),
    ("fire", "drying", "Drying near fire", 0.0, 0.2, False),
    ("fire", "rain_douse", "Rain that puts fire out", 0.00001, 0.01, True),
    ("fire", "rain_cooling", "Cooling by rain", 0.0, 500.0, False),
    ("agents", "knowledge", "What each knows of the world", 0, len(KNOWLEDGE) - 1, False),
    ("agents", "lesson_ticks", "A lesson takes (hours)", 0, 48, False),
    ("agents", "game_master", "What doesn't work is answered by", 0, len(MODES) - 1, False),
    ("minds", "spend_limit", "Spending limit for paid models ($)", 0.0, 500.0, False),
    ("agents", "energy_per_token", "Energy per token thought", 0.0, 2.0, False),
    ("agents", "deed_cost", "Energy per deed of your own", 0.0, 400.0, False),
    ("agents", "metabolism", "Energy per hour awake", 0.0, 200.0, False),
    ("agents", "max_energy", "Energy one can hold (0 = no limit)", 0.0, 50000.0, False),
    ("agents", "food_energy", "Energy per unit of food", 0.0, 5000.0, False),
    ("agents", "grain_fills", "Grain gives (times other food)", 1.0, 3.0, False),
    ("fish", "growth", "Fish grow back (per day)", 0.0, 4.8, False),
    ("deer", "breed", "Young (chance per hour)", 0.0, 0.3, False),
    ("deer", "land_per_deer", "Land one Mellow needs (cells)", 50.0, 2000.0, True),
    ("deer", "food", "Meat on a Mellow", 0.0, 30.0, False),
    ("deer", "thin_in_winter", "Meat it loses in winter (share)", 0.0, 1.0, False),
    ("deer", "notice", "Notices Tonglings from (steps)", 0.0, 20.0, False),
    ("deer", "run", "Running speed (cells per hour)", 2.0, 40.0, False),
    ("deer", "breath", "Steps it can run at a stretch", 5.0, 200.0, True),
    ("wolves", "deer_per_wolf", "Mellows it takes to feed one", 1.0, 30.0, True),
    ("wolves", "bite", "Energy lost by a bite", 0.0, 2000.0, False),
    ("wolves", "bite_lands", "Bites that land", 0.0, 1.0, False),
    ("wolves", "sees", "Go after prey from (steps)", 0.0, 30.0, False),
    ("wolves", "dodge", "Dodge blows", 0.0, 1.0, False),
    ("wolves", "come_back_after", "Come back after (days)", 0, 40, False),
    ("monster", "first_day", "Comes for the first time on day", 1, 60, False),
    ("monster", "every", "And again every (days, 0 = only once)", 0, 60, False),
    ("monster", "spread", "Sooner or later by up to (days)", 0, 10, False),
    ("monster", "hour", "Comes from this hour on", 0.0, 22.0, False),
    ("monster", "walk", "Walking speed (cells per hour)", 0.4, 20.0, False),
    ("monster", "charge", "Speed when it goes after somebody (cells per hour)", 1.0, 40.0, False),
    ("monster", "reach", "Strikes whoever is this close (steps)", 1, 6, False),
    ("monster", "fist", "Energy lost by one of two blows", 0.0, 5000.0, False),
    ("monster", "claws", "Energy lost by its claws", 0.0, 10000.0, False),
    ("monster", "slam", "Energy lost by both fists", 0.0, 10000.0, False),
    ("monster", "health", "Damage it takes before it dies", 1000.0, 200000.0, True),
    ("monster", "beside", "Trees it breaks beside its way (share)", 0.0, 1.0, False),
    ("spear", "damage", "Damage (times a bare hand)", 1.0, 5.0, False),
    ("spear", "range", "Reach (steps)", 1, 15, False),
    ("spear", "falloff", "Worse aim per step", 0.0, 0.3, False),
    ("bow", "damage", "Damage (times a bare hand)", 0.2, 5.0, False),
    ("bow", "range", "Reach (steps)", 2, 20, False),
    ("bow", "falloff", "Worse aim per step", 0.0, 0.3, False),
    ("bow", "arrows", "Arrows from one making", 1, 10, False),
    ("boat", "wood", "Wood for one", 1, 20, False),
    ("boat", "deep_cells", "Deep water it has to lead to (cells)", 0, 50, False),
    ("boat", "min_depth", "Water it floats in (layers)", 0.05, 0.5, False),
    ("boat", "wood_back", "Wood back from taking one apart (share)", 0.0, 1.0, False),
    ("boat", "speed", "Speed (1 = as walking)", 0.05, 2.0, False),
    ("boat", "cost", "Energy per cell of rowing", 0.0, 100.0, False),
    ("boat", "fetch", "Take their own from (steps, 0: never by themselves)", 0, 30, False),
    ("boat", "lasts", "Fall apart after (days)", 1.0, 100.0, False),
    ("fish", "far_out", "Fish far from the shore (times as large)", 1.0, 5.0, False),
    ("goals", "tired_after", "Tired of a goal that gets nowhere after (days)", 0.1, 20.0, False),
    ("ablaze", "ticks", "Burns for (ticks)", 0, 100, False),
    ("ablaze", "cost", "Energy lost per tick", 0.0, 500.0, False),
    ("tiredness", "cycle", "Hours from one sleep to the next", 12.0, 96.0, False),
    ("tiredness", "sleep_needed", "Hours of sleep it takes, by a fire", 1.0, 16.0, False),
    ("tiredness", "sleep_sheltered", "The same in a shelter", 1.0, 16.0, False),
    ("tiredness", "sleep_wild", "The same in the open", 1.0, 16.0, False),
    ("tiredness", "night_wild", "Energy of a night in the open", -2000.0, 0.0, False),
    ("tiredness", "night_fire", "Energy of a night by a fire", -1000.0, 500.0, False),
    ("tiredness", "night_sheltered", "Energy of a night in a shelter", -500.0, 1000.0, False),
    ("tiredness", "tired_after", "Tired after (hours awake)", 4.0, 48.0, False),
    ("tiredness", "exhausted_after", "Exhausted after (hours)", 6.0, 72.0, False),
    ("tiredness", "drops_after", "Falls asleep after (hours)", 8.0, 96.0, False),
    ("tiredness", "exhausted_loses", "Lost when exhausted (share)", 0.0, 0.9, False),
    ("skills", "hunt_chance", "Hitting Mellows (beginner)", 0.0, 1.0, False),
    ("skills", "fish_chance", "Catching fish (beginner)", 0.0, 1.0, False),
    ("ground", "seep", "Water seeping into soil", 0.0, 0.05, False),
    ("ground", "creep", "Soil water creeping downhill", 0.0, 0.02, False),
    ("agents", "swim_speed", "Swimming speed (1 = as walking)", 0.05, 1.0, False),
    ("agents", "swim_cost", "Energy per cell of swimming", 0.0, 200.0, False),
    ("agents", "steal_chance", "Theft works (beginner)", 0.0, 1.0, False),
    ("agents", "attack_damage", "Energy lost when attacked", 0.0, 3000.0, False),
    ("skills", "practice", "Learning per use", 0.0, 0.5, False),
    ("skills", "fade", "Fading per day", 0.0, 4.8, False),
    ("skills", "watching", "Learning by watching", 0.0, 1.0, False),
    ("plants", "tended_growth", "Planted: faster growth", 0.0, 40.0, False),
    ("plants", "tended_refill", "Planted: food comes back faster", 0.0, 30.0, False),
    ("plants", "tended_yield", "Planted: more food", 0.0, 5.0, False),
    ("agents", "cold_cost", "Energy per degree of cold (per hour)", 0.0, 6.0, False),
    ("agents", "cold_bites", "How much worse frost is (per hour)", 0.0, 2.0, False),
    ("shelter", "wood_needed", "Wood for a shelter", 1, 40, False),
    ("shelter", "wear", "Wear per day", 0.0, 2.4, False),
    ("house", "wood", "Wood for a house", 1, 20, False),
    ("house", "clay", "Clay for a house", 0, 20, False),
    ("house", "stone", "Stone for a house", 0, 20, False),
    ("house", "warmth", "Degrees warmer in it", 0.0, 40.0, False),
    ("house", "lasts", "Times as long as a shelter", 0.5, 20.0, False),
    ("agents", "slots", "Tonglings thinking at once", 1, 32, False),
    ("plants", "growth_speed", "Growth speed (all species)", 0.0, 10.0, False),
    ("plants", "food_speed", "Food regrowth speed", 0.0, 10.0, False),
    ("plants", "spread_speed", "Seed spreading", 0.0, 10.0, False),
    ("plants", "stress", "Stress level", 0.0, 0.8, False),
    ("plants", "vigor_rate", "How fast vigor changes (per day)", 0.005, 5.0, True),
    ("plants", "fertility_recovery", "Fertility recovery (per day)", 0.0005, 0.5, True),
    ("plants", "harvest_fertility", "Fertility used by harvest", 0.0, 0.5, False),
    ("plants", "mutation", "Seed mutation", 0.0, 0.3, False),
    ("plants", "sprout", "Bare soil sprouts (per day)", 0.0, 5.0, False),
]

# Those that are a choice and not an amount: what the values 0, 1, 2 ... mean.
CHOICES = {("agents", "game_master"): MODES, ("agents", "knowledge"): KNOWLEDGE}

SECTION_LABELS = {
    "time": "Time",
    "climate": "Climate and rain",
    "water": "Water flow",
    "weather": "Wind and lightning",
    "fire": "Fire",
    "plants": "Plants",
    "agents": "Tonglings",
    "minds": "Models",
    "ablaze": "Tonglings on fire",
    "tiredness": "Tiredness",
    "skills": "Skills",
    "shelter": "Shelters",
    "house": "Houses",
    "ground": "Ground",
    "fish": "Fish",
    "deer": "Mellows",
    "spear": "Spears",
    "bow": "Bows",
    "boat": "Rowboats",
    "goals": "Goals",
    "wolves": "Snarls",
    "monster": "The monster",
}

# Besides, how many tokens each of the local models may reason: they are listed in the config, so there can be any number of them.
REASONING = {"reasoning:": ("reasoning", "Reasoning of {}, usually (tokens)"), "at_stake:": ("reasoning_at_stake", "Reasoning of {}, at stake (tokens)")}  # and then the name of the model
MOST_REASONED = 2000  # with 8192 tokens a slot about 1400 fit beside the longest perceptions, more with a larger -c

SPEC = {(s, k): (label, lo, hi, log) for s, k, label, lo, hi, log in TUNABLE}


def _timed(section: str, key: str) -> str | None:
    """Where it is kept in hours or days, if it is a length of time or a rate."""
    return next((kind for kind, names in (("lengths", LENGTHS), ("rates", RATES)) if key in names.get(section, {})), None)


def get(cfg: dict, section: str, key: str):
    """As in the config file: lengths of time in hours or days, and rates per hour or day."""
    return cfg[kind][section][key] if (kind := _timed(section, key)) else cfg[section][key]


def _set(cfg: dict, section: str, key: str, value) -> None:
    if kind := _timed(section, key):
        cfg[kind][section][key] = value
        derive(cfg)
    else:
        cfg[section][key] = value


def whole(cfg: dict, section: str, key: str) -> bool:
    return not _timed(section, key) and isinstance(cfg[section][key], int) and not isinstance(cfg[section][key], bool)


def _reasoning(cfg: dict) -> dict[str, dict[str, int]]:
    return {m["name"]: {"reasoning": models.reasoning(m), "reasoning_at_stake": models.reasoning(m, True)} for m in models.listed(cfg) if not models.paid(m)}


def _let_reason(cfg: dict, tokens: dict[str, dict[str, int]]) -> None:
    """In a new list: the one there is may be that of the config as well, which holds the defaults."""
    cfg["minds"]["models"] = [{**m, **tokens[m["name"]]} if m["name"] in tokens and not models.paid(m) else m for m in cfg["minds"]["models"]]


def defaults(cfg: dict, base: dict) -> None:
    """Everything that can be tuned as it was when Tonglands started, how hard life is as well."""
    from . import difficulty

    for section, key, *_ in TUNABLE:
        _set(cfg, section, key, get(base, section, key))
    difficulty.put(cfg, base, difficulty.level(base))
    if cfg.get("minds", {}).get("models"):
        _let_reason(cfg, _reasoning(base))


def describe(cfg: dict, base: dict | None = None) -> dict:
    """All of them with their present values; `base`: the settings Tonglands started with, to go back to. What depends on how hard life is
    counts as changed only if it is otherwise than that has it."""
    from . import difficulty

    hard = difficulty.told(cfg, base) if base else None
    usual = {n: difficulty.value(base, n, hard["level"]) for n in difficulty.names(base)} if hard else {}
    return {
        "type": "params",
        **({"difficulty": hard} if hard else {}),
        "sections": SECTION_LABELS,
        "params": [
            {
                "section": s,
                "key": k,
                "label": label,
                "min": lo,
                "max": hi,
                "log": log,
                "integer": whole(cfg, s, k),
                "value": get(cfg, s, k),
                **({"default": usual.get(f"{s}.{k}", get(base, s, k))} if base else {}),
                **({"choices": list(CHOICES[s, k])} if (s, k) in CHOICES else {}),
            }
            for s, k, label, lo, hi, log in TUNABLE
        ] + [
            {
                "section": "minds", "key": start + name, "label": label.format(name), "min": 0, "max": MOST_REASONED, "log": False,
                "integer": True, "value": tokens[which], **({"default": _reasoning(base).get(name, {}).get(which, 0)} if base else {}),
            }
            for name, tokens in (_reasoning(cfg) if cfg.get("minds", {}).get("models") else {}).items() for start, (which, label) in REASONING.items()
        ],
    }


def apply(cfg: dict, section: str, key: str, value) -> bool:
    """Set one tunable value, clamped to its range. Unknown keys are refused."""
    if section == "minds" and (start := next((s for s in REASONING if key.startswith(s)), None)):
        name = key.removeprefix(start)
        now = _reasoning(cfg).get(name)
        if now is None or not cfg["minds"].get("models"):
            return False
        # Both are written down: the one that isn't meant must not follow the other.
        _let_reason(cfg, {name: {**now, REASONING[start][0]: int(round(min(MOST_REASONED, max(0, float(value)))))}})
        return True
    spec = SPEC.get((section, key))
    if spec is None:
        return False
    _, lo, hi, _ = spec
    value = min(hi, max(lo, float(value)))
    _set(cfg, section, key, int(round(value)) if whole(cfg, section, key) else value)
    return True


def to_toml(cfg: dict, base: dict | None = None) -> str:
    """`base`: the settings Tonglands was started with. With them the file has the usual values and how hard it is, and not values that are made
    harder once more when somebody starts with it."""
    from . import difficulty

    out = as_written(cfg)
    if base is not None and difficulty.names(base):
        if not difficulty.by_hand(cfg, base):
            plain = copy.deepcopy(cfg)
            difficulty.put(plain, base, difficulty.USUAL)
            out = as_written(plain)
            out["difficulty"]["level"] = difficulty.level(cfg)
        else:  # then what there is now is the middle from now on
            out["difficulty"]["level"] = difficulty.USUAL
    lines = ["# Written by the viewer's tuning panel. Start with: uv run tonglands --config <this file>", ""]
    _write_tables(lines, out, "")
    return "\n".join(lines)


def _write_tables(lines: list, table: dict, prefix: str) -> None:
    for name, values in table.items():
        header = f"{prefix}{name}"
        plain = {k: v for k, v in values.items() if not isinstance(v, dict)}
        nested = {k: v for k, v in values.items() if isinstance(v, dict)}
        if plain or not values:  # an empty one says that nothing is set there
            lines.append(f"[{header}]")
            lines.extend(f"{k if re.fullmatch(r'[A-Za-z0-9_-]+', k) else _value(k)} = {_value(v)}" for k, v in plain.items())
            lines.append("")
        if nested:
            _write_tables(lines, nested, header + ".")


def _value(v) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        return repr(v)
    if isinstance(v, str):
        return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'
    if isinstance(v, dict):
        return "{ " + ", ".join(f"{k} = {_value(x)}" for k, x in v.items()) + " }"
    if isinstance(v, list):
        return "[" + ", ".join(_value(x) for x in v) + "]"
    return str(v)

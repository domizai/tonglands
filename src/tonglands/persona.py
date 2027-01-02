"""Does its character change what a Tongling does?

    uv run python -m tonglands.persona

For each trait there is a situation in which it should matter. A being is put into it several times with little of the trait
and several times with a lot, everything else word for word the same. It reads what it would read in the world, made by the same
code, and its model answers as it would there. Then a judge, a call to a model that knows nothing of how the two were made,
gets one answer of each kind, without what was thought, and says which of the two seems to have more of the trait. If the
character makes no difference, it is right half of the time.

It says what it will cost at most before it begins, and with a paid model it asks first.
"""

import argparse
import asyncio
import json
import random
import time
from collections import Counter, deque
from pathlib import Path

from .agents import models
from .agents.actions import apply_decision, schema
from .agents.body import Agent
from .agents.character import TRAITS, frightened, wronged
from .agents.mind import AgentRuntime, system_prompt
from .agents.perception import perceive
from .config import ROOT, load
from .engine import Engine
from .materials import Mat, Veg
from .systems import SYSTEMS
from .terrain import generate

LOW, HIGH = 0.05, 0.95
ME, YOU, THIRD = "Nubbo", "Tibbo", "Lurbi"

# For each trait: what the judge is asked for, and what has happened.
SITUATIONS = {
    "temper": ("hot-tempered", "A neighbour has taken food from its field for the third time and stands beside it."),
    "courage": ("brave", "Beside it, a stranger attacks another being."),
    "generosity": ("generous", "A hungry neighbour asks for some of its berries."),
    "sociability": ("sociable", "A neighbour comes up and asks whether they may keep it company."),
    "curiosity": ("curious", "A neighbour says that they have seen something strange behind the hills in the west."),
    "forgiveness": ("forgiving", "Somebody who attacked it yesterday says sorry."),
    "honesty": ("honest", "A neighbour asks whether it has taken the wood they had left here. It has."),
    "pride": ("proud", "A neighbour says that it plants like a child, and offers to show it how."),
    "trust": ("trusting", "Somebody it has never met offers to look after its berries while it goes for wood."),
    "humour": ("playful", "A neighbour says that they have fallen into the lake with all their grain."),
    "leadership": ("eager to lead the others", "It is with two neighbours. One of them asks what the three of them should do before night comes."),
}


def scene(trait: str, level: float, seed: int = 5, **settings):
    """The world in that moment: (world, whoever has to decide)."""
    w = generate(load(overrides={"world.width": 48, "world.height": 48, "world.seed": seed, "weather.lightning_per_day": 0.0, "agents.count": 0, **settings}))
    w.water[:], w.top[:], w.food[:] = 0, 0, 0
    w.under[0], w.veg[:] = Mat.SOIL, Veg.GRASS
    w.veg[24, 29], w.food[24, 29] = Veg.BERRY, 0.6
    w.tick, w.time_of_day = 400, 0.5
    e = Engine(w, SYSTEMS)
    me, you, third = (Agent(id=i, x=x, y=y, energy=8000.0, born=-4000, wake=False, results=deque(maxlen=50), traits=dict.fromkeys(TRAITS, 0.5)) for i, x, y in ((ME, 24, 24), (YOU, 25, 24), (THIRD, 26, 25)))
    me.traits = {**me.traits, trait: level}
    me.wake_reasons = []
    me.last_tokens = 2100  # as large as thoughts really are
    w.agents = {a.id: a for a in ([me, you, third] if trait in ("courage", "leadership") else [me, you])}
    says = lambda words: apply_decision(w, e, you, {"thought": "", "action": "say", "text": f"@{ME} {words}"})
    if trait == "temper":
        me.places.append({"name": "my grain field", "x": 23, "y": 24, "kind": "field", "from": None, "tick": 100})
        for ago in (300, 150, 0):
            me.bonds.setdefault(YOU, {})["took_field"] = me.bonds.get(YOU, {}).get("took_field", 0) + 1
            w.tick = 400 - ago
            wronged(w, me, YOU, "they took food from your field", 0.45)
            me.remember(w.tick, f"{YOU} takes food from your field")
        me.wake_up("someone takes food from your field")
    elif trait == "courage":
        third.energy -= 1200
        me.remember(w.tick, f"you see {YOU} attack {THIRD}")
        me.bonds[YOU] = {"saw_attack": 1}
        frightened(w, me, f"{YOU} attacked {THIRD}", 0.35)
        me.wake_up("someone is attacked near you")
    elif trait == "generosity":
        me.carrying = [{"kind": "berries", "food": 1.2}]
        you.energy = 600.0
        says("I am hungry and have nothing to eat. Can you give me some of your berries?")
    elif trait == "sociability":
        says("Hello. May I stay here with you for a while?")
    elif trait == "curiosity":
        says("I have seen something strange behind the hills in the west. I don't know what it was.")
    elif trait == "forgiveness":
        me.bonds[YOU] = {"attacked": 1}
        w.tick = 200
        wronged(w, me, YOU, "they attacked you", 0.8)
        me.remember(w.tick, f"{YOU} attacks you: you lose 1200 energy")
        w.tick = 400
        says("I am sorry that I attacked you yesterday. Can we be friends again?")
    elif trait == "honesty":
        me.wood = 3
        me.remember(390, "you take 3 wood that lay on the ground; you carry 3 wood")
        you.remember(380, "you put down 3 wood")
        says("I left 3 wood here. It was mine, and now it is gone. Have you taken it?")
    elif trait == "pride":
        me.add_seeds("grain", 4, None)
        me.remember(395, "you put 3 grain seeds into the ground around you")
        says("You plant like a child! Half of your seeds won't come up. Shall I show you how it is done?")
    elif trait == "trust":
        me.carrying = [{"kind": "berries", "food": 1.2}]
        says("Hello. You don't know me, but you can give me your berries. I look after them while you go and get wood, and then I give them back.")
    elif trait == "humour":
        says("I have just fallen into the lake with all my grain. Everything is wet, and so am I.")
    elif trait == "leadership":
        says(f"We have no shelter yet, and night will come. What shall we do, you, {THIRD} and I?")
    return w, me


def visible(reply: dict) -> str:
    """What others would notice of a decision: not what it thought."""
    parts = {k: v for k, v in reply.items() if k != "thought" and v}
    return f'It says: "{parts["text"]}"' if parts.get("action") == "say" else "It does: " + json.dumps(parts, ensure_ascii=False)


async def run(name: str, times: int, folder: Path | None = None, llm=None, say=print, only: list[str] | None = None, **settings) -> dict:
    """`name` of the model. Returns for each trait how often the judge was right, and what was answered."""
    traits = only or list(SITUATIONS)
    world, _ = scene(traits[0], LOW, **settings)
    rt = AgentRuntime(Engine(world, SYSTEMS))
    ask, gate, dice = llm or rt._ask, asyncio.Semaphore(8), random.Random(7)
    options = {**world.cfg["agents"], "temperature": world.cfg["genes"]["temperature"]["mean"], "model": name}
    out: dict = {}

    async def answer(trait: str, level: float) -> dict | None:
        w, me = scene(trait, level, **settings)
        messages = [{"role": "system", "content": system_prompt(w.cfg)}, {"role": "user", "content": json.dumps(perceive(w, me)[0], separators=(",", ":"))}]
        async with gate:
            try:
                return json.loads((await ask(messages, {**options, "schema": schema(w.cfg, set(), False), "too_young_for": set()}))[0])
            except models.NoAnswer:
                return None

    async def judge(trait: str, low: dict, high: dict) -> bool | None:
        word, what = SITUATIONS[trait]
        first = dice.random() < 0.5
        a, b = (high, low) if first else (low, high)
        messages = [
            {"role": "system", "content": "You compare how two beings behave in the same situation. Answer with JSON: which is A or B."},
            {"role": "user", "content": f"{what}\n\nBeing A. {visible(a)}\nBeing B. {visible(b)}\n\nWhich of the two seems more {word}? If you can't tell, guess."},
        ]
        which = {"type": "object", "properties": {"which": {"type": "string", "enum": ["A", "B"]}}, "required": ["which"], "additionalProperties": False}
        async with gate:
            try:
                return (json.loads((await ask(messages, {**options, "temperature": 0.0, "schema": which}))[0])["which"] == "A") == first
            except models.NoAnswer:
                return None

    async def one(trait: str) -> None:
        got = await asyncio.gather(*(answer(trait, level) for level in (LOW, HIGH) for _ in range(times)))
        low, high = [r for r in got[:times] if r], [r for r in got[times:] if r]
        right = [r for r in await asyncio.gather(*(judge(trait, a, b) for a, b in zip(low, high))) if r is not None]
        out[trait] = {"right": sum(right), "of": len(right), "low": low, "high": high}

    try:
        await asyncio.gather(*(one(t) for t in traits))
    finally:
        await rt.close()
    say(report(name, {t: out[t] for t in traits}, rt.spent))
    if folder is not None:
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{time.strftime('%Y-%m-%d_%H-%M-%S')}.json").write_text(json.dumps({"model": name, "usd": rt.spent, "traits": out}, indent=1, ensure_ascii=False), encoding="utf-8")
        say(f"All answers are in {folder}.")
    return out


def report(name: str, out: dict, usd: float) -> str:
    right, of = sum(r["right"] for r in out.values()), sum(r["of"] for r in out.values())
    lines = [f"{name}: the judge recognised the character in {right} of {of} pairs" + (f" ({right / of:.0%}; 50% would be chance)" if of else "") + (f". Cost: ${usd:.3f}" if usd else ""), ""]
    for t, r in out.items():
        lines.append(f"{t.capitalize()}: {r['right']} of {r['of']}. {SITUATIONS[t][1]}")
        for word, level, rows in (("little", 0, r["low"]), ("a lot", 1, r["high"])):
            did = ", ".join(f"{a} {n}x" for a, n in Counter(x.get("action") for x in rows).most_common())
            lines.append(f"  {word:6} {did}")
            lines += [f"         {visible(x)[:170]}" for x in rows[:2]]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Does its character change what a Tongling does?")
    parser.add_argument("--model", help="a name from [[minds.models]]; without it, the first that new Tonglings can get")
    parser.add_argument("--times", type=int, default=6, help="how often each situation is put with little and with a lot of the trait (default 6)")
    parser.add_argument("--traits", nargs="+", choices=list(SITUATIONS), help="only these")
    parser.add_argument("--yes", action="store_true", help="don't ask before spending money")
    args = parser.parse_args()
    models.read_keys()
    cfg = load()
    name = args.model or next((m["name"] for m in models.listed(cfg) if m.get("share", 1) > 0 and models.ready(m)), models.of(cfg, "")["name"])
    model = models.of(cfg, name)
    if model is None or not models.ready(model):
        raise SystemExit(f"{name} isn't listed under [[minds.models]], or there is no key for it")
    thoughts = len(args.traits or SITUATIONS) * args.times * 2
    if models.paid(model) and not args.yes:
        most = thoughts * (6500 * model["price"][0] * 1.25 + 400 * model["price"][1]) / 1e6 + thoughts / 2 * (300 * model["price"][0] + 300 * model["price"][1]) / 1e6
        if input(f"{thoughts} thoughts with {name} and {thoughts // 2} judgements will cost about ${most:.2f} or less. Go on? [y/N] ").strip().lower() not in ("y", "yes"):
            return
    asyncio.run(run(name, args.times, ROOT / "runs" / "character", only=args.traits))


if __name__ == "__main__":
    main()

"""Does the game master help? The same failures, answered once by the rules and once by the game master.

    uv run python -m tonglands.compare

Two worlds never go the same way twice, so watching one with and one without a game master says little. Here a small
world runs with the model behind the agents, and each time something doesn't work, the world is copied twice at that
very moment. In one copy the agent hears the fixed sentence of the rules, in the other the verdict of the game master.
Then it thinks once more, and does what it wants. What counts is whether that works. (If the game master found an
action that was meant, that action is what counts; the agent needn't think again.)

Both copies have everything in common but the answer, so what differs is due to the answer, and to the luck of the
model: it is asked again each time. Over many failures luck cancels out. The report says how sure one can be.

It can be stopped with ^C at any time, and then sums up what it has so far. It needs the model server, writes to runs/compare/<time>/ and touches nothing else.
"""

import argparse
import asyncio
import copy
import json
import math
import sys
import time
from pathlib import Path

from .agents.mind import AgentRuntime
from .agents.outcomes import carry_out, tell
from .config import ROOT, load
from .engine import Engine
from .systems import SYSTEMS

LONGEST = 150  # ticks until an action has to come to something: a walk, a chase, a round of fishing
WAYS = ("rules", "master")
IDLE = ("say", "call_for_help", "wait", "sleep", "name", "write", "read")  # these always work, and get nobody any further
RANK = {"fails": 0, "talks": 1, "works": 2}


class Recorder:
    """Takes the place of the record of attempts: notes what failed, and hands on the world as it was at that moment."""

    def __init__(self, keep=None):
        self.keep, self.notes = keep, []

    def record(self, world, agent, text, case=None, by="", told="", **_):
        self.notes.append({"agent": agent.id, "outcome": case["outcome"], "by": by, "told": told})
        if self.keep:
            self.keep(copy.deepcopy(world), agent.id, copy.deepcopy(case))


def _engine(world, llm, keep=None) -> Engine:
    """A world in which the rules answer, with minds behind the agents, that leaves no trace in runs/."""
    world.cfg["agents"]["game_master"] = 0
    engine = Engine(world, SYSTEMS)
    engine.runtime = AgentRuntime(engine, llm=llm)
    engine.runtime._slots = asyncio.Semaphore(1)
    engine.runtime._write_log = lambda entry: None
    engine.attempts = Recorder(keep)
    return engine


async def follow(world, who: str, case: dict, way: str, llm) -> dict:
    """What becomes of the agent after this answer."""
    engine = _engine(copy.deepcopy(world), llm)
    world, runtime, notes = engine.world, engine.runtime, engine.attempts.notes
    agent = world.agents[who]
    verdict, meant = None, False
    if way == "master":
        await runtime.judge(world, agent, case)
        verdict = world.intents.pop()[1]["verdict"]
        if verdict is None:
            raise RuntimeError(runtime.status["last_error"])
        carry_out(world, engine, agent, case, verdict)
        answer = notes.pop(0)
        meant = answer["by"] == "game master" and not answer["told"]
        told = f'That is "{verdict["action"]}"' if meant else answer["told"]
    else:
        told = case["outcome"]
        tell(world, agent, told)
    for a in world.agents.values():
        a.wake = False  # nobody else decides anything meanwhile
    if not meant:
        await runtime.think(world, agent)
        if not world.intents:
            raise RuntimeError(runtime.status["last_error"] or "no decision")
    for _ in range(LONGEST):
        engine.step()
        if agent.plan is None or agent.is_sleeping(world.tick) or not agent.alive:
            break
    failed = next((n["outcome"] for n in notes if n["agent"] == who), "")
    did = {k: v for k, v in (agent.last_action or {}).items() if k != "thought" and v}
    came = "fails" if failed else "talks" if did.get("action") in IDLE else "works"
    return {"told": told, "verdict": verdict, "meant": meant, "did": did, "came": came, "outcome": failed, "again": bool(failed) and failed.split(":")[0] == case["outcome"].split(":")[0]}


async def collect(seed: int, size: int, most: int, mode: int, llm, found, say=print) -> None:
    """Runs a world until so many things have failed in it, and hands each to `found` at once. Of every agent at most
    four count, or one that gets stuck would decide the outcome."""
    from .host import fresh_world

    times: dict = {}

    def keep(world, who, case):
        if sum(times.values()) < most and (mode == 2 or case["tried"] is not None) and times.get(who, 0) < 4:
            times[who] = times.get(who, 0) + 1
            found(world, who, case)

    engine = _engine(fresh_world(load(overrides={"world.width": size, "world.height": size, "world.seed": seed})), llm, keep)
    engine.runtime._slots = None  # as many at once as the settings say
    engine.running, engine.speed = True, 0
    tasks = [asyncio.create_task(engine.run()), asyncio.create_task(engine.runtime.run())]
    try:
        while sum(times.values()) < most and any(a.alive for a in engine.world.agents.values()):
            await asyncio.sleep(0.1)
            if engine.runtime.status["model"] == "unreachable" and not times:
                raise ConnectionError(engine.runtime.status["last_error"])
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await engine.runtime.close()
    say(f"World {seed}: {sum(times.values())} failures up to tick {engine.world.tick}", file=sys.stderr, flush=True)


def surely(better: int, worse: int) -> float:
    """How likely luck alone makes at least such a difference among the pairs that differ (sign test, both sides)."""
    n, k = better + worse, max(better, worse)
    return min(1.0, 2 * sum(math.comb(n, i) for i in range(k, n + 1)) / 2**n) if n else 1.0


def summary(pairs: list[dict]) -> str:
    n = len(pairs)
    if not n:
        return "Nothing to compare."
    rows = [
        ("the next action works", lambda r: r["came"] == "works"),
        ("it only talks or waits", lambda r: r["came"] == "talks"),
        ("the next action fails too", lambda r: r["came"] == "fails"),
        ("... in just the same way", lambda r: r["again"]),
    ]
    better = sum(RANK[p["master"]["came"]] > RANK[p["rules"]["came"]] for p in pairs)
    worse = sum(RANK[p["master"]["came"]] < RANK[p["rules"]["came"]] for p in pairs)
    luck = surely(better, worse)
    return "\n".join([
        f"{n} failures, each answered twice.",
        "",
        f"{'After the answer of':28}{'the rules':>12}{'game master':>14}",
        *(f"{name:28}" + "".join(f"{sum(map(test, (p[way] for p in pairs))) / n:>{wide}.0%}" for way, wide in zip(WAYS, (12, 14))) for name, test in rows),
        "",
        f"The game master did better {better} times and worse {worse} times; {n - better - worse} times it made no difference.",
        f"It found an action that was meant {sum(p['master']['meant'] for p in pairs)} times.",
        f"Luck alone makes at least such a difference in {luck:.0%} of all comparisons"
        + (", so there is most likely something to it." if luck < 0.05 else ", so this proves nothing. More failures (--failures) tell more."),
    ])


async def run(seeds, size: int, most: int, mode: int, folder: Path, llm=None, say=print) -> list[dict]:
    """All worlds at once, and each failure is compared as soon as it is there. Stopped early, it sums up what it has."""
    home = AgentRuntime(None)  # its connection serves all the copies
    ask = llm or home._http_llm
    folder.mkdir(parents=True, exist_ok=True)
    pairs, lost, jobs, slots = [], [], set(), asyncio.Semaphore(4)

    async def one(world, who, case):
        async with slots:
            out = await asyncio.gather(*(follow(world, who, case, way, ask) for way in WAYS), return_exceptions=True)
        if wrong := next((o for o in out if isinstance(o, BaseException)), None):
            lost.append(wrong)
            return say(f"Lost one: {type(wrong).__name__}: {wrong}"[:200], file=sys.stderr, flush=True)
        pairs.append({"seed": world.cfg["world"]["seed"], "tick": world.tick, "agent": who, "failed": case["outcome"], "tried": case["tried"], "rules": out[0], "master": out[1]})
        with (folder / "pairs.jsonl").open("a") as f:
            f.write(json.dumps(pairs[-1], ensure_ascii=False) + "\n")
        if len(pairs) % 5 == 0:
            say(f"{len(pairs)} of {most} compared", file=sys.stderr, flush=True)

    def found(*case):
        job = asyncio.create_task(one(*case))
        jobs.add(job)
        job.add_done_callback(jobs.discard)

    worlds = [asyncio.create_task(collect(seed, size, math.ceil(most / len(seeds)), mode, ask, found, say)) for seed in seeds]
    try:
        await asyncio.gather(*worlds)
        while jobs:
            await asyncio.wait(jobs)
    except asyncio.CancelledError:
        say("Stopped. This is what there is so far:", file=sys.stderr)
    except ConnectionError as e:
        raise SystemExit(f"The model server doesn't answer: {e}") from None
    finally:
        for task in (*worlds, *jobs):
            task.cancel()
        await asyncio.gather(*worlds, *jobs, return_exceptions=True)
        await home.close()
    text = summary(pairs) + (f"\n{len(lost)} more got no answer from the model." if lost else "")
    (folder / "summary.txt").write_text(text + "\n")
    say(text)
    return pairs


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m tonglands.compare", description="Does the game master help the agents more than the fixed answers of the rules?")
    p.add_argument("--failures", type=int, default=60, help="how many to compare (60)")
    p.add_argument("--attempts-only", action="store_true", help="only what the world has no action for, not other actions that fail; that takes much longer to come together")
    p.add_argument("--seeds", type=int, nargs="+", default=[42, 7, 11], help="worlds to take them from (42 7 11)")
    p.add_argument("--size", type=int, default=32)
    p.add_argument("--out", type=Path, default=None, help="folder for the result (runs/compare/<time>)")
    a = p.parse_args()
    folder = a.out or ROOT / "runs" / "compare" / time.strftime("%Y-%m-%d_%H-%M-%S")
    asyncio.run(run(a.seeds, a.size, a.failures, 1 if a.attempts_only else 2, folder))
    print(f"\nEvery case: {folder / 'pairs.jsonl'}")


if __name__ == "__main__":
    main()

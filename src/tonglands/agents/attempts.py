"""A permanent record of everything agents try to do that the world doesn't offer, and of every action that fails.

One JSON line for each. What they `try` goes to the file in [agents] attempts_file, actions that failed to failures_file; "" means that nothing is written.
The files lie outside runs/ and are never cleared by a reset, a new world or a restart, so they grow into a data set
across worlds. Each line keeps the agent's thought and its full perception at that moment, because the words alone
rarely show why it tried something. `by` says who answered, the rules or the game master, `told` what the agent heard,
and `verdict` what the game master decided.
"""

import json
import time
from pathlib import Path

from ..config import ROOT
from . import models


class AttemptLog:
    def __init__(self, path: str | Path, model=lambda name="": "", failures: str | Path | None = None):
        self.path, self.failures = (p if not p or Path(p).is_absolute() else ROOT / p for p in (path, failures))
        self.model = model  # returns the name of the model behind the minds
        self.session = time.strftime("%Y-%m-%d_%H-%M-%S")

    def record(self, world, agent, text: str, failed: bool = False, case: dict | None = None, by: str = "rules", told: str = "", verdict: dict | None = None) -> None:
        path = self.failures if failed else self.path
        if not path:
            return
        path = Path(path)
        try:
            perception = json.loads(agent.last_prompt) if agent.last_prompt else None
        except json.JSONDecodeError:
            perception = None
        entry = {
            "time": time.strftime("%Y-%m-%d %H:%M:%S"),
            "session": self.session,
            "model": agent.model if (m := models.of(world.cfg, agent.model)) is None or models.paid(m) else self.model(agent.model),  # a local one tells its full name itself
            "seed": world.cfg["world"]["seed"],
            "tick": world.tick,
            "agent": agent.id,
            "generation": agent.generation,
            "energy": round(agent.energy),
            "text": text,
            "thought": agent.last_thought,
            "perception": perception,
            **({"decision": case["decision"], "outcome": case["outcome"], "by": by, "told": told} if case else {}),
            **({"verdict": verdict} if verdict else {}),
        }
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except OSError as e:  # a full disk must not stop the world
            print(f"Could not write {path}: {e}")

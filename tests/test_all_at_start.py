"""Whoever changes the program while a world waits to be started must not end up with old settings and new code."""

import subprocess
import sys

LOOK = """
import sys
import tonglands.server as server
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.systems import SYSTEMS
ours = lambda: {m for m in sys.modules if m.startswith("tonglands")}
before = ours()
world = server.fresh_world(load(overrides={"world.width": 48, "world.height": 48, "world.seed": 5}))
for a in world.agents.values():
    a.wake = False
engine = Engine(world, SYSTEMS)
for _ in range(150):
    engine.step()
assert not engine.errors, engine.error
print(sorted(ours() - before))
"""


def test_nothing_of_the_program_is_read_only_once_the_world_runs():
    done = subprocess.run([sys.executable, "-c", LOOK], capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr[-800:]
    assert done.stdout.strip() == "[]"

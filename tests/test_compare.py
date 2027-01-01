"""The comparison itself, with a made-up model that does as told: whoever says where to find wood gets it."""

import asyncio
import json

from tonglands.agents.steady import read
from tonglands.compare import run, summary, surely


def model(helps: bool):
    async def llm(messages, options):
        await asyncio.sleep(0)
        asked = read(messages)
        if "wanted" in asked:  # the game master
            return json.dumps({"action": "nothing", "because": "There is ground to dig right here." if helps else "It just is so."}), {}
        told = " ".join(asked["recent"])
        if "right here" in told:
            return json.dumps({"thought": "", "action": "move_to", "target": "N"}), {}
        return json.dumps({"thought": "", "action": "take", "target": "gold"}), {}

    return llm


def compared(tmp_path, helps):
    return asyncio.run(run([42], 32, 12, 2, tmp_path / "out", llm=model(helps), say=lambda *a, **k: None))


def test_it_sees_a_game_master_that_helps(tmp_path):
    pairs = compared(tmp_path, True)
    assert len(pairs) == 12 and all(p["failed"].startswith("take gold: you see nothing like that") for p in pairs)
    assert {p["rules"]["came"] for p in pairs} == {"fails"} and all(p["rules"]["again"] for p in pairs)
    assert sum(p["master"]["came"] == "works" for p in pairs) >= 10
    text = (tmp_path / "out" / "summary.txt").read_text()
    assert "most likely something to it" in text and len((tmp_path / "out" / "pairs.jsonl").read_text().splitlines()) == 12


def test_and_one_that_makes_no_difference(tmp_path):
    pairs = compared(tmp_path, False)
    assert all(p["rules"]["came"] == p["master"]["came"] == "fails" for p in pairs)
    assert "better 0 times and worse 0 times" in summary(pairs) and "proves nothing" in summary(pairs)


def test_luck():
    assert surely(0, 0) == surely(3, 3) == 1.0 and surely(5, 5) == 1.0
    assert 0.03 < surely(1, 7) < 0.08 and surely(0, 10) < 0.01 and surely(2, 9) == surely(9, 2)


def test_stopped_early_it_sums_up_what_it_has(tmp_path):
    async def stop():
        task = asyncio.create_task(run([42, 7], 32, 1000, 2, tmp_path / "out", llm=model(True), say=lambda *a, **k: None))
        while not (tmp_path / "out" / "pairs.jsonl").exists():
            await asyncio.sleep(0.02)
        task.cancel()
        return await task

    pairs = asyncio.run(stop())
    assert 0 < len(pairs) < 60 and f"{len(pairs)} failures, each answered twice" in (tmp_path / "out" / "summary.txt").read_text()

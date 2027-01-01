"""What comes of an action, and who says so.

Every outcome passes through here. What worked is told to the agent at once. What didn't is recorded (attempts.py),
and answered in one of two ways: by the fixed sentences of the rules, or by the game master (master.py), a model that
judges what the agent meant. Which of them is up to [agents] game_master:

    0  the rules answer everything
    1  the game master judges what the world has no action for (`try`, if they have it, and building something unknown)
    2  and every other action that failed

The game master is asked at most once for every thought. While it judges, the agent counts as thinking, so the world
waits for it. If the model can't be reached, the rules answer.
"""

import re

MODES = ("The rules", "A game master, for attempts", "A game master, for attempts and failures")

ACTION = r"move_to|search|take|eat|plant|pour|build|dig|fish|give|trade|steal|attack|say|call_for_help|name|write|read|sleep|reproduce|teach"
_FAILED = re.compile(rf"^(?:{ACTION})\b[^\"]{{0,90}}?: |^you try: |^you go after \S+ for |^you lose sight of |^\S+ is gone$")
_UNKNOWN = re.compile(r"^build: you don't know how to build ([^;]+)")
_TOO_YOUNG = "you are still too small for that"


# What an agent may call an action that isn't among its own yet. Children see what the grown do, and try it.
_OTHERS = re.compile(r"^(?:(?:i|to|will|want to|try to|then)\s+)*(?:ask|tell|show|watch|look|check|see|learn|help|follow|wait|think|remember)\b")
_CALLED = {
    "plant": r"\b(?:plant|sow|bury)(?:ing)?\b.*\bseeds?\b|\bseeds?\b.*\binto the (?:\w+ )?(?:ground|soil|earth)\b|^(?:plant|sow)\b",
    "fish": r"\bfish(?:ing)?\s+(?:in|at|for|with|like)\b|\b(?:catch|grab)\b.*\bfish\b|^fish\b",
    "build": r"\bbuild(?:ing)?\b|\b(?:light|make|start) (?:a|an|the|some) (?:\w+ )?(?:fire|campfire|shelter|house|spear|bow|arrows?|axe|pickaxe)\b",
    "dig": r"\bdig(?:ging)?\b",
    "pour": r"\bpour(?:ing)?\b|\bwater(?:ing)? (?:the|my|our|these|some|p\d|f\d)",
    "attack": r"\b(?:attack|hunt|kill|fight|shoot)(?:ing)?\b",
    "steal": r"\bsteal(?:ing)?\b",
    "trade": r"\b(?:trade|swap|exchange)\b(?! places)",
}


def too_small_to(text: str, young: set) -> str | None:
    """Which action, one it is too young for, it means by what it tries; None if it is none of them."""
    words = text.lower().strip()
    if not young or _OTHERS.match(words):
        return None
    return next((a for a, called in _CALLED.items() if a in young and re.search(called, words)), None)


def failed(text: str) -> bool:
    """The rules begin what didn't work with the action: "take f1: there is nothing on it"."""
    return bool(_FAILED.match(text))


def attempted(text: str, decision: dict) -> str | None:
    """What the agent wanted that the world has no action for, in its own words; None if it was an action that failed."""
    if text.startswith("you try: "):
        return str(decision.get("text") or decision.get("target") or "").strip()
    unknown = _UNKNOWN.match(text)
    return f"build {unknown[1]}" if unknown else None


def tell(world, agent, text: str) -> None:
    """The agent learns of it, and wants to think about it."""
    agent.remember(world.tick, text)
    agent.wake_up("something you did has an outcome")
    agent.idle_since = world.tick


def settle(world, engine, agent, decision: dict) -> None:
    """After an action or a step of a plan: if it has failed, somebody has to answer."""
    text, agent.outcome = agent.outcome, ""
    if not text:
        return
    if agent.human:
        return tell(world, agent, text)
    case = {"decision": {k: v for k, v in decision.items() if v not in ("", None)}, "outcome": text, "tried": attempted(text, decision)}
    if _for_the_master(world, engine, agent, case):
        agent.judged = agent.calls
        agent.thinking, agent.wake = True, False
        engine.cases.append((agent.id, case))
        return
    record(world, engine, agent, case, "rules", text)
    tell(world, agent, text)


def _for_the_master(world, engine, agent, case: dict) -> bool:
    mode = int(world.cfg["agents"]["game_master"])
    if mode < (1 if case["tried"] is not None else 2) or _TOO_YOUNG in case["outcome"]:
        return False
    return agent.judged != agent.calls and engine.runtime is not None and engine.runtime.reachable()


def carry_out(world, engine, agent, case: dict, verdict: dict | None) -> None:
    """What the game master has decided: the action that was meant, which the rules then carry out, or why nothing comes
    of it. Without a verdict, the rules answer as ever."""
    from .actions import allowed_actions, apply_decision
    from .body import not_yet

    outcome, tried, asked = case["outcome"], case["tried"], case["decision"]
    action = str((verdict or {}).get("action") or "nothing")
    do = {k: v for k, v in (verdict or {}).items() if k in ("action", "target", "text", "what", "give", "want") and v}
    same = all(do.get(k) == asked.get(k) for k in ("action", "target", "what", "give", "want"))
    if action in allowed_actions(world.cfg) and action != "try" and action not in not_yet(world, agent) and not same:
        record(world, engine, agent, case, "game master", "", verdict)
        agent.remember(world.tick, f'you try: {tried}. That is "{action}"' if tried is not None else f'{outcome}. What you meant is "{action}"')
        return apply_decision(world, engine, agent, {**do, "thought": agent.last_thought}, thought_before=True)
    why = " ".join(str((verdict or {}).get("because") or "").split())
    if not why or action != "nothing":
        text, by = outcome, "rules"
    else:
        why = why[0].upper() + why[1:]
        why += "" if why[-1] in ".!?" else "."
        # What the rules say is true, so it stays; "Nothing happens" says nothing.
        text, by = (f"you try: {tried}. {why}" if outcome.startswith("you try: ") else f"{outcome}. {why}"), "game master"
    record(world, engine, agent, case, by, text, verdict)
    tell(world, agent, text)


def record(world, engine, agent, case: dict, by: str, told: str, verdict: dict | None = None) -> None:
    if engine is not None and engine.attempts is not None:
        engine.attempts.record(world, agent, case["tried"] if case["tried"] is not None else case["outcome"], failed=case["tried"] is None, case=case, by=by, told=told, verdict=verdict)

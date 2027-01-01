"""The game master: a model that judges what an agent tried, instead of the fixed sentences of the rules.

It doesn't change the world. It says which of the existing actions was meant, and the rules carry that out, or why
nothing comes of it. So it can explain, but not invent: no wood that isn't there, no blow that always lands. When it is
asked and what becomes of its verdict is in outcomes.py; the call itself is made by mind.py, like those of the agents,
to the same model. The agent doesn't pay for it.
"""

import json

from ..materials import Veg
from .body import not_yet, steps, wrap_delta
from .sight import by_day, now

PROMPT = """You are the game master of a small simulated world. A being in it wanted to do something that didn't work: either the world has no action for it, or the action failed. You judge what comes of it.

The beings can do this, and nothing else:
{actions}

You get JSON. wanted: what the being wanted. rules: what the rules of the world say about it, which is always true, also where the perception, which is a little older, says something else. thought: what it was thinking. facts: what is true where it stands. perception: all it perceives.

Answer with JSON in one of two ways:
1. What it wanted is just what one of the actions above does, only in other words or under another name: answer with that action, its target and its text, as the being itself would. Use only ids and names from the perception. Don't do this for an action that has just failed and would fail again, and never choose something else for it because you find that wiser: what it does is up to the being.
2. In all other cases: action is "nothing", and because is one short sentence to the being, saying "you", about why it doesn't work here and now. Take the reason from rules, facts and perception, and never make anything up. Never say that there is no such action if it is one of those above. Only give the reason. No advice, no suggestion what to do instead."""


def question(world, agent, case: dict, rules: str, shapes: dict) -> tuple[list[dict], dict]:
    """The messages for the model, and the format of its answer. `rules` are those for the grown, `shapes` what the
    agent itself can do."""
    actions = rules[rules.index("- move_to:"): rules.index("What you know of the world:") if "What you know of the world:" in rules else rules.index("Distances are in steps")]
    actions = "\n".join(line for line in actions.splitlines() if not line.startswith("- try:"))
    try:
        perception = json.loads(agent.last_prompt)
    except json.JSONDecodeError:
        perception = {}
    wanted = case["tried"] if case["tried"] is not None else " ".join(str(v) for k, v in case["decision"].items() if k != "thought")
    asked = {"wanted": wanted, "rules": case["outcome"], "thought": agent.last_thought, "facts": facts(world, agent), "perception": perception}
    messages = [{"role": "system", "content": PROMPT.format(actions=actions)}, {"role": "user", "content": json.dumps(asked, ensure_ascii=False, separators=(",", ":"))}]
    return messages, answers(shapes)


def answers(shapes: dict) -> dict:
    """Either nothing, or one of the decisions the agent itself could take, but without a thought and without `try`."""
    out = [{
        "type": "object",
        "properties": {"action": {"type": "string", "enum": ["nothing"]}, "because": {"type": "string", "minLength": 8, "maxLength": 200}},
        "required": ["action", "because"],
        "additionalProperties": False,
    }]
    for shape in shapes["anyOf"]:
        properties = {k: v for k, v in shape["properties"].items() if k != "thought"}
        properties["action"] = {"type": "string", "enum": [a for a in properties["action"]["enum"] if a != "try"]}
        if properties["action"]["enum"]:
            out.append({**shape, "properties": properties, "required": [k for k in shape["required"] if k != "thought"]})
    return {"anyOf": out}


def facts(world, agent) -> list[str]:
    """What is true around it, beyond what it perceives: without this, a model makes reasons up."""
    from .actions import _nearest_free
    from ..systems.plants import can_sow

    x, y = agent.x, agent.y
    dim, far = now(world, agent), by_day(world, agent)
    young = sorted(not_yet(world, agent))
    out = [f"it is a child and still too small to {', '.join(young)}; it will be able to once it has grown"] if young else []
    out += [f"it sees {dim} steps far" + (f" in the dark, {far} by day" if dim < far else "")]
    water = float(world.water[y, x])
    if water > world.cfg["water"]["wet_depth"]:
        out.append("it stands in shallow water; nothing can be planted or built under water")
    if can_sow(world, x, y, clear_grass=True):
        out.append("there is free ground where it stands")
    else:
        nearest = _nearest_free(world, agent, fits=lambda w, i, j: can_sow(w, i, j, clear_grass=True))
        out.append("there is no free ground for planting where it stands" + (nearest or " or within 10 steps"))
    here = {Veg.TREE: "a tree", Veg.FRUIT_TREE: "a fruit tree", Veg.BUSH: "a bush", Veg.BERRY: "a berry bush", Veg.GRAIN: "grain", Veg.ROOTS: "roots", Veg.MUSHROOM: "pink mushrooms", Veg.TOADSTOOL: "white mushrooms"}.get(Veg(int(world.veg[y, x])))
    if here:
        out.append(f"{here} grow{'s' if here.startswith('a ') else ''} where it stands")
    if "t1" not in agent.targets:
        out.append("it sees no tree that gives wood")
    beside = [a for a in world.agents.values() if a is not agent and a.alive and steps(*wrap_delta(world, x, y, a.x, a.y)) == 1]
    if beside:
        out.append("right beside it: " + ", ".join(a.id for a in beside))
    return out

"""Minds: one LLM call per thought, through llama-server's OpenAI-compatible API.

Some may think with paid models instead (models.py): each then waits for its own, and what one of them can't do right now
holds up nobody else.

The runtime watches for agents that want to think (woken by a result, a voice, danger
or time passing), waits for a free slot, builds the prompt from the perception at that
moment, asks the model for one decision (JSON constrained by actions.schema), charges
the tokens to the agent's energy and hands the decision to the world, which applies it
on the next tick. The world keeps running while minds think.

Every call is appended to runs/<start time>/calls.jsonl for later analysis.
"""

import asyncio
import contextlib
import json
import random
import time
from collections import Counter, deque
from pathlib import Path

from ..config import ROOT
from . import master, models
from .actions import allowed_actions, finished, meant_for, schema, words_of
from .body import no_use, not_yet, steps, stride, wrap_delta
from .boats import not_here
from .swimming import helpless
from .knowledge import all_of, buildable, forget, in_hours, known, least_needed, lesson_ticks, manual, meet, notice
from .notes import pages, tidy_at_sleep, sleep_messages, sleep_schema
from .names import everybody
from .perception import perceive
from .stakes import at_stake
from .steady import messages as steady_messages
from .system import act_now
from .wire import IN_BROWSER, Rejected, Unreachable, Wire

SYSTEM_PROMPT = (
    "You are a being living in a world. You perceive what is around you and choose one action at a time.\n"
    "Your energy is shown as a number. Thinking costs energy: every word you read and write uses some. "
    "Time costs a little too. Eating food gives energy{at_most}. When your energy runs out, you die. You must survive.\n"
    "Actions:\n"
    "- move_to: target is an id you see (like f1, w1, {being}), one of your places, something in far_away (like h1), "
    "or a direction (N, NE, E, SE, S, SW, W, NW), which takes you {walk_steps} steps. In a direction or far away you stop when something new comes into sight\n"
    "- search: target is what you look for but don't see, such as a tree, water, fish, a being or free ground; you walk around until it comes into sight, up to {search_steps} steps\n"
    "- take: target is a food id, {carcass}a tree id for wood, a water id for water, or what lies on the ground (like axe3 or spear2), such as the things of the dead; you walk there if needed and carry what you take, with some of its seeds\n"
    "- eat: target is something you carry, or a food id; you walk there if needed and keep some of its seeds\n"
    "- put: text is what you put down of what you carry; it comes to lie beside you. To keep it in a shelter, or food in a clay pot, target is its id (like s1 or pot3); "
    "you walk there if needed. Take it out with the same target and text; a pot taken without text is the pot itself\n"
    "- plant: target is seeds, grain, roots, berries or fruit you carry; they then grow in the ground around you\n"
    "- pour: target is a plant, a fire, a being or one of your places; you walk there if needed, fetch water first if you carry none, and pour it on it and around it. It wets the soil and puts out fire\n"
    "- build: what says what you want to build. It needs wood, which you take from trees. What it takes you carry, or it lies within 1 step of you. {buildable}You can also try to build something else\n"
    "- dig: target is a direction, or something to dig towards (like w1). You dig a ditch a few steps long from where you stand; "
    "digging the same place again makes it deeper\n"
    "- fish: at water with fish in it, you fish for a while and catch something or nothing. "
    "target can be the water (like w1); you walk there if needed. You can talk while you fish\n"
    "- give: target is a being's id; text names what you give from what you carry; you walk to them if needed\n"
    "- trade: target is a being's id; give is what you offer from what you carry, want is what you ask for from what they carry. "
    "You walk to them if needed; it happens when you both agree, so answer an offer with the matching trade\n"
    "{steal}{attack}"
    "- say: text is what you say aloud to everyone nearby, in up to 40 words. To speak to one of them, begin with @ and their id: "
    "they are told that you mean them; the others hear it too, but it does not interrupt them\n"
    "- call_for_help: text is what you need, in a few words. It carries {call_reach} steps, much further than talking, and wakes those who sleep; "
    "for {call_time} everybody who sees you sees what you need. With \"fine\" as text you take it back\n"
    "- name: text is a name for the place where you stand; you will always find your way back to it. Others who hear you say the name learn where it is\n"
    "- write: text goes into your notebook for good, while everything else you remember fades. Write important things down: "
    "what works and what doesn't, who helped or harmed you, plans and promises\n"
    "- read: {read}\n"
    "- wait: stay where you are, awake, until something happens or time passes\n"
    "- sleep: about {sleep_ticks} ticks without thinking, longer if you are very tired; how well depends on the place. Only sleep helps against being tired. "
    "Danger wakes you, and so does a voice, unless it speaks to someone else or you are exhausted. Falling asleep, you can tidy your notebook\n"
    "{reproduce}"
    "{teach}"
    "{attempt}"
    "{character}Distances are in steps. N is north.\n"
    "Answer with JSON. thought: always, your reasoning in up to 25 words. {goal}action: one of the actions above. "
    "target: for {with_target}. text: only for {with_text}, otherwise leave it out.\n"
    'Example: {{"thought": "low energy, berries close", {no_goal}"action": "move_to", "target": "f2"}}'
)
GOAL = (
    "goal: in up to 12 words, what you want to achieve in the long run: what to do and what with, with whom or where. It comes back with every thought (your_goal). "
    'Empty ("") keeps it, another one replaces it, "reached" or "none" ends it. '
)
SNARLS = " or a Snarl (like mellow4 or snarl2)"
TEACH = "- teach: target is a being near you, text is a topic you know about, as listed below. You walk to them if needed. A lesson takes {lesson}, in which you both stay close together and awake; meanwhile you can talk, eat and wait. If it is broken off, it goes on from there another time\n"
STEAL = "- steal: target is a being's id; text is what you want from what they carry; you walk to them if needed. It can fail, and then they notice\n"
READ = (
    "look into your notebook; text is what you want to know about, or empty for the latest entries. "
    "Read it from time to time, for example when you wake up or before you decide something important"
)
READ_MORE = (
    "your latest notebook entries and those about what is around you are already in your thoughts, under notebook. "
    "If you have more (notebook_entries), look up the rest; text is what you want to know about"
)
CHARACTER = "you_are_like says what kind of being you are, you_feel how you feel right now. Both show in what you do and in how you talk to others.\n"
REPRODUCE = "- reproduce: have a child with a being close to you. target is its id; you walk to them if needed; it happens when you both choose each other. "
NAMING = "If you agree to somebody's wish for one, you name it: child is one word. "
REPRODUCE_ALONE = (
    "- reproduce: have a child. target empty: alone; or the id of a being close to you: together, if you both choose each other. "
)


def asked_for_child(world, agent) -> bool:
    """Whether somebody's wish for a child with this agent still stands."""
    since = world.tick - world.cfg["life"]["offer_ticks"]
    return any(o.alive and agent.id in o.offers and o.offers[agent.id] >= since for o in world.agents.values() if o is not agent)


def charged_tokens(usage: dict, rules: str) -> int:
    """What a thought costs: everything read and written except the rules, which are the same for
    everybody and grow with every action the world gets. About four characters make a token.
    Paid models have it reckoned for them, by the same measure."""
    if "charged" in usage:
        return int(usage["charged"])
    total = int(usage.get("prompt_tokens", 0)) + int(usage.get("completion_tokens", 0))
    return max(int(usage.get("completion_tokens", 0)), total - len(rules) // 4) if total > len(rules) // 4 else total


def system_prompt(cfg: dict, too_young_for: set = frozenset(), chapters: list | None = None) -> str:
    """The rules: the actions this world allows, without those one is too young for, and what one knows of the world.
    `chapters`: those of the manual one knows (knowledge.py), without them all there are."""
    chapters = all_of(cfg) if chapters is None else chapters
    can = [a for a in allowed_actions(cfg) if a not in too_young_for]
    line = REPRODUCE_ALONE if cfg["life"]["alone"] else REPRODUCE
    attack, steal = cfg["agents"]["attack"], cfg["agents"]["steal"]
    deer = cfg["deer"]["enabled"]
    prey = f"a Mellow{SNARLS if cfg['wolves']['enabled'] else ' (like mellow4)'} to hunt it"
    whom = ", or ".join(["a being's id"] * attack + [prey] * deer)
    line_attack = f"- attack: target is {whom}; you go after them from wherever you are. {'A dead animal is meat: you can take it or eat it. ' * deer}A spear you throw stays where it lands\n" if whom else ""
    rules = SYSTEM_PROMPT.format(
        at_most=f", but you hold {most} at most: when you are full, you can't eat" if (most := int(cfg["agents"]["max_energy"])) > 0 else "",
        character=CHARACTER if cfg["character"]["enabled"] else "",
        goal=GOAL if cfg["goals"]["enabled"] else "", no_goal='"goal": "", ' if cfg["goals"]["enabled"] else "",
        read=READ_MORE if cfg["notes"]["in_mind"] > 0 else READ,
        buildable=buildable(chapters),
        teach=TEACH.format(lesson=in_hours(cfg, lesson_ticks(cfg))) if chapters and int(cfg["agents"]["knowledge"]) else "",
        # No name as an example: a child would be called that.
        being="or the name of a being" if cfg["agents"]["names"] else "A3",
        walk_steps=stride(cfg), search_steps=int(cfg["agents"]["search_steps"]),
        call_reach=int(cfg["agents"]["call_reach"]), call_time=in_hours(cfg, cfg["agents"]["call_ticks"]),
        sleep_ticks=int(cfg["agents"]["sleep_ticks"]), steal=STEAL if steal else "",
        reproduce=line + (NAMING if cfg["agents"]["names"] else "") + "It takes a share of your energy. Who looks young can't have children yet.\n", attack=line_attack, carcass="a dead animal for meat, " if deer else "",
        with_target=", ".join(a for a in ("move_to", "search", "take", "eat", "put", "plant", "pour", "build", "dig", "fish", "give", "trade", "steal", "attack", "reproduce", "teach") if a in can),
        with_text=", ".join(a for a in ("say", "call_for_help", "put", "give", "steal", "name", "write", "read", "teach", "try") if a in can),
        attempt="- try: text is anything else you want to do\n" if "try" in can else "",
    )
    rules = "\n".join(line for line in rules.split("\n") if not line.startswith(tuple(f"- {a}:" for a in too_young_for)))
    # Whether they are dangerous, one has to learn (knowledge.py).
    beasts = ("Mellows and Snarls are animals. " if cfg["wolves"]["enabled"] else "Mellows are animals. ") if deer else ""
    return rules.replace("Distances are in steps.", manual(cfg, chapters) + beasts + "Distances are in steps.", 1)


_RUN_DIR: Path | None = None


def record(name: str, text: str) -> None:
    """Adds to one of the logs. In a browser there is nobody to read them, and they would only fill the memory."""
    if not IN_BROWSER:
        with (run_dir() / name).open("a") as f:
            f.write(text)


def run_dir() -> Path:
    """One folder per server start for logs: runs/<start time>/."""
    global _RUN_DIR
    if _RUN_DIR is None:
        _RUN_DIR = ROOT / "runs" / time.strftime("%Y-%m-%d_%H-%M-%S")
        _RUN_DIR.mkdir(parents=True, exist_ok=True)
    return _RUN_DIR


JUST = 10  # ticks for which somebody is part of a conversation after a word was spoken
ENOUGH = "\n\nI have thought long enough. I decide now.\n"  # the last words of whoever reasons for too long
ROOM = 20  # tokens for them
DENSE = 3.3  # characters a token has at least, on average: what is short enough by this needn't be counted
LOOKS_AGAIN = 15.0  # seconds after which it is seen again whether a local model that was out is back
TRIES_AGAIN, LONGEST = 60.0, 1800.0  # seconds after which one that fails is tried again: the first time, and at most
HELD_FOR = 30.0  # seconds after which a local model is asked again how much it holds: it may have been started anew
FOR_GOOD = ("spent", "refused", "no key", "no provider", "isn't listed")  # why somebody can't think that don't pass by themselves, the first to be told first
REMOTE_AT_ONCE = 16  # questions to paid models; a local one has as many slots as it was started with


class Line:
    """How it goes with one of the models. State: "not yet asked", "online", "error", "busy", "unreachable" or "refused"."""

    def __init__(self):
        self.state, self.until, self.said = "not yet asked", 0.0, ""
        # How often in a row it has failed, whether another one stands in for it, from when on it is tried again, and after how many seconds
        self.fails, self.out, self.again, self.pause = 0, False, 0.0, 0.0
        self.calls, self.judged, self.reports = 0, 0, 0  # thoughts, verdicts as game master, reports of the chronicle
        self.read, self.written, self.usd = 0, 0, 0.0  # tokens, and dollars
        # The most tokens a thought would have needed so far: what it read, its answer and what it wanted to reason, before anything of it
        # had to give way. More than the model holds means that somebody has reasoned for less long or forgotten something.
        self.most, self.holds = 0, None

    def begin_anew(self) -> None:
        self.state, self.said, self.until, self.fails, self.out, self.pause = "not yet asked", "", 0.0, 0, False, 0.0

    def leave_alone(self, seconds: float) -> None:
        self.out, self.again = True, time.monotonic() + seconds


class AgentRuntime:
    def __init__(self, engine, llm=None):
        self.engine = engine
        self.llm = llm or self._ask
        self.claude, self.openai = models.ClaudeFromBrowser() if IN_BROWSER else models.Claude(), models.OpenAI()
        self.lines: dict[str, Line] = {}  # by the name of the model, "" for the first local one
        self.wire = Wire()  # to the local models
        self.served: dict[str, str] = {}  # what the server of a local model says it runs, by the same names as the lines
        self.status = {"model": "not yet asked", "thinking": 0, "calls": 0, "tokens": 0, "judged": 0, "errors": 0, "last_error": "", "avg_seconds": 0.0, "avg_of": 0, "models": [], "usd": 0.0, "switch": True, "dealt": None}
        self.lasted = deque(maxlen=100)  # seconds each of the last thoughts took
        self._remote = asyncio.Semaphore(REMOTE_AT_ONCE)
        self._slots: asyncio.Semaphore | None = None
        self._own_slots: dict[str, asyncio.Semaphore] = {}  # of local models with an address of their own, by that
        self._slot_count = 0
        self._tasks: set = set()
        self._talking: set = set()  # who is thinking as part of a conversation
        self._turns: dict = {}  # agent id -> tick in which it last began a thought, in this world:
        self._turns_of = None
        self._dice = random.Random()
        self._held: dict[str, tuple[float, int | None]] = {}  # address of a local model -> when it was asked, and how many tokens it holds
        self.absent: set[str] = set()  # names of the local models behind whose address nothing runs, when they were asked last
        self.missing = None  # what is still to be done for those whose model isn't there, once the world begins to run: models.replace_missing
        self._settled = None  # the world in which that has been found out
        self._looking: asyncio.Task | None = None  # finding it out
        self.dealt: dict | None = None  # what was said when models were dealt anew, in which world and when
        self._soon = asyncio.Event()  # somebody has had their turn: the next one needn't wait

    async def run(self) -> None:
        while True:
            try:
                self._start_thoughts()
            except Exception as e:  # must go on: without minds the world would wait forever
                self.engine.report(e, "minds")
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._soon.wait(), 0.05)
            self._soon.clear()

    def _start_thoughts(self) -> None:
        """Start a thought for every agent that wants one."""
        world = self.engine.world
        ac = world.cfg["agents"]
        if self._slots is None or self._slot_count != int(ac["slots"]):
            self._slot_count = int(ac["slots"])
            self._slots = asyncio.Semaphore(self._slot_count)
            self._own_slots.clear()
        cases, self.engine.cases[:] = list(self.engine.cases), []
        for agent_id, case in cases:
            if agent := world.agents.get(agent_id):
                task = asyncio.create_task(self.judge(world, agent, case))
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)
        if ac["enabled"] and self.engine.running and not getattr(self.engine, "hold", False) and self._is_settled(world):
            for agent in [a for a in world.agents.values() if not a.human and self._why_not(world, a) is None]:
                if agent.alive and agent.writing_at_sleep and not agent.thinking:
                    agent.writing_at_sleep = False
                    agent.thinking = True
                    task = asyncio.create_task(self.write_at_sleep(world, agent))
                    self._tasks.add(task)
                    task.add_done_callback(self._tasks.discard)
            for agent, talks in self._next_ones(world):
                agent.thinking = True
                agent.wake = False
                self._turns[agent.id] = world.tick
                if talks:
                    self._talking.add(agent.id)
                task = asyncio.create_task(self.think(world, agent, talks))
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)
        self.told()

    def told(self) -> dict:
        """The status as it is right now. A page gets it at once after it has changed something, and while the world is paused nothing
        newer would follow."""
        world = self.engine.world
        self.status["models"], self.status["usd"] = self.report(world), round(self.spent_in(world), 4)
        self.status["dealt"] = {k: self.dealt[k] for k in ("said", "tick")} if self.dealt and self.dealt["of"] is world else None
        self.status["limit"], self.status["world_from"] = world.cfg.get("minds", {}).get("spend_limit"), world.minds_from
        self.status["thinking"] = sum(1 for a in world.agents.values() if a.thinking)
        return self.status

    def _is_settled(self, world) -> bool:
        """Whether they may think. Before the first thoughts in a world it is found out which local models run, if there are others that could
        stand in. Only once somebody presses Play: until then a server can still be started."""
        if self._settled is world:
            self._replace(world)
            return True
        if self.missing:
            self.deal(world, self.missing)
            self.missing = None
        if self._looking is None or self._looking.done():
            had = {m["name"] for a in world.agents.values() if a.alive and not a.human and (m := models.of(world.cfg, a.model)) is not None and m["provider"] == "local"}
            others = {m["name"] for m in models.to_give(world.cfg)}
            if not had or not others or len(had | others) < 2:
                self._settled = world  # there is nothing to choose from
                return True
            self._look(world, settles=True)
        return False

    def _look(self, world, settles: bool = False) -> None:
        """Which local models run, found out beside everything else."""
        async def look():
            await self.knock(world)
            for model in models.listed(world.cfg):
                line = self.line(model["name"])
                if model["name"] in self.absent:
                    line.leave_alone(LOOKS_AGAIN)
                elif line.out and not models.paid(model) and line.state == "online":
                    line.out, line.until = False, 0.0
            if settles:
                self._settled = world

        self._looking = asyncio.create_task(look())
        self._tasks.add(self._looking)
        self._looking.add_done_callback(self._tasks.discard)

    def is_out(self, world, model: dict) -> bool:
        """Whether a model can't think for anybody for longer than a moment."""
        return self.line(model["name"]).out or (models.paid(model) and self.spent_in(world) >= world.cfg["minds"]["spend_limit"])

    def _replace(self, world) -> None:
        """Another model stands in for each that is out, and those that are back get their Tonglings back."""
        now, due = time.monotonic(), False
        for model in models.listed(world.cfg):
            line = self.line(model["name"])
            if line.out and now >= line.again:
                if models.paid(model):  # only a thought can tell; if that fails, it is out again, for longer
                    line.out, line.until = False, 0.0
                else:
                    due = True
        if due and (self._looking is None or self._looking.done()):
            self._look(world)
        models.stand_in(world, self._dice, lambda m: self.is_out(world, m))

    def _had_turn(self, world, agent) -> bool:
        """Whether it has thought in this tick already: a conversation must not go on for ever while the world stands still."""
        if self._turns_of is not world:
            self._turns_of = world
            self._turns.clear()
        return self._turns.get(agent.id) == world.tick

    def _next_ones(self, world) -> list[tuple]:
        """Who begins to think now, and whether as part of a conversation. Those who have nothing to do with one all think at
        the same time. In a conversation it is one after another, in random order, so that each hears what the one before has
        said; whoever spoke last waits until somebody has answered. All of it happens within one tick."""
        ready = [
            a for a in world.agents.values()
            if a.alive and not a.human and a.wake and not a.thinking and not a.ablaze and not helpless(a) and not a.is_sleeping(world.tick)
            and not self._had_turn(world, a) and self._why_not(world, a) is None
        ]
        if not world.cfg["agents"]["take_turns"]:
            return [(a, False) for a in ready]
        reach = int(world.cfg["agents"]["hearing"])
        near = lambda a, b: steps(*wrap_delta(world, a.x, a.y, b.x, b.y)) <= reach
        talk = [a for a in ready if world.tick - a.talked <= JUST]
        out = [(a, False) for a in ready if a not in talk]
        at_it = [a for i in self._talking if (a := world.agents.get(i)) is not None]
        self._dice.shuffle(talk)
        for a in sorted(talk, key=lambda a: not a.heard):
            if any(near(a, b) for b in at_it) or (not a.heard and any(b.heard and b is not a and near(a, b) for b in talk)):
                continue
            at_it.append(a)
            out.append((a, True))
        return out

    def _key(self, name: str) -> str:
        """The first local model is the same with and without its name."""
        cfg = self.engine.world.cfg
        return "" if name == models.of(cfg, "")["name"] else name

    def line(self, name: str = "") -> Line:
        return self.lines.setdefault(self._key(name), Line())

    @property
    def model_name(self) -> str:
        return self.served.get("", "")

    @model_name.setter
    def model_name(self, name: str) -> None:
        self.served[""] = name

    def runs(self, name: str) -> str:
        """What a local model really is, as its server says."""
        return self.served.get(self._key(name), "")

    @property
    def spent(self) -> float:
        """Dollars that count towards the limit in the world that is open."""
        return self.spent_in(self.engine.world)

    def spent_in(self, world) -> float:
        """Each world has the whole limit to itself, and what it has cost is saved with it."""
        return models.cost_of(world)

    def _why_not(self, world, agent) -> str | None:
        """Why it can't think right now; None if it can. The others don't wait for it then."""
        model = models.of(world.cfg, agent.model)
        if model is None:
            return "isn't listed"
        if models.paid(model):
            if not models.ready(model):
                return "no key"
            if self.spent_in(world) >= world.cfg["minds"]["spend_limit"]:
                return "spent"
        line = self.line(agent.model)
        return line.state if time.monotonic() < line.until else None

    def speechless(self, world) -> dict | None:
        """Why nobody in this world can think right now; None if anyone can. "waits": that passes by itself, as when a provider can't be reached.
        Any other reason stays until somebody does something about it. It is no news in a world in which nobody ever could."""
        stays, passes, gone = [], [], False
        for a in world.agents.values():
            if not a.alive or a.human:
                continue
            why, line, model = self._why_not(world, a), self.line(a.model), models.of(world.cfg, a.model)
            if why in FOR_GOOD:
                stays.append((why, a.model))
            elif line.out and model is not None and not models.paid(model):
                gone = True  # a local one that doesn't run: no help to the others, but it may be started again
            elif why != "error" and (why is not None or line.out):  # an answer that makes no sense is one: waiting for a better one could take for ever
                passes.append(a.model)
            else:
                return None
        thought = any(m.get("calls") for m in world.minds.values())
        if stays and not passes:
            if any(not self.is_out(world, m) and self.line(m["name"]).state != "refused" for m in models.to_give(world.cfg)):
                return None  # another model is about to stand in
            why, name = min(stays, key=lambda w: FOR_GOOD.index(w[0]))
            if why not in ("spent", "refused") and not thought:
                return None
            return {"why": why, **({"said": self.line(name).said} if why == "refused" and self.line(name).said else {})}
        if passes:
            return {"why": "waits", **({"said": said} if (said := self.line(passes[0]).said) and models.paid(models.of(world.cfg, passes[0])) else {})}
        return {"why": "waits"} if gone and thought else None

    def thinks(self) -> bool:
        """Whether any model has answered when it was asked last."""
        return any(line.state == "online" for line in self.lines.values())

    def try_again(self) -> None:
        """Somebody wants it to go on: whoever has refused is asked once more."""
        for line in self.lines.values():
            if line.state == "refused":
                line.begin_anew()

    def report(self, world) -> list[dict]:
        """How it goes with each model that is listed or that somebody has: for the viewer."""
        living = [a for a in world.agents.values() if a.alive and not a.human]
        local = models.of(world.cfg, "")["name"]
        names = dict.fromkeys([m["name"] for m in models.listed(world.cfg)] + [a.model or local for a in living] + list(world.minds))
        away = Counter(models.of(world.cfg, a.own_model)["name"] for a in living if a.own_model is not None and models.of(world.cfg, a.own_model))
        out = []
        for name in names:
            model, line = models.of(world.cfg, name), self.line(name)
            state = "isn't listed" if model is None else ("no key" if model["provider"] in models.KEYS else "no provider") if not models.ready(model) else "spent" if models.paid(model) and self.spent_in(world) >= world.cfg["minds"]["spend_limit"] else line.state
            out.append({
                "name": name, "state": state, "said": line.said, "living": sum((a.model or local) == name for a in living), "calls": line.calls, "judged": line.judged, "reports": line.reports, "read": line.read, "written": line.written, "most": line.most, "holds": line.holds,
                "world": {**mine, "usd": round(mine["usd"], 4)} if (mine := world.minds.get(name)) else None,
                "ready": model is not None and models.ready(model), "share": 0 if model is None else model.get("share", 1),
                **({"runs": runs} if model is not None and not models.paid(model) and (runs := self.runs(name)) else {}),
                **({"away": away[name]} if name in away else {}),
                **({"swaps": True} if name in self.absent and self._settled is not world and any(m["name"] not in self.absent for m in models.to_give(world.cfg, self.absent)) else {}),
                "wanted": model is not None and model.get("share", 1) > 0,
                **({"usd": round(line.usd, 4)} if model is not None and models.paid(model) else {}),
            })
        return out

    def _slots_for(self, world, agent) -> asyncio.Semaphore:
        cfg = world.cfg
        model = models.of(cfg, agent.model)
        if model is not None and models.paid(model):
            return self._remote
        url = models.address(cfg, model)
        if url == models.address(cfg, models.of(cfg, "")):
            return self._slots
        return self._own_slots.setdefault(url, asyncio.Semaphore(int(cfg["agents"]["slots"])))

    def deal(self, world, how) -> str:
        """`how`: models.replace_missing, for example. What it says is shown for a while."""
        models.own_again(world)
        said = how(world, self._dice, self.absent)
        self.say(world, said)
        return said

    def say(self, world, said: str) -> None:
        self.dealt = {"said": said, "tick": world.tick, "of": world} if said else None

    async def knock(self, world) -> None:
        """Asks the local servers that somebody has, or could get, whether they are there, and what they run, before the first thought does."""
        local = models.of(world.cfg, "")["name"]
        needed = {name or local for a in world.agents.values() if a.alive and not a.human for name in (a.model, a.own_model or "")}
        for model in models.listed(world.cfg):
            if models.paid(model) or (model["name"] not in needed and not model.get("share", 1) > 0):
                continue
            line = self.line(model["name"])
            self.absent.discard(model["name"])
            try:
                there = await self._local(models.address(world.cfg, model).split("/v1/")[0] + "/v1/models")
                self.served[self._key(model["name"])] = Path(str(there["data"][0]["id"])).name
                line.state = "online"
            except (Rejected, TimeoutError, OSError) as e:
                line.state = "unreachable"
                if isinstance(e, Unreachable):  # nothing is there; one that is slow, or still loads its model, is
                    self.absent.add(model["name"])
            except (KeyError, IndexError, TypeError, ValueError):
                pass  # another kind of server: the first thought will tell
            if line is self.line():
                self.status["model"] = line.state

    def reachable(self) -> bool:
        line = self.line()
        return line.state != "unreachable" and time.monotonic() >= line.until

    def busy(self, world) -> bool:
        """Does some agent still need to think before the world may take its next step?

        Not for those whose model is failing (the world would freeze), and not for
        sleeping or dead agents."""
        return next(self.awaited(world), None) is not None

    def awaited(self, world):
        """The ids of those the world waits for."""
        if not world.cfg["agents"]["enabled"]:
            return
        tick = world.tick
        yield from (
            a.id for a in world.agents.values()
            if a.alive and not a.human and (a.thinking or (a.wake and not self._had_turn(world, a))) and not a.ablaze and not helpless(a) and not a.is_sleeping(tick)
            and self.line(a.model).state not in ("unreachable", "refused") and self._why_not(world, a) is None
        )

    async def think(self, world, agent, talks: bool = False) -> None:
        """One thought. In a conversation (`talks`) what comes of it is done at once, for those whose turn is next."""
        ac, name = world.cfg["agents"], agent.model  # it may be given another one meanwhile
        try:
            async with self._slots_for(world, agent):
                if world is not self.engine.world or not agent.alive:
                    return
                perception, targets = perceive(world, agent)
                agent.targets = targets
                stake = at_stake(world, agent, perception)
                agent.labels = {s["id"]: s["kind"].split(",")[0] for s in perception["seen"] + perception.get("far_away", []) if s["kind"] != "being"}
                if ac["steady_prompts"]:
                    told = steady_messages(agent, perception, everybody(world))
                    perception["recent"] = [line for piece in agent.told for line in piece]  # as it reads them
                else:
                    told = [{"role": "user", "content": json.dumps(perception, separators=(",", ":"))}]
                agent.remember_heard(world.tick)
                agent.reading.clear()
                agent.wake_reasons.clear()
                meet(world, agent, perception)
                messages, may, holds = await self._make_room(world, agent, told, models.reasoning(models.of(world.cfg, name), bool(stake)))
                if world is not self.engine.world or not agent.alive:
                    return
                young, chapters = no_use(world, agent) | not_here(world, agent), known(world.cfg, agent)
                t0 = time.perf_counter()
                text, usage = await self.llm(messages, {**ac, "temperature": agent.gene(world, "temperature"), "schema": schema(world.cfg, young, asked_for_child(world, agent), chapters), "model": name, "too_young_for": not_yet(world, agent), "reasoning": may})
                seconds = time.perf_counter() - t0
            reasoning = usage.pop("reasoning", "")  # only local models tell what they reasoned
            decision = finished(json.loads(text))
            tokens = int(usage.get("prompt_tokens", 0)) + int(usage.get("completion_tokens", 0))
            if world is not self.engine.world:
                return
            paid = charged_tokens(usage, messages[0]["content"])
            agent.energy -= paid * ac["energy_per_token"]
            agent.tokens_used += tokens
            agent.last_tokens = paid or agent.last_tokens
            agent.calls += 1
            needed = int(usage.get("prompt_tokens", 0)) + int(ac["max_tokens"]) + (may + ROOM if may else 0)
            agent.fills = round(needed / holds, 3) if holds and agent.model == name else None
            line = self.line(name)
            line.most = max(line.most, needed)
            agent.last_prompt = json.dumps(perception, indent=1)
            agent.last_reply = text
            agent.reasoned, agent.stake = reasoning, stake
            if talks and self.engine.running:
                act_now(world, self.engine, agent, decision)
            else:
                world.intents.append((agent.id, decision))
                self._heard_early(world, agent, decision)
            if getattr(self.engine, "chronicler", None) is not None:
                self.engine.chronicler.note(world.tick, agent.id, decision)
            self._count(tokens, seconds, name)
            visitor = next((a.id for a in world.agents.values() if a.human and a.alive), None)
            self._write_log({**({"visitor": visitor} if visitor else {}), "tick": world.tick, "agent": agent.id, **({"model": name} if name else {}), "prompt": perception, **({"at_stake": stake} if stake else {}), **({"reasoning": reasoning} if reasoning else {}), "reply": decision, "usage": usage, "seconds": round(seconds, 3)})
        except asyncio.CancelledError:
            raise
        except models.NoAnswer as e:  # asked again, it would cost as much and hardly say more
            self._note(e, name)
            if world is self.engine.world:
                world.intents.append((agent.id, {"thought": "", "action": "wait"}))
        except Exception as e:
            self._failed(e, name)
            agent.wake = True  # try again later
            self._turns.pop(agent.id, None)
        finally:
            agent.thinking = False
            self._talking.discard(agent.id)
            self._soon.set()

    def _heard_early(self, world, agent, decision: dict) -> None:
        """It speaks at the next tick, when all have decided, and the others hear it then. But whoever watches needn't wait for the slowest."""
        try:
            if words := words_of(world, agent, decision):
                self.engine.will_say(agent.id, *words, meant_for(world, agent, words[1]) if words[0] == "said" else [])
        except Exception as e:  # only for show: the thought counts all the same
            self.engine.report(e, f"words of {agent.id}")

    async def judge(self, world, agent, case: dict) -> None:
        """The game master looks at what the agent tried (master.py). The world gets the verdict on its next tick;
        without one, the rules answer."""
        ac, verdict = world.cfg["agents"], None
        try:
            async with self._slots:
                if world is not self.engine.world:
                    return
                # It knows all actions there are, also those the agent is too young for, but can only choose from the agent's.
                messages, answers = master.question(world, agent, case, system_prompt(world.cfg), schema(world.cfg, no_use(world, agent) | not_here(world, agent)))
                text, usage = await self.llm(messages, {**ac, "temperature": 0.2, "schema": answers})
            verdict = json.loads(text)
            self._count(int(usage.get("prompt_tokens", 0)) + int(usage.get("completion_tokens", 0)))
            self.status["judged"] += 1
        except asyncio.CancelledError:
            raise
        except Exception as e:
            self._failed(e)
        finally:
            agent.thinking = False
        if world is self.engine.world:
            world.intents.append((agent.id, {"case": case, "verdict": verdict}))

    async def write_at_sleep(self, world, agent) -> None:
        """The extra thought on falling asleep. The world goes on meanwhile; if something wakes the
        agent, its next thought waits for this one. If it fails, the next sleep tries again."""
        ac, name = world.cfg["agents"], agent.model
        try:
            async with self._slots_for(world, agent):
                if world is not self.engine.world or not agent.alive:
                    return
                seen = agent.new_memories
                options = {**ac, "temperature": 0.4, "max_tokens": 400, "schema": sleep_schema(world.cfg), "model": name}
                t0 = time.perf_counter()
                gone_through = pages(world, agent)
                messages = sleep_messages(world, agent)
                text, usage = await self.llm(messages, options)
                seconds = time.perf_counter() - t0
            if world is not self.engine.world or not agent.alive:
                return
            added, crossed = tidy_at_sleep(world, agent, text, gone_through)
            agent.new_memories = max(0, agent.new_memories - seen - bool(added or crossed))
            tokens = int(usage.get("prompt_tokens", 0)) + int(usage.get("completion_tokens", 0))
            agent.energy -= charged_tokens(usage, messages[0]["content"]) * ac["energy_per_token"]
            agent.tokens_used += tokens
            for entry in added:
                self.engine.emit("wrote", agent=agent.id, x=agent.x, y=agent.y, text=entry, asleep=True)
            for entry in crossed:
                self.engine.emit("crossed_out", agent=agent.id, x=agent.x, y=agent.y, text=entry)
            self._count(tokens, seconds, name)
        except asyncio.CancelledError:
            raise
        except models.NoAnswer as e:
            self._note(e, name)
        except Exception as e:
            self._failed(e, name)
        finally:
            agent.thinking = False

    def _note(self, e: Exception, name: str) -> None:
        self.status["errors"] += 1
        self.status["last_error"] = self.line(name).said = f"{type(e).__name__}: {e}"[:200]

    def _failed(self, e: Exception, name: str = "") -> None:
        """Model server down, bad JSON, timeout: note it and pause before asking this model again."""
        self._note(e, name)
        line = self.line(name)
        if (what := models.trouble(e)) is not None:
            line.state, pause, line.said = what
        else:
            line.state, pause = "unreachable" if isinstance(e, (Rejected, TimeoutError, OSError)) else "error", 3.0
        now = time.monotonic()
        if now >= line.until:  # not each of those who asked at the same time
            line.fails += 1
        line.until = now + pause
        if isinstance(e, Unreachable):  # nothing runs there
            line.leave_alone(LOOKS_AGAIN)
        elif not line.out and (line.state == "refused" or (line.fails > 1 and line.state in ("unreachable", "busy"))):
            line.pause = min(LONGEST, max(TRIES_AGAIN, 2 * line.pause))
            line.leave_alone(line.pause)
        if line is self.line():
            self.status["model"] = line.state

    async def holds(self, name: str) -> int | None:
        """How many tokens a local model can have before it at once, what it reads and what it writes together: its llama-server knows
        (-c divided by -np). None if it doesn't say, and for paid ones, which hold far more than there is to know here."""
        cfg = self.engine.world.cfg
        model = models.of(cfg, name)
        if self.llm != self._ask or model is None or models.paid(model):
            return None
        url = models.address(cfg, model).split("/v1/")[0]
        when, room = self._held.get(url, (-HELD_FOR, None))
        if time.monotonic() - when >= HELD_FOR:
            try:
                room = int((await self._local(url + "/props"))["default_generation_settings"]["n_ctx"]) or None
            except Exception:  # another kind of server, or none at all: then the thought itself will say so
                room = None
            self._held[url] = (time.monotonic(), room)
        return room

    async def _length(self, name: str, messages: list[dict]) -> int:
        """Tokens of all of it, counted by the server; if it can't, by rule of thumb."""
        url = models.address(self.engine.world.cfg, models.of(self.engine.world.cfg, name)).split("/v1/")[0]
        try:
            prompt = (await self._local(url + "/apply-template", {"messages": messages}))["prompt"]
            return len((await self._local(url + "/tokenize", {"content": prompt, "add_special": True, "parse_special": True}))["tokens"])
        except Exception:
            return int(sum(len(m["content"]) for m in messages) / models.CHARS_PER_TOKEN)

    async def _local(self, url: str, body: dict | None = None) -> dict:
        return await self.wire.ask(url, body, timeout=5)

    async def _make_room(self, world, agent, told: list[dict], reasoning: int) -> tuple[list[dict], int, int | None]:
        """The rules with what it knows, and what it perceives, so that they and its answer fit into its model. How long it reasons gives
        way first; if it is still too much, it forgets what it has needed least. Returns the messages, how long it can reason, and how
        much the model holds."""
        rules = lambda: [{"role": "system", "content": system_prompt(world.cfg, no_use(world, agent), known(world.cfg, agent))}, *told]
        messages, holds, answer, gone = rules(), await self.holds(agent.model), int(world.cfg["agents"]["max_tokens"]), []
        line, wanted = self.line(agent.model), answer + (reasoning + ROOM if reasoning else 0)
        line.holds = holds
        while holds is not None:
            if sum(len(m["content"]) for m in messages) / DENSE + answer + reasoning + ROOM <= holds:
                break
            long = await self._length(agent.model, messages)
            line.most = max(line.most, long + wanted)
            left = holds - answer - long
            if left >= 0:
                reasoning = min(reasoning, left - ROOM) if left > 2 * ROOM else 0
                break
            chapter = least_needed(world, agent)
            if chapter is None:
                raise ValueError(f"a thought is {-left} tokens too long for this model, which holds {holds}: start its llama-server with a larger -c")
            forget(world, self.engine, agent, chapter)
            gone.append(chapter)
            messages = rules()
        notice(world, agent, gone)
        return messages, reasoning, holds

    async def _ask(self, messages, ac) -> tuple[str, dict]:
        """The model that is meant, or the local one."""
        world, name = self.engine.world, ac.get("model", "")  # whatever world is open once the answer is here
        cfg = world.cfg
        model = models.of(cfg, name)
        if model is None or not models.paid(model):
            return await self._http_llm(messages, ac, name)
        # One schema for everybody of an age, as a new one takes them time to get used to. What else differs from one being to
        # the next, such as what it knows, the rules it reads say, and the world sees to it.
        wanted = schema(cfg, ac["too_young_for"], True) if "too_young_for" in ac else ac["schema"]
        line = self.line(name)
        try:
            text, usage = await models.provider(self, model).ask(model, messages, wanted, float(ac["think_timeout"]))
        except models.NoAnswer as e:
            models.pay(world, line, name, e.usage)
            raise
        models.pay(world, line, name, usage)
        line.state, line.said = "online", ""
        return text, usage

    async def _http_llm(self, messages, ac, name: str = "") -> tuple[str, dict]:
        """A local model; each may have a server of its own."""
        world = self.engine.world  # whatever world is open once the answer is here
        cfg = world.cfg
        model = models.of(cfg, name)
        url = (model or {}).get("url") or ac["llm_url"]
        reasoning = int(ac.get("reasoning", 0))
        body = {
            "messages": messages,
            "response_format": {"type": "json_schema", "json_schema": {"name": "decision", "schema": ac.get("schema") or schema(self.engine.world.cfg)}},
            "temperature": ac["temperature"],
            "max_tokens": int(ac["max_tokens"]) + (reasoning + ROOM if reasoning else 0),  # what it may reason doesn't take away from its answer
            # Also with a server that was started with "--reasoning off". Whoever hasn't finished by then is told to decide.
            **({"chat_template_kwargs": {"enable_thinking": True}, "reasoning_budget_tokens": reasoning, "reasoning_budget_message": ENOUGH} if reasoning else {}),
            **({"model": model["model"]} if model and model.get("model") else {}),  # for a server that has several
        }
        data = await self.wire.ask(url, body, timeout=float(ac["think_timeout"]) + reasoning / models.SLOWEST)
        line = self.line(name)
        line.state, line.said = "online", ""
        if line is self.line():
            self.status["model"] = "online"
        self.served[self._key(name)] = Path(str(data.get("model", ""))).name
        message, usage = data["choices"][0]["message"], data.get("usage", {})
        models.pay(world, line, name, usage)
        if reasoning and (reasoned := (message.get("reasoning_content") or "").strip()):
            usage = {**usage, "reasoning": reasoned}
        return message["content"], usage

    def _count(self, tokens: int, seconds: float | None = None, name: str = "") -> None:
        s, line, mine = self.status, self.line(name), models.tally(self.engine.world, name)
        line.fails, line.out, line.pause = 0, False, 0.0
        if seconds is None:  # a verdict of the game master is nobody's thought
            line.judged += 1
            mine["judged"] += 1
        else:
            line.calls += 1
            mine["calls"] += 1
        s["calls"] += 1
        s["tokens"] += tokens
        if seconds is not None:
            self.lasted.append(seconds)
            s["avg_seconds"], s["avg_of"] = round(sum(self.lasted) / len(self.lasted), 2), len(self.lasted)

    def _write_log(self, entry: dict) -> None:
        record("calls.jsonl", json.dumps(entry) + "\n")

    async def close(self) -> None:
        for task in list(self._tasks):
            task.cancel()
        await self.claude.close()
        await self.openai.close()
        await self.wire.close()

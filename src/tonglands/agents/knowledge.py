"""What one can know of the world: a manual in chapters, of which everybody knows only a part.

What there is, how one gets it, what can be made of it and what that is good for. The numbers come from the settings,
so that a chapter never promises what the world doesn't keep. With [agents] knowledge = 0 everybody knows everything.
With 1 the founders know a few chapters each, all of them between them, and newborns none. One learns the rest

    from somebody who teaches it (the action `teach`),
    by watching often enough how others do it from close by,
    or by doing it: nothing is forbidden to those who don't know it, they just haven't heard that it is possible.

What nobody passes on dies with the last one who knew it, until somebody finds it out again.
"""

import re

import numpy as np

from ..systems.monster import LOOKS
from ..systems.plants import WOOD_SHARE
from . import hearts
from .body import cold_costs, looks, maturity, steps, wrap_delta

MODES = ("Everything", "A part, and the rest from each other")


def in_hours(cfg, ticks: float) -> str:
    h = ticks / cfg["time"]["day_ticks"] * 24
    if h < 1.5:
        return "an hour" if h > 0.6 else "a moment"
    return f"{round(h)} hours" if h < 36 else f"{h / 24:.0f} days"


def _sleep_in_it(tc: dict) -> str:
    open_ = max(tc["sleep_wild"], tc["sleep_needed"])
    if not tc["enabled"] or not 0 < tc["sleep_sheltered"] < open_:
        return ""
    gives = f" and gains about {tc['night_sheltered']:.0f} energy" if tc["night_sheltered"] > 0 else ""
    cost = f"; a night in the open costs about {-tc['night_wild']:.0f} energy" if tc["night_wild"] < 0 else ""
    return f"Whoever sleeps in it is rested after {tc['sleep_sheltered']:.0f} hours instead of {open_:.0f}{gives}{cost}. "


def _shelters(cfg) -> str:
    sc, ac, tc = cfg["shelter"], cfg["agents"], cfg["tiredness"]
    return (
        f"Cold costs energy: whenever it feels like less than {ac['cold_below']:.0f} degrees, the more the colder. Nights feel up to {ac['night_chill']:.0f} degrees colder, rain {ac['rain_chill']:.0f}. "
        f"A shelter is built of wood and stands where you are. It takes about {sc['wood_needed']} wood in all, and several can build on it. It needs fairly flat ground. "
        f"Everyone within 1 step of a complete one feels {sc['warmth']:.0f} degrees warmer and stays dry; half a shelter helps half as much. "
        "It keeps the rain off a campfire within 1 step just as well, which would go out in the open. "
        + _sleep_in_it(tc)
        + f"It has room for {sc['store_food']:.0f} food, {sc['store_wood']:.0f} wood, seeds and tools. Food keeps {'twice' if sc['store_keeps'] == 2 else f"about {sc['store_keeps']:.0f} times"} as long in it as in your hands. Anyone can take from it. "
        f"It falls apart within about {in_hours(cfg, 1 / sc['wear'])}, and what is in it then lies on the ground; more wood repairs it."
    )


def _houses(cfg) -> str:
    hc = cfg["house"]
    sleeps = f"whoever sleeps in it is rested after {hc['sleep']:.0f} hours and gains about {hc['night']:.0f} energy; " if cfg["tiredness"]["enabled"] else ""
    return (
        f"A house takes {hc['wood']} wood, {hc['clay']} clay and {hc['stone']} stone, in any order; several can build on it. On a complete shelter (as target, like s1) it takes {min(hc['wood'], hc['shelter_saves'])} wood less. "
        f"It is a better shelter: {hc['warmth']:.0f} degrees warmer; {sleeps}it has room for {hc['store_food']:.0f} food, which keeps {hc['store_keeps']:.0f} times as long as in your hands. "
        f"It lasts about {hc['lasts']:.0f} times as long, and wildfire harms it far less. The better the builder, the better it is. Wood, clay or stone repairs it. "
        "Houses side by side grow together, but each needs a side without a house, or nobody can get in."
    )


def _stumps(cfg) -> str:
    """What becomes of a felled tree. When it is grown again only by and large: that depends on warmth, water and soil."""
    share, tree = cfg["plants"]["stump_sprouts"], cfg["species"]["tree"]
    if share < 0.05:
        return "A felled one is gone for good, and new ones come up only slowly, near other trees."
    years = 2.0 / (tree["grow"] * cfg["plants"]["growth_speed"] * cfg["time"]["day_ticks"] * max(1.0, cfg["year"]["days"]))  # about half as fast as at best
    which = "Felled ones" if share > 0.95 else f"About {round(10 * share)} of 10 felled ones"
    return f"{which} sprout again, if nothing is made there, grown in {max(1, round(years))} years. New trees come up rarely, near others."


def _wood(cfg) -> str:
    return (
        f"A full-grown tree gives up to {round(1 / WOOD_SHARE)} wood; a fruit tree too, if text is \"wood\" (\"1 wood\": one piece), but then bears nothing until grown back. By hand you break off {cfg['agents']['wood_by_hand']}, more with practice, never the last one. "
        "With an axe you fell it and get it all. What is left grows back within days. "
        + _stumps(cfg)
    )


def _metal(cfg) -> str:
    ac = cfg["axe"]
    return (
        f"Metal lies in reddish rock that shows here and there on the ground (m1 when you see some). Dig there: each time you get 1 metal, up to {cfg['ground']['max_depth']} layers deep, and often there is more beside it, hidden under the soil. You can carry {ac['carry_metal']}. "
        f"An axe is built of {ac['metal']} metal and {ac['wood']} wood, wherever you are. It fells about {ac['lasts']} trees, then it breaks. You can carry one."
    )


def _stone(cfg) -> str:
    pc = cfg["pickaxe"]
    return (
        f"Stone is what bare grey rock is made of (r1 when you see some); it also lies under the soil. It is too hard to dig in, but with a pickaxe you break it out: dig there, and each time you get {pc['stone_per_layer']} stone, up to {cfg['ground']['max_depth']} layers deep. You can carry {pc['carry_stone']}. Stone doesn't burn or rot. "
        f"A pickaxe is built of {pc['metal']} metal and {pc['wood']} wood, wherever you are; metal lies in reddish rock (m1). After about {pc['lasts']} times it breaks. You can carry one."
    )


def _fire(cfg) -> str:
    cc, tc = cfg["campfire"], cfg["tiredness"]
    return (
        f"A campfire is built with 1 wood or more and lit next to you, on fairly flat ground. It makes everyone within {cc['reach']} steps feel up to {cc['warmth']:.0f} degrees warmer, and by night it lights up what is around it. "
        + (f"Whoever sleeps within 1 step of it is rested after {tc['sleep_needed']:.0f} hours instead of {tc['sleep_wild']:.0f}, and the night costs {f'about {-tc["night_fire"]:.0f}' if tc['night_fire'] < 0 else 'no'} energy. " if tc["enabled"] and tc["sleep_wild"] > tc["sleep_needed"] else "")
        + f"Each piece of wood burns for about {in_hours(cfg, cc['ticks_per_wood'])}; it holds {round(cc['max_ticks'] / cc['ticks_per_wood'])}. Build it again to put more wood on. "
        f"Rain makes it wet, and after about {in_hours(cfg, cc['wet_after'])} in the open it goes out; within 1 step of a good shelter it stays dry. "
        f"The wood that is left stays there: once it has dried, about {in_hours(cfg, (1 - cc['light_below']) * cc['dry_after'])} after the rain, build a campfire there to light it again, even without wood of your own. Where the rain has made the ground wet, no fire can be lit until it has dried. "
        + (f"Snarls stay {cfg['wolves']['fire_reach']:.0f} steps away from it. " if cfg["wolves"]["enabled"] else "")
        + "Unwatched, it can set dry grass alight. Such a fire spreads from plant to plant, but not across water or bare ground, and water poured on it puts it out."
    )


def _mushrooms(cfg) -> str:
    sc, ac = cfg["species"], cfg["agents"]
    return (
        f"Two kinds of mushrooms grow beside trees, most of them after rain. The pink ones, shaped like a bell, are good to eat, up to {sc['mushroom']['food_max']} food in one place. "
        f"The white ones with red dots are poisonous: whoever eats them gets sick and loses up to {ac['poison'] * min(ac['meal'], 1.0):.0f} energy at once, which can kill. "
        f"Both are gone after about {in_hours(cfg, sc['mushroom']['life'])}, and nobody can plant them."
    )


def _pottery(cfg) -> str:
    """How a pot is made. What one needs it for, others know: see _winter."""
    pc, sc = cfg["pot"], cfg["skills"]
    return (
        f"Clay lies bare beside water (k1 when you see some): dig there, you can carry {pc['carry_clay']}. A pot is built of {pc['clay']} clay beside a burning campfire, within {in_hours(cfg, pc['ticks'])}; about {round(10 * sc['pot_chance'])} of 10 hold, more with practice. "
        f"It has room for {pc['room']:.0f} food, which keeps about {pc['keeps']:.0f} times as long in it as in your hands, longer in one made by a master. You can carry one; put it down and make more. Anyone can take from it."
    )


def _winter(cfg) -> str:
    """Why one needs supplies. How a pot is made, others know: see _pottery."""
    long, sc = round(cfg["year"]["days"]), cfg["spoiling"]
    days = lambda kind: f"{sc[kind]:.0f} days"
    keeps = (
        f"Food goes bad: half of it is gone after {days('fish')} for fish and meat, {days('berries')} for berries, {days('fruit')} for fruit, {days('roots')} for roots, {days('grain')} for grain. In the cold it keeps longer, and longest in clay pots, which some beings know how to make. "
        if sc["enabled"] else ""
    )
    out, inside = (round(winter_day(cfg, w), -2) for w in (0.0, cfg["shelter"]["warmth"]))
    cold = f"In its coldest days the cold costs about {out:.0f} energy a day outdoors, and {'hardly any' if inside < 0.15 * out else f'about {inside:.0f}'} in a solid shelter. " if out >= 100 else ""
    if cfg["deer"]["enabled"] and cfg["deer"]["thin_in_winter"] >= 0.2:
        cold += f"Mellows get thin too: by the end of winter they give only about {1 - cfg['deer']['thin_in_winter']:.0%} of their meat. "
    return (
        f"The year has {long} days: spring, summer, autumn and winter, {long / 4:.0f} each. In winter nothing grows, and whatever hangs on plants falls and rots; only roots keep in the ground. Still water freezes and snow falls. {cold}"
        f"For about {bare_days(cfg):.0f} days there is hardly anything to eat but what was stored before, and it takes a while until something is ripe again. Whoever has no supplies by then may starve. {keeps}"
        "You always know how many days it is until winter; the others don't."
    )


def winter_day(cfg: dict, warmer: float) -> float:
    """Energy the cold takes in a day of midwinter on low ground, where something makes it feel that much warmer."""
    cc, ac = cfg["climate"], cfg["agents"]
    hours = 2 * np.pi * np.arange(24) / 24  # from midnight, when it is coldest
    felt = cc["base_temp"] - cfg["year"]["colder"] - cc["day_amplitude"] * np.cos(hours) - ac["night_chill"] * np.maximum(0.0, np.cos(hours)) + warmer
    return float(np.mean([cold_costs(ac, f) for f in felt])) * cfg["time"]["day_ticks"]


def bare_days(cfg: dict) -> float:
    """How many days of the year nothing hangs on the plants: as long as most of their leaves are gone, on low ground."""
    yc = cfg["year"]
    at = (cfg["climate"]["base_temp"] - (yc["bare_below"] + yc["leaves_above"]) / 2) / max(1e-6, yc["colder"])  # share of the cold it takes
    return yc["days"] * float(np.arccos(np.clip(2 * at - 1, -1, 1))) / np.pi


def _farming(cfg) -> str:
    pc, sc = cfg["plants"], cfg["skills"]
    faster, more = 1 + pc["tended_growth"] * sc["care"], 1 + pc["tended_yield"] * sc["care"]
    return (
        f"Whoever eats or takes berries, fruit, grain or roots keeps some seeds. Planted ones grow about {faster:.0f} times as fast as wild ones, bear about {more:.0f} times as much, again and again: a field feeds you where you live. "
        f"About {round(10 * sc['sprout'])} of 10 come up, more with practice. They need warmth, light and moist soil: pour water on dry soil or lead it there by a ditch. "
        "In a hollow the soil is moister than higher up: plants grow faster and bear more. "
        + (f"Grain gives {cfg['agents']['grain_fills']:g} times the energy of other food and keeps longest. " if cfg["agents"]["grain_fills"] > 1 else "")
        + "Grain and berries grow almost anywhere, roots need wet ground, fruit trees take longest. "
        "Soil harvested every day gets poor and bears up to 25% less; left alone, it recovers within days."
        + (" Mellows eat from fields." if cfg["deer"]["enabled"] else "")
    )


def _water(cfg) -> str:
    return (
        f"A ditch leads water: dig from the water towards where you need it, or from there towards the water. Water flows into what lies lower. It wets the soil up to {cfg['ground']['reach']} steps beside it, so that plants there grow. "
        f"You can dig {cfg['ground']['max_depth']} layers deep, by digging the same place again. Fire doesn't cross a ditch. "
        "Water in the soil slowly moves to lower ground: hollows stay moist the longest, slopes dry out first, and a ditch draws water from the slope above it. "
        "Water can be carried as well: take some and pour it out on plants or on a fire. You can swim across deep water, empty-handed."
    )


def _structures(cfg) -> str:
    return (
        "A wall is built from where you stand in the direction you name as target, one step for each piece of wood. Nobody can walk through it, and it can't stand on steep slopes. "
        f"It lasts about {in_hours(cfg, 1 / cfg['structures']['wear'])}. Anyone can take it apart again for the wood (take)."
    )


def _spears(cfg) -> str:
    sc = cfg["spear"]
    animals = "" if cfg["agents"]["attack"] and sc["on_beings"] else "animals "
    return (
        f"A spear takes {int(sc['wood'])} wood: carrying one, you attack {animals}from up to {int(sc['range'])} steps away, and hit {sc['damage']:.1f} times as hard. The closer you are, the better you aim. "
        f"One you have thrown you pick up when you pass within 1 step. You can carry {int(sc['max'])}."
    )


def _bows(cfg) -> str:
    bc = cfg["bow"]
    animals = "" if cfg["agents"]["attack"] and bc["on_beings"] else "animals "
    unseen = ", before Mellows notice you" if cfg["deer"]["enabled"] and bc["range"] > cfg["deer"]["notice"] else ""
    return (
        f"A bow takes {int(bc['wood'])} wood, and {int(bc['arrow_wood'])} wood makes {int(bc['arrows'])} arrows. With both you attack {animals}from up to {int(bc['range'])} steps away{unseen}, "
        f"but hit {'no harder than' if bc['damage'] == 1 else f'{bc["damage"]:.1f} times as hard as'} with bare hands. The closer, the better you aim. Arrows are lost. You can carry {int(bc['carry_arrows'])}. Both are made with build and shot with attack."
    )


def meals(cfg, food: float) -> str:
    """As how many meals somebody eats that much food."""
    many = max(1, round(food / cfg["agents"]["meal"]))
    return "1 meal" if many == 1 else f"{many} meals"


def _hunting(cfg) -> str:
    dc, ac = cfg["deer"], cfg["agents"]
    blows = int(np.ceil(dc["health"] / ac["attack_damage"] - 1e-6))
    return (
        f"Mellows are gentle animals that graze and live in herds. A dead one gives up to {meals(cfg, dc['food'])} of meat, more than one can carry: enough for several. It rots after about {in_hours(cfg, dc['rots_after'])}. "
        f"With bare hands it takes {blows} hits. Mellows notice you from about {dc['notice']:.0f} steps, at night while they rest only from half as far. They run faster than you, but not for long: after about {dc['breath']:.0f} steps they are out of breath, sooner if several go after them. "
        "They have few young. If all are killed, there are no more."
    )


def _fishing(cfg) -> str:
    low, high = cfg["agents"]["fish_size"]
    return (
        f"Fish live where the water is deeper than at the edge. You fish from the shore, for {in_hours(cfg, cfg['agents']['fish_ticks'])} at a time, and need no tool. In water full of fish about {round(10 * cfg['skills']['fish_chance'])} of 10 tries bring {low} to {high} food, more with practice. "
        "The more are caught, the fewer are left, and they grow back slowly: move on before a water is empty."
        + (f" Far from the shore they are {cfg['fish']['far_out']:.0f} times as large, but only a boat gets you there." if cfg["fish"]["far_out"] > 1.05 else "")
        + (" In winter you fish through a hole in the ice, which anyone can make; after a long frost it is too thick." if cfg.get("year", {}).get("days", 0) else "")
    )


def _boats(cfg) -> str:
    bc = cfg["boat"]
    return (
        f"A rowboat takes {int(bc['wood'])} wood and is built beside water that leads to deep water, where it then lies; it floats in shallow water too. It holds one being with all it carries and is {bc['speed'] / cfg['agents']['swim_speed']:.0f} times as fast as swimming. "
        f"It stays where you get out, and anyone can take it. You can fish from it. After about {bc['lasts']:.0f} days it falls apart; more wood mends it."
    )


def _wolves(cfg) -> str:
    wc = cfg["wolves"]
    return (
        "Snarls are fierce animals with sharp teeth that live in packs. They hunt Mellows and beings, mostly from dusk to dawn, and a hungry pack goes for beings who are alone. They run faster than you, so running away doesn't help. "
        f"They leave you alone if another being is within {wc['company']} steps, or a campfire within {wc['fire_reach']:.0f}, or in a good shelter. "
        f"A blow that hits drives a Snarl off for a while. A dead one gives up to {meals(cfg, wc['food'])} of meat."
    )


def _monster(cfg) -> str:
    """It begins with how it looks, in the very words with which it is seen: only so does whoever knows this chapter recognise it."""
    mc, sc = cfg["monster"], cfg["spear"]
    blow = round(cfg["agents"]["attack_damage"] * sc["damage"])
    hits = lambda health: max(1, round(health / blow))
    kills = lambda energy: max(1, round(cfg["agents"]["max_energy"] / max(1.0, energy)))
    return (
        f"A big monster lives out there, {LOOKS}. Now and then, at dusk, it comes into this land over one side, walks to the other and is gone again. "
        f"It strikes whoever comes within {mc['reach']} steps of it, and {kills(2 * mc['fist'] * mc['lands'])} or {kills(2 * mc['fist'] * mc['lands']) + 1} strikes kill. It walks slower than you, and lets those alone who keep further away. "
        f"It is afraid of fire: it comes no closer than {mc['fire_reach']} steps to a campfire, and whoever stays right next to one is safe from it. "
        "A roof doesn't help: it breaks shelters, houses, walls and trees in its way, also where somebody sleeps. "
        f"It can be attacked and killed, but it is very strong. Bare hands do nothing to it, and arrows hardly anything. With a spear it takes about {hits(mc['health'] * (1 - mc['gives_up']))} hits until it makes off, and about {hits(mc['health'])} to kill it; whoever hits it, it goes after for a while, faster than you can run."
    )


def _children(cfg) -> str:
    lc, gc = cfg["life"], cfg["growing"]
    grown = lc["adult_share"] * cfg["genes"]["lifespan"]["mean"]
    text = f"A newborn starts with {lc['child_energy']:.0f} energy, which its parents pay. It can take and eat food by itself from the first moment. "
    if gc["enabled"]:
        text += (
            f"But it is weak and carries about {gc['newborn_strength']:.0%} of what it will carry later, more as it grows. "
            f"After about {in_hours(cfg, gc['early'] * grown)} it can also {_listed(['name places' if a == 'name' else a for a in gc['early_actions']])}. "
        )
    return text + (
        f"It is grown up after about {in_hours(cfg, grown)}, and only then can it have children. "
        "Food can be given to it like to anybody else. "
        f"After a birth, about {in_hours(cfg, lc['cooldown'])} pass before the parents can have another child."
    )


_always = lambda cfg: True
MONSTER = "the monster"
BOWS, BOATS = "bows", "rowboats"
# Name -> its text, whether there is such a thing in this world, and which words mean it.
CHAPTERS = {
    "shelters": (_shelters, _always, r"shelter|\bhut\b|cold"),
    "houses": (_houses, _always, r"\bhouse|\bcabin"),
    "fire": (_fire, _always, r"fire|warm"),
    "trees and wood": (_wood, _always, r"\bwood|\btree|\bforest"),
    "metal and axes": (_metal, _always, r"\bmetal|\baxe|\bore\b|reddish"),
    "stone and pickaxes": (_stone, _always, r"\bstone|\bpick[- ]?axe|\bquarr"),
    "pottery": (_pottery, _always, r"\bpot|\bclay|\bjar"),
    "winter": (_winter, lambda cfg: cfg.get("year", {}).get("days", 0) > 0 and cfg["year"]["colder"] > 0, r"winter|season|\bsnow|suppl(?:y|ies)|\bstor(?:e|ing|age)|\bstock"),
    "farming": (_farming, _always, r"farm|plant|seed|field|crop|grain"),
    "water and ditches": (_water, _always, r"ditch|water|dig"),
    "walls": (_structures, _always, r"wall"),
    "spears": (_spears, lambda cfg: cfg["agents"]["attack"] or cfg["deer"]["enabled"], r"spear"),
    "bows": (_bows, lambda cfg: cfg["agents"]["attack"] or cfg["deer"]["enabled"], r"\bbows?\b|\barrow|\barcher"),
    "hunting": (_hunting, lambda cfg: cfg["deer"]["enabled"], r"hunt|mellow|deer|meat"),
    "fishing": (_fishing, _always, r"fish"),
    BOATS: (_boats, _always, r"\bboats?\b|\browboat|\browing"),
    "Snarls": (_wolves, lambda cfg: cfg["wolves"]["enabled"] and cfg["wolves"]["on_beings"], r"snarl|wol[fv]"),
    MONSTER: (_monster, lambda cfg: cfg["monster"]["enabled"], r"monster|\bhuge\b|\bantlers?\b|\bskull"),
    "mushrooms": (_mushrooms, lambda cfg: cfg["plants"]["mushrooms"] > 0 or cfg["plants"]["mushrooms_at_start"] > 0, r"mushroom|toadstool|\bfung"),
    "children": (_children, _always, r"\bchild|\bbaby|\bbabies|newborn|offspring"),
}
# What can be built, and the chapter that says so.
BUILT = {"a shelter": "shelters", "a house": "houses", "a campfire": "fire", "a wall": "walls", "a spear": "spears", "a bow": "bows", "a rowboat": BOATS, "an axe": "metal and axes", "a pickaxe": "stone and pickaxes", "a pot": "pottery"}


FORMERLY = {"walls and bridges": "walls"}  # chapters that had another name in older saves


def rename(agents) -> None:
    """Whoever knows a chapter by its former name, or is learning or teaching it, goes on with the present one."""
    for a in agents:
        a.knows = a.knows and [FORMERLY.get(c, c) for c in a.knows]
        for kept in (a.lessons, a.watched, a.used, a.forgotten):
            for old in FORMERLY.keys() & kept.keys():
                kept[FORMERLY[old]] = kept.pop(old)
        if a.plan and a.plan["kind"] == "teach":
            a.plan["chapter"] = FORMERLY.get(a.plan["chapter"], a.plan["chapter"])


def all_of(cfg: dict) -> list[str]:
    return [name for name, (_, there, _) in CHAPTERS.items() if there(cfg)]


def known(cfg: dict, agent) -> list[str]:
    """The chapters it knows. An agent from before there was a manual knows everything."""
    everything = all_of(cfg)
    if not int(cfg["agents"]["knowledge"]) or agent.knows is None:
        return everything
    return [name for name in everything if name in agent.knows]


# About the manual itself, for everybody, also those who know all of it.
PASSED_ON = (
    "Nobody is born knowing any of this, and each knows something else. You learn it from others: ask them to teach you, or watch from close by how they do it. "
    "You can also find it out yourself, by trying things: once it works, you know it. "
    "What nobody passes on is lost when the last one who knows it dies, until somebody finds it out again.\n"
)


def manual(cfg: dict, chapters: list[str]) -> str:
    """What stands in the rules of somebody who knows these."""
    parts = [f"* {name}: {CHAPTERS[name][0](cfg)}" for name in chapters]
    text = "What you know of the world:\n" + "\n".join(parts) + "\n" if parts else ""
    # Nobody is told that there is something they have never heard of: of the monster only those speak who know of it.
    if missing := [name for name in all_of(cfg) if name not in chapters and name != MONSTER]:
        text += f"You know nothing yet about {_listed(missing)}.\n"
    return text + (PASSED_ON if int(cfg["agents"]["knowledge"]) else "")


def buildable(chapters: list[str]) -> str:
    things = [thing for thing, chapter in BUILT.items() if chapter in chapters]
    return f"You know how to build {_listed(things)}; more on that below. " if things else "You don't know yet how anything is built. "


def instead(cfg: dict, agent) -> str:
    """After "you don't know how to build that": what it could build."""
    things = [thing for thing, chapter in BUILT.items() if chapter in known(cfg, agent)]
    return f"; you know how to build {_listed(things).replace(' and ', ' or ')}" if things else ""


def _listed(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def meant(text: str, chapters: list[str]) -> str | None:
    """Which of the chapters the words are about."""
    words = text.lower()
    return next((c for c in chapters if c.lower() in words), None) or next((c for c in chapters if re.search(CHAPTERS[c][2], words)), None)


# ---------- who knows what at the beginning ----------

HALVES = ("winter", "pottery")


def deal(cfg: dict, agents: list) -> None:
    """The founders: a few chapters each, and between them all there are, as evenly as it goes. Who has an axe knows
    what it is for (axes.py), and so does who has a pickaxe, on top of the rest (pickaxes.py).
    A few know about bows, and about rowboats, on top of the rest, too."""
    from .axes import CHAPTERS as with_axe
    from .pickaxes import CHAPTER as with_pickaxe

    dice = np.random.default_rng([int(cfg["world"]["seed"]), 4711])  # its own: worlds stay as they are
    everything, each = [c for c in all_of(cfg) if c not in (*HALVES, MONSTER, BOWS, BOATS) and not (c == with_pickaxe and any(a.pickaxe for a in agents))], int(cfg["agents"]["knowledge_at_start"])
    for a in agents:
        a.knows = [c for c in with_axe if a.axe][:each]
    for n in range(each):
        for a in agents:
            open_ = [c for c in everything if c not in a.knows]
            if len(a.knows) > n or not open_:
                continue
            times = [sum(c in b.knows for b in agents) + dice.random() * 0.9 for c in open_]
            a.knows.append(open_[int(np.argmin(times))])
    # Why one needs supplies, and how to keep them: nobody has both to begin with, so that they need each other. On top of the rest.
    left = [agents[i] for i in dice.permutation(len(agents))]
    for chapter in HALVES:
        if chapter in all_of(cfg):
            for a in left[: max(1, round(cfg["agents"]["know_" + chapter] * len(agents)))]:
                a.knows.append(chapter)
                left.remove(a)
    for a in agents:
        if a.pickaxe and with_pickaxe not in a.knows:
            a.knows.append(with_pickaxe)
    # What makes life safe in the long run: with only one of them who knows, hardly anybody ever thought of a field or a house.
    for n, chapter in enumerate(("farming", "houses")):
        if chapter in all_of(cfg) and (share := cfg["agents"][f"know_{chapter}"]) > 0:
            others = [i for i in np.random.default_rng([int(cfg["world"]["seed"]), 5501 + n]).permutation(len(agents)) if chapter not in agents[i].knows]
            missing = max(1, round(share * len(agents))) - (len(agents) - len(others))
            for i in others[: max(0, missing)]:
                agents[i].knows.append(chapter)
    if BOWS in all_of(cfg) and agents:  # on top as well, or something else would be left out
        lot = np.random.default_rng([int(cfg["world"]["seed"]), 2203]).permutation(len(agents))
        for i in lot[: max(1, round(cfg["bow"]["founders"] * len(agents)))]:
            agents[i].knows.append(BOWS)
    if BOATS in all_of(cfg) and agents:
        lot = np.random.default_rng([int(cfg["world"]["seed"]), 3301]).permutation(len(agents))
        for i in lot[: max(1, round(cfg["boat"]["founders"] * len(agents)))]:
            agents[i].knows.append(BOATS)
    tell_some(cfg, agents)


def tell_some(cfg: dict, agents: list) -> None:
    """Some have heard of the monster, whatever else they know."""
    if MONSTER not in all_of(cfg) or not agents or cfg["monster"]["know"] <= 0:
        return
    dice = np.random.default_rng([int(cfg["world"]["seed"]), 1313])
    for i in dice.permutation(len(agents))[: max(1, round(cfg["monster"]["know"] * len(agents)))]:
        if agents[i].knows is not None and MONSTER not in agents[i].knows:
            agents[i].knows = [*agents[i].knows, MONSTER]


def tell_of(chapter: str, agents: list, first: str, share: float) -> None:
    """In a world from before there was something: some of the grown have found out about it, those before others who know a chapter close to it."""
    for a in sorted((a for a in agents if a.knows is not None and chapter not in a.knows), key=lambda a: first not in a.knows)[: max(1, round(len(agents) * share))]:
        a.knows = [*a.knows, chapter]


def deal_one(world, agent, dice) -> None:
    """Somebody who joins them later: as many chapters as a founder, those first that the fewest of the living know."""
    from .axes import CHAPTERS as with_axe
    from .pickaxes import CHAPTER as with_pickaxe

    living, each = [a for a in world.agents.values() if a.alive], int(world.cfg["agents"]["knowledge_at_start"])
    mine = [c for c in with_axe if agent.axe][:each]
    left = [c for c in all_of(world.cfg) if c not in mine and c != MONSTER and not (c == with_pickaxe and agent.pickaxe)]
    left.sort(key=lambda c: sum(c in known(world.cfg, a) for a in living) + dice.random() * 0.9)
    half = next((c for c in left if c in HALVES), None)
    left = [c for c in left if c not in HALVES or c == half]  # one of the two at most
    agent.knows = mine + left[: each - len(mine)] + ([with_pickaxe] if agent.pickaxe else [])


def live_through_winter(world, engine) -> None:
    """In the moment winter ends, whoever has seen all of it knows what it is."""
    from ..systems.seasons import phase, year_days

    long = year_days(world) * world.cfg["time"]["day_ticks"]
    if not long or not int(world.cfg["agents"]["knowledge"]) or "winter" not in all_of(world.cfg) or not 0.125 <= phase(world) < 0.125 + 1.0 / long:
        return
    for a in list(world.agents.values()):
        if a.alive and a.age(world) >= long / 4:
            learn(world, engine, a, "winter", "you have lived through a winter")


# ---------- learning ----------

def learn(world, engine, agent, chapter: str, how: str, teacher=None) -> bool:
    """`how`: what it is told. False if it knew that already."""
    if chapter in known(world.cfg, agent):
        return False
    agent.knows = [*(agent.knows or []), chapter]
    agent.watched.pop(chapter, None)
    agent.lessons.pop(chapter, None)
    agent.forgotten.pop(chapter, None)
    agent.used[chapter] = world.tick
    agent.remember(world.tick, f"{how}; you know about it from now on")
    hearts.cheered(world, agent, f"you have learned about {chapter}", 0.5, "curiosity")
    agent.wake_up(f"you have learned about {chapter}")
    engine.emit("learned", agent=agent.id, x=agent.x, y=agent.y, what=chapter, **({"of": teacher.id} if teacher else {}), how="taught" if teacher else "watched" if how.startswith("you have watched") else "found out")
    return True


def _shown(event: dict) -> str | None:
    """The chapter that is behind something somebody has just done, if it worked."""
    kind = event["kind"]
    if kind == "hunted":
        return None if not event.get("landed") else "Snarls" if str(event.get("animal")).startswith("snarl") else MONSTER if str(event.get("animal")).startswith("huge") else "hunting"
    if kind == "fished":
        return "fishing" if event.get("amount", 0) > 0 else None
    if kind == "planted":
        return "farming" if event.get("came_up") else None
    if kind == "made":
        return {"spear": "spears", "bow": "bows", "arrows": "bows", "axe": "metal and axes", "pickaxe": "stone and pickaxes", "pot": "pottery", "rowboat": BOATS}.get(event.get("what"))
    if kind == "ate":
        return "mushrooms" if event.get("sick") else None
    if kind == "took":
        return "trees and wood" if event.get("what") == "wood" and not event.get("of") and not event.get("out_of") else None
    if kind == "dug" and event.get("metal"):
        return "metal and axes"
    if kind == "dug" and event.get("clay"):
        return "pottery"
    if kind == "dug" and event.get("stone"):
        return "stone and pickaxes"
    if kind == "built":
        return "houses" if event.get("what") == "house" else "shelters"
    return {"campfire": "fire", "raised": "walls", "dug": "water and ditches", "born": "children"}.get(kind)


# What one has to do with even if it comes to nothing, or shows nobody anything new.
_TRIED = {"hunted": ("hunting",), "fished": ("fishing",), "planted": ("farming",), "watered": ("farming", "water and ditches"), "rowed": (BOATS,)}


def learn_from_deeds(world, engine, since: int) -> None:
    """After a tick: whoever did something they didn't know now knows it, and whoever stood by has seen it once more.
    `since`: the first event of this tick."""
    if not int(world.cfg["agents"]["knowledge"]):
        return
    from .relations import sees

    new = []
    for event in reversed(engine.events):
        if event["id"] < since:
            break
        new.append(event)
    for event in reversed(new):
        chapter = _shown(event)
        # A birth is what the parents have done, not the child.
        doers = [a for i in (event["parents"] if event["kind"] == "born" else [event.get("agent")]) if (a := world.agents.get(i))]
        for doer in doers:
            doer.used.update(dict.fromkeys(chapter and [chapter] or _TRIED.get(event["kind"], ()), world.tick))
        if chapter is None or not doers:
            continue
        for doer in doers:
            learn(world, engine, doer, chapter, f"you have found out about {chapter} by yourself")
        doer = doers[0]
        for a in list(world.agents.values()):
            if a in doers or a.id == event.get("agent") or not a.alive or chapter in known(world.cfg, a):
                continue
            if steps(*wrap_delta(world, a.x, a.y, doer.x, doer.y)) > world.cfg["skills"]["watch_distance"] or not sees(world, a, doer.x, doer.y):
                continue
            a.watched[chapter] = a.watched.get(chapter, 0) + 1
            if a.watched[chapter] >= int(world.cfg["agents"]["knowledge_by_watching"]):
                learn(world, engine, a, chapter, f"you have watched often enough how {doer.id} and others do it to know about {chapter}")


# ---------- forgetting ----------
# Only so much fits into a model at once: what a being knows, what it remembers and what it perceives (mind.py). As long as all of it
# does, nothing is forgotten. Where it doesn't, what the being has had least to do with goes first.

_OWNED = {"spear": "spears", "bow": "bows", "axe": "metal and axes", "pickaxe": "stone and pickaxes", "pot": "pottery"}


def meet(world, agent, perception: dict) -> None:
    """What it has to do with right now without doing anything: what it carries, lives in or has before it. Some of what one knows can't
    be done at all, such as winter or the monster, and would otherwise always be forgotten first."""
    from ..systems.seasons import season

    now = {_OWNED[c["kind"]] for c in perception["self"]["carrying"] if c["kind"] in _OWNED}
    for s in perception["seen"]:
        kind, near = s["kind"], s.get("dist", 0)
        if s["id"].startswith("snarl"):
            now.add("Snarls")
        elif s["id"].startswith("huge"):
            now.add(MONSTER)
        elif near <= 1 and "mushroom" in kind:
            now.add("mushrooms")
        elif near <= 1 and kind in ("shelter", "house"):
            now.add(kind + "s")
        elif near <= 1 and kind == "campfire":
            now.add("fire")
        elif near <= 1 and (s.get("planted") or kind.startswith("planted ")):
            now.add("farming")
        elif kind == "being" and (child := world.agents.get(s["id"])) and agent.id in child.parents and maturity(world, child) < 1:
            now.add("children")
    for line in perception["self"].get("situation", []):
        now.update(kind + "s" for kind in ("shelter", "house") if line.startswith(f"you are in a {kind}"))
    if agent.boat:
        now.add(BOATS)
    if season(world) == "winter":
        now.add("winter")
    agent.used.update(dict.fromkeys(now & set(known(world.cfg, agent)), world.tick))


def least_needed(world, agent) -> str | None:
    """What it has had nothing to do with for longest. Of several, such as all it has never needed yet, the one there is least to know
    about: so no more goes than has to, and shelters, fire and winter stay longer than walls. None if there is nothing to forget."""
    if not int(world.cfg["agents"]["knowledge"]):
        return None
    return min(known(world.cfg, agent), key=lambda c: (agent.used.get(c, -(10**9)), len(CHAPTERS[c][0](world.cfg))), default=None)


def forget(world, engine, agent, chapter: str) -> None:
    """Not all of it: whoever is taught it again needs only half a lesson, and to watch only half as often."""
    agent.knows = [c for c in (agent.knows if agent.knows is not None else known(world.cfg, agent)) if c != chapter]
    agent.used.pop(chapter, None)
    agent.forgotten[chapter] = world.tick
    if lesson_ticks(world.cfg):
        agent.lessons[chapter] = lesson_ticks(world.cfg) // 2
    agent.watched[chapter] = int(world.cfg["agents"]["knowledge_by_watching"]) // 2
    engine.emit("forgot", agent=agent.id, x=agent.x, y=agent.y, what=chapter)


def notice(world, agent, chapters: list[str]) -> None:
    """It is told of all it has forgotten at once."""
    if chapters:
        agent.remember(world.tick, f"your head is full: you have forgotten most of what you knew about {_listed(chapters)}, which you needed least lately")


# ---------- lessons ----------

def lesson_ticks(cfg: dict) -> int:
    return int(cfg["agents"]["lesson_ticks"])


def teacher_of(world, agent):
    """Who is teaching it right now."""
    return next((t for t in world.agents.values() if t.alive and t.plan and t.plan["kind"] == "teach" and t.plan["agent"] == agent.id), None)


def so_far(cfg: dict, agent, chapter: str) -> str:
    """How much of a chapter it has heard, in words."""
    share = agent.lessons.get(chapter, 0) / max(1, lesson_ticks(cfg))
    return "only the beginning" if share < 0.2 else "about a quarter" if share < 0.4 else "about half" if share < 0.6 else "about three quarters" if share < 0.85 else "nearly all"


def begin_lesson(world, engine, teacher, pupil, chapter: str) -> str | None:
    """Returns the outcome if it is over at once."""
    if not lesson_ticks(world.cfg):
        return _end_lesson(world, engine, teacher, pupil, chapter)
    teacher.plan = {"kind": "teach", "agent": pupil.id, "chapter": chapter, "started": world.tick, "away": 0}
    before = f"; you know {so_far(world.cfg, pupil, chapter)} of it already" if pupil.lessons.get(chapter) else ""
    left = lesson_ticks(world.cfg) - pupil.lessons.get(chapter, 0)
    pupil.remember(world.tick, f"{teacher.id} begins to teach you about {chapter}{before}. It takes {in_hours(world.cfg, left)}, if you stay within {REACH} steps and awake")
    pupil.wake_up(f"{teacher.id} begins to teach you")
    teacher.remember(world.tick, f"you begin to teach {pupil.id} about {chapter}; it takes {in_hours(world.cfg, left)}, if you both stay close to each other")
    return None


REACH = 3  # steps between the two
PATIENCE = 12  # ticks one may be further away, to fetch something to eat; meanwhile the lesson stands still


def hears(cfg: dict) -> int:
    """Steps at which a lesson is over at once: nobody hears the other one any more."""
    return max(REACH, int(cfg["agents"]["hearing"]))


def _apart(world, one, other) -> int:
    return steps(*wrap_delta(world, one.x, one.y, other.x, other.y))


def stands_still(teacher) -> bool:
    """Whether the lesson somebody gives waits for one of the two to come back."""
    return bool(teacher.plan and teacher.plan["kind"] == "teach" and teacher.plan.get("away"))


def teach_on(world, engine, teacher) -> str | None:
    """One tick of a lesson. Returns the outcome once it is over. What the pupil has heard it keeps, so that a lesson that
    was broken off can go on another time, with this teacher or another."""
    plan = teacher.plan
    chapter, pupil = plan["chapter"], world.agents.get(plan["agent"])
    if pupil is None or not pupil.alive:
        teacher.plan = None
        return f"{plan['agent']} is dead; there is nobody left to teach about {chapter}"
    if chapter in known(world.cfg, pupil):  # has found it out in the meantime
        teacher.plan = None
        return f"{pupil.id} knows about {chapter} now"
    if pupil.is_sleeping(world.tick):
        return _break_off(world, teacher, pupil, "has fallen asleep")
    if (apart := _apart(world, teacher, pupil)) > REACH:
        plan["away"] += 1
        return _break_off(world, teacher, pupil, "has gone away") if plan["away"] > PATIENCE or apart > hears(world.cfg) else None
    plan["away"] = 0
    pupil.lessons[chapter] = pupil.lessons.get(chapter, 0) + 1
    teacher.used[chapter] = world.tick
    if pupil.lessons[chapter] < lesson_ticks(world.cfg):
        return None
    teacher.plan = None
    return _end_lesson(world, engine, teacher, pupil, chapter)


def _break_off(world, teacher, pupil, why: str) -> str:
    chapter, teacher.plan = teacher.plan["chapter"], None
    pupil.remember(world.tick, f"{teacher.id} has stopped teaching you about {chapter}; you know {so_far(world.cfg, pupil, chapter)} of it")
    return f"{pupil.id} {why} and knows {so_far(world.cfg, pupil, chapter)} about {chapter}; the lesson can go on from there another time"


def stop_lesson(world, teacher, lesson: dict) -> None:
    """The teacher does something else."""
    pupil, chapter = world.agents.get(lesson["agent"]), lesson["chapter"]
    if pupil is not None and pupil.alive:
        teacher.remember(world.tick, f"you stop teaching {pupil.id} about {chapter}; {pupil.id} knows {so_far(world.cfg, pupil, chapter)} of it")
        pupil.remember(world.tick, f"{teacher.id} stops teaching you about {chapter}; you know {so_far(world.cfg, pupil, chapter)} of it")
        pupil.wake_up("your lesson has ended early")


def _end_lesson(world, engine, teacher, pupil, chapter: str) -> str:
    from .relations import note

    learn(world, engine, pupil, chapter, f"{teacher.id} has taught you about {chapter}", teacher=teacher)
    teacher.used[chapter] = world.tick
    note(pupil, teacher.id, "taught")
    note(teacher, pupil.id, "i_taught")
    hearts.good(world, pupil, teacher.id, "taught")
    hearts.good(world, teacher, pupil.id, "i_taught")
    return f"you have taught {pupil.id} about {chapter}"


def _still(world, teacher, other) -> str:
    """Behind what is said of a lesson, to the one who isn't `other`."""
    if not stands_still(teacher):
        return ""
    apart = _apart(world, teacher, world.agents[teacher.plan["agent"]])
    return f". Right now it stands still: {other.id} is {apart} steps away"


def lesson_facts(world, agent) -> list[str]:
    """For both of them, or they forget in the middle of it."""
    out = []
    if agent.plan and agent.plan["kind"] == "teach" and (pupil := world.agents.get(agent.plan["agent"])):
        out.append(f"you are teaching {pupil.id} about {agent.plan['chapter']}: {so_far(world.cfg, pupil, agent.plan['chapter'])} is done. It goes on by itself while you wait, talk or eat here, and stops if you do something else{_still(world, agent, pupil)}")
    if teacher := teacher_of(world, agent):
        chapter = teacher.plan["chapter"]
        out.append(f"{teacher.id} is teaching you about {chapter}: {so_far(world.cfg, agent, chapter)} is done. It goes on by itself while you wait, talk or eat within {REACH} steps of {teacher.id}, and is over if you are more than {hears(world.cfg)} steps away{_still(world, teacher, teacher)}")
    return out


def to_pass_on(world, agent) -> str | None:
    """For whoever has a child close by that isn't grown up yet. The rules alone make nobody think of teaching it.
    Nothing about what the child knows and doesn't: nobody can see that in another."""
    if (agent.plan and agent.plan["kind"] == "teach") or not known(world.cfg, agent):
        return None
    for other in world.agents.values():
        if other.id in agent.children and other.alive and looks(world, other) == "young" and steps(*wrap_delta(world, agent.x, agent.y, other.x, other.y)) <= 3:
            return f"your child {other.id} is still young; teach {other.id} what you know of this world"
    return None

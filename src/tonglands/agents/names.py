"""What agents are called. The name is the agent's id: whatever anybody reads or says uses it.

The first ones get invented names, by lot. Names people have would bring along what a language model
connects with them. Children are named by the parent who agrees to have them; what it chooses is up to
the model. No name is given twice, not even after a death, or memories of two beings would become one.

With `names = false` under [agents] they are A1, A2 and so on.
"""

import re
import unicodedata

import numpy as np

NAMES = """
Momo Pip Bobo Nunu Mimu Pomo Wawu Yuyu Zuzu Ziku Moku Puku Toku Wuki Yobi Zobi Piku Nibu Lopo Mumu Tupo Kobu Buki Wobu Mipo Zumi Fumo Nubo Gogu Hupo
Abblo Bibbel Biffo Bimpa Binko Bipsy Blimo Blobbo Blumpa Boffi Bolbo Bomblo Boopi Bopple Bossli Brimbo Brumbo Bubbo Buffli Bumbli Bumpo Bunzo Burbel
Chibbo Chimpa Chobbi Chuffo Clumbo Cobbli Dabbo Dimbli Dindo Dobbli Doffo Domblo Doozi Drimpo Dubbli Duffo Dumpli Dunko
Elbo Emblo Fimbo Finzo Fizzli Flabbo Flimpa Flobbi Fluffo Flumpi Fobbo Fombli Foozi Frizzo Frobbo Fubbli Fumpo Funzo Furbel
Gabbo Gimbli Glimbo Glubbo Gobbli Gombo Grimpo Grobbi Grumbo Gubbli Gumpo Gurbel Hibbo Himpo Hobbli Honko Hoppli Hubbo Huffli Humpa Hupsi
Ibbo Imblo Jabbo Jimbli Jobbo Jollo Jubbli Kibbo Kimpli Klimbo Klombo Knobbi Knuffo Kobbli Kombo Kringo Krumbi Kubbo Kuffli Kumpo Kurbel
Libbo Limpli Lobbi Lombo Lubbli Luffo Lumpi Mabbo Mimbli Mobbo Moffli Molpo Momble Moozi Mubbli Muffo Mumpi Munzo Murmli
Nibbo Nimbli Nobbo Noffli Nombo Noozi Nubbli Nuffo Numpi Nurbel Obbli Ombo Pabbo Pibbli Pimpo Plimbo Plobbi Plumpo Pobbo Poffli Pombo Poozi Prumbi Pubbli Pumbli Punzo Purbel
Quabbo Quimbli Quobbo Rabbli Ribbo Rimpli Robbli Roffo Rombi Rubbo Ruffli Runzo Sibbo Snabbo Snibbo Snobbi Snuffo Sobbli Sombo Spimbo Subbli Suffo Sumpi
Tabbo Tibbli Timpo Tobbo Toffli Tombo Toozi Trimbo Trobbi Tubbli Tuffo Tumpi Tunzo Turbel Ubbo Umbli Vabbo Vimbli Vobbo Vombi Vubbo Vumpi
Wabbo Wibbli Wobbo Woffli Wombi Woozi Wubbo Wuffli Wumpo Wurbel Yabbo Yibbli Yombo Yubbo Zabbo Zibbli Zimpo Zobbo Zoffli Zombli Zubbo Zuffli Zumpi Zunzo Zurbel
""".split()

# Words that mean something else when they are a target or open a sentence.
RESERVED = {
    "n", "ne", "e", "se", "s", "sw", "w", "nw", "north", "south", "east", "west", "here", "there", "self", "me", "you", "we", "us", "all", "everyone", "everybody", "nobody", "none", "no", "yes",
    "alone", "home", "child", "baby", "name", "unknown", "parent", "being", "food", "wood", "water", "seed", "seeds", "berry", "berries", "fruit", "grain", "root", "roots", "mushroom", "mushrooms", "fish", "meat", "tree", "bush", "crop",
    "lake", "river", "forest", "hills", "mountains", "deer", "wolf", "wolves", "mellow", "mellows", "snarl", "snarls", "monster", "huge", "fire", "campfire", "shelter", "wall", "bridge", "ditch", "spear", "bow", "arrow", "arrows", "archer", "axe", "pickaxe", "metal", "rock", "stone", "smoke", "hello", "hi", "hey", "okay", "ok", "thanks", "please", "sorry",
    "the", "and", "but", "now", "then", "what", "who", "where", "why", "how", "good", "well", "look", "come", "go", "stay", "wait", "stop", "help", "let", "if", "it", "is", "my", "our", "your", "this", "that",
}
LONGEST = 12


def everybody(world) -> list[str]:
    """All names there are and have been. The dead are still talked of."""
    return list(dict.fromkeys([*world.names, *world.agents]))


def _plain(name: str) -> str:
    """Without accents: names are looked for in what is said and written."""
    return unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()


def usable(world, name: str) -> tuple[str | None, str]:
    """The name as it would be used, or None and why not."""
    name = _plain(str(name or "")).strip(" .,!?\"'")
    if not re.fullmatch(rf"[A-Za-z]{{2,{LONGEST}}}", name) or name.lower() in RESERVED:
        return None, "is no name"
    if name.lower() in {n.lower() for n in everybody(world)}:
        return None, "is taken"
    return name[0].upper() + name[1:].lower(), ""


def by_lot(world, rng: np.random.Generator) -> str:
    """One of the invented names that is still free; when all are used up, two halves of them."""
    taken = {n.lower() for n in everybody(world)}
    free = [n for n in NAMES if n.lower() not in taken]
    while not free:
        a, b = (NAMES[i] for i in rng.integers(len(NAMES), size=2))
        made = (a[: len(a) // 2 + 1] + b[len(b) // 2 :]).capitalize()[:LONGEST]
        free = [made] if made.lower() not in taken | RESERVED else []
    return free[int(rng.integers(len(free)))]


def next_name(world, wish: str = "") -> tuple[str, str]:
    """What the next agent is called, and if somebody wished for another name, why it isn't that one."""
    number = world.next_agent_number
    world.next_agent_number += 1
    if not world.cfg["agents"]["names"]:
        return f"A{number}", ""
    wished, why = usable(world, wish) if wish else (None, "")
    # Dice of its own, so that names change nothing else in the world.
    name = wished or by_lot(world, np.random.default_rng([world.cfg["world"]["seed"], 4177, number]))
    world.names.append(name)
    return name, "" if wished or not wish else f"“{wish[:20]}” {why}"


def by_name(text: str, name: str) -> str:
    """"They attacked you" as "Kringo attacked you": how reasons were put in older saves, where it was easily read as several."""
    text = re.sub(r"\bthey are\b", f"{name} is", text)
    return re.sub(r"\b(?:they|them)\b", name, text)


def name_reasons(agents) -> None:
    """For whoever is angry with somebody or fond of them since then."""
    for a in agents:
        for kept in (a.anger, a.fond):
            for other, of in kept.items():
                of["why"] = by_name(of["why"], other)

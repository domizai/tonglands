"""Underground materials and surface vegetation.

Ids are stored as uint8 in the world arrays. Colours are only for the viewer.
"""

from enum import IntEnum


class Mat(IntEnum):
    NONE = 0
    SOIL = 1
    SAND = 2
    CLAY = 3
    STONE = 4
    ORE = 5
    FLINT = 6
    PYRITE = 7
    BEDROCK = 8


class Veg(IntEnum):
    """Plant species. Their properties (form, growth, food, ...) are in the [species.*] config."""

    NONE = 0
    GRASS = 1
    BUSH = 2
    TREE = 3
    GRAIN = 4       # wild grain grass: annual, edible seeds
    BERRY = 5       # berry bush
    FRUIT_TREE = 6
    ROOTS = 7       # edible roots, likes wet ground
    MUSHROOM = 8    # pink ones like a bell, good to eat; under trees, after rain
    TOADSTOOL = 9   # white ones with red dots, poisonous; grow in the same places


FUNGI = (Veg.MUSHROOM, Veg.TOADSTOOL)
POISONOUS = "white mushrooms"  # what they are called once somebody carries them


MAT_COLORS = {
    Mat.NONE: "#000000",
    Mat.SOIL: "#8a6a48",
    Mat.SAND: "#d8c48e",
    Mat.CLAY: "#b56a4a",
    Mat.STONE: "#8c8c88",
    Mat.ORE: "#7a4f8a",
    Mat.FLINT: "#3e4a5c",
    Mat.PYRITE: "#c9a227",
    Mat.BEDROCK: "#3a3836",
}

VEG_COLORS = {
    Veg.NONE: "#000000",
    Veg.GRASS: "#8fae5a",
    Veg.BUSH: "#5f8a3e",
    Veg.TREE: "#2f5e2a",
    Veg.GRAIN: "#cdb85c",
    Veg.BERRY: "#7a4f78",
    Veg.FRUIT_TREE: "#4d7d25",
    Veg.ROOTS: "#9aa35a",
    Veg.MUSHROOM: "#e58ba6",
    Veg.TOADSTOOL: "#f4ece8",
}


def legend(enum, colors) -> list[dict]:
    return [{"id": int(m), "name": m.name.lower(), "color": colors[m]} for m in enum]

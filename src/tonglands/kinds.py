"""What kinds of things are like, in one table: whether they float or sink, burn, spoil in water or drown.

Whatever acts on things asks here instead of listing their names, so a new kind of thing only needs a line in this table to behave
as it should in water and in fire (systems/lying.py).
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Kind:
    floats: bool = False   # drifts with the current, and stays on top of deep water
    burns: bool = False    # is gone when its cell burns
    spoils: bool = False   # goes bad faster in shallow water, and is gone in deep
    drowns: bool = False   # is gone after some hours in shallow water, and at once in deep
    holds: bool = False    # other things are in it: they are spoilt by a fire, but kept from water it stands in


_WOODEN, _FOOD, _HEAVY = Kind(floats=True, burns=True), Kind(burns=True, spoils=True), Kind()
KINDS = {
    **dict.fromkeys(("wood", "arrows", "spear", "bow"), _WOODEN),
    **dict.fromkeys(("berries", "fruit", "grain", "roots", "fish", "meat", "pink mushrooms", "white mushrooms"), _FOOD),
    **dict.fromkeys(("metal", "stone", "clay", "axe", "pickaxe"), _HEAVY),
    "pot": Kind(holds=True),
    "seeds": Kind(burns=True, drowns=True),
}


def of(kind: str) -> Kind:
    """Seeds of any plant are seeds. What isn't in the table is heavy and doesn't mind anything."""
    return KINDS.get("seeds" if kind.endswith("seeds") else kind, _HEAVY)

"""The tick pipeline: system functions in a fixed order.

Each system is a plain function `system(world, engine)`.
"""

from .campfires import campfires
from .climate import climate
from .clock import advance_clock
from .deer import deer_herds
from .fire import fire
from .fish import fish_stock
from .ground import creep, seep
from .lying import lying
from .monster import monster_passes
from .plants import grow_plants
from .shelters import shelters
from .springs import springs
from .structures import structures
from .water import flow_water
from .weather import drift_wind, init_weather, lightning
from .wolves import wolf_packs


def agents_tick(world, engine) -> None:
    """The agents' tick. Imported on first use: the agents use the world systems
    (plants.harvest), so importing them here at load time would be circular."""
    from ..agents.system import agents_tick as tick

    tick(world, engine)


SYSTEMS = [
    advance_clock,
    drift_wind,
    climate,
    lightning,
    springs,
    flow_water,
    seep,
    creep,
    campfires,
    fire,
    lying,
    grow_plants,
    fish_stock,
    shelters,
    structures,
    deer_herds,
    wolf_packs,
    monster_passes,
    agents_tick,
]

__all__ = ["SYSTEMS", "init_weather"]

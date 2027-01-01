import numpy as np

from tonglands import protocol
from tonglands.config import load
from tonglands.engine import Engine
from tonglands.hydrology import accumulate, priority_flood
from tonglands.materials import Mat, Veg
from tonglands.systems.climate import update_moisture
from tonglands.systems.water import pour
from tonglands.systems.weather import strike
from tonglands.noise import blur, gradient, value_noise
from tonglands.systems import SYSTEMS
from tonglands.systems.fire import fire
from tonglands.terrain import generate


def small_world(size=64, seed=1):
    return generate(load(overrides={"world.width": size, "world.height": size, "world.seed": seed}))


def test_generation_shapes_and_ranges():
    w = small_world()
    assert w.elev.shape == (64, 64)
    assert w.under.shape == (w.cfg["world"]["depth"], 64, 64)
    assert w.under.dtype == np.uint8
    assert np.isfinite(w.elev).all()
    assert w.elev.min() >= 0 and w.elev.max() <= w.cfg["terrain"]["max_height"]
    assert (w.water >= 0).all()
    assert set(np.unique(w.under)) <= {int(m) for m in Mat}
    for field in (w.moisture, w.fertility, w.fuel, w.heat):
        assert field.min() >= 0 and field.max() <= 1


def test_groundwater_never_above_dry_land():
    w = small_world()
    land = w.water == 0
    assert (w.groundwater[land] <= w.elev[land] + 1e-5).all()


def test_same_seed_same_world():
    a, b = small_world(seed=7), small_world(seed=7)
    assert np.array_equal(a.elev, b.elev)
    assert np.array_equal(a.under, b.under)


def test_surface_material_follows_top_index():
    w = small_world()
    w.top[3, 4] = 2
    assert w.surface_material()[3, 4] == w.under[2, 3, 4]
    w.top[3, 4] = w.depth
    assert w.surface_material()[3, 4] == Mat.BEDROCK


def test_frame_roundtrip_and_downsampling():
    w = small_world(size=160)
    engine = Engine(w, SYSTEMS)
    view = {"x": 8, "y": 4, "w": 150, "h": 60, "max_dim": 64, "layers": ["surface", "elev", "shade"]}
    header, data = protocol.decode_frame(protocol.encode_frame(engine, view))
    assert header["step"] == 3
    assert data["surface"].shape == (20, 50)
    assert np.array_equal(data["surface"], w.surface_material()[4:64:3, 8:158:3])
    assert data["elev"].dtype == np.uint8


def test_noise_tiles_seamlessly():
    rng = np.random.default_rng(3)
    for shape, cell in (((96, 128), 17.0), ((64, 64), 64.0), ((50, 70), 3.0)):
        a = value_noise(shape, cell, rng)
        # Across the seam, neighbours differ no more than neighbours anywhere else.
        inner_x = np.abs(np.diff(a, axis=1)).max()
        inner_y = np.abs(np.diff(a, axis=0)).max()
        assert np.abs(a[:, 0] - a[:, -1]).max() <= inner_x + 1e-6
        assert np.abs(a[0, :] - a[-1, :]).max() <= inner_y + 1e-6


def test_terrain_has_no_seam():
    w = small_world(size=128)
    inner = np.abs(np.diff(w.elev, axis=1)).max()
    assert np.abs(w.elev[:, 0] - w.elev[:, -1]).max() <= inner + 1e-4


def test_blur_and_gradient_wrap():
    a = np.zeros((32, 32), np.float32)
    a[0, 0] = 1.0
    b = blur(a, 2)
    assert np.isclose(b[0, 1], b[0, -1]) and np.isclose(b[1, 0], b[-1, 0])
    assert np.isclose(b.sum(), 1.0, atol=1e-4)  # nothing lost at the edges
    gy, gx = gradient(a)
    assert gx[0, -1] == 0.5 and gx[0, 1] == -0.5


def test_frame_across_the_seam():
    w = small_world(size=64)
    engine = Engine(w, SYSTEMS)
    view = {"x": -10, "y": 60, "w": 20, "h": 8, "max_dim": 2048, "layers": ["surface"]}
    header, data = protocol.decode_frame(protocol.encode_frame(engine, view))
    surface = w.surface_material()
    expected = np.roll(np.roll(surface, 10, axis=1), -60, axis=0)[:8, :20]
    assert header["step"] == 1
    assert np.array_equal(data["surface"], expected)


def test_priority_flood_drains_everything_downhill():
    rng = np.random.default_rng(5)
    elev = value_noise((48, 40), 12.0, rng) * 10
    seeds = elev < 2.0
    filled, parent, order = priority_flood(elev, seeds)
    assert len(order) == elev.size  # every cell is reached
    has_parent = parent >= 0
    # Spill level never rises downstream, and every non-seed cell drains somewhere.
    assert (filled[has_parent] >= filled[parent[has_parent]]).all()
    assert (has_parent == ~seeds.ravel()).all()
    # All rain ends up in the seeds.
    flow = accumulate(parent, order, np.ones(elev.shape))
    assert np.isclose(flow[seeds.ravel()].sum(), elev.size)


def test_rivers_exist_and_start_at_springs():
    w = small_world(size=192, seed=42)
    assert w.river.any()
    assert w.springs.any()
    assert not (w.springs & ~w.river).any()
    assert (w.water[w.river] > 0).all()


def quiet_world(size=128, seed=42, **over):
    overrides = {"world.width": size, "world.height": size, "world.seed": seed, "weather.lightning_per_day": 0.0}
    overrides.update(over)
    w = generate(load(overrides=overrides))
    return w, Engine(w, SYSTEMS)


def test_fire_spreads_burns_out_and_leaves_ash():
    w, e = quiet_world(**{"fire.ignite_chance": 1.0, "fire.spread": 0.2, "fire.pace": 1.0})
    land = (w.water == 0) & (w.veg > 0)
    w.soil[:] = 0.0
    update_moisture(w)
    y, x = map(int, np.argwhere(land)[0])
    strike(w, e, x, y, "test")
    for _ in range(5):
        e.step()
    assert w.burning.sum() > 1  # spread beyond the first cell
    for _ in range(3000):
        e.step()
        if not w.burning.any():
            break
    assert not w.burning.any()  # fuel runs out
    assert (w.ash > 0).sum() > 10
    assert (w.veg[w.ash > 0.5] == Veg.NONE).mean() > 0.9  # a few may already regrow
    assert (w.heat[w.water > w.cfg['water']['wet_depth']] == 0).all()  # standing water never holds heat


def test_wet_ground_does_not_burn():
    w, e = quiet_world()
    w.soil[:] = w.soil_capacity
    w.cfg['climate']['soil_drain'] = 0.0
    w.cfg['climate']['evaporation_soil'] = 0.0
    update_moisture(w)
    land = np.argwhere((w.water == 0) & (w.veg == Veg.GRASS))
    y, x = map(int, land[0])
    strike(w, e, x, y, "test")
    for _ in range(50):
        e.step()
    assert not w.burning.any()


def test_pouring_water_puts_out_a_fire():
    w, e = quiet_world(**{"fire.ignite_chance": 1.0, "fire.spread": 0.2})
    w.soil[:] = 0.0
    update_moisture(w)
    y, x = map(int, np.argwhere((w.water == 0) & (w.veg > 0))[0])
    strike(w, e, x, y, "test")
    for _ in range(3):
        e.step()
    assert w.burning[y, x]
    pour(w, x, y, amount=1.0, radius=3)
    e.step()
    assert not w.burning[y, x]
    assert w.water[y, x] > 0 and w.heat[y, x] == 0


def test_engine_step_advances_tick():
    w = small_world()
    engine = Engine(w, SYSTEMS)
    engine.step()
    engine.step()
    assert w.tick == 2


def test_section_has_one_column_per_cell():
    w = small_world()
    s = protocol.section(w, "row", 10)
    assert len(s["elev"]) == w.w
    assert len(s["under"]) == w.w and len(s["under"][0]) == w.depth


def test_water_flows_downhill_without_losing_any():
    from tonglands.systems.water import _relax

    w = small_world(size=64)
    w.water[:] = 0.0
    # A tilted plane: west is high, east is low (with the wrap, the seam is a cliff).
    w.elev[:] = np.linspace(20, 10, w.w, dtype=np.float32)[None, :]
    pour(w, 10, 32, amount=1.0, radius=1)
    total = w.water.sum()
    centre_x = lambda: (w.water * np.arange(w.w)[None, :]).sum() / w.water.sum()
    start = centre_x()
    for _ in range(50):
        _relax(w, w.cfg["water"]["rate"])
    assert np.isclose(w.water.sum(), total, rtol=1e-5)  # nothing created or lost
    assert centre_x() > start + 5  # it moved east, downhill
    assert (w.water >= 0).all()


def test_water_levels_out_in_a_basin():
    from tonglands.systems.water import _relax

    w = small_world(size=32)
    w.water[:] = 0.0
    yy, xx = np.mgrid[0:32, 0:32]
    w.elev[:] = (np.hypot(yy - 16, xx - 16) * 0.5).astype(np.float32)  # a bowl
    w.water[16, 16] = 5.0
    for _ in range(2000):
        _relax(w, w.cfg["water"]["rate"])
    surface = (w.elev + w.water)[w.water > 0.05]
    assert surface.max() - surface.min() < 0.1  # a flat lake surface


def test_water_cycle_conserves_water_and_rains():
    w, e = quiet_world(size=128, seed=42)
    start = w.total_water()
    rained = 0.0
    for _ in range(1500):
        e.step()
        rained += float(w.rain.sum())
    assert abs(w.total_water() - start) / start < 1e-4  # nothing created or lost
    assert rained > 0  # it does rain
    assert w.cloud.sum() > 0 and w.vapour.sum() > 0
    assert (w.water[w.river] > 0.001).mean() > 0.5  # rivers still carry water


def test_soil_water_drains_to_the_river_network():
    w, e = quiet_world(size=128, seed=42)
    land = w.entry != np.arange(w.entry.size).reshape(w.entry.shape)
    entries = w.entry[land]
    # Every drainage path ends in a river or lake cell, which is its own entry.
    assert (w.entry.ravel()[entries] == entries).all()
    assert (w.river.ravel()[entries] | (w.water.ravel()[entries] > 0)).all()


def test_pace_slows_a_fire_without_stopping_it():
    def burn(pace):
        w, e = quiet_world(**{"fire.pace": pace, "fire.spread": 0.04, "weather.wind_strength": 0.0, "weather.wind_change": 0.0})
        w.water[:], w.elev[:] = 0.0, 5.0
        w.veg[:], w.growth[:] = Veg.GRASS, 1.0
        w.fuel[:], w.soil[:] = 0.2, 0.0
        update_moisture(w)
        strike(w, e, 64, 64, "test")
        reached = np.zeros_like(w.burning)
        for _ in range(120):
            w.vapour[:] = w.cloud[:] = w.soil[:] = 0.0  # keep it dry
            fire(w, e)
            reached |= w.burning
        ys, xs = np.nonzero(reached)
        return max(np.abs(ys - 64).max(), np.abs(xs - 64).max()), w.burning.any()

    (fast, _), (slow, still_burning) = burn(1.0), burn(0.25)
    assert still_burning and 2 <= slow < 0.45 * fast


def test_the_3d_view_gets_fine_heights_and_the_sides_of_a_block():
    from tonglands.engine import Engine
    from tonglands.protocol import decode_frame, encode_frame, sides

    w = generate(load(overrides={"world.width": 128, "world.height": 128}))
    header, layers = decode_frame(encode_frame(Engine(w, []), {"x": 100, "y": 5, "w": 40, "h": 30, "layers": ["veg", "elev16", "water16"]}))
    fine = {l["name"]: l for l in header["layers"]}
    xs = (100 + np.arange(40)) % 128
    for name, field in (("elev16", w.elev), ("water16", w.water)):
        back = layers[name] * (fine[name]["max"] / 65535)
        assert layers[name].shape == (30, 40) and np.abs(back - field[5:35][:, xs]).max() < 0.001
    assert np.array_equal(layers["veg"], w.veg[5:35][:, xs])
    s = sides(w, 100, 5, 40, 30)
    assert [len(s[k]["layers"]) for k in ("north", "south", "west", "east")] == [40, 40, 30, 30]
    assert s["east"]["layers"][3] == w.column((100 + 39) % 128, 8)


def test_small_worlds_have_hills_valleys_and_water_too():
    from tonglands.config import load
    from tonglands.terrain import generate, landforms

    for size, high in ((16, 1.5), (32, 3), (64, 5), (128, 9)):
        for seed in range(6):
            w = generate(load(overrides={"world.width": size, "world.height": size, "world.seed": seed}))
            low, top = np.percentile(w.elev, [2, 98])
            assert top - low > high, (size, seed)
            assert (0.05 if size > 16 else 0) < (w.water > 0.05).mean() < 0.55, (size, seed)
    tc = load()["terrain"]
    assert landforms(256, 256, tc) == landforms(400, 300, tc) == (128, 1)  # there is room for the large ones
    assert landforms(32, 200, tc) == (16, 0.125)

import tomllib

from tonglands import tuning
from tonglands.agents import models
from tonglands.config import load


def test_apply_clamps_and_refuses_unknown_keys():
    cfg = load()
    assert tuning.apply(cfg, "climate", "rain_rate", 99.0)
    assert cfg["climate"]["rain_rate"] == 0.5  # clamped to the slider's maximum
    assert not tuning.apply(cfg, "world", "seed", 1)  # not tunable live
    assert not tuning.apply(cfg, "climate", "nonsense", 1)


def test_integer_parameters_stay_integers():
    cfg = load()
    tuning.apply(cfg, "water", "substeps", 6.7)
    assert cfg["water"]["substeps"] == 7 and isinstance(cfg["water"]["substeps"], int)


def test_saved_config_reads_back_the_same(tmp_path):
    cfg = load()
    tuning.apply(cfg, "climate", "base_temp", 21.5)
    (tmp_path / "t.toml").write_text(tuning.to_toml(cfg))
    assert load(tmp_path / "t.toml") == cfg


def test_every_tunable_exists_in_the_default_config():
    cfg = load()
    for section, key, *_ in tuning.TUNABLE:
        assert key in cfg[section], f"{section}.{key}"


def test_the_usual_values_are_told_and_a_saved_file_brings_everything_back(tmp_path):
    base, cfg = load(), load()
    tuning.apply(cfg, "wolves", "bite", 500)
    told = {(p["section"], p["key"]): p for p in tuning.describe(cfg, base)["params"]}
    assert (told["wolves", "bite"]["value"], told["wolves", "bite"]["default"]) == (500, base["wolves"]["bite"])
    assert "default" not in tuning.describe(cfg)["params"][0]
    (tmp_path / "tuned.toml").write_text(tuning.to_toml(cfg))
    assert load(str(tmp_path / "tuned.toml")) == cfg  # the kinds of landscape too


def test_how_much_each_local_model_reasons_can_be_changed_and_the_defaults_stay_as_they_are():
    base = load()
    base["minds"]["models"] = [{"name": "Qwen", "provider": "local", "reasoning": 250}, {"name": "Large 9B", "provider": "local"}, {"name": "Haiku", "provider": "anthropic", "effort": "low"}]
    cfg = {**base, "minds": {**base["minds"]}}  # as after loading a save: the very same list
    told = lambda: {p["key"]: p for p in tuning.describe(cfg, base)["params"] if p["section"] == "minds"}
    assert set(told()) == {"spend_limit", "reasoning:Qwen", "at_stake:Qwen", "reasoning:Large 9B", "at_stake:Large 9B"}  # the paid one has its effort
    assert told()["reasoning:Qwen"]["value"] == told()["reasoning:Qwen"]["default"] == 250 and told()["reasoning:Qwen"]["integer"]
    assert tuning.apply(cfg, "minds", "reasoning:Large 9B", 500.4) and tuning.apply(cfg, "minds", "reasoning:Qwen", 99999)
    assert (told()["reasoning:Large 9B"]["value"], told()["reasoning:Large 9B"]["default"], told()["reasoning:Qwen"]["value"]) == (500, 0, 2000)
    assert [models.reasoning(m) for m in cfg["minds"]["models"]] == [2000, 500, 0]
    # The other one stays where it was, also if it wasn't in the config by itself.
    assert [models.reasoning(m, True) for m in cfg["minds"]["models"]] == [250, 0, 0]
    assert tuning.apply(cfg, "minds", "at_stake:Qwen", 700) and told()["at_stake:Qwen"]["value"] == 700 and told()["reasoning:Qwen"]["value"] == 2000
    assert not tuning.apply(cfg, "minds", "reasoning:Haiku", 5) and not tuning.apply(cfg, "minds", "reasoning:Nobody", 5)
    assert "reasoning" not in base["minds"]["models"][1] and tomllib.loads(tuning.to_toml(cfg))["minds"]["models"] == cfg["minds"]["models"]
    tuning.defaults(cfg, base)
    assert [(models.reasoning(m), models.reasoning(m, True)) for m in cfg["minds"]["models"]] == [(250, 250), (0, 0), (0, 0)]

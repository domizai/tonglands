"""Once nobody can think any more the world stops and says why, instead of letting everybody starve beside full bushes."""

import asyncio

from test_switching import HAIKU, LUNA, keys, world  # noqa: F401
from tonglands.agents.mind import AgentRuntime
from tonglands.engine import Engine
from tonglands.host import handle_control
from tonglands.systems import SYSTEMS

LOCAL = {"name": "Local", "provider": "local", "share": 1}


def begins(w, limit=1.0, spent=0.0):
    """A world that nobody thinks in by themselves here: who could is what counts."""
    w.cfg["minds"]["spend_limit"] = limit
    e = Engine(w, SYSTEMS)
    e.runtime = AgentRuntime(e)
    e.runtime.line("Haiku").usd = spent
    for a in w.agents.values():
        a.wake = False
    return e


def runs(e, seconds=0.3):
    """Lets it run for a moment; how many ticks it got on."""
    async def go():
        began, task = e.world.tick, asyncio.create_task(e.run())
        await asyncio.sleep(seconds)
        task.cancel()
        return e.world.tick - began

    e.speed = 0
    for a in e.world.agents.values():
        a.wake = False
    return asyncio.run(go())


def press(e, **how):
    handle_control(e, {"action": "play", **how})


def test_at_the_limit_it_stops_says_why_and_goes_on_once_it_is_raised(keys):  # noqa: F811
    e = begins(world(HAIKU))
    press(e)
    assert runs(e) > 0 and e.running and e.status()["stuck"] is None
    e.runtime.line("Haiku").usd = 1.0
    assert runs(e) == 0 and not e.running and e.status()["stuck"] == {"why": "spent"}
    press(e)  # pressing Play alone changes nothing about it
    assert runs(e) == 0 and e.status()["stuck"] == {"why": "spent"}
    e.world.cfg["minds"]["spend_limit"] = 2.0
    assert e.status()["stuck"] is None and not e.running  # it waits for whoever raised it to press Play
    press(e)
    assert runs(e) > 0 and e.running


def test_whoever_wants_to_can_let_it_go_on_without_them_until_they_can_think_again(keys):  # noqa: F811
    e = begins(world(HAIKU), spent=1.0)
    press(e, without=True)
    assert runs(e) > 0 and e.running and e.status()["stuck"] is None
    e.world.cfg["minds"]["spend_limit"] = 2.0
    assert runs(e) > 0
    e.runtime.line("Haiku").usd = 2.0  # the next time it is asked anew
    assert runs(e) == 0 and e.status()["stuck"] == {"why": "spent"}


def test_as_long_as_anybody_can_think_or_another_model_can_stand_in_it_goes_on(keys):  # noqa: F811
    w = world(HAIKU, LUNA)
    next(iter(w.agents.values())).model = "Luna"
    e = begins(w, limit=5.0)
    e.runtime.line("Haiku").state, e.runtime.line("Haiku").until = "refused", float("inf")
    assert e.runtime.speechless(w) is None  # Luna thinks on
    e = begins(world(HAIKU, LOCAL), spent=1.0)
    assert e.runtime.speechless(e.world) is None  # the local one is about to take over
    for state in ("busy", "unreachable", "error"):  # that passes
        e = begins(world(HAIKU))
        e.runtime.line("Haiku").state, e.runtime.line("Haiku").until = state, float("inf")
        assert e.runtime.speechless(e.world) is None, state


def test_a_local_model_that_does_not_run_keeps_nobody_from_starving(keys):  # noqa: F811
    w = world(HAIKU, LOCAL)
    next(iter(w.agents.values())).model = "Local"
    e = begins(w, spent=1.0)
    assert e.runtime.speechless(w) is None  # as far as one knows, it is there
    e.runtime.line("Local").state = "unreachable"
    e.runtime.line("Local").leave_alone(99)
    assert e.runtime.speechless(w) == {"why": "spent"}
    for a in w.agents.values():
        a.model = "Local"
    assert e.runtime.speechless(w) is None  # once it is back, they think on by themselves


def test_a_key_that_is_refused_stops_it_and_play_asks_once_more(keys):  # noqa: F811
    e = begins(world(HAIKU))
    line = e.runtime.line("Haiku")
    line.state, line.until, line.said = "refused", float("inf"), "Refused: Anthropic doesn't accept the key"
    press_before = e.runtime.speechless(e.world)
    assert press_before == {"why": "refused", "said": "Refused: Anthropic doesn't accept the key"}
    press(e)
    assert line.state == "not yet asked" and runs(e) > 0


def test_without_a_key_it_stops_only_where_somebody_has_thought_before(keys, monkeypatch):  # noqa: F811
    w = world(HAIKU)
    for name in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("ANTHROPIC_CONFIG_DIR", "/nowhere")
    e = begins(w)
    assert e.runtime.speechless(w) is None  # a new one, which one may just want to look at
    w.minds["Haiku"] = {"calls": 3}
    assert e.runtime.speechless(w) == {"why": "no key"}
    for a in w.agents.values():
        a.alive = False
    assert e.runtime.speechless(w) is None  # that is another ending

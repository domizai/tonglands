"""Once nobody can think any more the world stops and says why, instead of letting everybody starve beside full bushes."""

import asyncio

import pytest

from test_host import play
from test_saves import folder  # noqa: F401
from test_switching import HAIKU, LUNA, keys, world  # noqa: F401
from tonglands import engine
from tonglands.agents import mind, models
from tonglands.agents.mind import AgentRuntime
from tonglands.engine import Engine
from tonglands.host import handle_control
from tonglands.protocol import decode_frame
from tonglands.systems import SYSTEMS

LOCAL = {"name": "Local", "provider": "local", "share": 1}


def costs(w, usd):
    """So much has been paid for this world."""
    w.minds["Haiku"] = {"calls": 3, "usd": usd} if usd else {}


def begins(w, limit=1.0, spent=0.0):
    """A world that nobody thinks in by themselves here: who could is what counts."""
    w.cfg["minds"]["spend_limit"] = limit
    e = Engine(w, SYSTEMS)
    e.runtime = AgentRuntime(e)
    costs(w, spent)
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
    costs(e.world, 1.0)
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
    e.runtime.line("Haiku").state = "online"  # somebody has thought again
    assert runs(e) > 0
    costs(e.world, 2.0)  # the next time it is asked anew
    assert runs(e) == 0 and e.status()["stuck"] == {"why": "spent"}


def test_as_long_as_anybody_can_think_or_another_model_can_stand_in_it_goes_on(keys):  # noqa: F811
    w = world(HAIKU, LUNA)
    next(iter(w.agents.values())).model = "Luna"
    e = begins(w, limit=5.0)
    e.runtime.line("Haiku").state, e.runtime.line("Haiku").until = "refused", float("inf")
    assert e.runtime.speechless(w) is None  # Luna thinks on
    e = begins(world(HAIKU, LOCAL), spent=1.0)
    assert e.runtime.speechless(e.world) is None  # the local one is about to take over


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
    w.minds.clear()
    assert e.runtime.speechless(w) is None  # nobody has ever thought here: one may just want to look at it
    w.minds["Local"] = {"calls": 3}
    assert e.runtime.speechless(w) == {"why": "waits"}  # once it is back, they think on by themselves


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


@pytest.mark.parametrize("state", ["busy", "unreachable"])
def test_what_passes_by_itself_it_waits_for_and_goes_on_by_itself(keys, monkeypatch, state):  # noqa: F811
    monkeypatch.setattr(engine, "SHORT", 0.1)
    e = begins(world(HAIKU))
    line = e.runtime.line("Haiku")
    press(e)
    assert runs(e) > 0
    line.state, line.until, line.said = state, float("inf"), "Anthropic can't be reached"
    assert runs(e) == 0 and e.running and e.waiting  # it isn't paused
    assert e.status()["stuck"] == {"why": "waits", "said": "Anthropic can't be reached"}
    line.state, line.until = "online", 0.0
    assert runs(e) > 0 and e.status()["stuck"] is None
    line.state, line.until = state, float("inf")
    press(e, without=True)
    assert runs(e) > 0


def test_an_answer_that_makes_no_sense_holds_nobody_up(keys):  # noqa: F811
    e = begins(world(HAIKU))
    e.runtime.line("Haiku").state, e.runtime.line("Haiku").until = "error", float("inf")
    press(e)
    assert runs(e) > 0 and e.stuck is None


def test_a_short_wait_is_not_worth_a_word(keys):  # noqa: F811
    e = begins(world(HAIKU))
    press(e)
    e.runtime.line("Haiku").state, e.runtime.line("Haiku").until = "busy", float("inf")
    assert runs(e) == 0 and e.status()["stuck"] is None


def test_it_waits_as_long_as_one_of_the_models_comes_back_by_itself(keys):  # noqa: F811
    """As with two providers: the one has reached its limit, the other one is only overloaded."""
    w = world(HAIKU, LUNA)
    next(iter(w.agents.values())).model = "Luna"
    e = begins(w, limit=5.0)
    for name, state in (("Luna", "refused"), ("Haiku", "busy")):
        e.runtime.line(name).state, e.runtime.line(name).until = state, float("inf")
    assert e.runtime.speechless(w) == {"why": "waits"}
    e.runtime.line("Haiku").state = "refused"
    assert e.runtime.speechless(w)["why"] == "refused"


def test_the_page_hears_of_it_although_no_time_goes_by(keys, folder, monkeypatch):  # noqa: F811
    monkeypatch.setattr(engine, "SHORT", 0.4)

    async def talk(host, page):
        await page.until(lambda: page.frames)
        e, told = host.engine, lambda: decode_frame(page.frames[-1])[0]["status"]
        e.world.cfg["minds"]["models"], e.world.cfg["minds"]["spend_limit"] = [dict(HAIKU)], 1.0
        for a in e.world.agents.values():
            a.model, a.wake = "Haiku", False
        line = e.runtime.line("Haiku")
        line.state, line.until = "busy", float("inf")
        e.play()
        await page.until(lambda: told()["stuck"] == {"why": "waits"} and told()["running"])
        line.state, line.until = "online", 0.0
        costs(e.world, 1.0)
        await page.until(lambda: told()["stuck"] == {"why": "spent"} and not told()["running"])

    play(talk)


def test_a_whole_outage_costs_the_world_no_time(keys, monkeypatch):  # noqa: F811
    """A provider can't be reached for a while: asked again and again, until it answers."""
    monkeypatch.setattr(mind, "TRIES_AGAIN", 0.2)
    monkeypatch.setattr(mind, "LONGEST", 0.2)
    w, asked, down = world(HAIKU), [], [False]

    async def llm(messages, options):
        asked.append(down[0])
        if down[0]:
            raise models.Refused("unreachable", 0.1, "Anthropic can't be reached")
        return '{"thought": "", "goal": "", "action": "wait", "entries": [], "cross_out": []}', {}

    async def go():
        e = Engine(w, SYSTEMS)
        e.runtime = AgentRuntime(e, llm=llm)
        e.runtime._write_log = lambda entry: None
        e.speed = 0
        tasks = [asyncio.create_task(e.run()), asyncio.create_task(e.runtime.run())]
        wakes = lambda: [setattr(a, "wake", True) for a in w.agents.values()]
        try:
            e.play()
            wakes()
            await asyncio.sleep(0.5)
            before = w.tick
            down[0] = True
            wakes()
            while not asked[-1]:
                await asyncio.sleep(0.01)
            await asyncio.sleep(0.1)
            stood = w.tick
            await asyncio.sleep(1.5)
            assert before > 0 and w.tick - stood <= 2 and e.running and asked.count(True) >= 3, (w.tick - stood, asked.count(True))
            down[0] = False
            await asyncio.sleep(1.0)
            assert w.tick > stood + 5 and not asked[-1] and e.stuck is None
        finally:
            for t in tasks:
                t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await e.runtime.close()

    asyncio.run(go())

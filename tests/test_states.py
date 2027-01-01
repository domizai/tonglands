"""The word beside each name in the Status panel: "idle" said nothing, and was wrong for who made a pot."""

from test_axes import being, do, scene

from tonglands.protocol import agent_detail, agents_summary


def test_waiting_is_a_decision_and_standing_is_not():
    a = being()
    w, e = scene(a)
    state = lambda: agents_summary(w)[0]["state"]
    assert state() == "standing"  # it has not decided anything yet
    do(w, e, a, action="wait")
    assert state() == "waiting"
    a.thinking = True
    assert state() == "thinking"
    a.thinking = False
    do(w, e, a, action="say", text="Hello")
    assert state() == "standing"
    a.boat = "boat1"
    assert state() == "sitting"


def test_the_panel_is_told_how_far_it_sees_and_is_heard():
    a = being()
    w, _ = scene(a)
    w.cfg["agents"]["hearing"] = 6
    now = agent_detail(w, a.id)["now"]
    assert now["hearing"] == 6 and now["sight"] >= 5

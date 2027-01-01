"""What a shelter is good for besides warmth: better sleep, and a place to keep things. And that one feels how much warmer it is."""

import pytest
from test_pots import being, scene
from test_pots import do as act

from tonglands import saves
from tonglands.agents import choices, pots, stores, tiredness
from tonglands.agents.character import anger_at
from tonglands.agents.knowledge import CHAPTERS
from tonglands.agents.perception import perceive
from tonglands.agents.system import _notice_shelter
from tonglands.things import describe
from tonglands.systems.shelters import shelters

HOUR = 10


def plain(results):
    return [r.split(": ", 1)[1] for r in results]


def do(*args, **kw):
    said = act(*args, **kw)
    return plain([said])[0] if said else ""


def hut(w, x=20, y=20, state=1.0, by=("Ann",)):
    w.shelter[y, x] = state
    w.veg[y, x] = 0
    w.makers[(x, y)] = list(by)
    for i in by:
        w.agents[i].places.append({"name": "my shelter", "x": x, "y": y, "kind": "shelter", "visited": 0, "from": None})
    return x, y


def food(**kinds):
    return [{"kind": k, "food": v} for k, v in kinds.items()]


def test_in_a_shelter_five_hours_of_sleep_do_as_much_as_seven_outside():
    long = []
    for state in (0.0, 0.5, 1.0):
        a = being(tired=41.0)
        w, e = scene(a, **{"tiredness.enabled": True, "agents.metabolism": 0.0})
        a.idle_since = 10**9
        if state:
            hut(w, state=state)
        w.cfg["shelter"]["wear"] = 0.0
        do(w, e, a, "sleep")
        start = w.tick
        while a.is_sleeping(w.tick):
            e.step()
        long.append((w.tick - start) / HOUR)
        assert a.tired < 1.2
        e.step()
        assert any("rested sooner" in r for r in a.results) == bool(state)
    assert long == pytest.approx([7.0, 5.83, 5.0], abs=0.15)


def test_a_short_sleep_is_shorter_too_and_it_can_be_switched_off():
    a = being(tired=2.0)
    w, e = scene(a, **{"tiredness.enabled": True})
    hut(w)
    do(w, e, a, "sleep")
    assert a.sleeping_until - w.tick == round(w.cfg["agents"]["sleep_ticks"] / 1.4)
    for off in (0, 7, 9):
        w.cfg["tiredness"]["sleep_sheltered"] = off
        assert tiredness.faster(w, a) == 1.0


WILD = {"tiredness.enabled": True, "tiredness.sleep_wild": 9, "tiredness.night_wild": -360.0, "tiredness.night_sheltered": 100.0, "agents.metabolism": 0.0, "agents.cold_cost": 0.0, "agents.cold_bites": 0.0, "campfire.spark": 0.0}


def night(prepare=lambda w: None, during=lambda w: None):
    """Hours of sleep after 41 awake, what they cost, and what one is told on waking up."""
    a = being(tired=41.0, energy=9000)
    w, e = scene(a, **WILD)
    a.idle_since = 10**9
    prepare(w)
    do(w, e, a, "sleep")
    start = w.tick
    while a.is_sleeping(w.tick):
        during(w)
        e.step()
    long, brought = (w.tick - start) / HOUR, a.energy - 9000
    assert a.tired < 1.2
    e.step()
    return long, brought, next(r for r in plain(a.results) if r.startswith("you wake up"))


def fire(w):
    w.campfire[20, 21], w.fireplace[20, 21] = 10**4, True


def test_a_night_costs_energy_in_the_open_none_by_a_fire_and_brings_some_in_a_shelter():
    wild, by_fire, home = night(), night(fire), night(hut)
    both = night(lambda w: (fire(w), hut(w)))
    assert [n[0] for n in (wild, by_fire, home, both)] == pytest.approx([9.0, 7.0, 5.0, 5.0], abs=0.15)
    assert [n[1] for n in (wild, by_fire, home, both)] == pytest.approx([-360, 0, 100, 100], abs=5)
    assert "slept badly out in the open" in wild[2] and "It cost you 36" in wild[2] and by_fire[2].endswith("ticks of sleep") and "slept well in the shelter" in home[2] and "It gave you 9" in home[2]
    half = night(lambda w: hut(w, state=0.2))  # a poor roof is better than none
    assert 7.0 < half[0] < 9.0 and wild[1] < half[1] < 0


def test_if_the_fire_goes_out_it_sleeps_on_until_it_is_rested():
    def out(w):
        if w.agents["Ann"].tired < 20.5:
            w.campfire[:], w.fireplace[:] = 0, False
    long, brought, _ = night(fire, out)
    assert 7.5 < long < 8.5 and -200 < brought < -160


def test_a_fire_two_steps_away_warms_but_is_too_far_to_sleep_well():
    def further(w):
        w.campfire[20, 22], w.fireplace[20, 22] = 10**4, True
    assert night(further)[:2] == pytest.approx((9.0, -360), abs=5)


def test_nobody_can_live_on_sleep_or_get_more_than_full():
    a = being(tired=0.0, energy=5000)
    w, _ = scene(a, **WILD)
    hut(w)
    assert tiredness.brings(w, a) == 0
    a.tired = 5.0
    assert tiredness.brings(w, a) == pytest.approx(100 / 5 / HOUR)
    a.energy = w.cfg["agents"]["max_energy"]
    assert tiredness.brings(w, a) == 0
    w.shelter[:] = 0
    a.tired = 0.0
    assert tiredness.brings(w, a) == pytest.approx(-360 / 9 / HOUR)  # out in the open even a nap costs something


def test_things_go_in_and_come_out_again():
    a = being(wood=5, clay=2, spears=1, axe=7, carrying=food(berries=1.0, fish=0.5))
    a.add_seeds("grain", 6, None)
    w, e = scene(a)
    s = hut(w)
    assert do(w, e, a, "put", "s1", text="wood") == "you put 5 wood into the shelter; it holds 5 wood; room for 12.0 food and 11 wood"
    assert "1.00 berries and 0.50 fish" in do(w, e, a, "put", "s1", text="food") and not a.carrying
    for what in ("axe", "spear", "clay", "grain seeds"):
        assert do(w, e, a, "put", "my shelter", text=what).startswith("you put ")
    assert (a.wood, a.clay, a.spears, a.axe, a.seeds) == (0, 0, 0, 0, {}) and not w.lying and not w.spears
    assert stores.holds_words(w, s) == "5 wood, 1.0 berries, 0.5 fish, 1 axe, 1 spear, 2 clay, 6 grain seeds"
    for what in ("wood", "axe", "spear", "clay", "grain seeds", "fish"):
        assert do(w, e, a, "take", "s1", text=what).startswith("you take ")
    assert (a.wood, a.clay, a.spears, a.axe, a.seed_count("grain")) == (5, 2, 1, 7, 6) and [i["kind"] for i in a.carrying] == ["fish"]
    assert "there is no wood in the shelter; it holds 1.0 berries" in do(w, e, a, "take", "s1", text="wood")
    do(w, e, a, "take", "s1")
    assert not w.stores and "nothing in the shelter" in do(w, e, a, "take", "s1")


@pytest.mark.parametrize("target,text", [("s1", "berries"), ("berries", "s1"), ("shelter", "berries"), ("berries from the shelter", ""), ("", "berries out of my shelter"), ("berries", "from my shelter"), ("my shelter", "some berries")])
def test_it_is_understood_however_they_say_it(target, text):
    a = being()
    w, e = scene(a)
    s = hut(w)
    w.stores[s] = [{"kind": "wood", "amount": 9, "by": ["Ann"]}, {"kind": "berries", "amount": 1.0, "by": ["Ann"]}]
    assert do(w, e, a, "take", target, text=text).startswith("you take 1.00 berries out of the shelter")


def test_what_has_nothing_to_do_with_it_stays_as_it_was():
    a = being(wood=3)
    w, e = scene(a)
    hut(w)
    w.veg[20, 21], w.growth[20, 21] = 6, 1.0
    a.targets = perceive(w, a)[1]
    assert stores.asked(w, a, "t1", "wood for a shelter") is None and stores.asked(w, a, "wood", "for my shelter") is None and stores.asked(w, a, "s2", "wood") is None
    assert "beside you" in do(w, e, a, "put", "", text="wood") and not w.stores and len(w.lying) == 1


def test_one_walks_to_it_first():
    a = being(x=26, wood=2)
    w, e = scene(a)
    s = hut(w)
    do(w, e, a, "put", "my shelter", text="wood", ticks=40)
    assert w.stores[s][0]["amount"] == 2 and "into the shelter" in a.results[-1]
    a.x = 26
    do(w, e, a, "take", "my shelter", text="wood", ticks=40)
    assert a.wood == 2 and not w.stores


def test_there_is_only_so_much_room():
    a = being(wood=8, clay=2, carrying=food(fruit=2.0))
    w, e = scene(a)
    s = hut(w)
    w.stores[s] = [{"kind": "wood", "amount": 12, "by": ["Ann"]}, {"kind": "grain", "amount": 11.5, "by": ["Ann"]}]
    assert "4 wood" in do(w, e, a, "put", "s1", text="wood") and a.wood == 4 and "no room for more wood" in do(w, e, a, "put", "s1", text="wood")
    assert "0.50 fruit" in do(w, e, a, "put", "s1", text="fruit") and a.carried_food() == pytest.approx(1.5)
    assert "2 clay" in do(w, e, a, "put", "s1", text="clay") and "you carry no meat" in do(w, e, a, "put", "s1", text="meat")


def test_food_keeps_twice_as_long_in_it_and_less_so_in_half_a_shelter():
    a = being(carrying=food(berries=1.0))
    w, e = scene(a)
    left = []
    for state in (1.0, 0.5):
        s = hut(w, state=state)
        w.stores[s] = [{"kind": "berries", "amount": 1.0, "by": ["Ann"]}, {"kind": "wood", "amount": 3, "by": ["Ann"]}]
        for w.tick in range(0, 2 * 240, 20):
            pots.spoil(w)
        left.append(w.stores[s][0]["amount"])
        assert w.stores[s][1]["amount"] == 3
    assert left == pytest.approx([0.5**0.5, 0.5 ** (1 / 1.5)], abs=0.01) and a.carried_food() < 0.3


def test_one_eats_out_of_it():
    a, b = being(energy=2000), being("Bob", x=21, energy=2000)
    w, e = scene(a, b)
    s = hut(w)
    w.stores[s] = [{"kind": "berries", "amount": 3.0, "by": ["Ann"]}, {"kind": "wood", "amount": 3, "by": ["Ann"]}]
    do(w, e, a, "eat", "berries")
    assert a.energy > 2000 and w.stores[s][0]["amount"] == pytest.approx(2.0, abs=0.01)
    do(w, e, b, "eat", "berries")  # not theirs, and they didn't say so
    assert b.energy == 2000
    do(w, e, b, "eat", "s1")
    assert b.energy > 2000 and "no such food" in do(w, e, b, "eat", "fish from s1")


def test_the_builder_is_angry_at_whoever_helps_themselves_but_not_at_their_family():
    a, b, c = being(), being("Bob", x=21), being("Cat", x=19, parents=["Ann"])
    a.children = ["Cat"]
    w, e = scene(a, b, c)
    s = hut(w)
    w.stores[s] = [{"kind": "wood", "amount": 9, "by": ["Ann"]}]
    do(w, e, c, "take", "s1", text="wood")
    assert not anger_at(w, a, "Cat") and w.agents["Cat"].wood > 0 and "of" in e.events[-1]
    do(w, e, b, "take", "s1", text="wood")
    assert anger_at(w, a, "Bob") > 0.2 and a.bonds["Bob"]["took_store"] == 1 and "Bob takes wood out of your shelter" in plain(a.results)
    a.sleeping_until, b.wood, a.anger = 10**6, 0, {}
    w.stores[s] = [{"kind": "wood", "amount": 9, "by": ["Ann"]}]
    do(w, e, b, "take", "s1", text="wood")
    assert not anger_at(w, a, "Bob")  # asleep, it sees nothing


def test_a_guest_may_take_back_what_it_has_put_there():
    a, b = being(), being("Bob", x=21, wood=3)
    w, e = scene(a, b)
    hut(w)
    do(w, e, b, "put", "s1", text="wood")
    assert "Bob puts 3 wood into your shelter" in plain(a.results)
    do(w, e, b, "take", "s1", text="wood")
    assert b.wood == 3 and not anger_at(w, a, "Bob") and "of" not in e.events[-1]


def test_when_the_shelter_falls_apart_everything_lies_on_the_ground():
    a = being()
    w, e = scene(a)
    s = hut(w, state=0.0201)
    w.stores[s] = [{"kind": "wood", "amount": 9, "by": ["Ann"]}, {"kind": "berries", "amount": 3.0, "by": ["Ann"]}, {"kind": "axe", "amount": 5, "by": ["Ann"]}, {"kind": "spear", "amount": 2, "by": ["Ann"]}]
    shelters(w, e)
    assert not w.shelter.any() and not w.stores and len(w.spears) == 2
    assert {t["kind"]: t["amount"] for t in w.lying.values()} == {"wood": 9, "berries": 3.0, "axe": 5}


def test_taking_wood_out_of_it_teaches_nothing_about_trees():
    a = being(knows=[])
    w, e = scene(a)
    s = hut(w)
    w.stores[s] = [{"kind": "wood", "amount": 9, "by": ["Ann"]}]
    from tonglands.agents.knowledge import learn_from_deeds
    since = e.events[-1]["id"] + 1 if e.events else 0
    do(w, e, a, "take", "s1", text="wood")
    learn_from_deeds(w, e, since)
    assert a.knows == []


def test_one_sees_what_is_in_it_from_close_by_and_remembers_it():
    a, b = being(knows=["shelters"]), being("Bob", x=21, knows=[])
    w, e = scene(a, b)
    s = hut(w)
    entry = lambda who: next(x for x in perceive(w, who)[0]["seen"] if x["id"] == "s1")
    assert entry(a)["holds"] == "empty; room for 12.0 food and 16 wood" and "holds" not in entry(b)  # what it is good for one has to know
    w.stores[s] = [{"kind": "wood", "amount": 9, "by": ["Ann"]}]
    assert entry(b)["holds"].startswith("9 wood; room")
    e.step()
    place = lambda: perceive(w, a)[0]["your_places"][0]
    assert "held_when_you_left" not in place()
    a.x = 30
    w.stores.clear()  # somebody has taken it: that isn't known
    assert place()["held_when_you_left"] == "9 wood"


def test_one_feels_how_much_warmer_it_is_inside_but_not_all_the_time():
    a = being(knows=[])
    w, e = scene(a)
    felt = lambda: [r for r in plain(a.results) if "warmer than outside" in r]
    hut(w)
    w.temperature[:] = 18.0
    _notice_shelter(w, a)
    assert not felt()  # it isn't cold
    w.temperature[:] = 0.0
    _notice_shelter(w, a)
    assert not felt()  # it was in there before
    a.x = 30
    _notice_shelter(w, a)
    a.x = 20
    a.plan = {"kind": "move"}
    _notice_shelter(w, a)
    assert not felt()  # only passing by
    a.plan = None
    _notice_shelter(w, a)
    assert felt() == ["in the shelter it feels about 15 degrees warmer than outside"]
    for a.x in (30, 20):
        _notice_shelter(w, a)
    assert len(felt()) == 1
    w.tick += 200
    w.rain[:] = 0.001
    for a.x in (30, 20):
        _notice_shelter(w, a)
    assert felt()[-1] == "in the shelter it feels about 21 degrees warmer than outside, and hardly any rain comes in"


def test_whoever_knows_about_shelters_knows_all_of_it():
    w, _ = scene(being(), **{"tiredness.enabled": True})
    text = CHAPTERS["shelters"][0](w.cfg)
    assert "after 5 hours instead of 7" in text and "room for 12 food, 16 wood" in text and "twice as long" in text


def test_the_panel_the_avatar_and_a_save_have_it_too(tmp_path):
    a = being(wood=2, energy=2000)
    w, e = scene(a)
    s = hut(w)
    w.stores[s] = [{"kind": "berries", "amount": 3.0, "by": ["Ann"]}, {"kind": "clay", "amount": 1, "by": ["Ann"]}]
    told = next(t for t in describe(w, *s) if t["title"] == "Shelter")
    assert "Holds 3.0 berries, 1 clay" in told["facts"] and told["bars"][1] == {"name": "Food in it", "share": 0.25}
    out = choices._things(w, a, *s)[1]
    assert [o["label"] for o in out] == ["Eat from it", "Take out", "Keep here 2 wood", "Make a house of it", "Sleep here"]
    decision = choices.decide(w, a, out[1]["options"][0]["act"])
    from tonglands.agents.actions import apply_decision
    apply_decision(w, e, a, decision)
    assert a.carried_food() > 0.5
    apply_decision(w, e, a, choices.decide(w, a, out[2]["act"]))
    assert a.wood == 0
    saves.write(tmp_path / "s.npz", *saves.snapshot(e, "s"))
    assert saves.read(tmp_path / "s.npz", w.cfg).world.stores == w.stores and (20, 20) in w.stores

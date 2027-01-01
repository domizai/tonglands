"""Goals: set, kept, changed and dropped by themselves, reached as the simulation sees it where it can; and how persistence matters."""

import pytest
from test_deer import being, scene

from tonglands import saves
from tonglands.agents import aims, belongings, goals, hearts
from tonglands.agents.actions import apply_decision, schema
from tonglands.agents.character import TRAITS, feelings, in_words
from tonglands.agents.knowledge import CHAPTERS, learn
from tonglands.agents.mind import system_prompt
from tonglands.agents.perception import perceive
from tonglands.agents.system import act_now
from tonglands.config import load
from tonglands.protocol import agent_detail
from tonglands.systems import houses


def says(w, e, a, goal, action="wait", **more):
    act_now(w, e, a, {"thought": "", "goal": goal, "action": action, **more})


def reads(w, a):
    return perceive(w, a)[0]["your_goal"]


def told(a, words):
    return [r for r in a.results if words in r]


NONE = "nothing definite"
ONLY_IT = ("", "", "", None)


@pytest.mark.parametrize("text, about", [
    # What is built or made
    ("build a house by the lake", ("make", "house", "", 1)), ("Finish the shelter", ("make", "shelter", "", 1)), ("collect stone to build a house", ("make", "house", "", 1)), ("a rowboat", ("make", "rowboat", "", 1)),
    ("make a pickaxe", ("make", "pickaxe", "", 1)), ("get an axe", ("make", "axe", "", 1)), ("build two houses", ("make", "house", "", 2)), ("build spears", ("make", "spear", "", None)),
    ("build a wall around my field", ("make", "wall", "", None)), ("gather 3 more wood to build a house", ("make", "house", "", 1)), ("gather wood, clay, and stone to build a house", ("make", "house", "", 1)),
    ("complete the house by gathering 5 wood, 4 clay and 4 stone", ("make", "house", "", 1)), ("collect wood and clay for the shelter", ("make", "shelter", "", 1)), ("find resources (wood, clay, stone) to build a shelter", ("make", "shelter", "", 1)),
    ("build a house to store food and farm safely", ("make", "house", "", 1)), ("build a house and farm", ("make", "house", "", None)), ("build 5 pieces of wall", ("make", "wall", "", 5)), ("build a shelter and store food for winter", ("make", "shelter", "", None)),
    ("build a shelter and learn farming", ("make", "shelter", "", None)),
    # What else the simulation can tell
    ("learn fishing", ("learn", ["fishing"], "", 1)), ("learn fishing and farming", ("learn", ["farming", "fishing"], "", 1)), ("survive and learn how to build a shelter", ("learn", ["shelters"], "", 1)),
    ("teach Momo about farming", ("teach", "farming", "Momo", 1)), ("teach Momo", ("teach", "", "Momo", 1)), ("go fishing", ("fish", "", "", 1)), ("catch 3 fish", ("fish", "", "", 3)),
    ("hunt a Mellow", ("hunt", "Mellow", "", 1)), ("kill mellow10 for meat", ("hunt", "Mellow", "", 1)), ("fish in the lake", ("fish", "", "", 1)), ("go hunting", ("hunt", "", "", 1)), ("kill the monster", ("hunt", "monster", "", 1)), ("collect 6 wood and four stones", ("collect", {"wood": 6, "stone": 4}, "", 1)),
    ("have a child with Momo", ("child", "", "Momo", 1)), ("have children", ("child", "", "", None)),
    ("find food", ("food", "", "", 1)), ("gather food and survive", ("food", "", "", 1)), ("look for something to eat", ("food", "", "", 1)), ("find food for Momo", ("", "", "Momo", None)),
    # What only it can tell: something to do and what with, a being, a place
    ("collect wood", ONLY_IT), ("store food for winter", ONLY_IT), ("protect my field", ONLY_IT), ("find a safe place to live", ONLY_IT), ("see what lies in the north", ONLY_IT), ("rest at the old oak", ONLY_IT),
    ("collect food to plant seeds, then explore and learn more about this world", ONLY_IT), ("learn from Momo", ("", "", "Momo", None)),
    ("become friends with Momo", ("", "", "Momo", None)), ("visit Momo's house", ("", "", "Momo", None)),
    # Nothing definite
    *((t, NONE) for t in ("survive", "Survive and learn the world", "learn survival skills", "gather resources and survive", "store food", "get stronger", "build", "thrive", "be happy", "become wise", "make peace", "hatch an egg", "learn from others")),
])
def test_what_a_goal_is_about(text, about):
    got = aims.understood(text, ["Momo", "Pip"], ["the old oak"], list(CHAPTERS))
    assert (NONE if got is None else (got["do"], got["what"], got["who"], got["n"])) == about


def test_it_keeps_its_goal_until_it_says_otherwise():
    a = being()
    w, e = scene(a, being("Momo", 60))
    assert reads(w, a) == "none"
    says(w, e, a, "become friends with Momo.")
    assert reads(w, a) == "become friends with Momo" and not [x for x in e.events if x["kind"] == "set_goal"]
    since = a.goal["tick"]
    w.tick += w.cfg["time"]["day_ticks"] // 2
    for same in ("", "keep", "Become friends with Momo", "to become a friend with Momo", "become friends with Momo!"):
        says(w, e, a, same)
        assert a.goal["tick"] == since and a.goal["text"] == "become friends with Momo", same
    assert "(for 0.5 days)" in reads(w, a)
    e.step()
    e.step()
    assert [x["text"] for x in e.events if x["kind"] == "set_goal"] == ["become friends with Momo"]  # told once, and only what lasts
    apply_decision(w, e, a, {"thought": "", "action": "wait"})  # not a word about it, as from a person or an older model
    assert a.goal
    says(w, e, a, "see what lies in the north")
    assert reads(w, a) == "see what lies in the north" and told(a, "you give up your goal: become friends with Momo")
    says(w, e, a, "none")  # what it wanted only for a moment is no loss worth a word
    assert a.goal is None and reads(w, a) == "none" and [x["text"] for x in e.events if x["kind"] == "gave_up"] == ["become friends with Momo"]


def test_what_only_it_can_tell_it_says_itself_but_not_that_a_house_stands():
    a = being()
    w, e = scene(a, being("Momo", 60))
    says(w, e, a, "become friends with Momo")
    says(w, e, a, "reached")
    assert a.goal is None and told(a, "you have reached your goal: become friends with Momo") and hearts.joy(w, a) > 0
    says(w, e, a, "build a house")
    says(w, e, a, "reached")
    assert a.goal and told(a, "your goal is not reached yet: build a house")


def test_a_house_is_reached_once_it_is_finished_by_all_who_built_it_and_wanted_it():
    a, b, c = being(wood=6, clay=4), being("B", 51, stone=4), being("C", 49)
    b.y = c.y = 51
    w, e = scene(a, b, c)
    says(w, e, a, "build a house by the lake", "build", what="house")
    assert a.goal and "still takes 4 clay" not in reads(w, a)
    line = reads(w, a)
    assert line.startswith("build a house by the lake; the house you have begun (my house, beside you) still takes 4 stone; of that you carry nothing")
    for x in (b, c):
        says(w, e, x, "have a house")
    site = next(iter(w.houses))
    b.targets = {"s1": ("cell", *site)}
    says(w, e, b, "", "build", what="house", target="s1")
    for _ in range(12):
        e.step()
    assert w.house[site[1], site[0]] == houses.FINISHED
    assert a.goal is None and b.goal is None and c.goal  # C hasn't worked on it
    assert told(a, "the house is finished: you have reached your goal: build a house by the lake")
    assert {x["agent"] for x in e.events if x["kind"] == "reached_goal"} == {"A", "B"}


def test_it_reads_what_is_missing_only_if_it_knows_how():
    a, b = being(wood=2, knows=["houses", "rowboats"]), being("B", 52, wood=2, knows=["fire"])
    w, e = scene(a, b)
    for x in (a, b):
        says(w, e, x, "build a house")
    assert reads(w, a) == "build a house; it takes 6 wood, 4 clay and 4 stone; of that you carry 2 wood"
    assert reads(w, b) == "build a house"
    belongings.put(w, "stone", 4, 50, 51)
    assert reads(w, a).endswith("; of that you carry 2 wood and 4 stone lie beside you, not picked up")
    a.wood = 5
    says(w, e, a, "build a rowboat")
    assert reads(w, a) == "build a rowboat; it takes 5 wood; of that you carry 5 wood; that is all it takes"


def test_tools_and_walls():
    a = being(wood=5)
    w, e = scene(a)
    says(w, e, a, "make a spear", "build", what="spear")
    e.step()
    assert a.spears == 1 and a.goal is None and told(a, "the spear is finished: you have reached your goal: make a spear")
    says(w, e, a, "build a wall around my field", "build", what="wall", target="E")
    e.step()
    done = a.goal["done"]
    assert done >= 1 and reads(w, a).startswith(f"build a wall around my field; since then you have built {done} piece")


def test_it_gets_tired_of_what_gets_nowhere_the_less_persistent_the_sooner():
    day = load()["time"]["day_ticks"]
    after = {}
    for p in (0.0, 0.5, 1.0):
        a = being(knows=["houses"])
        w, e = scene(a)
        a.traits = {**dict.fromkeys(TRAITS, 0.5), "persistence": p}
        says(w, e, a, "build a house")
        reads(w, a)
        start = w.tick
        while "tired" not in reads(w, a):
            w.tick += day // 20
        after[p] = (w.tick - start) / day
        w.tick += int(after[p] * day)
        assert "you have had enough of it" in reads(w, a)
        a.wood = 3  # it gets on
        assert "enough" not in reads(w, a) and "tired" not in reads(w, a)
    assert after[0.0] == pytest.approx(1.5 / 4, abs=0.06) and after[0.5] == pytest.approx(1.5, abs=0.06) and after[1.0] == pytest.approx(6, abs=0.06)


def test_giving_up_bothers_the_persistent_and_reaching_it_makes_them_happier():
    felt, joy = {}, {}
    for p in (0.05, 0.95):
        a = being()
        w, e = scene(a, being("Momo", 60))
        a.traits = {**dict.fromkeys(TRAITS, 0.5), "persistence": p}
        says(w, e, a, "become friends with Momo")
        says(w, e, a, "none")
        assert not a.gave_up  # a passing whim
        says(w, e, a, "become friends with Momo")
        w.tick += 1200
        says(w, e, a, "none")
        felt[p] = [words for _, words in feelings(w, a) if "given up your goal" in words]
        says(w, e, a, "see the north")
        says(w, e, a, "reached")
        joy[p] = hearts.joy(w, a)
        assert in_words(w.cfg, a) == [TRAITS["persistence"][p > 0.5]]
    assert not felt[0.05] and felt[0.95] == ["it bothers you that you have given up your goal: become friends with Momo"]
    assert joy[0.95] > 1.5 * joy[0.05]


def test_the_answer_has_room_for_it_before_the_action_and_the_rules_explain_it():
    for shape in schema(load())["anyOf"]:
        assert list(shape["properties"])[:3] == ["thought", "goal", "action"] and shape["required"][:3] == ["thought", "goal", "action"]
    assert "goal: in up to 12 words, what you want to achieve in the long run" in system_prompt(load()) and '"goal": ""' in system_prompt(load())
    off = load(overrides={"goals.enabled": False})
    assert all("goal" not in s["properties"] for s in schema(off)["anyOf"]) and "goal" not in system_prompt(off)
    a = being()
    w, e = scene(a)
    w.cfg["goals"]["enabled"] = False
    says(w, e, a, "build a house")
    assert a.goal is None and "your_goal" not in perceive(w, a)[0]


def test_saves_and_the_page_have_it_and_people_have_none(tmp_path):
    a, b = being(), being("B", 52)
    b.human = True
    w, e = scene(a, b)
    for x in (a, b):
        says(w, e, x, "build a house")
    assert b.goal is None and agent_detail(w, "A")["goal"] == {"text": "build a house", "tick": w.tick}
    saves.write(tmp_path / "a.npz", *saves.snapshot(e, "a"))
    assert saves.read(tmp_path / "a.npz", load()).world.agents["A"].goal == a.goal


def test_whoever_wants_a_house_goes_on_with_the_one_it_has_begun():
    for goal, houses_now in (("build a house", 1), ("become friends with Momo", 2)):
        a = being(wood=6)
        w, e = scene(a)
        says(w, e, a, goal, "build", what="house")
        a.x, a.wood = 58, 2
        a.clay = a.stone = 4
        says(w, e, a, "", "build", what="house")
        for _ in range(80):
            e.step()
            if a.plan is None:
                break
        assert len(w.houses) == houses_now, goal
        assert bool([x for x in e.events if x["kind"] == "reached_goal"]) == (houses_now == 1)
    a = being(wood=1)
    w, e = scene(a)
    says(w, e, a, "build a shelter", "build", what="shelter")
    a.x, a.wood = 58, 1
    says(w, e, a, "", "build", what="shelter")
    for _ in range(80):
        e.step()
        if a.plan is None:
            break
    assert (w.shelter > 0).sum() == 1


def test_what_it_copies_from_beside_its_goal_is_left_out():
    a = being()
    w, e = scene(a)
    says(w, e, a, "build a house (for 0.1 days); it takes 6 wood")
    assert a.goal["text"] == "build a house"
    says(w, e, a, "build a house (still need 1 wood)")
    assert a.goal["text"] == "build a house"
    says(w, e, a, "find resources (wood, clay, stone) to build a shelter")
    assert a.goal["text"] == "find resources (wood, clay, stone) to build a shelter"
    says(w, e, a, "build a house")
    assert a.goal["text"] == "build a house"


def test_what_isnt_definite_is_no_goal_and_doesnt_take_away_the_one_it_has():
    a, b = being(), being("Momo", 52)
    w, e = scene(a, b)
    says(w, e, a, "survive")
    assert a.goal is None and reads(w, a) == "none" and told(a, '"survive" doesn\'t count as a goal, as it names nothing to do with something, no being and no place; you have none')
    a.results.clear()
    says(w, e, a, "become friends with Momo")
    for text in ("survive", "be happy", "thrive"):
        says(w, e, a, text)
    assert a.goal["text"] == "become friends with Momo" and not told(a, "you give up")
    assert len(told(a, "doesn't count as a goal")) == 1 and told(a, "yours is still: become friends with Momo")


def follows(w, e, *events):
    first = e.next_event_id
    for kind, more in events:
        e.emit(kind, x=50, y=50, **more)
    goals.follow(w, e, first)
    e.early = None  # made up: nobody learns anything from them


def test_the_simulation_notices_more_than_what_is_built():
    a, b = being("A", knows=["fire"]), being("Momo", 52, knows=["fire"])
    w, e = scene(a, b)

    def wants(text):
        says(w, e, a, text)
        assert a.goal and a.goal["text"] == text
        return lambda how: a.goal is None and told(a, f"{how}: you have reached your goal: {text}")

    done = wants("catch 2 fish")
    follows(w, e, ("fished", {"agent": "A", "amount": 0}), ("fished", {"agent": "Momo", "amount": 1.0}), ("fished", {"agent": "A", "amount": 0.7}))
    assert a.goal and reads(w, a) == "catch 2 fish; 1 of 2 so far"
    follows(w, e, ("fished", {"agent": "A", "amount": 0.7}))
    assert done("you have caught fish")
    done = wants("hunt a Snarl")
    follows(w, e, ("hunted", {"agent": "A", "animal": "mellow3", "killed": True}), ("hunted", {"agent": "A", "animal": "snarl1", "killed": False}))
    assert a.goal
    follows(w, e, ("hunted", {"agent": "A", "animal": "snarl1", "killed": True}))
    assert done("you have killed a Snarl")
    done = wants("have a child with Momo")
    follows(w, e, ("born", {"agent": "Luma", "parents": ["A", "Pip"]}))
    assert a.goal
    follows(w, e, ("born", {"agent": "Luma", "parents": ["A", "Momo"]}))
    assert done("Luma is born")
    done = wants("teach Momo about fire")
    follows(w, e, ("learned", {"agent": "Momo", "what": "fire", "of": "A"}))
    assert done("Momo knows about fire now")
    done = wants("learn fishing")
    e.step()
    assert a.goal
    learn(w, e, a, "fishing", "you have found out about fishing by yourself")
    e.step()
    assert done("you know about fishing now")
    says(w, e, a, "learn fishing")
    assert a.goal is None and told(a, "doesn't count as a goal: you know about fishing already")
    done = wants("collect 3 wood")
    a.wood = 2
    e.step()
    assert reads(w, a) == "collect 3 wood; you carry 2 of 3 wood"
    a.wood = 3
    e.step()
    assert done("you carry 3 wood")


def test_a_goal_from_before_there_were_aims_goes_on():
    a = being(knows=["houses"])
    w, e = scene(a)
    a.goal = {"text": "build a house", "tick": w.tick, "kind": "house", "one": True, "done": 0, "moved": w.tick, "missing": None}
    assert reads(w, a).startswith("build a house; it takes 6 wood")
    says(w, e, a, "build a house by the lake")
    assert a.goal["text"] == "build a house by the lake"


def test_finding_food_ends_with_a_meal_however_it_is_found():
    for eats in (False, True):
        a = being()
        a.carrying.append({"kind": "grain", "food": 0.5})  # that it had before
        w, e = scene(a)
        says(w, e, a, "find food")
        e.step()
        assert reads(w, a) == "find food"
        a.carrying.append({"kind": "berries", "food": 0.6})
        e.step()
        assert reads(w, a) == "find food; so far you have found 60% of a meal"
        if eats:
            says(w, e, a, "", "eat", target="berries")
            e.step()
            assert a.goal and "60%" in reads(w, a)  # eaten is found as well
        a.carrying.append({"kind": "fish", "food": 0.5})
        e.step()
        assert a.goal is None and told(a, "you have found enough for a meal: you have reached your goal: find food")


def test_hunger_doesnt_take_the_place_of_a_longer_goal():
    a = being()
    w, e = scene(a)
    says(w, e, a, "build a house")
    for _ in range(3):
        says(w, e, a, "find food")
    assert a.goal["text"] == "build a house" and len(told(a, '"find food" doesn\'t replace your goal: build a house')) == 1
    a.goal = None
    says(w, e, a, "find food")
    says(w, e, a, "build a house")  # the other way round it does
    assert a.goal["text"] == "build a house"


def test_what_it_carries_already_is_nothing_to_collect():
    a = being(wood=6)
    w, e = scene(a)
    says(w, e, a, "collect 6 wood")
    assert a.goal is None and told(a, "doesn't count as a goal: you carry that already")

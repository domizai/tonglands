import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Details, Happening } from "../net/link";
import { event, age, byDay, calendar, called, cannot, carrying, character, clock, dayOf, doing, learning, line, memory, named, number, places, readTime, runs, savedAt, skills, stretch, thoughts, told, when, seasonOf, unknown, knowing, reach } from "./words";

const being = (over: Partial<Details> = {}): Details => ({
  id: "A7", alive: true, state: "moving", energy: 5000, age_ticks: 600, looks: "young", figure: "", thought: "", action: null, plan: null, memory: [], notebook: [], bonds: [],
  parents: [], children: [], skills: {}, carrying: [], wood: 0, spears: 0, water: 0, seeds: {}, generation: 1, cause: null, ...over,
});

test("times and numbers", () => {
  expect(when(0, 1200)).toBe("Day 1, 00:00");
  expect(when(1200 + 600, 1200)).toBe("Day 2, 12:00");
  expect(when(365, 1200, false)).toBe("07:18");
  expect(number(12345.6)).toBe("12,346");
  expect(savedAt("2026-12-04 09:20:11")).toBe("4.12.2026, 09:20");
  expect(memory("t365: you eat 0.4 berries", 1200)).toEqual({ at: "Day 1, 07:18", text: "you eat 0.4 berries" });
  expect(memory("something else", 1200)).toEqual({ at: "", text: "something else" });
});

test("what it does, without the ids of the simulation", () => {
  const does = (action: Details["action"], over: Partial<Details> = {}) => doing(being({ action, ...over }));
  expect(does({ action: "move_to", target: "f1" }, { target_is: "berry bush" })).toBe("walks to the berry bush");
  expect(does({ action: "move_to", target: "w1" }, { target_is: "shallow water" })).toBe("walks to shallow water");
  expect(does({ action: "move_to", target: "NE" })).toBe("walks north-east");
  expect(does({ action: "move_to", target: "A3" })).toBe("walks to A3");
  expect(does({ action: "trade", target: "A3", give: "wood", want: "berries" })).toBe("offers A3 wood for berries");
  expect(does({ action: "build", what: "a campfire" })).toBe("builds a campfire");
  expect(does({ action: "try", text: "to sing" })).toBe("tries to sing");
  expect(does({ action: "put", target: "pot3", text: "grain" })).toBe("puts grain into a pot");
  expect(does({ action: "put", text: "wood" })).toBe("puts wood down");
  expect(["s1", "my shelter", "shelter"].map((target) => does({ action: "put", target, text: "wood" }))).toEqual(Array(3).fill("puts wood into a shelter"));
  expect(does({ action: "put", target: "s1", text: "wood" }, { target_is: "house" })).toBe("puts wood into a house");
  expect(does(null)).toBe("looks around");
  // In a lesson, also while they talk; but whoever walks meanwhile, walks.
  const lesson = { from: "Tibbli", chapter: "fire" };
  expect(does({ action: "wait" }, { lesson })).toBe("learns about fire from Tibbli");
  expect(does({ action: "say", text: "I see" }, { lesson })).toBe("learns about fire from Tibbli");
  expect(does({ action: "move_to", target: "NE" }, { lesson, plan: { kind: "move" } })).toBe("walks north-east");
  expect(does({ action: "eat" }, { lesson, state: "sleeping" })).toBe("sleeps");
  expect(does({ action: "say", text: "Listen" }, { state: "teaching", plan: { kind: "teach", agent: "Wuki", chapter: "fire" } })).toBe("teaches Wuki about fire");
  expect(does({ action: "teach" }, { state: "waiting", plan: { kind: "teach", agent: "Wuki", chapter: "fire", away: 3 } })).toBe("waits for Wuki, to go on teaching");
  expect(does({ action: "wait" }, { lesson: { ...lesson, still: true } })).toBe("waits");
  expect(does({ action: "eat" }, { state: "sleeping" })).toBe("sleeps");
  expect(does({ action: "eat" }, { alive: false, cause: "starved" })).toBe("died: starved");
});

test("what it carries, how old it is, and what it is good at", () => {
  expect(carrying(being())).toBeNull();
  expect(carrying(being({ carrying: [{ kind: "berries", food: 0.4 }, { kind: "berries", food: 0.3 }, { kind: "fish", food: 0.05 }], wood: 3, spears: 1, axe: 1, metal: 2, seeds: { grain: 2 } }))).toBe("berries, a bite of fish, 3 wood, a spear, an axe for 1 more tree, 2 metal and 2 grain seeds");
  expect(carrying(being({ clay: 2, pots: [{ id: "pot3", holds: [{ kind: "grain", food: 1.52 }, { kind: "fish", food: 0.4 }] }] }))).toBe("2 clay and a pot with 1.5 grain and 0.4 fish");
  expect(carrying(being({ pots: [{ id: "pot3", holds: [] }] }))).toBe("an empty pot");
  expect(carrying(being({ pickaxe: 12, stone: 4 }))).toBe("a pickaxe for 12 more strokes and 4 stone");
  expect(age(being(), 1200)).toBe("A child, 12 hours old");
  expect(age(being({ age_ticks: 40 }), 1200)).toBe("A child, 1 hour old");
  expect(cannot(being())).toBeNull();
  expect(cannot(being({ too_young_for: ["attack", "name", "reproduce"] }))).toBe("attack, name places and have children");
  expect(age(being({ looks: "old", age_ticks: 12600 }), 1200)).toBe("Old, 10.5 days old");
  expect(age(being({ alive: false, age_ticks: 3600 }), 1200)).toBe("Lived 3.0 days");
  expect(skills(being({ skills: { fish: 0.2, take: 0.6, dig: 0.01 } })).map((s) => s.name)).toEqual(["take", "fish"]);
});

test("the conversation: what is said, and the news", () => {
  const e = (kind: string, more: Partial<Happening> = {}): Happening => ({ id: 1, tick: 5, kind, agent: "A1", ...more });
  expect(line(e("said", { text: "@A7 @A3 Come here", to: ["A7", "A3"] }))).toMatchObject({ who: "A1", to: ["A7", "A3"], text: "Come here", about: ["A1", "A7", "A3"] });
  expect(line(e("said", { text: "Ask @A3 about it", to: [] }))!.text).toBe("Ask @A3 about it");
  expect(line(e("born", { agent: "A8", parents: ["A1", "A2"] }))).toMatchObject({ to: [], text: "A8 is born to A1 and A2", about: ["A8", "A1", "A2"] });
  expect(line(e("died", { cause: "old age" }))!.text).toBe("A1 dies: old age");
  expect(line(e("stole", { of: "A2", landed: false }))!.text).toBe("A1 tries to steal from A2 and is caught");
  expect(line(e("took"))).toBeNull();
});

test("a call for help is news, and says what is needed", () => {
  expect(line({ id: 1, tick: 5, kind: "called", agent: "Tuffo", text: "food", heard_by: ["Momo"] })).toMatchObject({ text: "Tuffo calls for help: food", about: ["Tuffo"] });
});

test("a heading wherever a new day begins, and always the same one", () => {
  const lines = [100, 1199, 1200, 1300, 3700].map((tick, i) => ({ id: i, tick, to: [], text: "", about: [] }));
  const all = byDay(lines, 1200);
  expect(all.map((l) => l.day ?? l.id)).toEqual([1, 0, 1, 2, 2, 3, 4, 4]);
  expect(byDay(lines, 1200)[0]).toBe(all[0]);
  expect(byDay([], 1200)).toEqual([]);
});

test("layers of the same kind are one", () => {
  expect(runs(["soil", "stone", "stone", "clay", "stone"])).toEqual([{ name: "soil", count: 1 }, { name: "stone", count: 2 }, { name: "clay", count: 1 }, { name: "stone", count: 1 }]);
  expect(runs([])).toEqual([]);
});

test("names in sentences, whatever they are", () => {
  expect(named("Built by Momo, Pip and A3", ["Pip", "Momo", "Pippa"])).toEqual([
    { text: "Built by ", id: false }, { text: "Momo", id: true }, { text: ", ", id: false }, { text: "Pip", id: true }, { text: " and ", id: false }, { text: "A3", id: true },
  ]);
  expect(named("Pippin is no Pip", ["Pip"]).filter((p) => p.id).map((p) => p.text)).toEqual(["Pip"]);
  expect(named("Dry", [])).toEqual([{ text: "Dry", id: false }]);
  const said = (text: string, ...to: string[]) => line({ id: 1, tick: 5, kind: "said", agent: "Momo", text, to })!.text;
  expect(said("@Pip @Zuzu Come here, Pip!", "Pip", "Zuzu")).toBe("Come here, Pip!");
  expect(said("@pip: hello", "Pip")).toBe("hello");
  expect(said("@Pippa hello", "Pip")).toBe("@Pippa hello");
  expect(said("@Pip", "Pip")).toBe("@Pip");
  expect(line({ id: 1, tick: 5, kind: "said", agent: "Jimbli", text: "@Loeli hello", to: ["Loeli", "Loeli"] })).toMatchObject({ to: ["Loeli"], text: "hello", about: ["Jimbli", "Loeli"] });
  expect(line({ id: 1, tick: 5, kind: "born", agent: "Luna", parents: ["Pip", "Momo"], named_by: "Pip" })!.text).toBe("Luna is born to Pip and Momo; Pip chose the name");
});

test("all thoughts in one list, the latest first", () => {
  expect(thoughts({ thought: "b", thoughts: [{ tick: 1, text: "a" }, { tick: 2, text: "b" }] })).toEqual([{ tick: 2, text: "b" }, { tick: 1, text: "a" }]);
  expect(thoughts({ thought: "b" })).toEqual([{ text: "b" }]); // an older version
  expect(thoughts({ thought: "b", thoughts: [{ tick: 2, text: "b", reasoning: "First a, then b." }] })[0].reasoning).toBe("First a, then b.");
  expect(thoughts({ thought: "" })).toEqual([]);
});

test("times, however one types them", () => {
  expect([0, 6, 6.5, 18.25, 23.999].map(clock)).toEqual(["00:00", "06:00", "06:30", "18:15", "00:00"]);
  expect(["6", "06:30", " 18.15 ", "1815", "630", "0", "24", "24:00"].map(readTime)).toEqual([6, 6.5, 18.25, 18.25, 6.5, 0, 0, 0]);
  expect(["6:", "6:0", "6:3", "6 am", "6:30pm", "12 am", "12pm", "6 Uhr", "18h", "18h30"].map(readTime)).toEqual([6, 6, 6.5, 6, 18.5, 0, 12, 6, 18, 18.5]);
  expect(["", "25", "6:75", "morning", "-3"].map(readTime)).toEqual([null, null, null, null, null]);
});

test("a report in pieces", () => {
  expect(told("Born: Luna (of Pip and Momo)\n## A quarrel\nPip hit Zuzu.\n- One point: nothing.\n- Tried: to fly")).toEqual([
    { kind: "fact", of: "Born", text: "Luna (of Pip and Momo)" }, { kind: "title", text: "A quarrel" }, { kind: "text", text: "Pip hit Zuzu." }, { kind: "point", text: "One point: nothing." }, { kind: "fact", of: "Tried", text: "to fly" },
  ]);
  expect([stretch(300, 900, 1200), stretch(300, 1500, 1200)]).toEqual(["Day 1, 06:00 to 18:00", "Day 1, 06:00 to day 2, 06:00"]);
});

test("what it is learning", () => {
  expect(learning({ lessons: { fire: 0.6, "water and ditches": 0.25 } } as unknown as Details)).toBe("fire, 60% and water and ditches, 25%");
  expect([learning({ lessons: {} } as unknown as Details), learning({} as Details)]).toEqual([null, null]);
  // What it has forgotten stands by itself, and is only being learned once somebody goes on teaching it.
  const lost = { knows_not: ["walls", "fire", "bows"], forgotten: ["walls", "fire"], lessons: { walls: 0.5, fire: 0.7 } } as unknown as Details;
  expect([unknown(lost), learning(lost), knowing(lost.forgotten)]).toEqual(["bows", "fire, 70%", "walls and fire"]);
});

test("somebody learns something about the world", () => {
  const e = { id: 1, tick: 5, kind: "learned", agent: "Luna", what: "fire" };
  expect(line({ ...e, of: "Momo", how: "taught" })).toMatchObject({ text: "Momo teaches Luna about fire", about: ["Momo", "Luna"] });
  expect([line({ ...e, how: "watched" })!.text, line({ ...e, how: "found out" })!.text]).toEqual(["Luna learns about fire by watching", "Luna finds out about fire"]);
  expect(line({ ...e, kind: "forgot" })).toMatchObject({ text: "Luna forgets about fire", about: ["Luna"] });
});

test("animals have a number, Tonglings a name", () => {
  expect(["snarl1", "mellow12", "Momo"].map(called)).toEqual(["Snarl 1", "Mellow 12", "Momo"]);
});

test("the calendar goes on when a tick gets longer: the page adds what the simulation tells it", () => {
  calendar.shift = -1200; // day 2, 06:00 at 1200 ticks a day, and now a day has 240
  expect(when(1500, 240)).toBe("Day 2, 06:00");
  expect(dayOf(1500, 240)).toBe(2);
  expect(when(1000, 240)).toMatch(/^Day 0, /); // what was before is a little off, but no nonsense
  calendar.shift = 0;
  expect(when(1500, 1200)).toBe("Day 2, 06:00");
});

test("a character is shown between two ends, with what it is told about itself", () => {
  expect(character({ traits: { temper: 0.4, humour: 0.9, leadership: 0.03 }, told: ["leadership", "humour"] })).toEqual([
    { is: "Follower", name: "leadership", at: 0.03 }, { is: "Playful", name: "humour", at: 0.9 },
  ]);
  expect(character({ traits: { temper: 0.4 }, told: [] })).toEqual([]); // nothing stands out
  expect(character({})).toBeNull();
});

test("the places somebody knows: its own first, and as one says it of somebody else", () => {
  expect(places({})).toEqual([]);
  expect(places({ places: [{ name: "Umbli's grain field", x: 1, y: 2, from: "Umbli" }, { name: "my shelter", x: 3, y: 4, from: null }, { name: "the big lake", x: 5, y: 6, from: null }] }).map((p) => p.name))
    .toEqual(["Its shelter", "The big lake", "Umbli's grain field"]);
});

test("each day of the year has its season, whatever its length", () => {
  expect([1, 2, 3, 4, 5, 6, 7, 8].map((d) => seasonOf(d, 8))).toEqual(["winter", "spring", "spring", "summer", "summer", "autumn", "autumn", "winter"]);
  expect([1, 4, 7, 10, 12].map((d) => seasonOf(d, 12))).toEqual(["winter", "spring", "summer", "autumn", "winter"]);
});

test("everything that happens has a sentence, except what is said", () => {
  const says = (kind: string, more: object = {}) => event({ id: 1, tick: 5, kind, agent: "Momo", x: 3, y: 4, ...more })?.text ?? null;
  expect(says("said", { text: "Hello" })).toBeNull();
  expect(says("overrun")).toBeNull();
  expect(event({ id: 1, tick: 5, kind: "ate", agent: "Momo", what: "berries", amount: 0.52, x: 3, y: 4 })).toEqual({ id: 1, tick: 5, text: "Momo eats 0.5 berries", x: 3, y: 4 });
  expect(says("ate", { what: "berries", amount: 0.02, sick: true })).toBe("Momo eats a bite of berries and gets sick");
  expect(says("took", { what: "wood", amount: 2 })).toBe("Momo takes 2 wood");
  expect(says("put", { what: "0.42 berries", into: "pot1" })).toBe("Momo puts 0.42 berries into a pot");
  expect(says("put", { what: "3 wood", into: "shelter" })).toBe("Momo puts 3 wood into a shelter");
  expect(says("put", { what: "3 wood", into: "house" })).toBe("Momo puts 3 wood into a house");
  expect(says("put", { what: "3 wood", into: "pot" })).toBe("Momo puts 3 wood into a pot");
  expect(says("took", { what: "wood", amount: 2, out_of: "shelter", of: "Pip" })).toBe("Momo takes 2 wood out of a shelter that belongs to Pip");
  expect(says("made", { what: "axe" })).toBe("Momo makes an axe");
  expect(says("made", { what: "pickaxe" })).toBe("Momo makes a pickaxe");
  expect(says("dug", { dir: "NE", cells: 1, depth: 1, stone: 2 })).toBe("Momo breaks 2 stone out of the rock");
  expect(says("dug", { dir: "NE", cells: 1, depth: 2, metal: 1 })).toBe("Momo digs to the north-east, 1 cell long and 2 deep, and finds 1 metal");
  expect(says("planted", { what: "wild_grain", seeds: 3, came_up: 0 })).toBe("Momo plants 3 wild grain seeds, none come up");
  expect(says("hunted", { animal: "mellow3", landed: true, killed: false, thrown: 4 })).toBe("Momo throws a spear at Mellow 3 and hits");
  expect(says("hunted", { animal: "mellow3", landed: true, killed: false, shot: 9 })).toBe("Momo shoots an arrow at Mellow 3 and hits");
  expect(says("hunted", { animal: "mellow3", landed: false, killed: false, shot: 9 })).toBe("Momo shoots an arrow at Mellow 3 and misses");
  expect(says("attack", { to: "Pip", landed: false, shot: 9 })).toBe("Momo shoots an arrow at Pip and misses");
  expect([says("made", { what: "bow" }), says("made", { what: "arrows", amount: 3 })]).toEqual(["Momo makes a bow", "Momo makes 3 arrows"]);
  expect(says("hunted", { animal: "huge1", landed: true, killed: false, thrown: 4 })).toBe("Momo throws a spear at the monster and hits");
  expect(says("monster_came", { side: "north" })).toBe("The monster comes in from the north");
  expect(says("monster_struck", { landed: true })).toBe("The monster strikes Momo");
  expect(says("monster_turned", { why: "wounds" })).toBe("The monster makes off, badly wounded");
  expect(says("bitten", { wolf: "snarl2", landed: false })).toBe("Snarl 2 snaps at Momo");
  expect(says("bitten", { agent: "mellow1", wolf: "snarl2", landed: true })).toBe("Snarl 2 bites Mellow 1");
  expect(says("named", { text: "you call this place Red Hill and will find your way back to it" })).toBe("Momo calls this place Red Hill");
  expect(says("came", { agent: undefined, animal: "Mellows", amount: 4, side: "north" })).toBe("Four Mellows walk in from the north");
  expect(says("fire_out", { by: "rain" })).toBe("The fire on Momo is out: rain");
  expect(says("died", { cause: "old age" })).toBe("Momo dies: old age"); // as in the chat
});

test("what is planted are seeds, or food that is then gone", () => {
  const planted = (more: object) => event({ kind: "planted", tick: 0, agent: "Momo", came_up: 1, ...more } as Happening)?.text;
  expect(planted({ what: "fruit_tree", seeds: 1 })).toBe("Momo plants 1 fruit tree seed, 1 comes up");
  expect(planted({ what: "berry", seeds: 3, food: "berries", amount: 1 })).toBe("Momo plants 1 berries, 1 comes up");
});

test("a house is begun, worked on, finished and repaired, and the monster may only damage it", () => {
  const says = (kind: string, more: object) => event({ kind, tick: 0, agent: "Momo", ...more } as Happening)?.text;
  const built = (more: object) => says("built", { what: "house", ...more });
  expect(built({ state: 0.36, new: true })).toBe("Momo begins a house, 36% built");
  expect(built({ state: 0.64, new: false })).toBe("Momo works on a house, 64% built");
  expect(built({ state: 1, new: false })).toBe("Momo finishes a house");
  expect(built({ state: 0.8, new: false, repaired: true })).toBe("Momo repairs a house");
  expect([says("monster_broke", { what: "house", stands: true }), says("monster_broke", { what: "house" })]).toEqual(["The monster damages a house", "The monster breaks a house"]);
});

test("how far it sees, talks and hears, in words", () => {
  const size: [number, number] = [48, 48];
  const far = (sight: number, over: Partial<Details> = {}, more = {}) => reach(being({ now: { sight, hearing: 8, ...more }, ...over }), size);
  expect(far(13)).toBe("Sees 13 steps, talks and hears 8 steps");
  expect(far(1, {}, { calling: 20 })).toBe("Sees 1 step, talks and hears 8 steps. A call for help carries 20 steps");
  expect(far(24, {}, { calling: 30 })).toBe("Sees the whole world, talks and hears 8 steps. A call for help carries everywhere");
  expect(far(13, { state: "sleeping" })).toBe("Asleep: sees nothing, but a voice within 8 steps can wake it");
  expect(far(13, { alive: false })).toBeNull();
  expect(reach(being({ now: { sight: 13 } }), size)).toBeNull(); // an older version
});

test("there are words for every trait the simulation knows", () => {
  const py = readFileSync("../src/tonglands/agents/character.py", "utf8");
  const traits = [...py.slice(py.indexOf("TRAITS = {"), py.indexOf("\n}\n")).matchAll(/^ {4}"(\w+)": \(/gm)].map((m) => m[1]);
  expect(traits.length).toBeGreaterThan(10);
  expect(character({ traits: Object.fromEntries(traits.map((t) => [t, 0.9])), told: traits })!.map((t) => t.name)).toEqual(traits);
});

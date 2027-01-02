/** Made-up creatures and what they have been through, to judge the panels without a running simulation. Everybody
 *  shows something else: much and little to tell, young and old, well fed and starving, awake, asleep and dead. */

import type { Params } from "../ui/tune";
import type { Being, Details, Happening, Length, Report, Save, Thing } from "./link";

export const DAY = 1200; // ticks
/** Day 4, 16:18. */
export const NOW = 3 * DAY + 815;
const at = (day: number, hour: number, minute = 0) => Math.round((day - 1 + (hour * 60 + minute) / 1440) * DAY);

/** One of them: as it stands in the world, and what the simulation would tell of it when asked. */
export interface Role {
  being: Being;
  details: Details;
  /** Walks about a little when time passes. */
  roams?: boolean;
}

type Look = NonNullable<Being["look"]>;
function role(id: string, x: number, y: number, look: Look, being: Partial<Being>, details: Partial<Details>, roams = false): Role {
  const energy = details.energy ?? 6000;
  const b: Being = { id, x, y, alive: true, energy, state: "standing", build: [1, 1, 1], look, ...being };
  return {
    being: b,
    roams,
    details: {
      id, alive: b.alive, state: b.state, energy, now: { sight: 9, hearing: 5, calling: 12 }, thoughts_left: Math.floor(energy / 41), age_ticks: 4 * DAY, looks: "grown", figure: "", thought: "", action: null, plan: null,
      memory: [], notebook: [], bonds: [], parents: [], children: [], skills: {}, carrying: [], wood: 0, spears: 0, water: 0, seeds: {}, generation: 0, cause: null, ...details,
    },
  };
}
const t = (tick: number, text: string) => `t${tick}: ${text}`;

/** A person who steps into the world: as they come, with a founder's energy and nothing else. */
export const visitor = (name: string, x: number, y: number): Role => role(name, x, y, [0, 0, 0, 0, 0.12, 0.7], { human: true }, { energy: 9600 });

/** What there is to know of the world, and who knows what of it. */
export const CHAPTERS = ["shelters", "houses", "fire", "farming", "water and ditches", "walls", "spears", "bows", "hunting", "fishing", "rowboats", "Snarls", "children", "trees and wood", "metal and axes", "stone and pickaxes", "pottery", "winter", "mushrooms"];
const KNOWN: Record<string, string[]> = {
  Momo: ["fire", "shelters", "farming", "Snarls"], Pip: ["shelters", "fishing", "spears", "fire"], Zuzu: ["fishing", "walls"], Tuffo: ["hunting", "Snarls", "spears"], Fluffo: ["farming", "water and ditches"],
  Bubbo: ["shelters", "farming", "water and ditches", "walls", "fire", "hunting"], Luna: [],
};
export const learned = (id: string, more: string[] = []): Pick<Details, "knows" | "knows_not" | "lessons"> => {
  const all = CHAPTERS.filter((c) => KNOWN[id]?.includes(c) || more.includes(c));
  return { ...(id === "Luna" && !more.length ? { lessons: { fire: 0.6 } } : { lessons: {} }), knows: all, knows_not: CHAPTERS.filter((c) => !all.includes(c)) };
};

export const cast = (): Role[] => people().map((r) => (r.being.human ? r : { ...r, details: { ...r.details, ...(["Pip", "Luna"].includes(r.being.id) ? { model: "Haiku 5.5" } : r.being.id === "Zuzu" ? { model: "Qwen", fills: 0.94, forgotten: ["pottery", "bows"] } : { model: "Qwen", fills: 0.63 }), ...learned(r.being.id) } }));

const people = (): Role[] => [
  // The one with the most to tell: every part of the panel is full.
  role("Momo", 9, 11, [-0.7, 0.2, -0.3, 0.1, 0.77, 0.8], { build: [1.4, 1, 1], state: "moving", carries: { wood: 3, spears: 1, axe: true, metal: 1, food: "berries" } }, {
    state: "moving", energy: 8421, age_ticks: Math.round(6.4 * DAY), figure: "large, wide at the bottom, light purple fur",
    thought: "It will be dark in two hours and Luna is still small. I have wood for a fire. If Pip brings more, it burns until morning and the Snarls stay away.",
    thoughts: [
      [3, 20, 10, "Fluffo has grown. It can plant now, so we could try a second field."], [3, 23, 35, "Bolbo is dead. I will look after its corner of the field."], [4, 5, 12, "The howling was close. Wobbo went east and didn't come back."],
      [4, 6, 40, "Wobbo is dead. The Snarls come from the forest. We must stay together after dark."], [4, 7, 4, "Everybody should know this."], [4, 8, 30, "The bushes near the shelter are almost empty."],
      [4, 9, 15, "Two sticks lie by the trees. I take them on the way."], [4, 10, 2, "The shelter leans a little. One more piece of wood would hold it."], [4, 11, 20, "I am a bit tired, but the day is still long."],
      [4, 12, 10, "The fire gets low. Wood first, food later."], [4, 13, 2, "Bubbo helps without being asked. I should remember that."], [4, 13, 40, "Ripe berries. I take them all, Fluffo has not eaten today."],
      [4, 14, 5, "Fluffo is hungrier than I am."], [4, 14, 48, "Zuzu took from Bubbo. If nobody says anything, it does it again."], [4, 15, 20, "It gets cold tonight and we have three pieces of wood. Pip is close to the trees."],
      [4, 15, 31, "I can get some myself while Pip looks in the north."],
      [4, 16, 5, "It will be dark in two hours and Luna is still small. I have wood for a fire. If Pip brings more, it burns until morning and the Snarls stay away.", "It is 16:05 and it gets dark at about 18:00. Last night Wobbo died when the fire had gone out.\n\nWhat do I have? Three pieces of wood. One piece burns for about five hours, so three last until seven in the morning if I light it at four. That is just enough, but only if nobody lets it go out.\n\nPip is close to the trees and could bring more. Luna is small and stays with me. So: to the shelter first, light the fire there, and ask Pip on the way."],
    ].map(([day, h, min, text, reasoning]) => ({ tick: at(day as number, h as number, min as number), text: text as string, ...(reasoning ? { reasoning: reasoning as string, stake: "it is freezing" } : {}) })),
    action: { action: "move_to", target: "s1" }, target_is: "shelter", plan: { kind: "move" },
    carrying: [{ kind: "berries", food: 1.2 }, { kind: "fish", food: 0.05 }], wood: 3, spears: 1, axe: 14, metal: 1, seeds: { grain: 4, berry: 2 },
    goal: { text: "build a house by the lake", tick: 3300 }, traits: { temper: 0.12, courage: 0.55, generosity: 0.93, sociability: 0.81, curiosity: 0.4, forgiveness: 0.62, honesty: 0.7, pride: 0.33, humour: 0.88, trust: 0.71, warmth: 0.84, persistence: 0.86 }, told: ["generosity", "temper", "humour", "warmth"], feels: ["you are angry with Zuzu: Zuzu took food from your field", "you love Pip: you have a child together"],
    children: ["Fluffo", "Luna"], skills: { build: 0.62, take: 0.48, plant: 0.31, hunt: 0.12 },
    bonds: [
      { id: "Pip", history: "has a child with you; gave you something 5 times; kept the fire going for you twice; traded with you", fond: "loves" },
      { id: "Fluffo", history: "watered your crops; got something from you 6 times", fond: "fond" },
      { id: "Zuzu", history: "tried to steal from you; was seen stealing from others" },
      { id: "Bubbo", history: "worked on your shelter 3 times" },
    ],
    places: [{ name: "my shelter", x: 7, y: 10, from: null }, { name: "my campfire", x: 8, y: 12, from: null }, { name: "Pip's grain field", x: 11, y: 14, from: "Pip" }],
    notebook: [
      { day: 0.4, text: "Water runs from the hill to the lake. Fish are where it is deep." },
      { day: 0.9, text: "Nights are cold. Sleeping next to somebody is better than sleeping alone." },
      { day: 1.3, text: "Dry grass burns fast. Never make a fire next to it." },
      { day: 1.8, text: "Three sticks and two pieces of wood are enough for a small wall." },
      { day: 2.2, text: "Bolbo knows how to plant. Seeds go into wet soil, not into dry soil." },
      { day: 2.7, text: "Mellows run when one comes from the front. Pip got close from behind." },
      { day: 3.1, text: "Rain fills the hole behind the shelter. One can drink there for a day." },
      { day: 3.6, text: "Berries grow south of the big rock. They come back after about a day." },
      { day: 4.1, text: "Pip keeps promises." },
      { day: 4.9, text: "Zuzu took berries from me while I slept. Don't sleep next to Zuzu." },
      { day: 5.7, text: "Snarls come from the forest in the east, always after dark. They stay away from fire." },
      { day: 6.2, text: "The field by the shelter needs water every day. Fluffo helps." },
    ],
    memory: [
      t(at(4, 12, 10), "you put 2 wood on the fire; it burns well"), t(at(4, 13, 2), "Bubbo works on your shelter"), t(at(4, 13, 40), "you take 0.62 berries from the berry bush"),
      t(at(4, 14, 5), "you give Fluffo berries"), t(at(4, 14, 48), "you see Zuzu steal berries from Bubbo"), t(at(4, 15, 20), 'you say "@Pip Can you bring wood? It gets cold tonight." (4 could hear it)'),
      t(at(4, 15, 31), "you take 4 wood from the tree; you carry 6 wood"), t(at(4, 16, 2), "Pip wants to have a child with you"),
    ],
  }, true),
  role("Pip", 11, 10, [-0.2, 0.9, 0.6, 0.4, 0.31, 0.45], { state: "moving", carries: { wood: 7 } }, {
    state: "moving", energy: 6930, age_ticks: Math.round(5.8 * DAY), figure: "very narrow in the middle, boxy, green fur",
    thought: "Momo asked for wood. The tree in the north still has some.", action: { action: "take", target: "t1" }, target_is: "tree", plan: { kind: "move" },
    wood: 7, seeds: { fruit: 1 }, children: ["Fluffo", "Luna"], skills: { take: 0.55, fish: 0.4, build: 0.22 },
    bonds: [{ id: "Momo", history: "has a child with you; gave you something 3 times; traded with you" }, { id: "Zuzu", history: "was attacked by you" }],
    notebook: [{ day: 5.1, text: "Fish are easiest to catch where the brook runs into the lake." }],
    memory: [t(at(4, 14, 30), "you catch 0.7 fish"), t(at(4, 15, 20), 'Momo says "Can you bring wood? It gets cold tonight."'), t(at(4, 15, 24), 'you say "@Momo On my way." (3 could hear it)')],
  }, true),
  // At odds with the others, and with a long name for what it looks like.
  role("Zuzu", 15, 13, [0.8, -0.1, -0.9, 0.7, 0.02, 0.35], { build: [0.6, 1, 1], carries: { food: "berries" } }, {
    energy: 3180, age_ticks: Math.round(7.9 * DAY), figure: "small, very pointed, very wide at the top, red fur",
    thought: "They look at me and whisper. I took only a few berries, and I was hungry. If I give some back, perhaps they let me sit by the fire.",
    action: { action: "give", target: "Bubbo", text: "berries" }, carrying: [{ kind: "berries", food: 0.4 }], skills: { steal: 0.35, take: 0.2 },
    bonds: [{ id: "Pip", history: "attacked you; was seen giving to others 4 times" }, { id: "Bubbo", history: "was robbed by you twice" }, { id: "Momo", history: "was robbed by you" }],
    memory: [t(at(4, 14, 48), "you steal berries from Bubbo"), t(at(4, 14, 55), "Pip attacks you: you lose 1200 energy"), t(at(4, 15, 5), 'Pip says "Give it back!"')],
  }, true),
  // Close to its end.
  role("Tuffo", 5, 14, [0.1, -0.8, 0.9, -0.3, 0.49, 0.5], { state: "moving", starving: true }, {
    state: "moving", energy: 236, thoughts_left: 5, age_ticks: Math.round(4.6 * DAY), figure: "very boxy, very wide in the middle, turquoise fur",
    thought: "I am starving. The bushes here are empty. I go north and hope.", action: { action: "move_to", target: "N" }, plan: { kind: "move" },
    memory: [t(at(4, 11, 0), "take f1: there is nothing on it"), t(at(4, 13, 15), "you wait and nothing happens"), t(at(4, 15, 50), "you are starving: you die in 6 thoughts unless you eat")],
  }, true),
  // Dead: one since this morning, one for longer.
  role("Bolbo", 17, 10, [-0.4, 0.3, 0.2, 0, 0.58, 0.6], { alive: false, state: "dead", old: 0.9, lain: 0.7 }, {
    alive: false, state: "dead", energy: 0, age_ticks: Math.round(11.8 * DAY), looks: "old", figure: "wide at the bottom, narrow in the middle, blue fur", cause: "old age",
    thought: "I have seen the field burn and grow again. Now I sit in the sun.", memory: [t(at(3, 18, 0), 'you say "@Bubbo Look after the field when I am gone." (2 could hear it)')],
  }),
  role("Wobbo", 13, 15, [0.4, 0, -0.5, -0.8, 0.14, 0.6], { alive: false, state: "dead", lain: 0.36 }, {
    alive: false, state: "dead", energy: 0, age_ticks: Math.round(3.2 * DAY), figure: "low and wide, pointed, yellow fur", cause: "killed by Snarls", thought: "It is dark and I hear something.",
    memory: [t(at(4, 4, 40), "2 Snarls come towards you from the E, 6 steps away"), t(at(4, 4, 52), "snarl1 bites you: you lose 350 energy")],
  }),
  role("Fluffo", 10, 13, [-0.6, 0.7, 0.1, 0.2, 0.72, 0.6], { grown: 0.7 }, {
    energy: 4410, age_ticks: Math.round(1.3 * DAY), looks: "young", figure: "narrow in the middle, wide at the bottom, purple fur", too_young_for: ["attack", "reproduce", "steal"],
    thought: "The grain is dry. I can fetch water, the lake is close.", action: { action: "pour", target: "p1" }, target_is: "planted grain", water: 1, generation: 1, parents: ["Momo", "Pip"], skills: { plant: 0.27 },
    bonds: [{ id: "Momo", history: "gave you something 6 times" }, { id: "Pip", history: "gave you something 3 times" }, { id: "Luna", history: "got something from you" }],
    notebook: [{ day: 0.8, text: "Seeds need water." }],
    memory: [t(at(3, 8, 50), "you are born; your parents are Momo and Pip; Momo named you Fluffo"), t(at(3, 20, 50), "you have grown: from now on you can also plant, pour, build, dig, fish, trade, name"), t(at(4, 14, 5), "Momo gives you berries"), t(at(4, 15, 40), "you pour out your water; the soil of 3 planted plants is wet now")],
  }, true),
  // Very old, and asleep.
  role("Bubbo", 7, 10, [0.5, -0.3, 0.4, -0.2, 0.9, 0.7], { state: "sleeping", old: 0.75 }, {
    state: "sleeping", energy: 5240, age_ticks: Math.round(10.9 * DAY), looks: "old", figure: "wide at the top, boxy, light pink fur", thought: "My legs are slow today. I sleep a little before the others come back.",
    action: { action: "sleep" }, skills: { build: 0.81, plant: 0.66, take: 0.5, dig: 0.24, fish: 0.09 },
    bonds: [{ id: "Zuzu", history: "tried to steal from you twice; was seen stealing from others" }, { id: "Momo", history: "gave you something 4 times" }, { id: "Bolbo", history: "worked on your shelter twice; traded with you" }],
    notebook: [{ day: 10.2, text: "Bolbo died in the night. The field is mine to look after now." }, { day: 10.6, text: "You see less far than you used to." }],
    memory: [t(at(4, 13, 2), "you work on the shelter with 2 wood; it is in good condition now"), t(at(4, 14, 48), "berries you carried are gone"), t(at(4, 15, 58), "you fall asleep")],
  }),
  // Just born: hardly anything to tell.
  role("Luna", 10, 11, [-0.5, 0.5, 0.2, 0.3, 0.5, 0.75], { grown: 0.04 }, {
    energy: 2960, age_ticks: 45, looks: "young", figure: "wide at the bottom, narrow in the middle, light turquoise fur", too_young_for: ["attack", "build", "dig", "fish", "name", "plant", "pour", "reproduce", "steal", "trade"],
    thought: "Everything is large.", action: { action: "say" }, generation: 1, parents: ["Momo", "Pip"], memory: [t(at(4, 15, 24), "you are born; your parents are Pip and Momo; Pip named you Luna")],
  }),
];

const said = (tick: number, agent: string, text: string, ...to: string[]): Omit<Happening, "id"> => ({ tick, kind: "said", agent, text: `${to.map((a) => `@${a} `).join("")}${text}`, to });
const news = (tick: number, kind: string, agent: string, more: Partial<Happening> = {}): Omit<Happening, "id"> => ({ tick, kind, agent, ...more });

/** What has happened up to now. */
export const past: Omit<Happening, "id">[] = [
  said(at(1, 7, 10), "Momo", "Hello? Is anybody there?"),
  said(at(1, 7, 22), "Pip", "Yes, here, by the rock!", "Momo"),
  said(at(1, 7, 40), "Momo", "I am Momo. There are berries in the south. Shall we go together?", "Pip"),
  news(at(1, 9, 5), "gave", "Pip", { to: "Momo", what: "berries" }),
  said(at(1, 16, 30), "Bolbo", "The nights are cold here. We need a shelter before dark. I have done this before: eight pieces of wood are enough, if everybody brings two or three, and then we can all sleep close to it. Who comes with me to the trees?"),
  said(at(1, 16, 41), "Bubbo", "I come.", "Bolbo"),
  said(at(1, 16, 44), "Pip", "Me too.", "Bolbo"),
  news(at(2, 10, 15), "traded", "Pip", { to: "Zuzu", give: "fish", get: "grain seeds" }),
  said(at(2, 12, 0), "Wobbo", "I walk to the forest in the east and see what is there."),
  said(at(2, 12, 8), "Bubbo", "Come back before night.", "Wobbo"),
  news(at(3, 8, 50), "born", "Fluffo", { parents: ["Momo", "Pip"], named_by: "Momo" }),
  said(at(3, 9, 0), "Pip", "Welcome, little one. Stay close to us.", "Fluffo"),
  said(at(3, 18, 0), "Bolbo", "Look after the field when I am gone.", "Bubbo"),
  news(at(3, 23, 30), "died", "Bolbo", { cause: "old age" }),
  said(at(3, 23, 45), "Bubbo", "Bolbo is dead. It lived nearly twelve days."),
  news(at(4, 5, 10), "died", "Wobbo", { cause: "killed by Snarls" }),
  said(at(4, 7, 5), "Momo", "Nobody goes east alone any more. And nobody goes anywhere after dark.", "Pip", "Fluffo", "Bubbo"),
  news(at(4, 14, 5), "gave", "Momo", { to: "Fluffo", what: "berries" }),
  news(at(4, 14, 48), "stole", "Zuzu", { of: "Bubbo", what: "berries", landed: true }),
  said(at(4, 14, 52), "Pip", "Give it back!", "Zuzu"),
  news(at(4, 14, 55), "attack", "Pip", { to: "Zuzu", landed: true }),
  said(at(4, 15, 10), "Zuzu", "I was hungry."),
  said(at(4, 15, 20), "Momo", "Can you bring wood? It gets cold tonight.", "Pip"),
  said(at(4, 15, 24), "Pip", "On my way.", "Momo"),
  news(at(4, 15, 25), "born", "Luna", { parents: ["Pip", "Momo"], named_by: "Pip" }),
  said(at(4, 15, 50), "Tuffo", "Has anybody seen berries? The bushes here are empty."),
];

/** Bubbles that stand there from the start, to judge how they look: a short one, one of two lines, and a long one. */
export const standing: [id: string, text: string][] = [
  ["Zuzu", "The bushes in the north are empty. Who shows me where else to look?"],
  ["Pip", "@Momo I have four pieces of wood. There is more in the north, but it gets dark soon, and I don't want to walk there alone. Shall we go together, or is this enough until morning?"],
  ["Luna", "Hello!"],
];

const crop = (growth: number, soil: string, moisture: number, more: string[] = []): Thing => ({ title: "Grain, planted", facts: [`${Math.round(growth * 100)}% grown, bears nothing yet`, `Soil is ${soil}`, "Sown by Bolbo and Bubbo", ...more], bars: [{ name: "Growth", share: growth }, { name: "Moisture", share: moisture }] });
const wall = (state: number, days: string): Thing => ({ title: "Wall", facts: ["Nobody can walk through it", `${Math.round(state * 100)}% left, gone in about ${days} days`, "Anyone can take it apart for a piece of wood", "Built by Bolbo"], bars: [{ name: "Condition", share: state }] });
/** What they have made, by its cell. Where these stand is in mock.ts. */
export const made: Record<string, Thing> = {
  "7,10": { title: "Shelter", facts: ["90% complete: in good condition", "Holds 3.4 berries, 1.2 fish, 5 wood", "Food keeps about 1.9 times as long in it, and anyone can take from it", "Adds 9 °C and keeps off 90% of the rain, within 1 step", "Protects Bubbo right now", "Gone in about 5.4 days without repairs", "Built by Momo, Pip, Bolbo and Bubbo"], bars: [{ name: "Condition", share: 0.9 }, { name: "Food in it", share: 0.38 }] },
  "8,12": { title: "Campfire", facts: ["Burns for about 500 more ticks", "Adds up to 15 °C, within 3 steps", "Warms Fluffo, Bubbo and Luna right now", "Lit and fed by Momo and Pip"], bars: [{ name: "Wood left", share: 0.63 }] },
  "14,14": { title: "Spear", facts: ["Thrown by Wobbo", "Gone in about 0.8 days if nobody takes it"] },
  "11,14": crop(0.6, "moist", 0.55, ["Watered by Fluffo"]), "12,14": crop(0.5, "moist", 0.4), "11,15": crop(0.7, "dry", 0.15),
  "5,9": wall(0.7, "5.8"), "5,10": wall(0.8, "6.7"), "5,11": wall(0.35, "2.9"),
};

/** What happens while one watches, over and over: how many ticks after the one before, and what goes through the head
 *  of whoever does it. */
export const future: { after: number; event: Omit<Happening, "id" | "tick">; thought?: string }[] = [
  { after: 4, event: { kind: "said", agent: "Luna", text: "Hello!", to: [] }, thought: "I made a sound. They turned around." },
  { after: 6, event: { kind: "said", agent: "Momo", text: "@Luna Hello, Luna. Are you cold?", to: ["Luna"] }, thought: "It speaks already. It should sit closer to the fire." },
  { after: 7, event: { kind: "said", agent: "Fluffo", text: "I can bring water for the field, and for the fire if it gets too big.", to: [] }, thought: "I want to help. I am big enough for that now." },
  { after: 6, event: { kind: "gave", agent: "Zuzu", to: "Bubbo", what: "berries" }, thought: "I put them down next to Bubbo. Perhaps that helps." },
  { after: 5, event: { kind: "said", agent: "Zuzu", text: "@Bubbo These are yours. I am sorry.", to: ["Bubbo"] }, thought: "That was hard to say." },
  { after: 9, event: { kind: "said", agent: "Pip", text: "@Momo Zuzu gave the berries back. Shall we let it sit with us tonight? The fire is large enough, and one more pair of eyes helps against the Snarls.", to: ["Momo"] }, thought: "I hit Zuzu hard. That was not needed." },
  { after: 7, event: { kind: "said", agent: "Momo", text: "@Pip @Zuzu Yes. But nobody takes anything without asking.", to: ["Pip", "Zuzu"] }, thought: "Pip is right. Four at the fire are safer than three." },
  { after: 6, event: { kind: "learned", agent: "Luna", of: "Momo", what: "fire", how: "taught" }, thought: "It is warm here. Now I know why." },
  { after: 8, event: { kind: "traded", agent: "Fluffo", to: "Pip", give: "water", get: "fish" }, thought: "Fish tastes better than grain." },
  { after: 6, event: { kind: "called", agent: "Tuffo", text: "food, anything" }, thought: "I can't walk much further." },
  { after: 5, event: { kind: "gave", agent: "Momo", to: "Tuffo", what: "berries" }, thought: "Tuffo looks bad. I have enough for two." },
  { after: 5, event: { kind: "said", agent: "Tuffo", text: "@Momo Thank you. I won't forget this.", to: ["Momo"] }, thought: "Momo gave me berries. I live another day." },
];

/** Reports that were created before, and what the model writes about the fourth day, in every length. */
export const reportsOf = (): Report[] => [
  { id: 1, from_tick: at(1, 6, 0), to_tick: at(3, 6, 0), length: "short", model: "Qwen", text: "- Momo and Pip met by the rock and went for berries together.\n- Bolbo persuaded Bubbo and Pip to build a shelter before the first night.\n- Pip gave Zuzu a fish for grain seeds, and Zuzu told everybody it was a bad trade.\n- Wobbo left for the forest in the east, although Bubbo was worried.\n- Tried: Tuffo wanted to dry fish on a stone." },
  { id: 2, from_tick: at(3, 6, 0), to_tick: at(4, 0, 0), length: "highlights", model: "Haiku 5.5", text: "Born: Fluffo (of Momo and Pip)\nDied: Bolbo (old age)\n- Bolbo asked Bubbo to look after the field, and died the same night.\n- Momo chose the name Fluffo, and Pip never left the little one alone." },
];
const day4 = "Born: Luna (of Pip and Momo)\nDied: Wobbo (killed by Snarls)\n";
export const reported: Record<Length, string> = {
  highlights: `${day4}- After Wobbo's death, Momo forbade everybody to go east alone.\n- Zuzu stole berries from Bubbo, and Pip hit Zuzu for it.\n- Tuffo is starving, and nobody has answered its call for food.`,
  short: `${day4}- After Wobbo's death, Momo forbade everybody to go east alone or anywhere after dark.\n- Zuzu stole berries from Bubbo while Bubbo was asleep.\n- Pip shouted at Zuzu to give them back and hit it straight away.\n- Zuzu only said that it was hungry.\n- Momo shared its berries with Fluffo, but not with Tuffo.\n- Tuffo asked everybody for berries, and nobody answered.\n- Tried: Fluffo wanted to carry the fire to the field.`,
  detailed: `${day4}## Fear of the Snarls\nWobbo went to the forest in the east and was killed by Snarls before sunrise. In the morning Momo told Pip, Fluffo and Bubbo that nobody goes east alone any more. Nobody is to go anywhere after dark either. Since then all of them have stayed close to the fire.\n## The stolen berries\nZuzu took berries from Bubbo, who was asleep in the shelter. Pip saw it, shouted “Give it back!” and hit Zuzu. Zuzu didn't defend itself and only said that it was hungry. The two haven't spoken since.\n## A child in the evening\nLuna was born to Pip and Momo in the afternoon, just after Momo had sent Pip for wood. Pip chose the name. The first word anybody heard from Luna was a greeting.\n## Nobody hears Tuffo\nTuffo found the bushes empty and asked everybody whether they had seen berries. Nobody answered. Momo had given berries to Fluffo not long before.\n- Tried: Fluffo wanted to carry the fire to the field.`,
};

/** Worlds that were kept before. */
export const savesOf = (): Save[] => [
  { name: "before the Snarls came", saved: "2026-12-24 14:02:31", day: 2.9, seed: 42, size: [40, 40], alive: 7 },
  { name: "seed 42, day 1.3", saved: "2026-12-24 11:47:05", day: 1.3, seed: 42, size: [40, 40], alive: 6 },
  { name: "the big island, first try with 128 cells and only four Tonglings", saved: "2026-12-23 22:10:48", day: 11.6, seed: 90210, size: [128, 128], alive: 14 },
];

/** Some of what can be tuned, of every kind: even, multiplying, whole numbers, and one that is changed. */
export const tunable = (): Params => ({
  sections: { climate: "Climate and rain", weather: "Wind and lightning", agents: "Tonglings", wolves: "Snarls", monster: "The monster", minds: "Models", plants: "Plants" },
  difficulty: { level: 0.5, default: 0.5, by_hand: 0, sets: ["Energy per token thought", "Energy per hour awake", "Energy per unit of food", "Food regrowth speed", "Winter colder than summer (°C)", "Energy lost by a bite"] },
  params: ([
    ["climate", "base_temp", "Base temperature (°C)", -10, 35, false, 18], ["climate", "rain_threshold", "Rain threshold (cloud)", 0.001, 0.2, true, 0.03], ["climate", "rain_rate", "Rain rate", 0.001, 0.5, true, 0.03],
    ["climate", "rain_until", "Showers end at (share of threshold)", 0, 0.95, false, 0.3], ["climate", "soil_drain", "Soil water sinking to rivers", 0.000001, 0.01, true, 0.0003],
    ["weather", "wind_strength", "Wind strength", 0, 3, false, 0.8, 1.6], ["weather", "lightning_per_day", "Lightning per day (storm)", 0, 500, false, 60],
    ["agents", "knowledge", "What each knows of the world", 0, 1, false, 1], ["agents", "game_master", "What doesn't work is answered by", 0, 2, false, 0], ["agents", "energy_per_token", "Energy per token thought", 0, 2, false, 0.05], ["agents", "metabolism", "Energy per tick awake", 0, 2, false, 0.2], ["agents", "slots", "Tonglings thinking at once", 1, 32, false, 4],
    ["wolves", "bite", "Energy lost by a bite", 0, 2000, false, 350], ["wolves", "sees", "Go after prey from (steps)", 0, 30, false, 14], ["wolves", "come_back_after", "Come back after (days)", 0, 40, false, 2.5],
    ["minds", "spend_limit", "Spending limit for paid models ($)", 0, 500, false, 5], ["monster", "walk", "Walking speed (cells per hour)", 0.4, 20, false, 10], ["monster", "reach", "Strikes whoever is this close (steps)", 1, 6, false, 2],
    ["plants", "growth_speed", "Growth speed (all species)", 0, 10, false, 1], ["plants", "fertility_recovery", "Fertility recovery", 0.000001, 0.001, true, 0.00002],
  ] as [string, string, string, number, number, boolean, number, number?][]).map(([section, key, label, min, max, log, usual, now]) => ({ section, key, label, min, max, log, integer: ["slots", "game_master", "knowledge"].includes(key), default: usual, value: now ?? usual, ...(key === "knowledge" ? { choices: ["Everything", "A part, and the rest from each other"] } : key === "game_master" ? { choices: ["The rules", "A game master, for attempts", "A game master, for attempts and failures"] } : {}) })),
});

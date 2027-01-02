/** The connection to a running Tonglands.
 *
 *  Where the creatures are comes with every frame; the land, which is many times larger, is only asked
 *  for once in a while. If the connection breaks it tries again until Tonglands is back. */

import type { Connections, Provider } from "./keyring";
import type { GuideFacts } from "../ui/chapters";
import type { Params } from "../ui/tune";
export type { Params } from "../ui/tune";
import type { Sides } from "../scene/block";
import { decodeFrame, type Frame, type Header } from "./frame";

export interface Being {
  id: string;
  x: number;
  y: number;
  alive: boolean;
  energy: number;
  state: "standing" | "sitting" | "waiting" | "making a pot" | "moving" | "sleeping" | "thinking" | "fishing" | "teaching" | "learning" | "on fire" | "swimming" | "dead";
  human?: boolean;
  /** A strong feeling: "angry" or "scared". */
  mood?: string;
  carries?: { wood?: number; spears?: number; axe?: boolean; pickaxe?: boolean; bow?: boolean; arrows?: number; metal?: number; food?: string; clay?: number; stone?: number; /** One in its arms, or one it is making at the fire. */ pot?: "done" | "wet" };
  /** The cell of water it fishes in right now. Not from older versions. */
  fishes?: [x: number, y: number];
  /** It gives a lesson: to whom, about which chapter, and how much of it the other one has heard, 0 to 1. Not from older versions. */
  teaches?: { who: string; about: string; done: number };
  /** The rowboat it sits in. */
  boat?: string;
  /** It has been told that it will starve soon. */
  starving?: boolean;
  /** It has called for help, and this is what it needs. Everybody who sees it knows for some hours. */
  calls?: string;
  /** It is on fire, and this is what its body does. */
  ablaze?: "panics" | "runs" | "rolls";
  /** It has been warned of a wildfire close by. */
  fire?: boolean;
  /** From 0 to 1; left out if it is grown, or not old. Neither these nor the build come from older versions. */
  grown?: number;
  old?: number;
  build?: [strength: number, capacity: number, speed: number];
  /** Its genes for shape and colour. */
  look?: [top: number, waist: number, corner: number, slender: number, hue: number, light: number];
  /** Dead: the share of the time it lies there that has passed, 0 to 1. Not from older versions. */
  lain?: number;
}

/** Something that stands or lies in a cell, in words: things.py in the simulation. */
export interface Thing {
  title: string;
  facts: string[];
  bars?: { name: string; share: number }[];
}

/** The ground of a cell. */
export interface Ground {
  /** What one sees of it: grass, sand, a lake bed ... */
  title: string;
  /** 0 to 1. */
  moisture: number;
  fertility: number;
  /** In °C. */
  temperature: number;
  raining: boolean;
  fire: string;
  /** What is left of a fire. */
  ash: boolean;
  spring: boolean;
  green: boolean;
  /** Layers of water on it. */
  water: number;
  /** What it is made of, the uppermost layer first. */
  layers: string[];
  /** How many layers down the groundwater begins. */
  groundwater: number;
  /** How steep it is, in words. Not from older versions. */
  slope?: string;
}

/** All there is in a cell. */
export interface Place {
  x: number;
  y: number;
  things: Thing[];
  ground: Ground;
  /** Whose names may stand in the facts. */
  beings: string[];
  /** Everything the simulation knows of the cell, in numbers. */
  values: Values[];
}

/** Some values that belong together. */
export interface Values {
  of: string;
  rows: [name: string, value: string][];
}

/** Everything about one creature: agent_detail() in the simulation. */
export interface Details {
  id: string;
  missing?: boolean;
  alive: boolean;
  state: Being["state"];
  energy: number;
  /** In steps: how far it sees right now, how far away it hears others talk and they hear it, and how far a call for help carries. Not from
   *  older versions. */
  now?: { sight: number; hearing?: number; calling?: number };
  /** What it has called for help for, while that lasts. */
  calls?: string;
  /** It is on fire: what its body does. */
  ablaze?: Being["ablaze"];
  /** How many more thoughts its energy pays for. This and the next two don't come from older versions. */
  thoughts_left?: number;
  target_is?: string;
  too_young_for?: string[];
  age_ticks: number;
  /** young, grown or old. */
  looks: string;
  figure: string;
  thought: string;
  /** What it wants to achieve in the long run, and since which tick. Not from older versions. */
  goal?: { text: string; tick: number };
  /** The latest ones, the present one last. Not from older versions. */
  /** `reasoning`: what the model wrote before it decided, if it is one that tells. */
  thoughts?: { tick: number; text: string; reasoning?: string; /** What was at stake then. */ stake?: string }[];
  action: { action?: string; target?: string; text?: string; what?: string; give?: string; want?: string } | null;
  plan: { kind?: string; /** Of a lesson it gives: whom, about what, and for how many ticks it has stood still, as the other one is too far away. */ agent?: string; chapter?: string; away?: number } | null;
  /** What it is being taught right now; not from older versions. */
  lesson?: { from: string; chapter: string; /** One of them is too far away. */ still?: boolean };
  memory: string[];
  notebook: { day: number; text: string }[];
  /** `fond`: how it feels about that one, if it does. */
  bonds: { id: string; history: string; fond?: "fond" | "loves" }[];
  /** Where it can find its way back to: what it has made there or how it calls it, and who told it, if somebody did. */
  places?: { name: string; x: number; y: number; from: string | null }[];
  parents: string[];
  children: string[];
  skills: Record<string, number>;
  /** "rested", "awake", "tired" or "exhausted". Not from older versions. */
  tired?: string;
  /** Its character, each from 0 to 1, which of it it is told in words, and what it feels now. Not from older versions. */
  traits?: Record<string, number>;
  told?: string[];
  feels?: string[];
  /** Which model thinks for it. Not from older versions. */
  model?: string;
  /** The one it really has, while this one only stands in for it. */
  stands_in_for?: string;
  /** How much of what that model can hold its last thought took up, 0 to 1. Only if its server says so. */
  fills?: number;
  /** What of the manual it knows, and what not. Not from older versions, nor where everybody knows everything. */
  knows?: string[];
  /** What it knew once. */
  forgotten?: string[];
  knows_not?: string[];
  /** Chapters it has heard a part of: how much, 0 to 1. */
  lessons?: Record<string, number>;
  carrying: { kind: string; food: number }[];
  wood: number;
  spears: number;
  /** The rowboat it sits in, or it stays in deep water because it wants to. Not from older versions. */
  boat?: string;
  treads?: boolean;
  /** Trees its axe is still good for; 0: it has none. Neither this nor metal come from older versions. */
  axe?: number;
  metal?: number;
  /** Not from older versions. Of the pickaxe: how many strokes it is still good for. */
  clay?: number;
  pickaxe?: number;
  bow?: number;
  arrows?: number;
  stone?: number;
  pots?: { id: string; holds: { kind: string; food: number }[] }[];
  water: number;
  seeds: Record<string, number>;
  generation: number;
  cause: string | null;
}

/** Something that happened: see engine.emit() in the simulation. Which of these there are depends on the kind. */
export interface Happening {
  id: number;
  tick: number;
  kind: string;
  agent?: string;
  /** For speech everybody who is addressed, otherwise the one it was done to. */
  to?: string | string[];
  of?: string;
  text?: string;
  heard_by?: string[];
  seen_by?: string[];
  parents?: string[];
  /** Which of the parents chose the name. */
  named_by?: string;
  landed?: boolean;
  /** Somebody caught fire, and is in panic. */
  screams?: boolean;
  /** What or who has put out the fire on somebody. */
  by?: string;
  killed?: boolean;
  /** What it ate was poisonous. */
  sick?: boolean;
  /** What somebody has put down to swim, or lost by falling into deep water. */
  left?: string;
  /** Written while falling asleep. */
  asleep?: boolean;
  /** Not new, but put right again. */
  mended?: boolean;
  amount?: number;
  cause?: string;
  what?: string;
  give?: string;
  get?: string;
  x?: number;
  y?: number;
  /** A spear that flew so many steps, to x, y. */
  thrown?: number;
  /** The same for an arrow; x, y is where its target was. */
  shot?: number;
  /** Something was learned: taught (by `of`), watched or found out. */
  how?: "taught" | "watched" | "found out";
  /** What was asked for in a trade, and with whom a child is wanted. */
  want?: string;
  partner?: string;
  /** The animals it is about, and how many Snarls there are. */
  animal?: string;
  deer?: string;
  wolf?: string;
  wolves?: number;
  /** Of the monster: what it broke, how much energy a blow cost, why it roared or turned, and who has killed it. */
  lost?: number;
  why?: string;
  wounded?: boolean;
  /** From which side of the world they have walked in. */
  side?: string;
  /** Built, dug: how many cells, where to, how deep, how complete (0 to 1), and whether it was begun or lit again. */
  cells?: number;
  dir?: string;
  depth?: number;
  state?: number;
  new?: boolean;
  again?: boolean;
  /** It was finished, and has been put in order. */
  repaired?: boolean;
  /** The monster only damaged it. */
  stands?: boolean;
  metal?: number;
  clay?: number;
  stone?: number;
  seeds?: number;
  came_up?: number;
  /** What was planted instead of eaten; `amount`: how much of it. */
  food?: string;
  crops?: number;
  fires?: number;
  /** Put into a pot, or taken out of one. */
  into?: string;
  out_of?: string;
  about?: string;
}

/** Everybody is dead: how many there have been, and who was the last. */
/** `said`: what the provider said. "waits": it passes by itself, and the world waits for it. */
export interface Stuck {
  why: "waits" | "spent" | "refused" | "no key" | "no provider" | "isn't listed";
  said?: string;
}

export interface Ended {
  lived: number;
  last?: { agent: string; cause: string; tick: number };
}

export interface Status {
  tick: number;
  time_of_day: number;
  /** Where the wind blows to: 0 is east, a quarter turn is south. */
  wind_dir: number;
  wind_strength: number;
  cloud_speed?: number;
  running: boolean;
  /** Null as long as anybody lives, or where nobody ever has. */
  ended?: Ended | null;
  /** The world stands still by itself, as nobody can think. Not from older versions. */
  stuck?: Stuck | null;
  waiting_for_minds: boolean;
  speed: number;
  /** How many ticks a day has right now, and how many to add before counting days. */
  day_ticks?: number;
  clock_shift?: number;
  /** Its name, or "" in a world without a year; and how far into the year it is, 0 midwinter, 0.5 midsummer. */
  season?: string;
  year?: number;
  /** The day of the year, from 1 on, and how many there are; both 0 without a year. */
  year_day?: number;
  year_days?: number;
  /** Up to how many degrees C it snows instead of raining: over bare ground, and where snow lies already. */
  snows?: [bare: number, covered: number];
  /** From here on not from older versions, nor in every test. */
  actual_speed?: number;
  tick_ms?: number;
  /** Seconds from one tick to the next, with all the waiting, and milliseconds in which the computer works one out: both on average over the
   *  last ones, null before there are any. */
  takes?: number | null;
  works_ms?: number | null;
  /** How many ticks each of the two is the average of: fewer at first. */
  takes_of?: number;
  works_of?: number;
  /** Ticks that took longer than the speed allows. */
  overruns?: number;
  errors?: number;
  error?: string | null;
  /** Cells on fire. */
  burning?: number;
  deer?: number;
  wolves?: number;
  /** Whether the monster is in the world. */
  monster?: boolean;
  /** And how many there are, as one can let more of them in. */
  monsters?: number;
  /** Shares of all cells in percent, °C, and how much water there is, in layers. */
  climate?: { raining: number; clouds: number; temp_min: number; temp_max: number; surface: number; soil: number; vapour: number; cloud: number };
  /** On what share of all cells, in percent, there is some of it; of wood, food and metal also how much: pieces, meals, pieces.
   *  Not from older versions. */
  stocks?: { water: number; wood: [share: number, amount: number]; food: [share: number, amount: number]; metal: [share: number, amount: number]; grass: number; soil: number; sand: number; clay: number; stone: number };
  minds?: { model: string; thinking: number; calls: number; tokens: number; errors: number; last_error: string; avg_seconds: number; /** Of how many of the last thoughts. */ avg_of?: number; /** Dollars this world has cost; older versions count all since Tonglands was started. */ usd?: number; /** How many it may be. */ limit?: number; /** The tick from which on this world counts what it costs. */ world_from?: number; /** Whether one can give Tonglings other models. */ switch?: boolean; /** What was said when they were dealt anew, and when. */ dealt?: { said: string; tick: number } | null; models?: Mind[] } | null;
}

/** One of the models that think, and how it goes with it. */
export interface Mind {
  name: string;
  /** "online", "not yet asked", "error", "busy", "unreachable", "refused", "no key", "no provider", "spent" or "isn't listed". */
  state: string;
  said: string;
  living: number;
  calls: number;
  /** Tokens it has read and written, with what it reasoned; not from older versions. */
  read?: number;
  written?: number;
  /** The most tokens a thought would have needed since Tonglands was started, before anything had to give way, and how many the model
   *  holds (null: it isn't known, or far more than is ever needed). Not from older versions. */
  most?: number;
  holds?: number | null;
  /** Whether it is listed and has a key, so that it can be given to somebody; and what a local server says it runs. Not from older versions. */
  ready?: boolean;
  runs?: string;
  share?: number;
  /** Whether new Tonglings are meant to get it, by its share in the config. Not from older versions. */
  wanted?: boolean;
  /** It is a local one that isn't running: another one stands in as soon as the world begins to run. */
  swaps?: boolean;
  /** So many have it, but think with another one for as long as it is out. */
  away?: number;
  /** Verdicts as game master, and reports for the chronicle that were paid for. Not from older versions, nor what follows. */
  judged?: number;
  reports?: number;
  /** The same in this world alone, through every restart; null as long as it has done nothing there, undefined if Tonglands doesn't count it. */
  world?: Done | null;
  /** Only of those that cost money. */
  usd?: number;
}

/** What a model has done, and for how many dollars. */
export type Done = { calls: number; read?: number; written?: number; judged?: number; reports?: number; usd?: number };

export interface Meta {
  /** Whether the program has been changed since it was started. Missing if it is older than that question. */
  outdated?: boolean;
  seed: number;
  width: number;
  height: number;
  day_ticks: number;
  /** Which kind it is, such as "desert"; not from older versions. */
  landscape?: string;
  /** The tick at which this world began, and the hour at which new ones do. Older versions begin at midnight. */
  began?: number;
  starts?: number;
  /** How many beings new worlds begin with, if one doesn't say; not from older versions. */
  founders?: number;
  /** Whether the time of day can be set. */
  leaps?: boolean;
  /** Whether one can let monsters in; not with older versions. */
  summons?: boolean;
  /** Where the block begins that is shown of the world; not from older versions. */
  cut?: [x: number, y: number];
  /** The numbers in the guide, as they hold in this world; not from older versions. */
  guide?: Partial<GuideFacts>;
  /** The section [view] of the config; not from older versions. */
  look?: Record<string, unknown>;
}

/** A world that was kept: listing() in saves.py. */
export interface Save {
  name: string;
  /** "2026-12-24 15:20:11" */
  saved: string;
  day: number;
  seed: number;
  size: number[];
  alive: number;
}

/** Where they are kept, and whether they can be had as files. Not from older versions. */
export interface Keeping {
  files: boolean;
  keepIn: "folder" | "browser";
  /** The program has just begun a new world that nobody has asked for: one may go on with the last one instead. */
  goesOn?: boolean;
  /** Why none can be shown. */
  problem?: string;
}

/** With how many settings of one's own new worlds begin, and what has just been done about it. */
export interface Tuned {
  kept: number;
  said: string | null;
}

/** A world as a file, as text (base64), or why there is none: hand_out() in host.py. */
export interface WorldFile {
  /** Which question this answers. */
  ref: number;
  name: string;
  file?: string;
  info?: (Save & { tick: number }) | null;
  problem?: string;
}

/** How a save, a load or a deletion went: one of these. */
export interface SaveState {
  saved?: string;
  deleted?: string;
  loaded?: string;
  /** Of a file that was opened: what the world tells of itself. */
  info?: Save & { tick: number };
  /** Who has got another model, because the one they had isn't available. */
  dealt?: string;
  /** The tick of what was saved or loaded. */
  tick?: number;
  /** There is one of that name. */
  exists?: string;
  problem?: string;
}

/** Whether the simulation saves by itself, and how the last time went: autosave_state() in host.py. */
export interface Autosave {
  on: boolean;
  /** Between two. */
  minutes: number;
  tick?: number;
  /** "2026-12-24 15:20:11" */
  at?: string;
  problem?: string;
  /** The page does it, and only as long as it is open. */
  page?: boolean;
}

/** How long a report can be: LENGTHS in agents/chronicle.py. */
export type Length = "highlights" | "short" | "detailed";

/** What the model has written about some stretch of time. */
export interface Report {
  id: number;
  from_tick: number;
  to_tick: number;
  /** Not from older versions. */
  length?: Length;
  /** Lines: "Born: ...", "- a point", "## a title" and the text that follows it. */
  text: string;
  /** Who wrote it. Not from older versions. */
  model?: string;
}

export interface Chronicle {
  reports: Report[];
  /** The length of the one that is being written, or "". */
  writing: Length | "";
  /** Who is writing it, who could, and who does if one doesn't choose. Not from older versions. */
  writer?: string;
  models?: { name: string; paid: boolean }[];
  model?: string;
  /** Why there is no report. */
  error: string;
  /** The tick from which on the next one tells, and the one from which on it does if nothing has happened since. */
  since: number;
  again: number | null;
}

/** One's own being in the world: state() in agents/avatar.py. */
export interface Me {
  here: true;
  id: string;
  energy: number;
  /** For how many more deeds that is enough, if they cost anything. */
  deeds?: number;
  /** "young", "grown" or "old". */
  looks: string;
  /** "rested", "awake", "tired" or "exhausted". */
  tired?: string;
  days: number;
  /** What it carries, with how much of it. */
  bag: string[];
  /** Who waits for an answer to: a child together? */
  wishes: string[];
  /** It has had its deed for this tick or is on its way, and for whom the world waits. Older versions don't limit it. */
  waits?: boolean;
  walks?: boolean;
  /** Asleep, for about so many hours still. */
  asleep?: number;
  awaited?: string[];
  /** What it does as soon as it may, in the words of the menu. */
  next?: string;
  /** Kinds of things, such as berries. */
  carrying: string[];
  /** Who can hear one, the closest first. */
  near: string[];
  /** From how many steps away. Not from older versions. */
  hearing?: number;
  nearest: string | null;
  offers: { from: string; give: string; want: string }[];
  /** "t12: Momo gives you berries" */
  happened: string[];
}

/** While one isn't in the world: who has left it and can come back, and how one's last being died. */
export interface Outside {
  away: { id: string; days: number }[];
  died: { id: string; cause: string; days: number; children: string[] } | null;
}

/** One thing that can be done with what was clicked on: agents/choices.py. */
export interface Choice {
  label: string;
  /** To be sent back as it is. */
  act?: { action: string } & Record<string, unknown>;
  /** To choose from first. */
  options?: Choice[];
  talk?: string;
  walk?: [x: number, y: number];
  /** Why it can't be done. */
  why?: string;
  /** What one has to write for it, and the field of `act` it goes into. */
  ask?: { field: string; hint: string };
}

export interface Choices {
  /** The number of the question. */
  n: number;
  title: string;
  options: Choice[];
  /** Nothing there but the ground. */
  plain: boolean;
}

/** The part of the world that is shown. */
export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Who has yet to decide before the world goes on to the next tick. */
export interface Thinks {
  left: string[];
}

export interface Listener {
  /** Another world, or the same one after a break: forget everything. */
  world(meta: Meta, view: View): void;
  tick(beings: Being[], status: Status, header: Header): void;
  happened(events: Happening[]): void;
  /** Somebody has decided to say this. It happens at the next tick, but can be shown at once. */
  soon(words: Happening[]): void;
  /** What was said before one came, or nothing in a new world; and the latest that has happened besides. */
  said(lines: Happening[], events: Happening[]): void;
  /** Not from older versions. */
  thinks(now: Thinks): void;
  about(details: Details): void;
  place(place: Place): void;
  /** `deletes`: whether they can be deleted: not with older versions. */
  saves(saves: Save[], deletes: boolean, more?: Keeping): void;
  /** For keeper.ts alone. */
  file?(file: WorldFile): void;
  /** Only if the world runs in the page: how it stands with the keys. */
  connections?(now: Connections): void;
  /** What the program says about keys: beside.ts. */
  keys?(news: KeyNews): void;
  saveState(state: SaveState): void;
  autosave(state: Autosave): void;
  /** What can be tuned, each time something has changed; and what of it new worlds begin with (keeper.ts). */
  params(params: Params): void;
  tuned(tuned: Tuned): void;
  /** So many of the monsters one wanted have found a way in. */
  summoned(answer: Summoned): void;
  chronicle(state: Chronicle): void;
  /** Oneself, or null if one isn't in the world. `problem`: why something didn't work. */
  avatar(me: Me | null, problem?: string, outside?: Outside): void;
  choices(choices: Choices): void;
  land(frame: Frame, sides: Sides): void;
  problem(text: string | null): void;
}

/** Which keys there are, or what came of one that was entered. `greets`: the page has just been connected. */
export type KeyNews =
  | { type: "connections"; there: Partial<Record<Provider, { ends: string; given?: boolean }>>; greets?: boolean }
  | { type: "connected"; provider: Provider; state: string; said: string };

export interface Summoned {
  wanted: number;
  came: number;
}

/** The same listener, but for what `mine` hears instead. */
export const through = (to: Listener, mine: Partial<Listener>): Listener =>
  new Proxy(to, { get: (t, k) => mine[k as keyof Listener] ?? (typeof t[k as keyof Listener] === "function" ? (t[k as keyof Listener] as () => void).bind(t) : t[k as keyof Listener]) });

/** Where the world comes from: the simulation, or a stand-in. */
export interface Source {
  send(message: object): void;
  close(): void;
}

/** As the simulation sends it: inspect() in protocol.py. */
export interface Inspected {
  x: number;
  y: number;
  things: Thing[];
  nature?: Thing[];
  beings?: string[];
  veg: string;
  surface: string;
  spring: boolean;
  burning: boolean;
  column: string[];
  values: Record<string, number>;
  /** How many layers the ground falls across the cell, and how many at most where one can build. Not from older versions. */
  slope?: { falls: number; most: number };
  /** What follows is only for the list of all values. */
  groundwater?: number;
  structure?: string | null;
  shelter?: number;
  plant?: { tended: number; age_days: number; genome: { yield: number; drought: number; speed: number } };
  river?: boolean;
  /** How many cells drain through this one. */
  flow?: number;
}
const NAMES: Record<string, string> = { bush: "Bush", tree: "Tree", grain: "Grain", berry: "Berry bush", fruit_tree: "Fruit tree", roots: "Roots", mushroom: "Pink mushrooms", toadstool: "White mushrooms" };

/** How a fire would fare here: as in systems/fire.py, where moisture raises the heat it takes, and snow (0 to 1, deep) keeps it off. */
export function burns(fuel: number, moisture: number, burning = false, snow = 0): string {
  if (burning) return "On fire";
  if (fuel <= 0.01) return "Nothing here burns";
  if (snow >= 0.1) return "Not under the snow";
  if (moisture >= 0.9) return "Too wet to burn";
  if (moisture >= 0.55) return "Hard to set alight";
  return moisture >= 0.25 ? "Could burn" : "Would catch fire easily";
}

const SURFACES: Record<string, string> = { soil: "Bare soil", sand: "Sand", clay: "Clay", stone: "Rock", ore: "Ore", flint: "Flint", pyrite: "Pyrite", bedrock: "Bedrock" };
const WATER = 0.05;

/** How steep it is, in words, and whether anything can be built there. */
export function steepness({ falls, most }: { falls: number; most: number }): string {
  if (falls <= most) return `${falls < 0.25 ? "Flat" : falls < 0.6 ? "Gentle" : "Moderate"}, fit to build on`;
  return `${falls < 2 * most ? "Steep" : "Very steep"}, not fit to build on`;
}

export function groundOf({ veg, surface, spring, burning, column, slope, values: v }: Inspected): Ground {
  const water = v.water > WATER ? v.water : 0;
  const ash = v.ash > 0.05;
  return {
    title: water ? "The bed" : veg === "grass" ? "Grass" : veg === "none" && ash ? "Burnt ground" : veg === "none" ? (SURFACES[surface] ?? "Ground") : "The ground",
    moisture: water ? 1 : v.moisture, fertility: v.fertility, temperature: v.temperature, raining: v.rain > 0, fire: burns(water ? 0 : v.fuel, v.moisture, burning, v.snow), ash, spring, green: !water && veg !== "none" && !ash, water,
    layers: column, groundwater: v.gw_depth, ...(slope ? { slope: steepness(slope) } : {}),
  };
}

/** Everything there is to know in numbers, as in the technical viewer. What isn't sent isn't listed. */
export function valuesOf(of: Inspected): Values[] {
  const { values: v, plant } = of;
  const cut = (n: number, places = 2) => n.toFixed(places);
  const yes = (b: boolean | undefined) => (b === undefined ? undefined : b ? "Yes" : "No");
  const num = (n: number | undefined, unit = "", places = 2) => (n === undefined ? undefined : `${cut(n, places)}${unit}`);
  const share = (n: number | undefined) => (n === undefined ? undefined : `${Math.round(n * 100)}%`);
  const word = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, " ");
  const groups: [string, [string, string | undefined][]][] = [
    ["Place", [["Cell", `${of.x}, ${of.y}`], ["Elevation", num(v.elev, " layers")], ["Slope", num(of.slope?.falls, " layers")], ["Buildable", of.slope && `Up to ${cut(of.slope.most)} layers`], ["Surface", word(of.surface)]]],
    ["Water", [
      ["Depth", num(v.water, " layers")],
      ["Groundwater", v.gw_depth === undefined ? undefined : `${cut(Math.abs(v.gw_depth))} layers ${v.gw_depth < 0 ? "above ground" : "down"}`],
      ["Soil water", num(v.soil, " layers", 3)],
      ["River", yes(of.river)], ["Spring", yes(of.spring)],
      ["Catchment", of.flow === undefined ? undefined : `${of.flow.toLocaleString("en-GB")} ${of.flow === 1 ? "cell" : "cells"}`],
      ["Fish", v.fish === undefined ? undefined : v.fish > 0 ? `${share(v.fish)} full` : "None"],
    ]],
    ["Ground", [["Moisture", share(v.moisture)], ["Fertility", share(v.fertility)], ["Ash", share(v.ash)]]],
    ["Plant", of.veg === "none" ? [] : [
      ["Kind", word(of.veg)], ["Growth", share(v.growth)], ["Food", num(v.food)], ["Vigour", share(v.vigor)],
      ["Age", num(plant?.age_days, " days", 1)],
      ["Planted", plant && (plant.tended > 0 ? `By a Tongling, care ${share(plant.tended)}` : "No, wild")],
      ["Yield", num(plant?.genome.yield, " ×")], ["Drought", plant && `${share(plant.genome.drought)} tolerance`], ["Speed", num(plant?.genome.speed, " ×")],
    ]],
    ["Fire", [["Burning", yes(of.burning)], ["Fuel", num(v.fuel)], ["Heat", num(v.heat)]]],
    ["Air", [["Temperature", num(v.temperature, " °C", 1)], ["Humidity", share(v.humidity)], ["Cloud", num(v.cloud, " layers", 3)], ["Rain", num(v.rain, " layers/tick", 4)]]],
    ["Winter", [["Snow", v.snow === undefined ? undefined : `${Math.round(v.snow * 100)}% of deep snow`], ["Ice", v.ice === undefined ? undefined : `${v.ice.toFixed(2)} thick`], ["Leaves", share(v.leaves)]]],
    ["Built", [["Structure", of.structure === undefined ? undefined : of.structure ? word(of.structure) : "None"], ["Shelter", of.shelter === undefined ? undefined : of.shelter ? `${share(of.shelter)} complete` : "None"]]],
  ];
  return groups.map(([name, rows]) => ({ of: name, rows: rows.filter((r): r is [string, string] => r[1] !== undefined) })).filter((g) => g.rows.length);
}

/** What was made, what grows there, and the ground. Older versions tell of plants and water only in numbers. */
export function placeOf(of: Inspected): Place {
  const { x, y, nature, veg, values } = of;
  const animal = /^(mellow|snarl|deer|wolf)\d+,|^The monster/;
  const made = of.things.filter((t) => !animal.test(t.title)); // they walk through; there is another panel for them
  const wild = (): Thing[] => {
    if (nature) return nature;
    if (values.water > WATER) return [{ title: "Water", facts: [`${values.water.toFixed(1)} layers deep here`] }];
    if (made.length || !NAMES[veg]) return [];
    return [{ title: NAMES[veg], facts: [`${Math.round(values.growth * 100)}% grown`, values.food >= 0.05 ? `Bears ${values.food.toFixed(2)} food` : "Bears nothing right now"], bars: [{ name: "Growth", share: values.growth }] }];
  };
  // How moist it is stands with the ground.
  const things = [...made, ...wild()].map((t) => ({ ...t, facts: t.facts.filter((f) => !f.startsWith("Soil is ")), bars: t.bars?.filter((b) => b.name !== "Moisture") }));
  return { x, y, things, ground: groundOf(of), beings: of.beings ?? [], values: valuesOf(of) };
}

const LAND = ["surface", "veg", "growth", "food", "moisture", "elev16", "water16", "rain", "cloud", "humidity", "burning", "ash", "river", "snow", "ice", "leaves", "temperature", "broken", "felled"];
const LAND_EVERY = 1000; // ms
const SIDES_EVERY = 8; // of these
const LARGEST = 512; // cells: of a larger world, a piece is shown

/** The middle of some places on a line that runs into itself: 62 and 2 of 64 lie around 0, not around 32. */
export function middle(at: number[], size: number): number {
  const angle = (v: number) => (v / size) * Math.PI * 2;
  const [x, y] = [at.reduce((s, v) => s + Math.cos(angle(v)), 0), at.reduce((s, v) => s + Math.sin(angle(v)), 0)];
  if (Math.hypot(x, y) < 1e-6) return size / 2; // nobody there, or spread evenly
  return (((Math.atan2(y, x) / (Math.PI * 2)) * size) % size + size) % size;
}

export class WorldLink implements Source {
  private ws?: WebSocket;
  private meta?: Meta;
  private view?: View;
  private sides?: Sides;
  private waiting?: Frame;
  private asked = 0;
  private timer = 0;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly to: Listener,
    private readonly open: (url: string) => WebSocket = (u) => new WebSocket(u),
  ) {
    this.connect();
  }

  private connect(): void {
    const ws = this.open(this.url);
    this.ws = ws;
    ws.binaryType = "arraybuffer";
    ws.onmessage = (e) => (typeof e.data === "string" ? this.text(JSON.parse(e.data)) : this.frame(e.data));
    ws.onclose = () => {
      clearTimeout(this.timer);
      if (this.closed) return;
      this.to.problem("Tonglands isn't running. Start it again, and this page goes on by itself");
      this.timer = window.setTimeout(() => this.connect(), 1500);
    };
  }

  send(message: object): void {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(message));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }

  private text(m: { type: string }): void {
    if (m.type === "meta") {
      this.meta = m as unknown as Meta;
      this.view = this.sides = this.waiting = undefined;
      this.asked = 0;
      clearTimeout(this.timer);
      this.to.problem(null);
      this.to.said([], []);
      this.send({ type: "view", x: 0, y: 0, w: 1, h: 1, layers: [] }); // first of all: where is everybody?
    } else if (m.type === "sides") {
      this.sides = m as unknown as Sides;
      this.deliver();
    } else if (m.type === "chat") {
      const { lines, all = lines, events = all } = m as unknown as { lines: Happening[]; all?: Happening[]; events?: Happening[] }; // older versions only tell what was said
      this.to.said(all, events);
    }
    else if (m.type === "thinks") this.to.thinks(m as unknown as Thinks);
    else if (m.type === "agent") this.to.about(m as unknown as Details);
    else if (m.type === "saves") {
      const { saves, deletes, files, keep_in, goes_on } = m as unknown as { saves: Save[]; deletes?: boolean; files?: boolean; keep_in?: Keeping["keepIn"]; goes_on?: boolean };
      this.to.saves(saves, deletes === true, { files: files === true, keepIn: keep_in ?? "folder", ...(goes_on ? { goesOn: true } : {}) });
    }
    else if (m.type === "world_file") this.to.file?.(m as unknown as WorldFile);
    else if (m.type === "chronicle") {
      if ("since" in m) this.to.chronicle(m as unknown as Chronicle); // older versions write them by themselves
    } else if (m.type === "params") this.to.params(m as unknown as Params);
    else if (m.type === "avatar") {
      const { problem, ...me } = m as unknown as { here: boolean; problem?: string };
      // Older versions tell less of it.
      this.to.avatar(me.here ? ({ energy: 0, looks: "grown", days: 0, bag: [], wishes: [], ...me } as unknown as Me) : null, problem, { away: [], died: null, ...(me as Partial<Outside>) });
    } else if (m.type === "avatar_options") this.to.choices(m as unknown as Choices);
    else if (m.type === "connections" || m.type === "connected") this.to.keys?.(m as unknown as KeyNews);
    else if (m.type === "summoned") this.to.summoned(m as unknown as Summoned);
    else if (m.type === "autosave") this.to.autosave(m as unknown as Autosave);
    else if (m.type === "save_state") this.to.saveState({ ...(m as SaveState) });
    else if (m.type === "inspect") this.to.place(placeOf(m as unknown as Inspected));
  }

  /** The world has no edge, but the block has: it is cut so that the creatures are in the middle. */
  private choose(beings: Being[], meta: Meta): void {
    const who = beings.filter((b) => b.alive);
    const [w, h] = [Math.min(LARGEST, meta.width), Math.min(LARGEST, meta.height)];
    const from = (at: number[], size: number, shown: number) => (Math.round(middle(at, size) - shown / 2) + size) % size;
    // Where Tonglands cuts it, if all of it is shown: over the edge of that block the monster comes.
    const [x, y] = meta.cut && w === meta.width && h === meta.height ? meta.cut : [from(who.map((b) => b.x), meta.width, w), from(who.map((b) => b.y), meta.height, h)];
    this.view = { x, y, w, h };
    this.to.world(meta, this.view);
    this.askForLand();
  }

  private askForLand(): void {
    clearTimeout(this.timer);
    if (this.asked++ % SIDES_EVERY === 0) this.send({ type: "sides", ...this.view });
    this.send({ type: "view", ...this.view, max_dim: 2048, layers: LAND });
  }

  private frame(data: ArrayBuffer): void {
    const frame = decodeFrame(data);
    if (!this.view) {
      if (!this.meta) return;
      this.choose(frame.header.agents ?? [], this.meta);
    }
    this.to.tick(frame.header.agents ?? [], frame.header.status!, frame.header);
    if (frame.header.words?.length) this.to.soon(frame.header.words);
    if (frame.header.events?.length) this.to.happened(frame.header.events);
    if (!frame.header.layers.length) return;
    this.send({ type: "view", ...this.view, max_dim: 2048, layers: [] }); // enough for now
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.askForLand(), LAND_EVERY);
    if (!frame.layers.elev16) return this.to.problem("The running Tonglands is older than the 3D view. Stop it and start it again.");
    // A frame that was under way when the world changed doesn't fit any more.
    if (frame.header.cols !== this.view?.w || frame.header.rows !== this.view.h) return;
    this.waiting = frame;
    this.deliver();
  }

  private deliver(): void {
    if (!this.waiting || !this.sides) return;
    this.to.land(this.waiting, this.sides);
    this.waiting = undefined;
  }
}

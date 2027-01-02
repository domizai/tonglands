/** What the panels say, in words for people instead of the short forms of the simulation. */

import type { Details, Happening } from "../net/link";

/** "Day 2, 07:20", or without the day. */
/** Ticks to add before counting days: once somebody has changed how long a tick is, the calendar goes on from where it was
 *  (systems/clock.py). There is one world at a time. */
export const calendar = { shift: 0 };
export const dayOf = (tick: number, dayTicks: number): number => Math.floor((tick + calendar.shift) / dayTicks) + 1;

export function when(tick: number, dayTicks: number, withDay = true): string {
  const minutes = Math.floor(((((tick + calendar.shift) % dayTicks) + dayTicks) % dayTicks / dayTicks) * 24 * 60 + 1e-6);
  const clock = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return withDay ? `Day ${dayOf(tick, dayTicks)}, ${clock}` : clock;
}

/** 6.5 as "06:30". */
export function clock(hour: number): string {
  const minutes = Math.round(hour * 60) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The hour that is meant by "6", "6:30", "18.15", "1815", "6 am" or "6 Uhr"; null if it is none. */
export function readTime(text: string): number | null {
  const m = /^(\d{1,2})(?:[:.h ]?(\d{2})|[:.h](\d?))?\s*(am|pm|uhr|h)?$/i.exec(text.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  // "6:3" is on the way to 6:30.
  const minutes = m[2] ? Number(m[2]) : Number(m[3] || 0) * 10;
  const half = m[4]?.toLowerCase();
  if ((half === "am" || half === "pm") && hour <= 12) hour = (hour % 12) + (half === "pm" ? 12 : 0);
  return hour > 24 || minutes > 59 ? null : (hour + minutes / 60) % 24;
}

/** "2026-12-24 15:20:11" as one writes it here. */
export function savedAt(date: string): string {
  const m = /^(\d+)-(\d+)-(\d+) (\d+:\d+)/.exec(date);
  return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}, ${m[4]}` : date;
}

export const number = (n: number) => Math.round(n).toLocaleString("en-GB");
/** "snarl1" as one writes it for people: "Snarl 1". Tonglings have names already. */
export const called = (id: string) => id.replace(/^huge\d+$/, "the monster").replace(/^(mellow|snarl)(\d+)$/, (_, kind: string, n: string) => `${capital(kind)} ${n}`);
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

const DIRECTIONS: Record<string, string> = { N: "north", NE: "north-east", E: "east", SE: "south-east", S: "south", SW: "south-west", W: "west", NW: "north-west" };

/** A target as the simulation names it: f1 is only its number in what the creature saw. */
function thing(target: string, is?: string): string {
  if (DIRECTIONS[target]) return DIRECTIONS[target];
  return is ? `${/^(a|an|the) /.test(is) ? "" : /^(shallow|deep|deeper) water|^water/.test(is) ? "" : "the "}${is}` : target;
}

/** What it does or did last. */
export function doing(d: Details): string {
  if (!d.alive) return `died${d.cause ? `: ${d.cause}` : ""}`;
  if (d.ablaze) return { panics: "is on fire and runs around in panic", runs: "is on fire and runs", rolls: "is on fire and rolls on the ground" }[d.ablaze];
  const move = d.plan?.kind === "move";
  if (d.boat && move) return "rows across the water";
  if (d.boat && d.plan?.kind === "fish") return "fishes from a rowboat";
  if (d.state === "swimming") return d.plan?.kind === "swim" || move ? "swims across the water" : d.treads ? "swims in deep water" : "swims to the shore";
  if (d.state === "sleeping") return "sleeps";
  if (d.plan?.kind === "pottery") return "makes a pot at the fire";
  // A lesson goes on by itself, whatever either of them has said meanwhile.
  if (d.plan?.kind === "teach" && d.plan.agent && d.plan.away) return `waits for ${d.plan.agent}, to go on teaching`;
  if (d.plan?.kind === "teach" && d.plan.agent) return `teaches ${d.plan.agent}${d.plan.chapter ? ` about ${d.plan.chapter}` : ""}`;
  if (d.lesson && !d.lesson.still && !d.plan) return `learns about ${d.lesson.chapter} from ${d.lesson.from}`;
  const a = d.action;
  if (!a?.action) return "looks around";
  const to = a.target ? thing(a.target, d.target_is) : "";
  const of = (verb: string, else_ = "") => (to ? `${verb} ${to}` : else_ || verb);
  switch (a.action) {
    case "move_to":
      return DIRECTIONS[a.target ?? ""] ? `walks ${to}` : of("walks to", "walks");
    case "swim":
      return "walks to the water to swim across";
    case "row":
      return "goes to a rowboat";
    case "search":
      return `looks for ${a.target || a.text || "something"}`;
    case "take":
      return of("takes something from", "takes something");
    case "eat":
      return of("eats from", "eats");
    case "put":
      if (a.target && /^(s\d+|(the |my )?(shelter|house))$/i.test(a.target)) return `puts ${a.text || "food"} into a ${/house/i.test(`${d.target_is} ${a.target}`) ? "house" : "shelter"}`;
      return a.target && /^pot\d*$/i.test(a.target) ? `puts ${a.text || "food"} into a pot` : `puts ${a.text || a.target || "something"} down`;
    case "plant":
      return of("plants");
    case "pour":
      return of("pours water on", "pours out water");
    case "build":
      return `builds ${a.what ?? "something"}`;
    case "dig":
      return DIRECTIONS[a.target ?? ""] ? `digs a ditch to the ${to}` : of("digs a ditch towards", "digs a ditch");
    case "fish":
      return "fishes";
    case "give":
      return `gives ${a.text || "something"} to ${to}`;
    case "trade":
      return `offers ${to} ${a.give ?? "something"} for ${a.want ?? "something"}`;
    case "steal":
      return of("steals from", "steals");
    case "attack":
      return of("attacks");
    case "reproduce":
      return of("wants a child with", "wants a child");
    case "say":
      return "talks";
    case "call_for_help":
      return `calls for help${a.text ? `: ${a.text}` : ""}`;
    case "name":
      return `names this place${a.text ? ` “${a.text}”` : ""}`;
    case "write":
      return "writes in its notebook";
    case "read":
      return "reads its notebook";
    case "wait":
      return "waits";
    case "sleep":
      return "goes to sleep";
    case "teach":
      return `teaches ${to || "somebody"}${a.text ? ` about ${a.text}` : ""}`;
    case "try":
      return `tries to ${(a.text ?? "do something").replace(/^(to|try to) /i, "")}`;
    default:
      return a.action;
  }
}

/** What it has with it, or null if nothing. */
export function carrying(d: Details): string | null {
  const food = new Map<string, number>();
  for (const { kind, food: n } of d.carrying) food.set(kind, (food.get(kind) ?? 0) + n);
  const all = [
    ...[...food].map(([kind, n]) => `${n < 0.1 ? "a bite of " : ""}${kind}`),
    ...(d.wood ? [`${d.wood} wood`] : []),
    ...(d.spears ? [d.spears > 1 ? `${d.spears} spears` : "a spear"] : []),
    ...(d.bow ? ["a bow"] : []),
    ...(d.arrows ? [`${d.arrows} arrow${d.arrows > 1 ? "s" : ""}`] : []),
    ...(d.axe ? [`an axe for ${d.axe} more tree${d.axe > 1 ? "s" : ""}`] : []),
    ...(d.pickaxe ? [`a pickaxe for ${d.pickaxe} more stroke${d.pickaxe > 1 ? "s" : ""}`] : []),
    ...(d.metal ? [`${d.metal} metal`] : []),
    ...(d.clay ? [`${d.clay} clay`] : []),
    ...(d.stone ? [`${d.stone} stone`] : []),
    ...(d.pots ?? []).map((p) => (p.holds.length ? `a pot with ${listed(p.holds.map((h) => `${h.food.toFixed(1)} ${h.kind}`))}` : "an empty pot")),
    ...(d.water > 0.02 ? ["water"] : []),
    ...Object.entries(d.seeds).map(([kind, n]) => `${n} ${kind.replace("_", " ")} seed${n > 1 ? "s" : ""}`),
  ];
  return all.length ? listed(all) : null;
}

const AGES: Record<string, string> = { young: "A child", grown: "Grown up", old: "Old" };

export function age(d: Details, dayTicks: number): string {
  const days = d.age_ticks / dayTicks;
  const hours = Math.max(1, Math.round(days * 24));
  const much = days < 1 ? `${hours} hour${hours > 1 ? "s" : ""}` : `${days.toFixed(1)} days`;
  return d.alive ? `${AGES[d.looks] ?? "Grown up"}, ${much} old` : `Lived ${much}`;
}

export const inSteps = (n: number): string => `${Math.floor(n)} step${Math.floor(n) === 1 ? "" : "s"}`;
/** How far it sees, talks and hears, in a world of this size; null if that isn't known. A voice carries as far as others are heard. */
export function reach(d: Details, [wide, high]: [number, number]): string | null {
  if (!d.alive || !d.now || d.now.hearing === undefined) return null;
  const all = (n: number) => wide > 0 && 2 * Math.floor(n) + 1 >= Math.max(wide, high);
  const near = all(d.now.hearing) ? "everywhere" : inSteps(d.now.hearing);
  if (d.state === "sleeping") return `Asleep: sees nothing, but a voice ${near === "everywhere" ? "anywhere" : `within ${near}`} can wake it`;
  const calls = d.now.calling === undefined ? "" : `. A call for help carries ${all(d.now.calling) ? "everywhere" : inSteps(d.now.calling)}`;
  return `Sees ${all(d.now.sight) ? "the whole world" : inSteps(d.now.sight)}, talks and hears ${near}${calls}`;
}

const ABILITIES: Record<string, string> = { name: "name places", reproduce: "have children" };
/** What it is too small for, or null if it can do everything. */
export const cannot = (d: Details): string | null => (d.too_young_for?.length ? listed(d.too_young_for.map((a) => ABILITIES[a] ?? a)) : null);

/** What it knows of the world, or what it has yet to learn; null if there is nothing to say. */
export const knowing = (chapters?: string[]): string | null => (chapters?.length ? listed(chapters) : null);

/** What it has never known, without what it has forgotten. */
export const unknown = (d: Details): string | null => knowing(d.knows_not?.filter((c) => !d.forgotten?.includes(c)));

/** "Fire, half": what it is learning, or has begun to learn. */
export const learning = (d: Details): string | null => {
  // Half of what it has forgotten it still knows: that is nothing it is learning, until somebody teaches it further.
  const parts = Object.entries(d.lessons ?? {}).filter(([chapter, share]) => share > 0.5 || !d.forgotten?.includes(chapter)).map(([chapter, share]) => `${chapter}, ${Math.round(share * 100)}%`);
  return parts.length ? listed(parts) : null;
};

/** What it is good at by now, the best first. */
/** How tired it is, for the panel; nothing to tell as long as it is simply awake. */
export const rest = (tired?: string): string | undefined => ({ rested: "Well rested", tired: "Tired: slower, sees less, misses more", exhausted: "Exhausted: about to fall asleep" })[tired ?? ""];

/** The season of a day of the year, counted from 1, as in Tonglands (systems/seasons.py): a year begins in midwinter. */
export const seasonOf = (day: number, days: number): string => ["winter", "spring", "summer", "autumn"][Math.floor(((day - 1) / days + 0.125) * 4) % 4];

/** The two ends of each trait of a character, as they are shown. */
const ENDS: Record<string, [low: string, high: string]> = {
  temper: ["Calm", "Hot-tempered"], courage: ["Timid", "Brave"], generosity: ["Stingy", "Generous"], sociability: ["Loner", "Sociable"], curiosity: ["Set in its ways", "Curious"],
  forgiveness: ["Resentful", "Forgiving"], honesty: ["Dishonest", "Honest"], pride: ["Humble", "Proud"], humour: ["Serious", "Playful"], trust: ["Mistrustful", "Trusting"], persistence: ["Restless", "Persistent"], warmth: ["Reserved", "Warm-hearted"],
  leadership: ["Follower", "Leader"],
};

/** What stands out of its character, the strongest first: the same as it is told about itself. Null if the world tells nothing of it, as older ones do. */
export const character = (d: Pick<Details, "traits" | "told">): { is: string; name: string; at: number }[] | null =>
  d.traits && d.told
    ? d.told.flatMap((name) => {
        const [ends, at] = [ENDS[name], d.traits![name]];
        return ends && at !== undefined ? [{ is: ends[at >= 0.5 ? 1 : 0], name, at }] : [];
      })
    : null;

export function skills(d: Details): { name: string; level: number }[] {
  return Object.entries(d.skills)
    .map(([name, level]) => ({ name, level }))
    .filter((s) => s.level >= 0.05)
    .sort((a, b) => b.level - a.level);
}

/** "t512: you eat" as the time and what happened. */
/** The places it knows: its own first, then those others have told it about, each as one says it of somebody else. */
export function places(d: Pick<Details, "places">): { name: string; x: number; y: number; from: string | null }[] {
  const all = (d.places ?? []).map((p) => ({ ...p, name: capital(p.name.replace(/^my /i, "its ")) }));
  return [...all.filter((p) => !p.from), ...all.filter((p) => p.from)];
}

export function memory(line: string, dayTicks: number): { at: string; text: string } {
  const m = /^t(\d+): (.*)$/s.exec(line);
  return m ? { at: when(Number(m[1]), dayTicks), text: m[2] } : { at: "", text: line };
}

/** What it thinks and what it thought before, the latest first. An older version only tells the latest, and not when. */
export function thoughts(d: Pick<Details, "thought" | "thoughts">): { tick?: number; text: string; reasoning?: string; stake?: string }[] {
  const all = (d.thoughts ?? []).slice().reverse();
  return all.length || !d.thought ? all : [{ text: d.thought }];
}

/** A line of the conversation: something said, or something everybody should know of. */
export interface Line {
  id: number;
  tick: number;
  /** Who speaks; without it, it is news. */
  who?: string;
  to: string[];
  text: string;
  /** Everybody it is about. */
  about: string[];
  /** Only a heading: from here on it is this day. */
  day?: number;
}

const escaped = (names: string[]) => [...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");

/** What is said without the names it begins with, if those are the ones it is meant for: they stand beside it already. */
function withoutNames(text: string, to: string[]): string {
  if (!to.length) return text;
  return text.replace(new RegExp(`^(@(${escaped(to)})(?![\\w])[\\s,:]*)+`, "i"), "") || text;
}

/** A sentence in pieces, with the names of beings as pieces of their own. */
export function named(text: string, beings: string[]): { text: string; id: boolean }[] {
  const who = `A\\d+${beings.length ? `|${escaped(beings)}` : ""}`;
  return text.split(new RegExp(`\\b(${who})\\b`)).map((part, i) => ({ text: part, id: i % 2 === 1 })).filter((p) => p.text);
}

const headings = new Map<number, Line>();
/** The lines with a heading wherever a new day begins. The same day always has the same one: a list redraws what is new. */
export function byDay(lines: Line[], dayTicks: number): Line[] {
  let last = 0;
  return lines.flatMap((l) => {
    const day = dayOf(l.tick, dayTicks);
    if (day === last) return [l];
    last = day;
    if (!headings.has(day)) headings.set(day, { id: -day, tick: 0, to: [], text: "", about: [], day });
    return [headings.get(day)!, l];
  });
}

/** What of all that happens belongs into the conversation; null for the rest. */
export function line(e: Happening): Line | null {
  const news = (text: string, ...about: (string | undefined)[]): Line => ({ id: e.id, tick: e.tick, to: [], text, about: about.filter((a) => a !== undefined) });
  const to = Array.isArray(e.to) ? [...new Set(e.to)] : e.to ? [e.to] : []; // in older worlds a name can be in it twice
  switch (e.kind) {
    case "said":
      // Whom it is meant for stands beside the name already.
      return { id: e.id, tick: e.tick, who: e.agent, to, text: withoutNames(e.text ?? "", to), about: [e.agent!, ...to] };
    case "called":
      return news(`${e.agent} calls for help: ${e.text}`, e.agent);
    case "born":
      return news(`${e.agent} is born to ${listed(e.parents ?? [])}${e.named_by ? `; ${e.named_by} chose the name` : ""}`, e.agent, ...(e.parents ?? []));
    case "died":
      return news(`${e.agent} dies${e.cause ? `: ${e.cause}` : ""}`, e.agent);
    case "gave":
      return news(`${e.agent} gives ${to[0]} ${e.what ?? "something"}`, e.agent, to[0]);
    case "traded":
      return news(`${e.agent} and ${to[0]} trade ${e.give} for ${e.get}`, e.agent, to[0]);
    case "caught_fire":
      return news(`${e.agent} is on fire${e.screams ? " and screams" : ""}`, e.agent);
    case "fire_out": // only if somebody helped
      return !e.by || ["water", "rain", "rolling", "burned out"].includes(e.by) ? null : news(`${e.by} puts out the fire on ${e.agent}`, e.by, e.agent);
    case "lightning_hit":
      return news(`Lightning strikes ${e.agent}`, e.agent);
    case "attack":
      return news(`${e.agent} attacks ${to[0]}${e.landed ? "" : " and misses"}`, e.agent, to[0]);
    case "stole":
      return news(e.landed ? `${e.agent} steals ${e.what ?? "something"} from ${e.of}` : `${e.agent} tries to steal from ${e.of} and is caught`, e.agent, e.of);
    case "learned":
      if (e.of) return news(`${e.of} teaches ${e.agent} about ${e.what}`, e.of, e.agent);
      return news(e.how === "watched" ? `${e.agent} learns about ${e.what} by watching` : `${e.agent} finds out about ${e.what}`, e.agent);
    case "forgot":
      return news(`${e.agent} forgets about ${e.what}`, e.agent);
    case "entered":
      return news(`${e.agent} enters the world`, e.agent);
    case "monster_came":
      return news(`The monster comes in from the ${e.side}`);
    case "monster_struck":
      return e.landed ? news(`The monster strikes ${e.agent}`, e.agent) : null;
    case "monster_turned":
      return news(e.why === "fire" ? "Fire makes the monster turn back" : "The monster makes off, badly wounded");
    case "monster_left":
      return news("The monster leaves the world");
    case "monster_died":
      return news("The monster is dead");
    case "left":
      return news(`${e.agent} leaves the world`, e.agent);
    default:
      return null;
  }
}

/** Something that happened, for the list of events, and where. */
export interface Event {
  id: number;
  tick: number;
  text: string;
  x?: number;
  y?: number;
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];
/** "2 wood", "0.4 berries". */
const some = (e: Happening) => `${e.amount === undefined ? "" : `${Number(e.amount.toFixed(1)) || "a bite of"} `}${e.what ?? "something"}`;

/** All that happens, in one sentence each, but for what is said: that is in the chat. Null for what is no event of the world. */
export function event(e: Happening): Event | null {
  const text = sentence(e);
  return text === null ? null : { id: e.id, tick: e.tick, text, x: e.x, y: e.y };
}

function sentence(e: Happening): string | null {
  const who = e.agent ?? "";
  const way = `to the ${DIRECTIONS[e.dir ?? ""] ?? e.dir}`;
  switch (e.kind) {
    case "said":
      return null;
    case "fire_out":
      return `The fire on ${who} is out${e.by ? `: ${e.by}` : ""}`;
    case "attack":
      if (e.shot) return `${who} shoots an arrow at ${e.to}${e.landed ? "" : " and misses"}`;
      return e.thrown ? `${who} throws a spear at ${e.to}${e.landed ? "" : " and misses"}` : line(e)!.text;
    case "struck":
      return `${who} is struck from the sky`;
    case "lightning":
      return "Lightning strikes";
    case "ignite":
      return "A fire is set";
    case "pour":
      return "Water is poured out";
    case "spark":
      return "A campfire throws a spark";
    case "rained_out":
      return "The rain puts out a campfire";
    case "flooded_out":
      return "Rising water puts out a campfire";
    case "attempt":
      return `${who} tries to ${(e.text ?? "do something").replace(/^(to|try to) /i, "")}`;
    case "ate":
      return `${who} eats ${some(e)}${e.sick ? " and gets sick" : ""}`;
    case "took":
      return `${who} takes ${some(e)}${e.out_of ? ` out of a ${e.out_of}` : ""}${e.of ? ` that belongs to ${e.of}` : ""}`;
    case "put":
      return `${who} puts ${e.what === "pot" ? "a pot" : e.what} ${e.into ? (/^pot/.test(e.into) ? "into a pot" : `into a ${e.into}`) : "down"}`;
    case "looted":
      return `${who} takes ${some(e)} from the body of ${e.of}`;
    case "offered":
      return `${who} wants a child with ${e.partner}`;
    case "declined":
      return e.what === "child" ? `${who} doesn't want a child with ${e.partner}` : `${who} doesn't want to trade with ${e.partner}`;
    case "offer":
      return `${who} offers ${e.to} ${e.give} for ${e.want}`;
    case "made":
      if (e.what === "rowboat") return `${who} ${e.mended ? "mends" : "builds"} a rowboat`;
      if (e.what === "arrows") return `${who} makes ${e.amount} arrows`;
      return `${who} makes ${/^[aeiou]/.test(e.what ?? "") ? "an" : "a"} ${e.what}`;
    case "cracked":
      return `The pot of ${who} cracks in the fire`;
    case "planted":
      return `${who} plants ${e.food ? `${e.amount} ${e.food}` : `${e.seeds} ${e.what?.replace("_", " ")} ${e.seeds === 1 ? "seed" : "seeds"}`}, ${e.came_up || "none"} ${e.came_up === 1 ? "comes" : "come"} up`;
    case "watered":
      return `${who} pours water${e.crops ? ` on ${e.crops} ${e.crops === 1 ? "crop" : "crops"}` : ""}${e.fires ? ` and puts out ${e.fires} burning ${e.fires === 1 ? "cell" : "cells"}` : ""}`;
    case "built":
      if (e.what === "house") return e.repaired ? `${who} repairs a house` : e.state === 1 ? `${who} finishes a house` : `${who} ${e.new ? "begins" : "works on"} a house, ${Math.round((e.state ?? 0) * 100)}% built`;
      return `${who} ${e.new ? "begins" : "works on"} a shelter, ${Math.round((e.state ?? 0) * 100)}% complete`;
    case "raised":
      return `${who} builds a ${e.what} ${way}, ${e.cells} ${e.cells === 1 ? "cell" : "cells"} long`;
    case "took_down":
      return `${who} takes apart a piece of a ${e.what}`;
    case "campfire":
      return `${who} ${e.again ? "lights a cold campfire again" : e.new ? "lights a campfire" : "puts wood on a campfire"}`;
    case "dug":
      if (e.clay && e.cells === 1) return `${who} digs up clay`;
      if (e.stone) return `${who} breaks ${e.stone} stone out of the rock`;
      return `${who} digs ${way}, ${e.cells} ${e.cells === 1 ? "cell" : "cells"} long and ${e.depth} deep${e.metal ? `, and finds ${e.metal} metal` : ""}`;
    case "fished":
      return e.amount ? `${who} catches ${Number(e.amount.toFixed(1)) || "a bite of"} fish` : `${who} fishes and catches nothing`;
    case "hunted":
      if (e.killed) return `${who} kills ${called(e.animal ?? "")}`;
      return `${who} ${e.thrown ? "throws a spear at" : e.shot ? "shoots an arrow at" : e.landed ? "wounds" : "strikes at"} ${called(e.animal ?? "")}${e.landed ? (e.thrown || e.shot ? " and hits" : "") : " and misses"}`;
    case "stalked":
      return `${(e.wolves ?? 1) > 1 ? `${e.wolves} Snarls are` : "A Snarl is"} after ${who}`;
    case "bitten":
      return `${called(e.wolf ?? "")} ${e.landed ? "bites" : "snaps at"} ${called(who)}`;
    case "wolf_died":
      return `${called(e.wolf ?? "")} dies: ${e.cause}`;
    case "deer_died":
      return `${called(e.deer ?? "")} dies: ${e.cause}`;
    case "monster_came":
      return `The monster comes in from the ${e.side}`;
    case "monster_roared":
      return e.why === "it comes" ? null : `The monster roars${e.why === "fire" ? " at a fire" : e.why === "wounded" ? " with pain" : ""}`;
    case "monster_struck":
      return e.landed ? `The monster strikes ${who}` : `The monster strikes at ${who} and misses`;
    case "monster_broke":
      return `The monster ${e.stands ? "damages" : "breaks"} a ${e.what}`;
    case "monster_turned":
      return e.why === "fire" ? "Fire makes the monster turn back" : "The monster makes off, badly wounded";
    case "monster_left":
      return `The monster leaves the world${e.wounded ? ", wounded" : ""}`;
    case "monster_died":
      return "The monster dies";
    case "came":
      return `${NUMBERS[e.amount ?? 0] ?? e.amount} ${e.animal} walk in from the ${e.side}`;
    case "grazed":
      return `${called(e.deer ?? "")} eats crops`;
    case "swam":
      return `${who} swims across the water${e.left ? ` and leaves ${e.left} behind` : ""}`;
    case "rowed":
      return `${who} gets into ${e.of ? `the rowboat of ${e.of}` : "a rowboat"}`;
    case "set_goal":
      return `${who} sets a goal: ${e.text}`;
    case "gave_up":
      return `${who} gives up a goal: ${e.text}`;
    case "reached_goal":
      return `${who} has reached a goal: ${e.text}`;
    case "boat_apart":
      return `${who} takes ${e.of ? `the rowboat of ${e.of}` : "a rowboat"} apart`;
    case "boat_gone":
      return e.agent ? `The rowboat falls apart under ${who}` : "A rowboat falls apart";
    case "fell_in":
      return `${who} falls into deep water${e.left ? ` and loses ${e.left}` : ""}`;
    case "dropped":
      return `${who} falls asleep from exhaustion`;
    case "wrote":
      return `${who} writes down: ${e.text}`;
    case "crossed_out":
      return `${who} crosses out: ${e.text}`;
    case "read":
      return `${who} reads its notebook${e.about ? ` about ${e.about}` : ""}`;
    case "named":
      return `${who} ${(e.text ?? "names this place").replace(/^you (now )?call\b/, "$1calls").replace(/ and will find your way back to it$/, "")}`;
    case "chronicle":
      return "The chronicle has a new report";
    default:
      return line(e)?.text ?? null;
  }
}

/** A line of a report: the title of what follows, a fact such as who was born, a point, or a paragraph. */
export interface Told {
  kind: "title" | "fact" | "point" | "text";
  /** Of a fact. */
  of?: string;
  text: string;
}

export function told(report: string): Told[] {
  return report.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const fact = /^(?:- )?(Born|Died|Visit|Tried): (.*)$/.exec(l);
    if (fact) return { kind: "fact", of: fact[1], text: fact[2] };
    if (l.startsWith("## ")) return { kind: "title", text: l.slice(3) };
    return l.startsWith("- ") ? { kind: "point", text: l.slice(2) } : { kind: "text", text: l };
  });
}

/** From when to when, the day only once if it is the same: "Day 4, 00:00 to 16:18". */
export function stretch(from: number, to: number, dayTicks: number): string {
  const same = dayOf(from, dayTicks) === dayOf(to, dayTicks);
  return `${when(from, dayTicks)} to ${same ? when(to, dayTicks, false) : when(to, dayTicks).replace("Day", "day")}`;
}

/** The same name several times in a row, as one with its count. */
export function runs(names: string[]): { name: string; count: number }[] {
  const out: { name: string; count: number }[] = [];
  for (const name of names) {
    if (out.at(-1)?.name === name) out.at(-1)!.count++;
    else out.push({ name, count: 1 });
  }
  return out;
}

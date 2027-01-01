/** The state of the whole world in words and numbers: status() in engine.py, and what one can count. */

import type { Being, Done, Status, Values } from "../net/link";
import { dayOf, capital } from "./words";

/** What stays the same in a world. */
export interface About {
  seed: number;
  size: [width: number, height: number];
  dayTicks: number;
  /** Which kind it is, or "". */
  landscape?: string;
}

const n = (v: number) => Math.round(v).toLocaleString("en-GB");
/** A share in percent: the smaller, the more exact, for a little metal is a lot. */
const share = (v: number) => (v === 0 ? "None" : v < 0.05 ? "Under 0.1%" : `${v < 10 ? v.toFixed(1) : n(v)}%`);
/** And how much it is. */
const much = ([of, all]: [number, number], what: string) => (of === 0 ? "None" : `${share(of)}, ${n(all)} ${what}${n(all) === "1" ? "" : "s"}`);
const WAYS = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];

/** 0 is east, a quarter turn is south. */
export const towards = (angle: number) => WAYS[((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8];

/** How much shorter what lies on the ground looks towards the viewer: the world is seen from 35.264 degrees above. */
const FLAT = Math.sin((35.264 * Math.PI) / 180);

/** A direction on the ground (0 is east, a quarter turn is south) as it runs over the screen: to the right, and down. */
export const onGround = (angle: number, yaw: number): [right: number, down: number] => [Math.cos(angle + yaw), Math.sin(angle + yaw) * FLAT];

/** Why nobody with a model can think, by its state; what isn't here is no trouble. */
const WHY: Record<string, string> = {
  unreachable: "it doesn't answer", refused: "its provider refuses", busy: "its provider wants a pause", "no key": "there is no key for it", "no provider": "Tonglands doesn't know the provider named in the config",
  spent: `the spending limit is reached; it can be raised under Settings, Connect`, "isn't listed": "it isn't in the config any more",
};
const done = (out: string[], s: Status) => {
  if (s.errors) out.push(`${s.errors} ${s.errors === 1 ? "error" : "errors"} in the simulation; the world goes on. The last one: ${s.error}`);
  return out;
};

/** Families of models by whose names one can tell that a server runs another one than the config says. */
const FAMILIES = ["qwen", "gemma", "llama", "mistral", "phi", "gpt", "deepseek", "glm"];
const unlike = (name: string, runs: string) => {
  const [said, real] = [name, runs].map((text) => FAMILIES.find((f) => text.toLowerCase().includes(f)));
  return said !== undefined && real !== undefined && said !== real;
};
/** The models one can give to a Tongling, or none if there is no choice. `now`: the one it has. */
export function choices(minds: Status["minds"], now?: string): string[] {
  const there = minds?.switch ? (minds.models ?? []).filter((m) => m.ready).map((m) => m.name) : [];
  return there.some((name) => name !== now) ? there : [];
}
/** Which models are dealt, and how often each: "Haiku 5.5 and GPT-6 Luna", or with their shares if these differ. */
export function shared(minds: Status["minds"]): string {
  const all = (minds?.models ?? []).filter((m) => m.ready && m.wanted);
  const same = new Set(all.map((m) => m.share)).size < 2;
  return all.map((m) => (same ? m.name : `${m.name} (${m.share})`)).join(", ").replace(/, ([^,]*)$/, " and $1");
}
/** For a day after they were dealt, who has got which. */
export const dealt = (s: Status, dayTicks: number): string | undefined => (s.minds?.dealt && s.tick - s.minds.dealt.tick < dayTicks ? s.minds.dealt.said : undefined);

/** What the provider itself says about it. */
const told = (state: string, said: string) => (said && ["refused", "busy", "unreachable"].includes(state) ? ` (${said})` : "");
/** Stands for a model where there is none: models.py. */
const NOBODY = "No model";

/** What one should know at once, because the world doesn't run as it should. */
export function trouble(s: Status): string[] {
  const out: string[] = [];
  const all = s.minds?.models ?? [];
  const theirs = all.filter((m) => m.living);
  /** There is neither a local model that runs nor any key: that is said once, and not about each of them. */
  const bare = theirs.length > 0 && theirs.every((m) => m.name === NOBODY || m.state === "no key" || (m.usd === undefined && m.state === "unreachable" && !m.swaps)) && !all.some((m) => m.ready && m.usd !== undefined);
  if (bare) return done(["The Tonglings can't think yet. You can connect them under Settings."], s);
  for (const { name, state, said, living, wanted, swaps, away } of s.minds?.models ?? []) {
    const why = WHY[state];
    if (name === NOBODY) continue;
    const so = (n: number) => `${n} ${n === 1 ? "Tongling" : "Tonglings"} with ${name}`;
    if (away) out.push(`${so(away)} ${away === 1 ? "thinks" : "think"} with another model for now: ${why ?? WHY.unreachable}${told(state, said)}.`);
    if (living && swaps) out.push(`${name} isn't running. When you press Play, ${living === 1 ? "its Tongling thinks" : `its ${living} Tonglings think`} with another model until it is.`);
    else if (living && why) out.push(`${so(living)} can't think: ${why}${told(state, said)}.`);
    else if (!away && wanted && state === "no provider") out.push(`No Tongling gets ${name}: ${why}.`);
  }
  for (const { name, runs, living } of s.minds?.models ?? []) if (living && runs && unlike(name, runs)) out.push(`The server for ${name} runs ${runs.replace(/\.gguf$/, "")}.`);
  if (s.minds?.model === "unreachable" && !s.minds.models?.length) out.push("The model server doesn't answer, so nobody can think.");
  else if (s.minds?.model === "error") out.push(`The last thought failed: ${s.minds.last_error}`);
  return done(out, s);
}


/** Small sums need more than cents. */
export const dollars = (v: number) => `$${v === 0 || v >= 1 ? v.toFixed(2) : v.toFixed(v >= 0.1 ? 3 : 4)}`;

/** What each model has done and what that cost, and below it the sum. Those that have neither done anything nor think for anybody aren't listed.
 *  `unknown`: Tonglands doesn't count it, so that isn't told as none. */
function spent(models: (Partial<Done> & { name: string; living: number; paid: boolean; unknown?: boolean })[], limit?: number): [string, string][] {
  const many = (of: number | undefined, one: string) => (of ? [`${n(of)}\u00a0${one}${of === 1 ? "" : "s"}`] : []); // no line ends between the two
  const there = models.filter((o) => o.name !== NOBODY && (o.living || o.calls || o.judged || o.reports || o.usd));
  const costs = there.filter((o) => (o.paid && !o.unknown) || o.usd);
  return [
    ...there.map((o): [string, string] => [o.name, [
      ...many(o.living, "Tongling"),
      [...(o.calls ? many(o.calls, "thought") : o.unknown || o.judged || o.reports ? [] : ["No thoughts yet"]), ...many(o.judged, "verdict"), ...many(o.reports, "report")].join(", "),
      ...(o.read || o.written ? [`${short(o.read ?? 0)} tokens in`, `${short(o.written ?? 0)} tokens out`] : []),
      ...(costs.includes(o) ? [dollars(o.usd ?? 0)] : []),
    ].filter(Boolean).join("\n")]),
    ...(costs.length ? [["Total", `${dollars(costs.reduce((sum, o) => sum + (o.usd ?? 0), 0))}${limit ? ` of ${dollars(limit)}` : ""}`] as [string, string]] : []),
  ];
}
/** 4,200, 75.2k, 864k or 2.05M. */
const short = (v: number) => (v < 9950 ? n(v) : v < 99_950 ? `${(v / 1000).toFixed(1)}k` : v < 999_500 ? `${Math.round(v / 1000)}k` : `${(v / 1e6).toFixed(v < 99_950_000 ? 2 : 0)}M`);

/** The first two groups are time and creatures. What an older version doesn't send isn't listed. */
export function statusOf(s: Status, beings: Being[], about: About): Values[] {
  const minutes = Math.floor(s.time_of_day * 24 * 60);
  const clock = `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const alive = beings.filter((b) => b.alive);
  const some = (what: (b: Being) => unknown) => alive.filter(what).length || undefined;
  const { climate: c, minds: m, stocks: r } = s;
  const when = <T>(v: T | undefined | null, text: (v: T) => string) => (v === undefined || v === null ? undefined : text(v));
  const lasting = (seconds: number) => (seconds < 0.9995 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(1)} s`);
  const avg = (of?: number) => (of ? `(avg of ${n(of)})` : "(avg)"); // an older version doesn't say of how many
  const layers = (v: number) => `${n(v)} layers`;
  const groups: [string, [string, string | undefined][]][] = [
    ["Time", [
      ["Tick", n(s.tick)],
      ["Day", `${n(dayOf(s.tick, about.dayTicks))}, ${clock}`],
      ["Season", s.season ? `${capital(s.season)}${s.year_days ? `, day ${s.year_day} of ${s.year_days}` : ""}` : undefined],
      ["Speed", !s.running ? "Paused" : when(s.actual_speed, (v) => `${v}×${s.waiting_for_minds ? ", waiting for thoughts" : ""}`)],
      ["One tick takes", when(s.takes, (v) => `${lasting(v)} ${avg(s.takes_of)}`)],
      ["Simulation", when(s.works_ms, (v) => `${v.toFixed(1)} ms ${avg(s.works_of)}`)],
      ["Too slow", when(s.overruns || undefined, (v) => `${n(v)} ${v === 1 ? "tick" : "ticks"}`)],
    ]],
    ["Tonglings", [
      ["Alive", n(alive.length)],
      ["Children", when(some((b) => b.grown !== undefined && b.grown < 1), n)],
      ["Old", when(some((b) => b.old), n)],
      ["Asleep", when(some((b) => b.state === "sleeping"), n)],
      ["Starving", when(some((b) => b.starving), n)],
      ["Calling for help", when(some((b) => b.calls), n)],
      ["Dead", when(beings.length - alive.length || undefined, n)],
    ]],
    ["Animals", [["Mellows", when(s.deer, n)], ["Snarls", when(s.wolves, n)], ["The monster", s.monster ? ((s.monsters ?? 1) > 1 ? `${s.monsters} are here` : "Is here") : undefined]]],
    ["Resources, share of all cells", r ? [
      ["Water", share(r.water)],
      ["Wood", much(r.wood, "piece")],
      ["Food", much(r.food, "meal")],
      ["Metal", much(r.metal, "piece")],
      ["Grass", share(r.grass)],
      ["Soil", share(r.soil)],
      ["Sand", share(r.sand)],
      ["Clay", share(r.clay)],
      ["Stone", share(r.stone)],
    ] : []],
    ["Weather", [
      ["Wind", `To the ${towards(s.wind_dir)}`],
      ["Strength", s.wind_strength.toFixed(2)],
      ["Temperature", when(c, (v) => (v.temp_min === v.temp_max ? `${v.temp_min} °C` : `${v.temp_min} to ${v.temp_max} °C`))],
      ["Rain", when(c, (v) => (v.raining ? `On ${v.raining}% of the cells` : "None"))],
      ["Clouds", when(c, (v) => (v.clouds ? `Over ${v.clouds}% of the cells` : "None"))],
      ["Fire", when(s.burning, (v) => (v ? `${n(v)} ${v === 1 ? "cell burns" : "cells burn"}` : "None"))],
    ]],
    ["Thoughts", m ? [
      ["Model", { online: "Online", unreachable: "Doesn't answer", error: "Error" }[m.model] ?? "Not asked yet"],
      ["Thinking", m.thinking ? `${n(m.thinking)} now` : "Nobody"],
      ["One thought", m.avg_seconds ? `${lasting(m.avg_seconds)} ${avg(m.avg_of)}` : undefined],
    ] : []],
    [`Thoughts in this world${m?.world_from ? `, counted from day ${n(dayOf(m.world_from, about.dayTicks))}` : ""}`, m ? spent((m.models ?? []).map((o) => ({ ...o.world, name: o.name, living: o.living, paid: o.usd !== undefined, unknown: o.world === undefined }))) : []],
    ["Thoughts since the start", m ? spent((m.models ?? []).map((o) => ({ ...o, living: 0, paid: o.usd !== undefined })), m.limit) : []],
    ["Water", c ? [["On the land", layers(c.surface)], ["In the soil", layers(c.soil)], ["In the air", layers(c.vapour)], ["In clouds", layers(c.cloud)], ["Together", layers(c.surface + c.soil + c.vapour + c.cloud)]] : []],
    ["World", [["Landscape", about.landscape ? capital(about.landscape) : undefined], ["Seed", String(about.seed)], ["Size", `${about.size[0]} × ${about.size[1]} cells`]]],
  ];
  return groups.map(([of, rows]) => ({ of, rows: rows.filter((r): r is [string, string] => r[1] !== undefined) })).filter((g) => g.rows.length);
}

/** Whether another cell is looked at than before. What there is in the same one is told anew all the time. */
export const another = (before: Cell | null, now: Cell | null): boolean => now !== null && (before?.x !== now.x || before.y !== now.y);
type Cell = { x: number; y: number };

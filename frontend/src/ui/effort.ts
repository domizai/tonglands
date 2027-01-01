/** What costs the graphics card time, in words and numbers for the Debug panel: what of it is in the picture, and what one can set. */

import type { Mind } from "../net/link";
import { type Look, SPARED, type Spared } from "../look";
import type { Drawn } from "../scene/stage";

export type Tried = Spared | "dithering" | "fog" | "night_bloom" | "steady_fps";

export interface Knob {
  key: Tried;
  name: string;
  /** Said when one points at it. */
  title: string;
  /** From nothing to `most`, or one of some. */
  most: number;
  step: number;
  choices?: readonly number[];
  say(value: number): string;
}

const n = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-GB");
const many = (none: string) => (v: number) => (v > 0 ? n(v) : none);

export const KNOBS: readonly Knob[] = [
  { key: "pixel_size", name: "Pixel size", title: "Edge of a pixel; 0 is a smooth picture, with no set of colours, no fog and no glow", most: 8, step: 0.5, say: (v) => (v > 0 ? `${n(v)} px` : "Smooth") },
  { key: "colours", name: "Colours", title: "How many there are in the picture", most: 2048, step: 1, choices: [0, 2048, 1024, 512, 256, 128, 64, 32, 16], say: many("All") },
  { key: "grass", name: "Grass", title: "Tufts per cell of lush meadow", most: 120, step: 5, say: many("None") },
  { key: "leaves", name: "Leaves", title: "Leaves per cell of crown, seen from the front", most: 140, step: 5, say: many("None") },
  { key: "bed_steps", name: "Parallax mapping", title: "In how many steps the stones in shallow water are worked out; 0 is a flat bed", most: 32, step: 1, say: (v) => (v > 0 ? `${n(v)} ${v === 1 ? "step" : "steps"}` : "Off") },
  { key: "light_haze", name: "Haze at twilight", title: "How dense the haze is that shows the light at sunrise and sunset", most: 2, step: 0.05, say: many("Off") },
  { key: "dithering", name: "Dithering", title: "How wide the pattern is that mixes colours", most: 8, step: 1, choices: [8, 4, 2, 0], say: many("Off") },
  { key: "fog", name: "Fog", title: "How thick mist gets", most: 1.5, step: 0.05, say: many("Off") },
  { key: "night_bloom", name: "Glow at night", title: "Around what is bright, at night only", most: 1.5, step: 0.05, say: many("Off") },
  { key: "steady_fps", name: "Optimise below", title: "Pictures a second below which something is left out, unless it is forced; 0 is never", most: 120, step: 5, say: (v) => (v > 0 ? `${n(v)} FPS` : "Never") },
];
/** Those the optimisation changes: they can be forced. */
export const spared = (key: Tried): key is Spared => (SPARED as readonly string[]).includes(key);

/** `less`: there is less of it than wanted, as pictures come too slowly. */
export interface Now {
  name: string;
  /** If there is less, first what was wanted: "120 → 60". */
  value: string;
  less: boolean;
  /** Said when one points at it. */
  title?: string;
}

/** The longest thought of each model so far, and how much of what the model holds it would have needed: above 100 % somebody has reasoned for
 *  less long or forgotten something, and its server needs a larger -c. */
export const longest = (minds: Mind[] = []): Now[] =>
  minds.filter((m) => m.most).map((m) => ({
    name: `Longest, ${m.name}`,
    value: m.holds ? `${n(m.most!)} / ${n(m.holds)} (${Math.round((m.most! / m.holds) * 100)}%)` : `${n(m.most!)} tokens`,
    less: !!m.holds && m.most! > m.holds,
  }));

/** What is in the picture right now. `pixels`: whether pixel art is on at all. */
export function present(d: Drawn, look: Look, pixels: boolean): Now[] {
  const say = (key: Tried, value: number) => KNOBS.find((k) => k.key === key)!.say(value);
  const row = (key: Spared, now: number | null, off?: string): Now => {
    const less = d.less.has(key);
    const value = off ?? (now === null ? "Too far away" : less ? `${n(look[key])} → ${say(key, key === "pixel_size" || key === "light_haze" ? now : Math.round(now))}` : say(key, now));
    return { name: KNOBS.find((k) => k.key === key)!.name, value, less };
  };
  const smooth = pixels ? undefined : "Off (P)";
  return [
    { name: "Optimisation", value: !d.aim ? "Off" : d.less.size ? "At work" : d.elsewhere ? "Something else is slow" : "Not needed", less: d.less.size > 0, ...(d.aim && d.elsewhere && !d.less.size ? { title: "Pictures come more slowly than wanted, but the graphics card needs hardly any time for one, so drawing less wouldn't help. A model that is thinking on the same card can be the reason, or a page in the background" } : {}) },
    ...(d.work === undefined ? [] : [{ name: "Graphics card", value: `${d.work < 10 ? d.work.toFixed(1) : Math.round(d.work)} ms`, less: false }]),
    row("pixel_size", d.pixel_size, smooth),
    row("colours", d.colours),
    { name: "Dithering", value: say("dithering", d.dithering), less: false },
    row("grass", d.grass, look.grass ? undefined : "None"),
    row("leaves", d.leaves, look.leaves ? undefined : "None"),
    row("bed_steps", d.bed_steps),
    row("light_haze", d.light_haze, !look.light_haze || !pixels ? "Off" : d.light_haze === null ? "Not now" : undefined),
    { name: "Fog", value: d.fog ? "On" : "Off", less: false },
    { name: "Glow at night", value: d.night_bloom ? "On" : look.night_bloom > 0 && pixels && look.pixel_size > 0 ? "Not now" : "Off", less: false },
  ];
}

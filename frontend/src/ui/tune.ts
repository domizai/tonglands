/** Parameters of the simulation as sliders and numbers: tuning.py says which there are. */

import { dollars } from "./state";

export interface Param {
  section: string;
  key: string;
  label: string;
  min: number;
  max: number;
  /** Even steps multiply instead of adding: for values that span several powers of ten. */
  log: boolean;
  integer: boolean;
  value: number;
  /** What Tonglands started with; not from older ones. */
  default?: number;
  /** What 0, 1, 2 ... mean, if it is a choice and not an amount. */
  choices?: string[];
}

export interface Params {
  /** Section to its name, in the order in which they are shown. */
  sections: Record<string, string>;
  params: Param[];
  /** How hard life is, if the config has something for easy and hard. Not from older versions. */
  difficulty?: Difficulty;
}
/** From 0, easy, to 1, hard; in the middle everything is as in the config. `sets`: what depends on it, `by_hand`: how much of that is otherwise. */
export interface Difficulty {
  level: number;
  default: number;
  sets: string[];
  by_hand: number;
}
export const isUsual = (level: number): boolean => Math.abs(level - 0.5) < 0.01;
/** What a place on the slider is called. */
export const howHard = (level: number): string => (isUsual(level) ? "Normal" : level <= 0.01 ? "Easy" : level >= 0.99 ? "Hard" : level < 0.5 ? "Easier" : "Harder");
/** What is said below it. */
export function aboutHard({ level, sets, by_hand }: Difficulty): string {
  const what = isUsual(level) ? "Everything as in the config." : `Sets ${sets.length} values between those of the config and those for ${level < 0.5 ? "easy" : "hard"}: hunger, cold and dangers.`;
  return by_hand ? `${what} ${by_hand === 1 ? "One of them is" : `${by_hand} of them are`} different at the moment; moving the slider sets ${by_hand === 1 ? "it" : "them"} again.` : what;
}

/** Steps of a slider. */
export const STEPS = 1000;

export const nameOf = (p: Pick<Param, "section" | "key">) => `${p.section}.${p.key}`;

export function toSlider(p: Param, value: number): number {
  const share = p.log ? Math.log(Math.max(value, p.min) / p.min) / Math.log(p.max / p.min) : (value - p.min) / (p.max - p.min);
  return Math.round(Math.max(0, Math.min(1, share)) * STEPS);
}

export function fromSlider(p: Param, at: number): number {
  const share = at / STEPS;
  return tidy(p, p.log ? p.min * (p.max / p.min) ** share : p.min + (p.max - p.min) * share);
}

/** Within its range, and with as many digits as mean something. */
export function tidy(p: Param, value: number): number {
  const v = Math.max(p.min, Math.min(p.max, value));
  return p.integer ? Math.round(v) : Number(v.toPrecision(3));
}

/** Never as 1e-6. */
export function written(value: number): string {
  const short = Number(value.toPrecision(3));
  const digits = short === 0 ? 0 : Math.max(0, 2 - Math.floor(Math.log10(Math.abs(short))));
  return short.toFixed(Math.min(12, digits)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** The number that is meant, also with a comma; null if it is none. */
export function readNumber(text: string): number | null {
  const t = text.trim().replace(",", ".");
  return t && Number.isFinite(Number(t)) ? Number(t) : null;
}

export const changed = (p: Param) => p.default !== undefined && Math.abs(p.value - p.default) > Math.abs(p.default) * 1e-6;

/** The groups with what fits to all the words that are looked for. "rain" finds what has to do with rain, not all of
 *  "Climate and rain"; but "wolves" finds everything about them. */
/** What there is to say below the button that lets monsters in. `here`: how many there are. */
export function ofMonsters(here: number, last: { wanted: number; came: number } | null): string {
  if (last && last.came < last.wanted) return last.came ? `Only ${last.came} of ${last.wanted} came in. ${here} ${here === 1 ? "is" : "are"} here now.` : here >= 10 ? "Ten are here already. More at a time isn't possible." : "None found a way in. Try it again in a moment.";
  return here ? `${here} ${here === 1 ? "is" : "are"} here now.` : "They come in over the edge at once, cross the land and leave again.";
}

/** What a slider does, below it, where its name doesn't say enough. `spent`: dollars this world has cost; null if it doesn't tell. */
export function noteOf(p: Pick<Param, "section" | "key" | "value">, spent: number | null): string | null {
  if (p.section !== "minds") return null;
  if (p.key.startsWith("reasoning:")) return "How much it may think something over before it decides. 0 = not at all. More takes longer and costs the Tongling more energy.";
  if (p.key.startsWith("at_stake:")) return "The same when something is at stake for the Tongling: it is attacked, starving or freezing, a Snarl, the monster or a wildfire is close, something is taken from it, or somebody offers a trade, wants a child or calls for help.";
  if (p.key !== "spend_limit") return null;
  const what = "Tonglings with a paid model stop thinking";
  if (spent !== null && spent >= p.value) return `Reached: ${dollars(spent)} spent in this world so far. ${what} until you raise it.`;
  return `${spent === null ? "Counts for each world" : `${dollars(spent)} spent in this world so far`}. At the limit, ${what} until you raise it.`;
}

export function found({ sections, params }: Params, search: string): { section: string; label: string; params: Param[] }[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (p: Param, more = "") => words.every((w) => `${p.label} ${p.key.replace(/_/g, " ")} ${p.choices?.join(" ") ?? ""} ${more}`.toLowerCase().includes(w));
  return Object.entries(sections)
    .map(([section, label]) => {
      const all = params.filter((p) => p.section === section);
      const own = all.filter((p) => fits(p));
      return { section, label, params: own.length ? own : all.filter((p) => fits(p, `${label} ${section}`)) };
    })
    .filter((g) => g.params.length);
}

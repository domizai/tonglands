/** How a creature sounds: one short bleep whenever it says something. Only numbers here: player.ts makes them heard.
 *
 *  A voice comes from two things. The body gives its character, by the same genes that one sees: small and slender
 *  sounds higher, boxy sounds buzzier, so families are alike. The name, which nobody else ever has, adds what makes it
 *  this one and no other: a pitch, a colour, a length of its own, and its own way with the curve that runs in the family. The bleep is always the same, whatever is
 *  said, so that one gets to know it; only questions end higher. */

import type { Look } from "../look";

/** What is known of a creature, as Tonglands sends it. */
export interface Traits {
  /** top, waist, corner, slender (-1 to 1), hue, light (0 to 1). */
  look?: readonly number[];
  /** Strength, capacity and speed, 1 is usual. */
  build?: readonly number[];
  /** 0 newborn to 1. */
  grown?: number;
  /** 0 to 1. */
  old?: number;
}

/** How the pitch moves in the course of a bleep, in semitones at the beginning, at a third, at two thirds and at the end. */
export const CURVES = {
  rises: [-1.2, -0.4, 0.5, 1.2], falls: [1.3, 0.5, -0.4, -1.2], arch: [-0.9, 0.8, 0.8, -0.9], dips: [0.9, -0.8, -0.8, 0.9], "steps up": [-1, -1, 1, 1], "steps down": [1.2, 1.2, -0.9, -0.9], flicks: [0, 0, 0, 2],
} as const;
export type Curve = keyof typeof CURVES;
const NAMES = Object.keys(CURVES) as Curve[];

export interface Voice {
  /** In the middle, in Hz. */
  pitch: number;
  /** How strong the overtones are, from the second on: the colour of the voice. */
  overtones: number[];
  /** Where the throat resonates, in Hz, and how much. */
  throat: number;
  nasal: number;
  /** Seconds. */
  long: number;
  /** Which way the pitch goes, and by how many semitones at the four points. */
  curve: Curve;
  bends: number[];
  /** How open the mouth is: 0 dark (oo) to 1 bright (ee). */
  bright: number;
  /** Begins at once, or softly: seconds. */
  opens: number;
  /** The trembling of the old: semitones, and times in a second. */
  shake: number;
  shakes: number;
  /** How fast it trembles when it sings: times in a second. */
  sings: number;
}

/** What one can turn on the style page. */
export interface Tuning {
  /** Semitones, for all of them. */
  pitch: number;
  /** How much they differ: 0 not at all, 1 as meant. */
  differ: number;
  /** Times as long. */
  long: number;
  /** How far the pitch moves within a bleep: 0 not at all, 1 as meant. */
  swing: number;
  /** The trembling of a singer: semitones up and down. */
  vibrato: number;
  /** 0 as sharp as an old game console, 1 like a flute. */
  soft: number;
  /** 0 to 1. */
  volume: number;
}
export const USUAL: Tuning = { pitch: 8, differ: 1, long: 1, swing: 0.1, vibrato: 0.2, soft: 0.1, volume: 0.5 };

/** As the section [view] of the config says it. */
export const soundOf = (look: Pick<Look, "voice_pitch" | "voice_differences" | "voice_length" | "voice_swing" | "voice_vibrato" | "voice_softness" | "voice_volume">): Tuning =>
  ({ pitch: look.voice_pitch, differ: look.voice_differences, long: look.voice_length, swing: look.voice_swing, vibrato: look.voice_vibrato, soft: look.voice_softness, volume: look.voice_volume });

const MIDDLE = 660; // Hz: high, but not so high that it hurts

/** Numbers from 0 to 1 that belong to a word: always the same, and unlike those of any other. */
export function dice(word: string): () => number {
  let h = 2166136261;
  for (const c of word) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export const semitones = (n: number) => 2 ** (n / 12);

export function voiceOf(name: string, traits: Traits = {}, differ = 1): Voice {
  const [top = 0, waist = 0, corner = 0, slender = 0, hue = 0.5, light = 0.5] = traits.look ?? [];
  const [strength = 1, capacity = 1, speed = 1] = traits.build ?? [];
  const { grown = 1, old = 0 } = traits;
  const roll = dice(name);
  const own = () => (roll() * 2 - 1) * differ;
  // The body: from about seven semitones below the middle to seven above.
  const body = (slender * 3.4 - Math.log2(clamp(strength, 0.4, 2.5)) * 3 - Math.log2(clamp(capacity, 0.4, 2.5)) * 1.2 - waist * 0.8 + top * 0.8 + (light - 0.5) * 1.6) * differ;
  const age = (1 - grown) * 6 - old * 2.5;
  const buzz = clamp(0.42 + corner * 0.3 * differ + own() * 0.18, 0.08, 0.95);
  // Each overtone by itself is stronger or weaker: this is what tells two voices of the same height apart.
  const overtones = [2, 3, 4, 5, 6].map((n) => (buzz * (0.12 + 1.05 * (0.5 + own() / 2))) / n ** 0.75);
  // The curve goes with the colour of the fur, so it runs in the family. Without a colour, the name decides.
  const curve = NAMES[Math.floor(((((traits.look ? hue : roll()) % 1) + 1) % 1) * NAMES.length)];
  const wide = clamp(1 + own() * 0.3, 0.6, 1.3);
  return {
    pitch: MIDDLE * semitones(clamp(body, -8, 8) + age + own() * 4.2),
    overtones,
    throat: 1500 * semitones((top * 3 - waist * 3) * differ + own() * 7.5 + (1 - grown) * 3),
    nasal: clamp(6 + own() * 8, 0, 13),
    // Those who are quick are short.
    long: clamp(0.19 * (1 - (speed - 1) * 0.5 * differ + own() * 0.62) * (0.8 + 0.2 * grown + old * 0.35), 0.1, 0.38),
    curve,
    bends: CURVES[curve].map((b) => (b * wide + own() * 0.2) * (differ ? Math.min(1, differ) : 0)),
    bright: clamp(0.5 + own() * 0.6, 0, 1),
    opens: 0.004 + (0.5 + own() / 2) * 0.026,
    shake: old * 0.3,
    shakes: 5.5 + own() * 1.5 + old * 6,
    // A little faster than people sing, or a short bleep would be over before one hears it.
    sings: 7.5 + own() * 0.8,
  };
}

/** How different two voices are to the ear: 1 is about what one just hears when they speak one after the other. */
export function apart(a: Voice, b: Voice): number {
  const pitch = Math.abs(12 * Math.log2(a.pitch / b.pitch));
  const colour = Math.hypot(...a.overtones.map((o, i) => o - b.overtones[i])) / 0.12;
  const throat = Math.abs(12 * Math.log2(a.throat / b.throat)) / 4;
  const curve = Math.hypot(...a.bends.map((v, i) => v - b.bends[i])) / 1.6;
  return Math.hypot(pitch, colour, throat, curve, (a.long - b.long) / 0.05, (a.bright - b.bright) / 0.3, (a.nasal - b.nasal) / 5, (a.opens - b.opens) / 0.02);
}

/** What is heard when it says something. */
export interface Bleep {
  /** Seconds. */
  long: number;
  /** Semitones above the voice at four points of time. */
  bends: number[];
  /** Dies away slowly instead of ending. */
  fades?: boolean;
}

/** A call for help: its own voice twice, higher and longer than when it talks, the second time falling. */
export function cry(voice: Voice, { long }: Pick<Tuning, "long"> = USUAL): Bleep[] {
  const time = voice.long * long;
  return [{ long: time * 1.1, bends: [1, 4, 6, 6] }, { long: time * 1.5, bends: [5, 6, 4, 1] }];
}

/** Somebody is born: two short notes in its own voice, the second one higher. */
export function hello(voice: Voice, { long }: Pick<Tuning, "long"> = USUAL): Bleep[] {
  const time = voice.long * long;
  return [{ long: time * 0.7, bends: [-0.5, 0, 0, 0.5] }, { long: time * 1.3, bends: [4, 5, 7, 7], fades: true }];
}

/** Somebody dies: one long note that sinks and dies away. */
export function farewell(voice: Voice, { long }: Pick<Tuning, "long"> = USUAL): Bleep[] {
  return [{ long: Math.max(1.1, voice.long * long * 5), bends: [0, -1.5, -4, -8], fades: true }];
}

/** Null if nothing is said. */
export function bleep(text: string, voice: Voice, { long, swing }: Pick<Tuning, "long" | "swing"> = USUAL): Bleep | null {
  const said = text.trim();
  if (!said) return null;
  const asks = /\?["”»’')\s]*$/.test(said);
  const bends = voice.bends.map((b, i) => b * swing + (asks ? [0, 0, 0.8, 3][i] : 0));
  return { long: voice.long * long * (asks ? 1.15 : 1), bends };
}

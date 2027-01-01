/** The notebook: how it looks, and how one reads and writes in it. For the simulation both are done at once; here somebody takes it out,
 *  turns a page or moves a pen over it, and puts it away again. The pages stay blank: it looks calmer so. In the measures of the body (creature.ts), like everything it carries. */

import { BoxGeometry, type BufferGeometry, Color } from "three";
import { cone, merge, pole, tint } from "./shapes";

const [PAPER, SHADED, BLACK] = [new Color("#fff8e6"), new Color("#e2d3b4"), new Color("#0b090d")];

/** Half as wide as it is open, how deep, and how far the outer edges stand up. */
const [WIDE, DEEP, RISE] = [0.37, 0.5, 0.17];
const LINES = 5;
/** Lying open, its spine at zero, the reader behind it (towards negative z). To the reader's left is positive x. */
const half = (g: BufferGeometry, s: number) => g.rotateZ(s * RISE);
const slab = (w: number, h: number, d: number, x: number, y: number, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);

export function cover(color: Color): BufferGeometry {
  return merge([
    ...[1, -1].map((s) => tint(half(slab(WIDE + 0.035, 0.035, DEEP + 0.07, (s * (WIDE + 0.035)) / 2, 0), s), color)),
    tint(slab(0.07, 0.035, DEEP + 0.07, 0, -0.008), color.clone().multiplyScalar(0.8)),
  ]);
}

/** Where the pen goes for a line on the page to the right, seen by the reader from left to right, as x and z. */
const line = (i: number): [from: number, to: number, z: number] => [-0.06, -WIDE + 0.05 + (i === LINES - 1 ? 0.12 : (i % 2) * 0.05), DEEP / 2 - 0.09 - i * 0.082];

/** `turned`: how far a leaf goes over from the right to the left, 0 to 1, or null. */
export function pages(turned: number | null = null): BufferGeometry {
  const parts = [1, -1].map((s) => tint(half(slab(WIDE, 0.045, DEEP, (s * WIDE) / 2, 0.035), s), PAPER, SHADED));
  if (turned !== null) parts.push(tint(slab(WIDE, 0.014, DEEP - 0.02, WIDE / 2, 0.02).rotateZ(Math.PI - RISE - turned * (Math.PI - 2 * RISE)).translate(0, 0.05, 0), PAPER, SHADED));
  return merge(parts);
}

/** Its point at zero, leaning back over the hand that writes. */
export const pen = (): BufferGeometry =>
  merge([tint(cone(0.036, 0.08, 6).rotateX(Math.PI).translate(0, 0.04, 0), BLACK), pole([0, 0.08, 0], [0, 0.4, 0], 0.036, BLACK, 6)]).rotateX(-0.5).rotateZ(0.45);

/** Seconds: until it is out, when a leaf turns over, from when to when one writes, and until it is put away. */
export const NOTES = { out: 0.25, turns: [1.0, 1.55], writes: [0.45, 2.15], over: 2.6 } as const;
export type Notes = "read" | "write";
export interface Noting {
  how: Notes;
  /** 0 to 1: how far it is taken out. */
  out: number;
  turned: number | null;
  /** The point of the pen on the book, and how far above the page. */
  pen: [x: number, y: number, z: number] | null;
}

const ease = (k: number) => k * k * (3 - 2 * k);
const part = (t: number, [from, to]: readonly [number, number]) => Math.max(0, Math.min(1, (t - from) / (to - from)));

/** What one sees so long after somebody has begun, or null once it is over. */
export function noting(how: Notes, t: number): Noting | null {
  if (t >= NOTES.over) return null;
  const out = ease(Math.min(part(t, [0, NOTES.out]), 1 - part(t, [NOTES.over - NOTES.out, NOTES.over])));
  if (how === "read") {
    const k = part(t, NOTES.turns);
    return { how, out, turned: k > 0 && k < 1 ? ease(k) : null, pen: null };
  }
  const k = part(t, NOTES.writes) * LINES;
  const i = Math.min(LINES - 1, Math.floor(k));
  const along = k >= LINES ? 1 : k - i;
  const [a, b, z] = line(i);
  const busy = k > 0 && k < LINES;
  const x = a + (b - a) * along;
  // Up and down in small strokes; from the end of a line back to the next it is lifted.
  return { how, out, turned: null, pen: [x, 0.075 + -x * Math.tan(RISE) + (busy ? 0 : 0.07) + (along < 0.12 && i ? 0.04 : 0), z + (busy ? Math.sin(t * 34) * 0.022 : 0)] };
}

const shapes = new Map<string, BufferGeometry>();
const once = (key: string, make: () => BufferGeometry): BufferGeometry => shapes.get(key) ?? (shapes.set(key, make()), shapes.get(key)!);
/** The same in a few steps, each made once, so that many can read and write at the same time. */
export const pagesOf = (n: Noting): BufferGeometry => {
  const turned = n.turned === null ? null : Math.round(n.turned * 8) / 8;
  return once(`pages ${turned}`, () => pages(turned));
};
export const penShape = (): BufferGeometry => once("pen", pen);
/** Each has its own, in a darker shade of its fur. */
export function coverOf(fur: Color): BufferGeometry {
  const color = fur.clone().multiplyScalar(0.42);
  for (const k of ["r", "g", "b"] as const) color[k] = Math.round(color[k] * 24) / 24;
  return once(`cover ${color.getHexString()}`, () => cover(color));
}

/** The beings: a low-poly bean with pointed ears, two leaves on its head and no feet. It has eight
 *  sides, so that eyes, mouth and belly each lie on one flat facet in front, and the cheeks on the two
 *  beside it. The face is made of squares, bars and triangles; which ones depends on the mood.
 *
 *  All shapes are built once and shared by every creature. */

import type { Burns } from "./ablaze";
import { BufferAttribute, BufferGeometry, Color, ConeGeometry, DoubleSide, Group, LatheGeometry, MathUtils, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector2, Vector3 } from "three";
import { skeleton } from "./bones";
import { clouded } from "./clouds";
import { drawnBow } from "./archery";
import { coverOf, type Noting, pagesOf, penShape } from "./notebook";
import { LEANS, type Load, type LoadKind, loadParts, LOGS } from "./loads";
import { alongside, comb, type CoatValues, furry } from "./fur";
import * as palette from "./palette";
import { BEAN, DEEP, GENES, Outline, type Shape, TOP } from "./shape";
import { blob, merge, soften, tint } from "./shapes";

export const MOODS = ["calm", "happy", "talking", "surprised", "scared", "hungry", "angry", "sad", "lonely"] as const;
export type Mood = (typeof MOODS)[number];
export type Doing = "standing" | "sleeping" | "dead";
type Side = 1 | -1;

// ---------- flat shapes, as triangles in the x-y plane ----------

export type Flat = number[][];
export type Point = [number, number];

/** Any convex shape from its corners, counter-clockwise. */
export const shape = (...p: Point[]): Flat => p.slice(2).map((q, i) => [...p[0], ...p[i + 1], ...q]);
export const box = (x: number, y: number, rx: number, ry: number) => shape([x - rx, y - ry], [x + rx, y - ry], [x + rx, y + ry], [x - rx, y + ry]);
/** With flat sides below, above, left and right; r is the distance to them. */
const octagon = (x: number, y: number, r: number) =>
  shape(...Array.from({ length: 8 }, (_, i): Point => {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    return [x + (Math.cos(a) * r) / Math.cos(Math.PI / 8), y + (Math.sin(a) * r) / Math.cos(Math.PI / 8)];
  }));

/** Lays a flat shape onto the front of a body, cut exactly along the edges of its facets, so that it
 *  bends where they do and takes their light. */
export function lay(on: BufferGeometry, triangles: Flat, color: Color, lift = 0.008): BufferGeometry {
  const p = on.getAttribute("position");
  const soft = on.getAttribute("soft");
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const [sa, sb, sc] = [new Vector3(), new Vector3(), new Vector3()];
  const fuzz = on.getAttribute("fuzz") as BufferAttribute | undefined; // where it is in the coat
  const [fa, fb, fc] = [new Vector3(), new Vector3(), new Vector3()];
  const fuzzes: number[] = [];
  const softs: number[] = [];
  const at: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  for (let f = 0; f < p.count; f += 3) {
    a.fromBufferAttribute(p, f);
    b.fromBufferAttribute(p, f + 1);
    c.fromBufferAttribute(p, f + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (n.z < 0.05) continue; // looks away
    [sa, sb, sc].forEach((s, k) => s.fromBufferAttribute(soft, f + k));
    if (fuzz) [fa, fb, fc].forEach((s, k) => s.fromBufferAttribute(fuzz, f + k));
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (const t of triangles) {
      let piece: number[][] = [[t[0], t[1]], [t[2], t[3]], [t[4], t[5]]];
      for (const [q, r] of [[a, b], [b, c], [c, a]]) piece = clip(piece, q, r);
      for (let k = 1; k + 1 < piece.length; k++) {
        for (const [x, y] of [piece[0], piece[k], piece[k + 1]]) {
          at.push(x, y, a.z - (n.x * (x - a.x) + n.y * (y - a.y)) / n.z + lift);
          normals.push(n.x, n.y, n.z);
          // The same smooth light as on the body underneath.
          const u = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / area;
          const v = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / area;
          softs.push(...sa.clone().multiplyScalar(1 - u - v).addScaledVector(sb, u).addScaledVector(sc, v).normalize().toArray());
          if (fuzz) fuzzes.push(...fa.clone().multiplyScalar(1 - u - v).addScaledVector(fb, u).addScaledVector(fc, v).toArray());
          colors.push(color.r, color.g, color.b);
        }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setAttribute("soft", new BufferAttribute(new Float32Array(softs), 3));
  if (fuzz) g.setAttribute("fuzz", new BufferAttribute(new Float32Array(fuzzes), 3));
  return g;
}

/** Keeps the part of a convex shape to the left of the line from q to r. */
function clip(piece: number[][], q: Vector3, r: Vector3): number[][] {
  const side = ([x, y]: number[]) => (r.x - q.x) * (y - q.y) - (r.y - q.y) * (x - q.x);
  const out: number[][] = [];
  piece.forEach((v, i) => {
    const w = piece[(i + 1) % piece.length];
    const [s, t] = [side(v), side(w)];
    if (s >= 0) out.push(v);
    if (s >= 0 !== t >= 0) out.push([v[0] + ((w[0] - v[0]) * s) / (s - t), v[1] + ((w[1] - v[1]) * s) / (s - t)]);
  });
  return out;
}

// ---------- the face ----------

// Large enough to be read when a creature is only a few dozen pixels tall.
const EYES = 0.865; // height
/** Where it holds its notebook, and how far that is tilted, in radians: up towards its own face, yet so that one still sees the pages from
 *  above. Below 0 it would face whoever looks at it. */
export const BOOK = { y: 0.42, z: 0.78, tilt: 0.38, hand: [-0.1, 0.24, -0.34] };
const MOUTH = 0.74;
const E = 0.053; // half an eye
const M = 1.25; // how much larger the mouths are than they were first drawn

type Eyes = "open" | "wide" | "tall" | "heavy" | "slanted" | "sorry" | "shut" | "crossed";
type Mouth = "bar" | "down" | "square" | "high" | "broad" | "up" | "trapezoid" | "bent" | "dot";

const eyeShapes: Record<Eyes, (x: number, s: Side) => Flat> = {
  open: (x) => box(x, EYES + E * 0.12, E * 1.08, E * 1.3),
  wide: (x) => box(x, EYES + 0.012, E * 1.3, E * 1.5),
  tall: (x) => box(x, EYES + 0.012, E * 0.75, E * 1.5),
  heavy: (x) => box(x, EYES - E * 0.45, E, E * 0.55),
  // Under a brow that falls towards the nose.
  slanted: (x, s) => {
    const [inner, outer] = [x - s * E * 1.25, x + s * E * 1.45];
    const [low, high, thick] = [EYES + E * 0.35, EYES + E * 1.75, E * 0.75];
    const brow: Point[] = [[inner, low], [outer, high], [outer, high + thick], [inner, low + thick]];
    return [...box(x, EYES - E * 0.2, E * 0.9, E * 0.8), ...shape(...(s > 0 ? brow : brow.reverse()))];
  },
  // The other way round: the brows rise towards the nose.
  sorry: (x, s) => {
    const [inner, outer] = [x - s * E * 1.35, x + s * E * 1.35];
    const [low, high, thick] = [EYES + E * 0.95, EYES + E * 2.05, E * 0.6];
    const brow: Point[] = [[inner, high], [outer, low], [outer, low + thick], [inner, high + thick]];
    return [...box(x, EYES - E * 0.25, E, E * 0.95), ...shape(...(s > 0 ? brow : brow.reverse()))];
  },
  shut: (x) => box(x, EYES - E * 0.6, E * 1.1, E * 0.26),
  // Two bars from corner to corner. Larger than any other eyes: there is nothing else in the face of the dead.
  crossed: (x) => {
    const [r, half] = [E * 1.7, E * 0.72];
    const y = EYES - E;
    x *= 1.12;
    return [
      ...shape([x - r, y - r - half], [x + r, y + r - half], [x + r, y + r + half], [x - r, y - r + half]),
      ...shape([x + r, y - r - half], [x + r, y - r + half], [x - r, y + r + half], [x - r, y + r - half]),
    ];
  },
};
/** The light in an eye, on the same side in both, as from one sun: one pixel as close up as one gets. None in eyes
 *  that are shut or crossed out, and none in hungry and angry ones, whose look it would spoil. */
const G = 0.0165;
const glints: Partial<Record<Eyes, [across: number, up: number]>> = {
  open: [E * 0.36, E * 0.68],
  wide: [E * 0.5, E * 0.85],
  tall: [E * 0.22, E * 0.95],
  sorry: [E * 0.34, E * 0.1],
};
const mouthShapes: Record<Mouth, Flat> = {
  bar: box(0, MOUTH, 0.05 * M, 0.016 * M),
  down: shape([0, MOUTH - 0.056 * M], [0.07 * M, MOUTH + 0.03 * M], [-0.07 * M, MOUTH + 0.03 * M]),
  square: box(0, MOUTH - 0.012 * M, 0.042 * M, 0.042 * M),
  high: box(0, MOUTH - 0.026 * M, 0.03 * M, 0.056 * M),
  broad: box(0, MOUTH - 0.004 * M, 0.077 * M, 0.031 * M),
  up: shape([-0.063 * M, MOUTH - 0.038 * M], [0.063 * M, MOUTH - 0.038 * M], [0, MOUTH + 0.03 * M]),
  trapezoid: shape([-0.077 * M, MOUTH - 0.03 * M], [0.077 * M, MOUTH - 0.03 * M], [0.042 * M, MOUTH + 0.024 * M], [-0.042 * M, MOUTH + 0.024 * M]),
  // Its corners hang.
  bent: [...box(0, MOUTH + 0.006 * M, 0.036 * M, 0.013 * M), ...[-1, 1].flatMap((s) => box(s * 0.045 * M, MOUTH - 0.014 * M, 0.013 * M, 0.02 * M))],
  dot: box(0, MOUTH, 0.018 * M, 0.018 * M),
};
const faces: Record<Mood | "asleep", [Eyes, Mouth]> = {
  calm: ["open", "bar"],
  happy: ["open", "down"],
  talking: ["open", "square"],
  surprised: ["wide", "high"],
  scared: ["tall", "broad"],
  hungry: ["heavy", "up"],
  angry: ["slanted", "trapezoid"],
  sad: ["sorry", "bent"],
  lonely: ["sorry", "bar"],
  asleep: ["shut", "dot"],
};

/** A tear runs down from one eye, then from the other. */
const TEAR = { every: 2.6, falls: 1.1, steps: 7, down: 0.2 };

// ---------- the parts, built once ----------

const both = (f: (s: Side) => Flat): Flat => [...f(-1), ...f(1)];

/** The parts that are the same on every body. */
const limbs = (() => {
  let made: Record<"ear" | "leaves" | "arm" | "leg", BufferGeometry> | undefined;
  return () => {
    if (made) return made;
    const c = palette.creature;
    const spike = (r: number, h: number, flat: number) => new ConeGeometry(r, h, 4, 1).translate(0, h / 2, 0).scale(1, 1, flat);
    const gem = (x: number, y: number, z: number) => blob(1, 0, 1, 1, 0).scale(x, y, z);
    return (made = {
      ear: merge([comb(soften(tint(spike(0.15, 0.27, 0.55), c.fur)), 0.1), comb(soften(tint(spike(0.082, 0.16, 0.3).translate(0, 0.04, 0.085), c.ear)), 0.1)]),
      leaves: merge([-1, 1].map((s) => soften(tint(gem(0.055, 0.17 + s * 0.015, 0.09).translate(0, 0.15, 0).rotateZ(-s * 0.44), c.leaf)))),
      // A round foot, 1 in radius, and the leg that goes up from it into the body.
      leg: comb(soften(tint(new LatheGeometry([...Array.from({ length: 7 }, (_, i) => new Vector2(Math.sin((i / 6) * Math.PI * 0.5), -Math.cos((i / 6) * Math.PI * 0.5))), new Vector2(0.9, 1), new Vector2(0.8, 2)], 14), c.fur)), 1, (r, y) => (y < 0 ? Math.atan2(y, r) : y), 0.2),
      arm: comb(soften(tint(gem(0.085, 0.17, 0.09).translate(0, -0.12, 0), c.fur)), 0.085),
    });
  };
})();

/** How high the middle of a quiver is. */
const HANGS = 0.88;

/** A body of one shape: what is drawn on it, where its limbs belong, and its bones. Everything is only built when it
 *  is needed for the first time. */
export class Figure {
  readonly outline: Outline;
  private readonly skin: BufferGeometry;
  private readonly made = new Map<string, BufferGeometry>();
  /** How high its eyes are, and how large its face is, compared with the bean's. */
  private readonly eyes: number;
  private readonly size: number;
  readonly arm: { x: number; y: number };
  readonly ear: { x: number; y: number };
  readonly foot: { ahead: number; size: number };
  /** How much further out its back, its front and its side are than the bean's: for what it carries. */
  readonly out: { back: number; front: number; side: number };

  constructor(shape: Shape = BEAN) {
    const o = (this.outline = new Outline(shape));
    const g = new LatheGeometry(o.rings.map(([r, y]) => new Vector2(r, y)), 8).rotateY(Math.PI / 8);
    if (!o.plain) {
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
        const k = o.lump(Math.atan2(x, z), y);
        p.setXYZ(i, x * k + o.bend(y), y, z * k);
      }
    }
    this.skin = comb(soften(tint(g.scale(1, 1, DEEP), palette.creature.fur)), 0.55, alongside(o.rings), 1, (y) => o.bend(y));

    if (o.plain) [this.eyes, this.size] = [EYES, 1];
    else {
      // A little up or down, to where there is more room for a face.
      let best = [-Infinity, EYES];
      for (let y = 0.72; y < 1.07; y += 0.02) {
        const score = Math.min(0.5, o.radius(y), o.radius(y - 0.12) + 0.04) - 1.4 * (y - EYES) ** 2;
        if (score > best[0]) best = [score, y];
      }
      this.eyes = best[1];
      this.size = MathUtils.clamp(Math.min(o.radius(this.eyes), o.radius(this.eyes - 0.12) * 1.05) / 0.48, 0.72, 1.12);
    }
    // Arms hang down: where the body gets wider below, they lie on it.
    const wide = (y: number) => (o.reach(Math.PI / 2, y) + o.reach(-Math.PI / 2, y)) / 2;
    const side = Math.max(wide(0.6), wide(0.42) - 0.015);
    this.arm = o.plain ? { x: 0.5, y: 0.6 } : { x: side - 0.012, y: 0.6 };
    const x = 0.27 * MathUtils.clamp(o.widest(0.95, 1.2) / 0.475, 0.55, 1.25);
    this.ear = o.plain ? { x, y: 1.16 } : { x, y: o.height(x) - 0.1 };
    const front = o.reach(0, 0.1) * DEEP;
    this.foot = o.plain ? { ahead: 0.41, size: 1 } : { ahead: front - 0.02, size: MathUtils.clamp(o.radius(0.08) / 0.485, 0.62, 1.1) };
    this.out = o.plain ? { back: 0, front: 0, side: 0 } : { back: o.reach(Math.PI, 0.77) * DEEP - 0.45, front: o.reach(0, 0.45) * DEEP - 0.47, side: side - 0.51 };
  }

  /** Where a quiver hangs, and how far it is tilted, so that it lies against the back, or against the logs on it. */
  quiver(logs = 0): { x: number; z: number; tilt: number } {
    const o = this.outline;
    const x = o.bend(HANGS) + 0.24 * MathUtils.clamp(o.radius(HANGS + 0.15) / 0.46, 0.35, 1.1);
    const [deep, top] = LOGS[logs];
    const behind = (y: number, s: number) => Math.max(0, o.behind(x + Math.sin(LEANS) * s, y), y > 0.55 && y < top ? deep + this.out.back : 0);
    let best = { x, z: 0, tilt: 0, far: Infinity };
    for (let tilt = -0.1; tilt <= 0.61; tilt += 0.05) {
      // Along it, from its base to the feathers: where would its middle be, if it touched there?
      const touch = [-0.28, -0.18, -0.08, 0.02, 0.12, 0.22, 0.4, 0.55].map((s) => {
        const up = Math.cos(LEANS) * s;
        return behind(HANGS + up * Math.cos(tilt), s) + (s < 0.3 ? 0.12 : 0.08) + up * Math.sin(tilt);
      });
      const z = Math.max(...touch) - 0.05; // that deep in the fur
      const far = touch.slice(0, 6).reduce((sum, t) => sum + z - t, 0);
      if (far < best.far) best = { x, z: -z, tilt, far };
    }
    return best;
  }

  private once(key: string, make: () => BufferGeometry): BufferGeometry {
    return this.made.get(key) ?? (this.made.set(key, make()), this.made.get(key)!);
  }

  /** From the face of the bean to this one. */
  private put(f: Flat, from = EYES, to = this.eyes, k = this.size): Flat {
    return f.map((t) => t.map((v, i) => {
      if (i % 2) return to + (v - from) * k;
      return v * k + this.outline.bend(to + (t[i + 1] - from) * k);
    }));
  }

  private ink(f: Flat, color = palette.creature.ink, lift?: number): BufferGeometry {
    return lay(this.skin, this.put(f), color, lift);
  }

  get body(): BufferGeometry {
    const c = palette.creature;
    const o = this.outline;
    return this.once("body", () => {
      const low = this.eyes + (0.735 - EYES) * this.size;
      // On the sides turned by 45 degrees: square there.
      const cheek = o.plain ? 0.3 : (o.radius(low) * 0.565) / this.size;
      return merge([
        this.skin,
        lay(this.skin, this.put(octagon(0, 0.37, 0.168), 0.37, 0.37, o.plain ? 1 : MathUtils.clamp(o.radius(0.37) / 0.56, 0.6, 1.15)), c.belly),
        this.ink(both((s) => box(s * cheek, 0.735, 0.042, 0.055)), c.cheeks),
      ]);
    });
  }

  /** Those of children are larger, and further apart, or they run together from afar. */
  private eyed(f: Flat, s: Side, young: boolean): Flat {
    const [k, apart] = young ? [1.25, 0.034] : [1, 0];
    return f.map((t) => t.map((v, i) => (i % 2 ? EYES + apart * 0.6 + (v - EYES) * k : s * (0.128 + apart) + (v - s * 0.128) * k)));
  }

  eye(kind: Eyes, young = false): BufferGeometry {
    return this.once(`${kind}${young}`, () => this.ink(both((s) => this.eyed(eyeShapes[kind](s * 0.128, s), s, young))));
  }

  glint(kind: Eyes, young = false): BufferGeometry | undefined {
    const at = glints[kind];
    if (!at) return undefined;
    return this.once(`glint${kind}${young}`, () => this.ink(both((s) => this.eyed(box(s * 0.128 + at[0], EYES + at[1], G, G), s, young)), palette.creature.glint, 0.016));
  }

  mouth(kind: Mouth): BufferGeometry {
    return this.once(`mouth${kind}`, () => this.ink(mouthShapes[kind]));
  }

  /** At one of its places on the way down: each lies flat on the face, however round that is. */
  tear(s: Side, step: number, young = false): BufferGeometry {
    return this.once(`tear${s}${step}${young}`, () => {
      const [x, y] = [s * 0.148, EYES - E * 1.6 - (TEAR.down * step) / (TEAR.steps - 1)];
      const [r, long] = [E * 0.5, E * 0.5];
      return this.ink(this.eyed([...box(x, y, r, long), ...shape([x - r, y + long], [x + r, y + long], [x, y + long * 2.3])], s, young), palette.creature.tear, 0.018);
    });
  }

  /** White, above the eyes of the old. They hang down at the outside. */
  get brows(): BufferGeometry {
    return this.once("brows", () => this.ink(both((s) => {
      const [inner, outer, y] = [s * 0.062, s * 0.215, EYES + 0.125];
      const brow: Point[] = [[inner, y], [outer, y - 0.035], [outer, y + 0.02], [inner, y + 0.055]];
      return shape(...(s > 0 ? brow : brow.reverse()));
    }), palette.creature.brows, 0.014));
  }

  get bones(): BufferGeometry {
    return this.once("bones", () => skeleton(this.outline));
  }

  dispose(): void {
    this.skin.dispose();
    for (const g of this.made.values()) g.dispose();
  }
}
/** The one that all without a shape of their own share. */
let common: Figure | undefined;
const theBean = () => (common ??= new Figure());

/** The fur of one creature: a little redder or yellower, lighter or darker than the others', but equally
 *  saturated. The same name always has the same fur, and those numbered in a row differ clearly. */
export function furOf(name: string): Color {
  const number = Number(/\d+/.exec(name)?.[0] ?? [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7));
  const { h, s, l } = palette.creature.fur.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
  const spread = (step: number) => ((number * step) % 1) - 0.5; // evenly over the range, never twice close together
  const { value } = variety;
  return new Color().setHSL((h + spread(0.618034) * FUR_HUE * value + 1) % 1, s, Math.min(0.92, l + spread(0.754878) * FUR_LIGHT * value), SRGBColorSpace);
}
const FUR_HUE = 34 / 360;
const FUR_LIGHT = 0.2;
/** How much of that range is used. Counts for creatures that are yet to come. */
export const variety = { value: 1 };

/** Whether one is close enough for the light in their eyes. From afar an eye is a pixel or two, and must stay dark. */
export const glinting = { value: true };

/** Tiny legs: how long, and how thick, in shares of a creature's size. Without any length they have none. */
export const legs = { long: 0.12, thick: 0.2 };

/** What one sees of a life. What isn't said is as with most: grown, not old, of average build. */
export interface Life {
  /** From 0, newborn, to 1, grown. */
  grown?: number;
  /** From 0, not yet, to 1, at the end of its days. */
  old?: number;
  /** What it was born with, 1 being the average: strength, how much it can carry, speed. */
  build?: [strength: number, capacity: number, speed: number];
  /** The shape of its body, instead of what capacity and speed would make of it. It means nothing. */
  shape?: Shape;
  /** The colour of its fur, instead of the one that goes with its name: once around the circle, and how light, 0 to 1. */
  coat?: { hue: number; light: number };
}

export const coatOf = ({ hue, light }: { hue: number; light: number }) => new Color().setHSL(((hue % 1) + 1) % 1, 0.78, 0.68 + 0.2 * light, SRGBColorSpace);

/** How large a newborn is, how much one sees of old age, and how much creatures differ in size: 1, as it was made. */
export const lives = { newborn: 0.4, ageing: 1.5, builds: 1 };

/** Much more or less than the average is only a little more to see: -1 to 1. */
const bend = (ratio: number, much: number) => Math.tanh(Math.log(Math.max(0.05, ratio)) / much);
const WIDEST = 1.08; // two of the widest on neighbouring cells just don't touch

/** How wide and high it is, compared with a grown one of average build. The strong are large, those who carry much
 *  are round, and the fast are slender. Children are small and chubby. */
export function stature({ grown = 1, build: [strength, capacity, speed] = [1, 1, 1], shape: form }: Life): { wide: number; high: number } {
  const big = 1 + 0.13 * lives.builds * bend(strength, 0.45);
  const round = 0.14 * lives.builds * bend(capacity / speed, 0.4);
  // Its own shape: as much taller as it is narrower.
  const tall = form ? 2 ** (0.3 * form.slender) : 1 - round * 0.6;
  const broad = form ? 1 / Math.sqrt(tall) : 1 + round;
  const size = lives.newborn + (1 - lives.newborn) * Math.min(1, grown);
  const chubby = 1 - Math.min(1, grown);
  return { wide: Math.min(WIDEST, Math.max(0.6, big * broad)) * size * (1 + 0.1 * chubby), high: Math.max(0.6, big * tall) * size * (1 - 0.05 * chubby) };
}

/** A roof like a tent, open in front: half its width on the ground, and its height, along its poles. */
export interface Tent {
  half: number;
  high: number;
}
/** What lies on the poles is a little further out than they are. */
const ROOM = 0.03;
/** Whether an outline fits under it. `wide`, `high`: how large it is drawn; `lift`: how far above the ground it begins. */
export function fits(outline: Outline, wide: number, high: number, { half, high: top }: Tent, lift = 0): boolean {
  const most = 1 + ROOM * Math.hypot(1 / half, 1 / top);
  for (let y = 0.05; y < TOP; y += 0.05) if ((outline.radius(y) * wide) / half + (y * high + lift) / top > most) return false;
  return true;
}
/** How small somebody has to make itself to fit under it, and no smaller: its height so much, 0 to 1, and its width by the root of that, as
 *  it can sink into itself but not get narrow. */
export function ducks(outline: Outline, wide: number, high: number, tent: Tent): number {
  const by = (k: number) => fits(outline, wide * Math.sqrt(k), high * k, tent);
  if (by(1)) return 1;
  let [low, up] = [0.3, 1];
  for (let i = 0; i < 9; i++) by((low + up) / 2) ? (low = (low + up) / 2) : (up = (low + up) / 2);
  return low;
}
/** How much lower it is asleep: sunk into itself. */
const SUNK = 0.88;

/** How far they waddle: with one hop to the left, with the next to the right. 0: not at all, 1: as it was made. */
export const waddle = { value: 1 };
const WADDLE = 0.15; // radians
const STEP = 0.06; // how far a foot goes ahead and back as they walk: only just to be seen

/** 0: creatures made of facets; 1: smooth, the light worked out for every pixel. What they carry keeps its facets. */
export const plush = { value: 1 };

/** How much of the light of its own there is: less in a dark night. */
export const shine = { value: 1 };

/** A little light of its own, in its own colours: a face in the shade must stay readable. */
/** `gone`: how much of it has crumbled away, in patches, 0 to 1. Only for grey ones. `coat`: hair of another kind than that of the
 *  Tonglings, on all that is combed. */
export function bright(m: MeshStandardMaterial, grey = 0, fur = palette.creature.fur, gone = { value: 0 }, leaf = palette.creature.leaf, coat?: CoatValues): MeshStandardMaterial {
  const is = ({ r, g, b }: Color) => `distance(vColor.rgb, vec3(${r.toFixed(5)}, ${g.toFixed(5)}, ${b.toFixed(5)})) < 0.004`;
  m.onBeforeCompile = (shader) => {
    // The shapes are shared by all, so whatever has the colour of fur gets that of this one here.
    shader.uniforms.fur = { value: fur };
    shader.uniforms.leaf = { value: leaf };
    shader.uniforms.plush = plush;
    shader.uniforms.shine = shine;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 soft;\nvarying vec3 vSoft;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSoft = normalMatrix * soft;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float plush, shine;\nvarying vec3 vSoft;")
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nif (plush > 0.0 && dot(vSoft, vSoft) > 0.01) normal = normalize(mix(normal, normalize(vSoft), plush));");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 fur, leaf;")
      .replace("#include <color_fragment>", `#include <color_fragment>\nif (${is(palette.creature.leaf)}) diffuseColor.rgb = leaf;\nif (${is(palette.creature.fur)}) diffuseColor.rgb = fur;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.32 * shine;");
    if (grey) shader.fragmentShader = shader.fragmentShader.replace("diffuseColor.rgb = fur;", `diffuseColor.rgb = fur;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), ${grey});`);
  };
  const plain = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    plain.call(m, shader, renderer);
    if (coat) furry(shader, "true", coat);
    else furry(shader, [palette.creature.fur, palette.creature.belly, palette.creature.cheeks].map(is).join(" || "));
  };
  const colours = m.onBeforeCompile;
  if (grey) {
    m.onBeforeCompile = (shader, renderer) => {
      colours.call(m, shader, renderer);
      shader.uniforms.gone = gone;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vSpot;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float gone;\nvarying vec3 vSpot;")
        .replace("#include <color_fragment>", `if (gone > 0.0) {
          vec3 q = vSpot * 9.0;
          float patches = sin(q.x * 1.3 + sin(q.y * 1.1) * 1.4) * sin(q.y * 1.2 + sin(q.z * 1.3) * 1.3) * sin(q.z * 1.1 + sin(q.x * 0.9) * 1.5 + 1.0);
          float grain = fract(sin(dot(floor(vSpot * 34.0), vec3(12.99, 78.23, 37.72))) * 43758.55);
          if (clamp(0.5 + patches * 0.42, 0.0, 1.0) * 0.75 + grain * 0.25 < gone * 1.02) discard;
        }
        #include <color_fragment>`);
    };
  }
  m.customProgramCacheKey = () => `bright${grey}${coat ? " wild" : ""}`;
  return clouded(m);
}

// ---------- movement ----------

export const HOP = 0.7; // seconds, when it isn't in a hurry
const HOP_HEIGHT = 0.28;
const GROUND = 0.38; // the share of the time it spends on the ground
const SQUASH = 0.065; // how much lower it gets on the ground ...
const STRETCH = 0.03; // ... and how much taller on the way up and down

/** One hop, from 0 to 1: how high it is, how stretched, and how far along. On the ground it sinks and rises once,
 *  in the air it stretches twice; both begin and end at rest, so that nothing jerks. */
export function hop(p: number): { up: number; tall: number; along: number } {
  if (p < GROUND) return { up: 0, tall: 1 - SQUASH * Math.sin((p / GROUND) * Math.PI) ** 2, along: 0 };
  const f = (p - GROUND) / (1 - GROUND);
  const soft = f * f * (3 - 2 * f);
  return { up: 4 * f * (1 - f) * HOP_HEIGHT, tall: 1 + STRETCH * Math.sin(f * Math.PI * 2) ** 2, along: f * 0.5 + soft * 0.5 };
}

/** Two of them on neighbouring cells, 1 apart, must not touch, arms included. */
export const SIZE = 0.63;
/** The same for whoever runs because it is on fire: it never stands still in between, and rises and comes down softly. */
export function run(p: number): { up: number; tall: number; along: number } {
  const s = Math.sin(Math.PI * p) ** 2;
  return { up: 0.13 * s, tall: 1 + 0.035 * (s - 0.5), along: p };
}

/** Rolling on the ground: how far it goes for each radian it turns. */
export const ROLLS = 0.24;

export class Creature {
  readonly group = new Group();
  private readonly all = new Group();
  /** All of it but the bones. */
  private readonly flesh = new Group();
  private readonly bones: Mesh;
  private readonly gone = { value: 0 };
  /** When it is dead: how much of it has turned to bones, 0 to 1. */
  bared = 0;
  private figure = theBean();
  private formed = "";
  private readonly body: Mesh;
  private readonly ears: Mesh[];
  private readonly arms: Mesh[];
  private readonly legs: Mesh[];
  private readonly leaves: Mesh;
  private readonly eyes: Mesh;
  private readonly mouth: Mesh;
  private readonly glint: Mesh;
  private readonly brows: Mesh;
  private readonly tear: Mesh;
  /** Not all in time with each other. */
  private readonly weeps = Math.random() * 2 * TEAR.every;
  private readonly sized = new Group();
  /** The roof it is under. If it can't stand there, it sits down, and makes itself as small as it has to. */
  under: Tent | null = null;
  private roof: Tent | null = null;
  private stoops = false;
  /** How far it has done so, 0 to 1; not known before it is seen for the first time. */
  private settled: number | null = null;
  life: Life = {};
  /** How high it is, compared with a grown one of average build. */
  high = 1;
  /** What it was born with, and what age has made of it. */
  private readonly born: Color;
  private readonly fur: Color;
  private readonly leaf = palette.creature.leaf.clone();
  private nextBlink = 2;
  /** So that not all of them breathe and blink together. */
  private readonly own = Math.random() * 100;
  mood: Mood = "calm";
  doing: Doing = "standing";
  /** Its leaves have let go of it. */
  bald = false;
  /** It calls for help: arms up, waving. With something in its arms, one of them. */
  calls = false;
  /** On fire: in panic it throws its arms about, or it rolls on the ground. */
  burns: Burns = "";
  private readonly loads: Mesh[] = [];
  private load = "";
  private holds = false;
  /** How it holds its bow while it shoots, or null. */
  aims: { drawn: number; loaded: boolean } | null = null;
  /** In a lesson, 0 to 1: how high it raises an arm as it explains something, and how deeply it nods. */
  teaches = 0;
  nods = 0;
  /** It sits in a boat with an oar in each hand, or null: how far these are turned (boats.ts), and 0 while they rest. */
  rows: number | null = null;
  private drawing?: Mesh;
  /** It reads or writes in its notebook. */
  notes: Noting | null = null;
  private book?: Group;
  /** How far along a hop it is, 0 to 1, or null if it stays where it is. */
  hopping: number | null = null;
  /** Which way it leans in this hop. */
  private side: Side = 1;
  private hopped = 0;
  /** Which foot is ahead, from -1 to 1, and whether that matters: 0 at rest. */
  private stride = 0;
  private gait = 0;

  private readonly material: MeshStandardMaterial;
  /** When it is dead. */
  private readonly pale: MeshStandardMaterial;

  constructor(name = "") {
    const p = this.figure;
    this.born = name ? furOf(name) : palette.creature.fur.clone();
    this.fur = this.born.clone();
    // Both sides, or the shadow starts at its back, and a ring of light stays around the base.
    const coat = (grey: number) => bright(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, shadowSide: DoubleSide }), grey, this.fur, this.gone, this.leaf);
    [this.material, this.pale] = [coat(0), coat(0.75)];
    const add = (g: BufferGeometry, x = 0, y = 0, z = 0) => {
      const m = new Mesh(g, this.material);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.flesh.add(m);
      return m;
    };
    const { ear, arm, leg, leaves } = limbs();
    this.body = add(p.body);
    this.ears = [-1, 1].map(() => add(ear));
    this.arms = [-1, 1].map(() => add(arm));
    this.legs = [-1, 1].map(() => add(leg));
    this.leaves = add(leaves);
    this.eyes = add(p.eye("open"));
    this.mouth = add(p.mouth("bar"));
    this.glint = add(p.glint("open")!);
    this.brows = add(p.brows);
    this.tear = add(p.tear(1, 0));
    this.tear.visible = this.tear.castShadow = false;
    this.brows.visible = this.brows.castShadow = false;
    this.eyes.castShadow = this.mouth.castShadow = this.glint.castShadow = false;
    this.bones = new Mesh(undefined, this.material);
    this.bones.castShadow = this.bones.receiveShadow = true;
    this.all.add(this.flesh);
    this.join();
    this.sized.scale.setScalar(SIZE);
    this.sized.add(this.all);
    this.group.add(this.sized);
  }

  dispose(): void {
    this.material.dispose();
    this.pale.dispose();
    if (this.figure !== theBean()) this.figure.dispose();
  }

  /** Takes on the shape it is to have. */
  private form(): void {
    const { shape: of } = this.life;
    const key = of ? GENES.map((g) => of[g].toFixed(3)).join() : "";
    if (key === this.formed) return;
    this.formed = key;
    if (this.figure !== theBean()) this.figure.dispose();
    this.figure = of ? new Figure(of) : theBean();
    this.body.geometry = this.figure.body;
    this.brows.geometry = this.figure.brows;
    if (this.gone.value > 0) this.bones.geometry = this.figure.bones;
    this.join();
  }

  /** Puts ears, leaves and loads to where they belong on its body. */
  private join(): void {
    const { ear, outline, out } = this.figure;
    this.ears.forEach((e, i) => e.position.set((i ? 1 : -1) * ear.x + outline.bend(ear.y), ear.y, -0.02));
    this.leaves.position.set(outline.bend(TOP), TOP - 0.04, 0);
    for (const m of this.loads) {
      if (m.userData.kind === "quiver") {
        const { x, z, tilt } = this.figure.quiver(m.userData.logs);
        m.position.set(x, HANGS, z);
        m.rotation.x = tilt;
        continue;
      }
      const z = { wood: -out.back, quiver: 0, food: out.front, spear: 0, axe: 0, rod: out.front }[m.userData.kind as LoadKind];
      m.position.set(m.userData.kind === "spear" ? -Math.max(0, out.side) : m.userData.kind === "axe" ? Math.max(0, out.side) : m.userData.kind === "food" || m.userData.kind === "rod" ? outline.bend(0.45) : 0, 0, z);
    }
  }

  get angling(): boolean {
    return this.loads.some((m) => m.userData.kind === "rod");
  }

  /** Where its line goes into the water, if it fishes. */
  hook(to: Vector3): Vector3 | null {
    const rod = this.loads.find((m) => m.userData.kind === "rod");
    if (!rod || this.hopping !== null) return null;
    rod.updateWorldMatrix(true, false);
    return rod.localToWorld(to.set(0.02, 0, 1.42));
  }

  /** What it has on its back, at its side and in its arms. */
  carry(load: Load): void {
    const key = JSON.stringify([load.wood, load.spears, load.axe, load.pickaxe, load.bow, Math.min(5, load.arrows ?? 0), load.stone, load.rod, load.food, load.pot]);
    if (key === this.load) return;
    this.load = key;
    this.flesh.remove(...this.loads.splice(0));
    this.holds = load.food !== undefined || !!load.stone || !!load.rod || !!load.pot;
    for (const { kind, shape: g, bow: slung, logs } of loadParts(load)) {
      const m = new Mesh(g, this.worn ?? this.material);
      m.castShadow = m.receiveShadow = true;
      m.userData.kind = kind;
      m.userData.bow = !!slung;
      m.userData.logs = logs;
      this.loads.push(m);
      this.flesh.add(m);
    }
    this.join();
  }

  /** How old it looks, 0 to 1. */
  private get aged(): number {
    return Math.min(1, (this.life.old ?? 0) * lives.ageing);
  }

  /** Its size, and the colours of its age: fur turns pale, and the leaves on its head turn as in autumn. */
  private age(): void {
    this.form();
    const { wide: broad, high } = stature(this.life);
    // Two of the widest on neighbouring cells just don't touch, arms included.
    const wide = Math.min(broad, (WIDEST * 0.63) / (this.figure.arm.x + 0.13));
    // Under a roof it ducks: not at once, but as it settles, unless it was there from the start.
    const down = this.under ? 1 : 0;
    const settled = (this.settled = MathUtils.lerp(this.settled ?? down, down, 0.12));
    this.roof = this.under ?? (settled < 0.01 ? null : this.roof);
    let small = 1;
    if (this.roof) {
      const { outline } = this.figure;
      const asleep = this.doing === "sleeping";
      this.stoops = !asleep && !fits(outline, SIZE * wide, SIZE * high, this.roof, legs.long * SIZE * high);
      if (asleep) small = ducks(outline, (SIZE * wide) / Math.sqrt(SUNK), SIZE * high * SUNK, this.roof);
      else if (this.stoops) small = ducks(outline, SIZE * wide, SIZE * high, this.roof);
      small = MathUtils.lerp(1, small, settled);
    }
    this.high = high * small;
    this.sized.scale.set(SIZE * wide * Math.sqrt(small), SIZE * high * small, SIZE * wide * Math.sqrt(small));
    const { grey, leaf, autumn, withered } = palette.creature;
    const old = this.aged;
    this.fur.copy(this.life.coat ? coatOf(this.life.coat) : this.born).lerp(grey, old * 0.62);
    this.leaf.copy(leaf).lerp(autumn, Math.min(1, old * 2)).lerp(withered, Math.max(0, old * 2 - 1));
    const child = 1 - Math.min(1, this.life.grown ?? 1);
    this.ears.forEach((e) => e.scale.setScalar(1 + child * 0.25));
    this.leaves.scale.setScalar(1 - child * 0.3);
  }

  /** The colour its fur has now. */
  get coat(): Color {
    return this.fur;
  }

  /** Lets go of the leaves on its head: they are returned as a thing of its own, where they are. */
  letGo(): Mesh {
    this.leaves.updateWorldMatrix(true, false);
    const flown = new Mesh(this.leaves.geometry, new MeshStandardMaterial({ color: this.leaf, flatShading: true, roughness: 0.95 }));
    this.leaves.matrixWorld.decompose(flown.position, flown.quaternion, flown.scale);
    flown.rotation.order = "YXZ";
    flown.castShadow = true;
    this.bald = true;
    return flown;
  }

  update(t: number): void {
    this.age();
    this.leaves.visible = !this.bald;
    if (this.doing === "dead") return this.lie();
    this.wear(this.material);
    this.decay(0);
    const asleep = this.doing === "sleeping";
    const sits = asleep || this.rows !== null || (!!this.roof && this.stoops && (this.settled ?? 0) > 0.5 && this.hopping === null);
    const own = t + this.own;
    this.face(t, asleep);

    let [up, tall, roll, lean] = [0, 1, 0, 0];
    if (this.hopping !== null) {
      ({ up, tall } = (this.burns ? run : hop)(this.hopping));
      lean = up * 0.18;
      up *= 1 - this.aged * 0.35; // no longer so high
      if (this.hopping < this.hopped) this.side = this.side > 0 ? -1 : 1; // the next hop
      this.hopped = this.hopping;
      // In step with the hop: upright on the ground, furthest over where it is highest.
      roll = this.side * WADDLE * waddle.value * (up / HOP_HEIGHT);
    } else {
      tall = 1 + Math.sin(own * (asleep ? 1.4 : 2.3)) * (asleep ? 0.022 : 0.01);
      if (asleep) {
        tall *= SUNK;
        roll = 0.05;
      }
    }
    if (this.mood === "scared" && !asleep) this.all.position.x = Math.sin(t * 45) * 0.011;
    else this.all.position.x = this.hopping !== null ? -roll * 0.3 : 0; // the weight goes over to the other foot

    // Old age bends it a little.
    if (!asleep) lean += this.aged * 0.1 + this.nods * 0.2;
    tall *= 1 - this.aged * 0.05;
    // What it gains in height it loses in width.
    const wide = 1 / Math.sqrt(tall);
    this.all.scale.set(wide, tall, wide);
    // It stands on its legs; asleep it sits, its feet stuck out in front. In a hop the foot on the side to which it
    // leans overtakes the other one, and stays ahead until the next hop.
    const walks = this.hopping !== null;
    this.gait = MathUtils.lerp(this.gait, walks ? 1 : 0, walks ? 0.3 : 0.15);
    if (walks) {
      const f = this.burns ? this.hopping! : MathUtils.clamp((this.hopping! - GROUND) / (1 - GROUND), 0, 1);
      this.stride = this.side * (f * f * (3 - 2 * f) * 2 - 1);
    }
    this.stand(sits ? -1.32 : 0, up, this.stride * this.gait);
    this.all.position.y = up + (sits ? 0 : legs.long * tall);
    this.all.rotation.set(lean, 0, roll);
    if (this.burns === "rolls" && !walks) this.roll(own);
    else [this.all.position.z, this.rolled] = [0, undefined];

    const down = this.aged * 0.35 + (asleep || this.mood === "hungry" || this.mood === "sad" || this.mood === "lonely" ? 0.5 : this.mood === "scared" ? 0.85 : this.mood === "surprised" ? -0.18 : 0);
    const back = this.mood === "angry" && !asleep ? -0.5 : 0;
    this.ears.forEach((ear, i) => {
      const s = i ? 1 : -1;
      ear.rotation.set(back - up * 0.35, 0, MathUtils.lerp(ear.rotation.z, -s * (0.4 + down), 0.2) + roll * 0.02);
    });
    const raised = this.hopping !== null ? up * 2.2 : this.mood === "scared" && !asleep ? 1.6 : 0;
    this.arms.forEach((arm, i) => {
      const s = i ? 1 : -1;
      const { arm: at, out, outline } = this.figure;
      if (this.aims && !asleep) {
        // One holds the bow out in front, the other draws the string.
        const pull = s > 0 ? this.aims.drawn * 0.3 : 0;
        arm.position.set(s * at.x * 0.62 + outline.bend(0.56), 0.56, 0.46 + out.front - pull);
        return void arm.rotation.set(-1.35, 0, -s * 0.75);
      }
      if (this.notes && !asleep) {
        // Both hold the book; the right one writes, if it does.
        const { out: k, pen } = this.notes;
        // Where that is on the tilted book: beside the pen, or at its lower corners.
        const [on, up, along] = pen && s < 0 ? [pen[0] + BOOK.hand[0], pen[1] + BOOK.hand[1], pen[2] + BOOK.hand[2]] : [s * at.x * 0.78, -0.03, -0.3];
        const [sin, cos] = [Math.sin(BOOK.tilt), Math.cos(BOOK.tilt)];
        const [x, y, z] = [on, BOOK.y + up * cos + along * sin, BOOK.z + along * cos - up * sin];
        arm.position.set(MathUtils.lerp(s * at.x, x, k) + outline.bend(y), MathUtils.lerp(at.y, y, k), MathUtils.lerp(0.06, z + out.front, k));
        return void arm.rotation.set(-1.25 * k, 0, -s * 0.4 * k);
      }
      if (this.rows !== null && !asleep && !this.angling) {
        // The hands go forwards while the blades go back.
        arm.position.set(s * at.x * 0.9 + outline.bend(0.5), 0.5, 0.3 + out.front + this.rows * 0.24);
        return void arm.rotation.set(-1.2, 0, s * 0.35);
      }
      const y = this.holds ? 0.54 : at.y;
      arm.position.set(s * (this.holds ? at.x * 0.8 : at.x) + outline.bend(y), y, this.holds ? 0.34 + out.front : 0.06);
      arm.rotation.x = 0;
      const panics = this.burns === "panics";
      const waves = (this.calls || panics) && !asleep;
      if (this.holds && !(waves && i)) return void arm.rotation.set(-1.15, 0, -s * 0.55); // around what it carries
      if (waves) {
        // From the shoulders, or they would hardly show beside the head.
        const high = 0.7;
        arm.position.set(s * (at.x + 0.03) + outline.bend(high), high, 0.06);
        arm.rotation.z = s * (2.35 + (panics ? Math.sin(own * 11 + i * 2.2) * 0.42 : Math.sin(own * 7 + i * 0.6) * 0.28)) + roll * 0.8;
        return;
      }
      if (this.teaches > 0 && i && !asleep) {
        // Towards the one it explains it to, and up.
        arm.position.set(MathUtils.lerp(arm.position.x, s * (at.x - 0.02) + outline.bend(0.62), this.teaches), MathUtils.lerp(y, 0.62, this.teaches), MathUtils.lerp(0.06, 0.24 + out.front * 0.6, this.teaches));
        return void arm.rotation.set(-1.1 * this.teaches, 0, s * (0.5 + 1.1 * this.teaches));
      }
      arm.rotation.z = s * (0.5 + raised) + roll * 0.8 + (this.mood === "talking" && !asleep ? s * Math.max(0, Math.sin(own * 5 + i * 1.7)) * 0.35 : 0);
    });
    this.archer(asleep);
    this.scribe(asleep);
    for (const m of this.loads) if (m.userData.kind === "rod") m.rotation.x = Math.sin(own * 1.1) * 0.035; // it waits, never quite still
    this.leaves.rotation.set(-lean - up * 0.3 + this.aged * 0.35, 0, Math.sin(own * 1.7) * 0.05 - roll * 0.7 + (asleep ? 0.12 : 0));
  }

  /** Its notebook open in front of it, and its eyes on that. What it holds in its arms is gone meanwhile. */
  private scribe(asleep: boolean): void {
    const n = asleep ? null : this.notes;
    const down = n ? n.out * 0.035 : 0;
    for (const m of [this.eyes, this.glint]) m.position.set(0, -down, down * 0.6);
    if (!n) return void (this.book && (this.book.visible = false));
    for (const m of this.loads) if (m.userData.kind === "food" || m.userData.kind === "rod") m.visible = false;
    if (!this.book) {
      this.book = new Group().add(new Mesh(), new Mesh(), new Mesh());
      for (const m of this.book.children) m.castShadow = true;
      this.flesh.add(this.book);
    }
    const [cover, pages, pen] = this.book.children as Mesh[];
    for (const m of [cover, pages, pen]) m.material = this.worn ?? this.material;
    [cover.geometry, pages.geometry, pen.geometry] = [coverOf(this.fur), pagesOf(n), penShape()];
    pen.visible = n.pen !== null;
    if (n.pen) pen.position.set(...n.pen);
    const { out, outline } = this.figure;
    this.book.visible = true;
    this.book.scale.setScalar(Math.max(0.01, n.out));
    this.book.position.set(outline.bend(BOOK.y), BOOK.y - (1 - n.out) * 0.15, BOOK.z + out.front - (1 - n.out) * 0.3);
    this.book.rotation.x = -BOOK.tilt;
  }

  /** The bow in its hands while it shoots; meanwhile the one at its side is gone, and what it holds in its arms. */
  private archer(asleep: boolean): void {
    const aims = asleep ? null : this.aims;
    for (const m of this.loads) m.visible = !aims || !(m.userData.bow || m.userData.kind === "food" || m.userData.kind === "rod");
    if (!aims) return void (this.drawing && (this.drawing.visible = false));
    if (!this.drawing) {
      this.drawing = new Mesh(undefined, this.material);
      this.drawing.castShadow = true;
      this.flesh.add(this.drawing);
    }
    const { out, outline } = this.figure;
    this.drawing.visible = true;
    this.drawing.material = this.worn ?? this.material;
    this.drawing.geometry = drawnBow(aims.drawn, aims.loaded);
    this.drawing.position.set(outline.bend(0.62), 0.62, 1.1 + out.front);
  }

  /** How far it is turned while it does. */
  rolled?: number;
  /** On its side, over its back to the other side and back again. */
  private roll(own: number): void {
    const turned = (this.rolled = Math.sin(own * 3.6) * 2.1);
    this.all.scale.setScalar(1);
    this.all.position.set(0.5, 0.33, turned * ROLLS);
    this.all.rotation.set(turned, 0, Math.PI / 2);
  }

  /** `swing`: how far the legs are turned back, or with less than 0 to the front. `apart`: how far to the sides.
   *  `stride`: how far one foot is ahead of the other. */
  private stand(swing: number, apart: number, stride = 0): void {
    const { long } = legs;
    const { foot } = this.figure;
    const thick = legs.thick * foot.size;
    const sits = swing < -1;
    const flat = 0.88; // a foot is a little lower than it is wide
    const small = sits ? 0.8 : 1; // only the tips of its feet show while it sleeps
    this.legs.forEach((leg, i) => {
      leg.visible = long > 0.005;
      const s = i ? 1 : -1;
      // Flush with the belly in front: seen from above, it would hide them otherwise.
      const step = i ? -stride : stride;
      const ahead = Math.max(0.04, foot.ahead - thick) - Math.sin(swing) * (long + 0.1) + step * STEP;
      leg.position.set(s * (thick * 1.02 + 0.01 + apart * 0.04), sits ? thick * flat * small : thick * flat - long, sits ? foot.ahead - 0.05 : ahead);
      leg.rotation.set(sits ? swing : swing * 0.6 - step * STEP * 3, 0, s * apart * 0.2);
      leg.scale.set(thick * small, thick * flat * small, thick * 1.06 * small);
    });
  }

  /** Its flesh gives way to the bones inside; its shadow changes over halfway. */
  private decay(bared: number): void {
    if (this.gone.value === bared) return;
    this.gone.value = bared;
    this.flesh.visible = bared < 1;
    if (bared > 0) this.bones.geometry = this.figure.bones;
    if (bared > 0) this.all.add(this.bones);
    else this.all.remove(this.bones);
    for (const m of this.flesh.children) m.castShadow = bared < 0.5 && m !== this.eyes && m !== this.mouth && m !== this.glint && m !== this.brows && m !== this.tear;
  }

  /** Dead: on its side, crosses for eyes and no mouth, its colours gone; in the end only bones. */
  private lie(): void {
    this.eyes.geometry = this.figure.eye("crossed");
    this.brows.visible = this.aged > 0;
    this.mouth.visible = this.glint.visible = this.tear.visible = false;
    this.all.scale.set(1, 1, 1);
    this.stand(-0.2, 0.6);
    this.decay(this.bared);
    // Rolled back a little: the face looks up to the viewer. It lies in the grass, a little sunk into the ground; the bones lie flatter.
    const sunk = this.bared * this.bared * (3 - 2 * this.bared);
    this.all.position.set(0.68, MathUtils.lerp(0.22, 0.2, sunk), 0);
    this.all.rotation.set(MathUtils.lerp(-0.55, -1.1, sunk), 0, Math.PI / 2 - 0.06);
    this.wear(this.pale);
  }

  private worn?: MeshStandardMaterial;
  private wear(material: MeshStandardMaterial): void {
    if (this.worn === material) return;
    this.worn = material;
    this.flesh.children.forEach((m) => void ((m as Mesh).material = material));
  }

  private face(t: number, asleep: boolean): void {
    const p = this.figure;
    if (t > this.nextBlink + 0.12) this.nextBlink = t + 1.6 + Math.random() * 3.5;
    let [eyes, mouth] = faces[asleep ? "asleep" : this.mood];
    if (t > this.nextBlink) eyes = "shut";
    if (this.mood === "talking" && !asleep && Math.sin(t * 17) + Math.sin(t * 11.3) < 0) mouth = "bar";
    const young = (this.life.grown ?? 1) < 0.75;
    this.eyes.geometry = p.eye(eyes, young);
    this.brows.visible = this.aged > 0 && eyes !== "slanted" && eyes !== "sorry"; // the angry and the sad have others
    const glint = p.glint(eyes, young);
    this.glint.visible = glint !== undefined && glinting.value;
    if (glint) this.glint.geometry = glint;
    this.mouth.visible = true;
    this.mouth.geometry = p.mouth(mouth);
    const own = t + this.weeps;
    const [turn, falling] = [Math.floor(own / TEAR.every), (own % TEAR.every) / TEAR.falls];
    this.tear.visible = this.mood === "sad" && !asleep && falling < 1;
    if (this.tear.visible) this.tear.geometry = p.tear(turn % 2 ? 1 : -1, Math.min(TEAR.steps - 1, Math.floor(falling ** 1.6 * TEAR.steps)), young);
  }
}

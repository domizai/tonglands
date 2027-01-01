/** Houses that stand next to each other become one: no wall between them, and one roof over all of them.
 *
 *  Every house still makes its own part, the one on its cell. It is made of four quarters, and each looks only at the neighbours that touch
 *  it: the two beside it and the one across the corner between them.
 *
 *      none of the two      an outer corner: the roof falls to both sides
 *      one of them          a straight wall: the ridge runs on into the neighbour
 *      both                 an inner corner, where two roofs meet in a valley, and above the walls of the two neighbours
 *      both, and the third  nothing but roof, which goes on rising there, less steeply
 *
 *  Sides are counted from 0 to 3: along z, x, -z and -x. A corner has the number of the side before it. All of a roof falls towards one of
 *  the sides: `u` is how far one is along that side, from the middle of the cell, and `v` how far towards it. */

import { type BufferGeometry, type Color, Matrix4, Vector3 } from "three";
import { block, board, Body, clayWalls, colored, DOME, door, EAVES, footing, HIGH, type House, LEANS, pick, place, type Put, type Rim, RISE, type Roof, shade, stack, stoneWalls, THICK, tilt, vented, window } from "./houses";
import * as palette from "./palette";
import { crumple, merge, pole, rolls, stick, tint } from "./shapes";
import { bundle } from "./straw";

const c = palette.made;
/** Which neighbours there are: beside it, and across the corners. */
export interface Near {
  sides: readonly boolean[];
  corners: readonly boolean[];
}
export const nearName = ({ sides, corners }: Near) => [...sides, ...corners].map(Number).join("");
/** Where a neighbour stands, seen from a cell. */
export const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
export const CORNERS = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;

const of = (k: number) => ((k % 4) + 4) % 4;
/** How far the walls are from the middle of the cell, and how round their corners are if they aren't meant to be. */
const WALL = 0.45;
const EDGE = 0.12;
/** Walls reach a hair over the border, or one could see through between two of them. */
const MEETS = 0.504;
/** The roof over a block rises on behind the ridge, but only so steeply. The curved ones are nearly flat up there. */
const FLATTER = { straw: 0.2, wood: 0.52, stone: 0.2 };
/** At a round corner the roof falls in so many directions between the two sides. */
const FANS = { straw: 3, wood: 2, stone: 2 };
/** Areas are drawn further out than any roof reaches. */
const FAR = 0.9;

/** From the frame of a side, which may also lie between two of them, to the cell. */
const turned = (k: number, u: number, y: number, v: number): Vector3 => {
  const [sin, cos] = [Math.sin((k * Math.PI) / 2), Math.cos((k * Math.PI) / 2)];
  return new Vector3(v * sin + u * cos, y, v * cos - u * sin);
};

// ---------- walls ----------

type Piece = { long: number; at: (t: number) => [k: number, u: number, v: number] };
/** Several pieces of wall in a row, as one. */
function run(pieces: Piece[]): Rim {
  const long = pieces.reduce((n, p) => n + p.long, 0);
  return {
    long, a: WALL, b: WALL,
    at: (s) => {
      let left = Math.max(0, Math.min(long, s));
      const piece = pieces.find((p) => left <= p.long + 1e-9 || ((left -= p.long), false)) ?? pieces.at(-1)!;
      const [k, u, v] = piece.at(left);
      const [at, out] = [turned(k, u, 0, v), turned(k, 0, 0, 1)];
      return [at.x, at.z, out.x, out.z];
    },
  };
}
const straight = (k: number, from: number, to: number): Piece => ({ long: to - from, at: (t) => [k, from + t, WALL] });
/** Around an outer corner. In a frame that turns along with it, one is always straight ahead of the middle of the arc. */
const arc = (k: number, r: number): Piece => ({
  long: (Math.PI / 2) * r,
  at: (t) => {
    const [turn, m] = [t / r, WALL - r]; // the middle of the arc, seen in that frame
    return [k + (turn * 2) / Math.PI, m * Math.cos(turn) - m * Math.sin(turn), m * Math.cos(turn) + m * Math.sin(turn) + r];
  },
});

/** The free walls of a house: stretches that end at the neighbours. */
export function wallsOf({ sides, corners }: Near, house: House, openings: { side: number; kind: "door" | "window" }[]): Body[] {
  const r = house.form === "round" ? WALL : EDGE;
  const bodies: Body[] = [];
  /** How far a wall goes on towards a neighbour: to the border, or if the outline turns there, on to where it meets the wall of the one
   *  around the corner. So the house in the corner has no wall there at all. */
  const ends = (corner: boolean) => (corner ? 1 - WALL + 0.02 : MEETS);
  const add = (pieces: Piece[], at: { at: number; kind: "door" | "window" }[] = []) => bodies.push(new Body(run(pieces), house.round ?? 1, at, true));
  for (let first = 0; first < 4; first++) {
    if (sides[first] || !sides[of(first - 1)]) continue; // begins where a neighbour ends
    const [pieces, at]: [Piece[], { at: number; kind: "door" | "window" }[]] = [[], []];
    let long = 0;
    for (let k = first; !sides[of(k)] && k < first + 4; k++) {
      const from = k === first ? -ends(corners[of(k - 1)]) : -(WALL - r);
      const next = sides[of(k + 1)];
      for (const o of openings) if (o.side === of(k)) at.push({ at: long - from, kind: o.kind });
      for (const p of [straight(k, from, next ? ends(corners[of(k)]) : WALL - r), ...(next ? [] : [arc(k, r)])]) if (p.long > 1e-6) pieces.push(p), (long += p.long);
    }
    add(pieces, at);
  }
  return bodies;
}

// ---------- the roof ----------

type Point = [u: number, v: number];
/** A part of the roof that falls towards one side, or towards somewhere between two. */
interface Facet {
  k: number;
  area: Point[];
}

/** What is left of an area within another one; both without inner corners. */
export function within(area: Point[], bounds: Point[]): Point[] {
  const turn = Math.sign(bounds.reduce((n, [u, v], i) => n + u * bounds[(i + 1) % bounds.length][1] - v * bounds[(i + 1) % bounds.length][0], 0));
  let left = area;
  bounds.forEach(([u, v], i) => {
    const [x, y] = bounds[(i + 1) % bounds.length];
    if (Math.hypot(x - u, y - v) < 1e-6) return;
    const side = ([p, q]: Point) => turn * ((x - u) * (q - v) - (y - v) * (p - u));
    left = left.flatMap((p, n) => {
      const q = left[(n + 1) % left.length];
      const [a, b] = [side(p), side(q)];
      const cut: Point = [p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)];
      return [...(a >= -1e-9 ? [p] : []), ...(a * b < -1e-12 ? [cut] : [])];
    });
  });
  return left;
}
export const sizeOf = (area: Point[]) => Math.abs(area.reduce((n, [u, v], i) => n + u * area[(i + 1) % area.length][1] - v * area[(i + 1) % area.length][0], 0)) / 2;

export class Cover {
  readonly eaves: number;
  readonly base: number;
  readonly ridge: number;
  readonly facets: Facet[] = [];
  /** Where the roof ends in a gable, as at the end of a row, or null. */
  readonly gable: number | null;
  /** How far it reaches there. */
  readonly end: number;
  /** From the eaves to the ridge, along it. */
  readonly long: number;

  /** `top`: how far the walls are from the middle where they end. */
  constructor(private readonly near: Near, private readonly round: boolean, top: number, readonly kind: Roof = "wood") {
    const { sides, corners } = near;
    this.eaves = top + EAVES[kind];
    this.end = top + 0.1;
    // As with a house on its own: it rests on the walls, but its eaves don't hang so low that they hide door and window.
    let rest = 0;
    while (rest < 1 && this.away(rest) > top) rest += 0.01;
    this.base = Math.max(HIGH - 0.02 - this.up(rest), HIGH - 0.13);
    this.ridge = this.base + RISE[kind];
    this.long = Array.from({ length: 20 }, (_, i) => [i / 20, (i + 1) / 20]).reduce((n, [a, b]) => n + Math.hypot(this.away(a) - this.away(b), this.up(b) - this.up(a)), 0);
    const e = FAR;
    this.gable = !round && sides.filter(Boolean).length === 1 ? of(sides.indexOf(true) + 2) : null;
    const fans = FANS[kind];
    const fan = Math.tan(Math.PI / 4 / (fans + 1));
    // The right end of what falls towards a side; the left one is the same the other way round.
    const until = (next: number, corner: boolean): Point[] =>
      sides[next] ? (corner ? [[0.5, 0], [0.5, 0.5], [1 - e, e]] : [[0.5, 0], [0.5, e]])
      : next === this.gable ? [[this.end, 0], [this.end, e]]
      : [[0, 0], [round ? fan * e : e, e]];
    for (let k = 0; k < 4; k++) {
      const next = of(k + 1);
      if (!sides[k] && k !== this.gable) {
        const left = until(of(k - 1), corners[of(k - 1)]).map(([u, v]): Point => [-u, v]);
        this.facets.push({ k, area: [...until(next, corners[k]), ...left.reverse()] });
      }
      if (!sides[k] && !sides[next] && round) for (let i = 1; i <= fans; i++) this.facets.push({ k: k + i / (fans + 1), area: [[0, 0], [fan * e * 1.08, e], [-fan * e * 1.08, e]] }); // a little wider, as boards have some thickness
      if (!sides[k] || !sides[next]) continue;
      if (corners[k]) this.facets.push({ k: k + 2, area: [[0, 0], [-0.5, -0.5], [-0.5, 0]] }, { k: k + 3, area: [[0, 0], [0.5, 0], [0.5, -0.5]] });
      else this.facets.push({ k, area: [[0, 0], [0.5, 0], [0.5, 0.5]] }, { k: k + 1, area: [[0, 0], [-0.5, 0.5], [-0.5, 0]] });
    }
  }
  /** `t` of the way from the eaves to the ridge: how far from the ridge that is, and how far above the eaves. The same curves as in houses.ts. */
  away(t: number): number {
    const dome = DOME[this.kind];
    return this.eaves * ((1 - dome) * (1 - t) + (dome * Math.cos(LEANS + t * (Math.PI / 2 - LEANS))) / Math.cos(LEANS));
  }
  private up(t: number): number {
    const dome = DOME[this.kind];
    return RISE[this.kind] * ((1 - dome) * t + (dome * (Math.sin(LEANS + t * (Math.PI / 2 - LEANS)) - Math.sin(LEANS))) / (1 - Math.sin(LEANS)));
  }
  /** How high it is so far from the ridge. */
  high(v: number): number {
    if (v <= 0) return this.ridge - v * FLATTER[this.kind];
    let [low, high] = [-0.5, 1];
    for (let i = 0; i < 26; i++) this.away((low + high) / 2) > v ? (low = (low + high) / 2) : (high = (low + high) / 2);
    return this.base + this.up((low + high) / 2);
  }
  /** How steeply it falls there. */
  steep(v: number): number {
    return v < 0 ? FLATTER[this.kind] : (this.high(v + 1e-3) - this.high(v + 5e-3)) / 4e-3;
  }
  /** Which way is up along what falls towards a side, and which out of it. */
  frame(k: number, v: number): { up: Vector3; out: Vector3 } {
    const steep = this.steep(v);
    return { up: turned(k, 0, steep, -1).normalize(), out: turned(k, 0, 1, steep).normalize() };
  }
  /** Whether a corner is closed on all sides. */
  inner(k: number): boolean {
    return this.near.sides[of(k)] && this.near.sides[of(k + 1)] && this.near.corners[of(k)];
  }
  /** A place on what falls towards a side, `off` it. */
  at(k: number, [u, v]: Point, off = 0): Vector3 {
    const steep = off ? this.steep(v) : 0;
    const long = Math.hypot(1, steep);
    return turned(k, u, this.high(v) + off / long, v + (off * steep) / long);
  }
  /** How high it is above a place in the cell. */
  over(x: number, z: number): number {
    const to = (k: number) => x * SIDES[of(k)][0] + z * SIDES[of(k)][1];
    const k = [0, 1, 2, 3].find((n) => to(n) >= 0 && to(n + 1) >= 0)!;
    const [p, q] = [to(k), to(k + 1)];
    const open = (n: number) => !this.near.sides[of(n)] && of(n) !== this.gable;
    if (open(k) && open(k + 1)) return this.high(this.round ? Math.hypot(p, q) : Math.max(p, q));
    if (open(k) || open(k + 1)) return this.high(open(k) ? p : q);
    return this.high(this.inner(k) ? -Math.min(p, q) : Math.min(p, q));
  }
}

/** A flat piece of an area with some thickness. `out`: how far from the roof its middle is, so far up; `inset`: how large its face is, compared
 *  with its back; `sawn`: what its lower end is tinged with. */
function slab(cover: Cover, k: number, area: Point[], out: (v: number) => number, thick: number, color: Color, inset = 1, sawn = c.cut): BufferGeometry {
  const middle = [0, 1].map((i) => area.reduce((n, p) => n + p[i], 0) / area.length);
  const face = area.map((p) => p.map((v, i) => middle[i] + (v - middle[i]) * inset) as Point);
  const [top, low] = [area.map((p, i) => cover.at(k, face[i], out(p[1]) + thick / 2).toArray()), area.map((p) => cover.at(k, p, out(p[1]) - thick / 2).toArray())];
  const [p, tones]: [number[], Color[]] = [[], []];
  const lowest = Math.max(...area.map(([, v]) => v));
  const ccw = area.reduce((n, [u, v], i) => n + u * area[(i + 1) % area.length][1] - v * area[(i + 1) % area.length][0], 0) > 0;
  const tri = (a: number[], b: number[], d: number[], tone: Color) => (p.push(...(ccw ? [...a, ...b, ...d] : [...a, ...d, ...b])), tones.push(tone));
  // `u` to the right and `v` towards the viewer: seen from above, that turns the other way round.
  const [side, end, back] = [shade(color, 0.72), color.clone().lerp(sawn, 0.4), shade(color, 0.6)];
  for (let i = 1; i < area.length - 1; i++) tri(top[0], top[i + 1], top[i], color), tri(low[0], low[i], low[i + 1], back);
  area.forEach(([, v], i) => {
    const n = (i + 1) % area.length;
    const tone = v > lowest - 1e-3 && area[n][1] > lowest - 1e-3 ? end : side;
    tri(low[i], top[n], low[n], tone), tri(low[i], top[i], top[n], tone);
  });
  return colored(p, tones);
}

/** A beam from one point to another, its broad side up. */
function beam(from: Vector3, to: Vector3, wide: number, thick: number, color: Color, seed: number): BufferGeometry {
  const along = to.clone().sub(from);
  const g = board(wide, along.length(), thick, color, seed);
  const y = along.clone().normalize();
  const x = new Vector3().crossVectors(y, new Vector3(0, 1, 0)).normalize();
  return g.applyMatrix4(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)).setPosition(from.clone().lerp(to, 0.5)));
}

/** A piece whose own y points along a line, its z up. */
function along(g: BufferGeometry, from: Vector3, to: Vector3): BufferGeometry {
  const y = to.clone().sub(from).normalize();
  const x = new Vector3().crossVectors(y, new Vector3(0, 1, 0)).normalize();
  return g.applyMatrix4(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)).setPosition(from.clone().lerp(to, 0.5)));
}

/** The lines where what falls to different sides meets, but for the valleys, each from below upwards or from one end to the other. `at`: a place
 *  so much of the way along it, some way above the roof. */
interface Crest {
  kind: "ridge" | "corner" | "inner";
  long: number;
  /** The side to its right, seen from the middle of the cell. */
  k: number;
  at(t: number, off: number): Vector3;
}
function crestsOf(cover: Cover, { sides }: Near, round: boolean): Crest[] {
  const out: Crest[] = [];
  /** How far the ridge runs on towards a side. */
  const runs = [0, 1, 2, 3].map((k) => (k === cover.gable ? cover.end + 0.03 : sides[k] && !cover.inner(k) && !cover.inner(k - 1) ? 0.512 : 0));
  for (const k of [0, 1]) if (runs[k] || runs[k + 2]) out.push({ kind: "ridge", k, long: runs[k] + runs[k + 2], at: (t, off) => turned(k, 0, cover.ridge + off, -runs[k + 2] + (runs[k] + runs[k + 2]) * t) });
  for (let k = 0; k < 4; k++) {
    if (cover.inner(k)) out.push({ kind: "inner", k, long: 0.5 * Math.SQRT2, at: (t, off) => turned(k, t / 2, cover.high(-t / 2) + off, t / 2) });
    const outer = !sides[k] && !sides[of(k + 1)] && k !== cover.gable && of(k + 1) !== cover.gable;
    const e = cover.eaves + 0.02;
    if (outer && !round) out.push({ kind: "corner", k, long: Math.hypot(e * Math.SQRT2, cover.ridge - cover.base), at: (t, off) => turned(k, e * (1 - t), cover.high(e * (1 - t)) + off, e * (1 - t)) });
  }
  return out;
}
/** Where a roof comes together in a point: over the middle of a round house, unless it rises on behind it, and over the middle of four. */
function tipsOf(cover: Cover, { sides, corners }: Near, round: boolean): { at: Vector3; low: boolean }[] {
  const ends = round && [0, 1, 2, 3].some((k) => !sides[k] && !sides[of(k + 1)]);
  return [
    ...(ends ? [{ at: new Vector3(0, cover.ridge, 0), low: [0, 1, 2, 3].some((k) => cover.inner(k)) }] : []),
    ...(sides[0] && sides[1] && corners[0] ? [{ at: new Vector3(0.5, cover.high(-0.5), 0.5), low: false }] : []), // the four around it need only one
  ];
}

/** What is thick, bent as the roof is, below one side of a gable. `low`, `high`: how far from the roof. */
function rafter(cover: Cover, k: number, from: number, to: number, low: number, high: number, color: Color): BufferGeometry {
  const steps = cover.kind === "wood" ? 1 : 7;
  const rings = Array.from({ length: steps + 1 }, (_, i) => {
    const v = ((cover.eaves + 0.01) * i) / steps;
    // On the ridge straight up, so that it meets the one on the other side.
    return ([[from, low], [to, low], [to, high], [from, high]] as const).map(([u, off]) => (v ? cover.at(k, [u, v], off) : turned(k, u, cover.ridge + off, 0)).toArray());
  });
  const [p, tones]: [number[], Color[]] = [[], []];
  const quad = (a: number[], b: number[], d: number[], e: number[], by: number) => (p.push(...a, ...b, ...d, ...a, ...d, ...e), tones.push(shade(color, by), shade(color, by)));
  for (let i = 1; i <= steps; i++) for (let n = 0; n < 4; n++) quad(rings[i - 1][n], rings[i][n], rings[i][(n + 1) % 4], rings[i - 1][(n + 1) % 4], [0.74, 1, 0.9, 1][n]);
  const last = rings.at(-1)!;
  quad(last[0], last[1], last[2], last[3], 0.9);
  return colored(p, tones);
}
/** Both rafters of a gable, and the boards one sees behind them. */
function gableWood(put: Put, cover: Cover, low: number, high: number): void {
  if (cover.gable === null) return;
  for (const s of [-1, 1]) {
    const [a, b] = s > 0 ? [-cover.end, 0.07 - cover.end] : [cover.end - 0.07, cover.end];
    put(0.6, () => rafter(cover, cover.gable! + s, a, b, low, high, c.boards[2].clone().lerp(c.cut, 0.45)));
    if (cover.kind === "stone") put(0.6, () => rafter(cover, cover.gable! + s, ...(s > 0 ? [0.07 - cover.end, -0.3] : [0.3, cover.end - 0.07]) as [number, number], -0.045, -0.025, c.boards[1]));
  }
}

const BOARD = 0.1;
function woodRoof(put: Put, cover: Cover, near: Near, round: boolean, r: () => number): void {
  const e = cover.eaves;
  const dark = shade(c.boards[3], 0.62);
  /** The boards of one row: from `low` at its lower end up to `high`, where the next one lies over them. */
  const row = ({ k, area }: Facet, low: number, high: number, wide: number, n: number) => {
    const part = within(area, [[-1, high], [1, high], [1, low], [-1, low]]);
    if (part.length < 3) return;
    const out = (v: number) => 0.11 * Math.max(0, (v - high) / (low - high));
    // What one sees between them, a little wider, so that there is no slit where the roof bends; but not as far as the gable.
    put(0.7, () => slab(cover, k, part.map(([u, v]): Point => [Math.abs(u) > 0.51 ? Math.sign(u) * 0.48 : Math.abs(u) > 0.45 ? u : u * 1.14, v]), (v) => out(v) - 0.055, 0.004, dark));
    const [left, right] = [Math.min(...part.map(([u]) => u)), Math.max(...part.map(([u]) => u))];
    const many = Math.max(1, Math.round((right - left) / wide) - (right - left > 0.7 ? n : 0));
    for (let i = 0; i < many; i++) {
      const [a, b] = [i, i + 1].map((m) => left + ((right - left) * m) / many);
      const [tone, more, lift] = [r(), r(), r()];
      const own = within(part, [[a + 0.006, high - 1], [b - 0.006, high - 1], [b - 0.006, low + 1], [a + 0.006, low + 1]]);
      if (own.length < 3 || sizeOf(own) < 0.0015) continue;
      put(0.8, () => slab(cover, k, own, (v) => out(v) + (lift - 0.5) * 0.02, BOARD, shade(pick(c.boards, tone), 0.94 + more * 0.12)));
    }
  };
  for (const facet of cover.facets) {
    if (Math.min(...facet.area.map(([, v]) => v)) < 0) row(facet, 0, -0.5, 0.25, 0);
    else row(facet, e + 0.02, e * 0.5 - 0.02, 0.22, 0), row(facet, e * 0.5 + 0.05, 0, 0.22, 1);
  }
  // Beams over every ridge and every outer corner, where the boards of two sides meet.
  for (const { kind, at } of crestsOf(cover, near, round)) {
    const [color, seed] = [shade(pick(c.boards, r()), 1.04), r() * 999];
    put(0.91, () => beam(at(0, kind === "ridge" ? 0.085 : kind === "corner" ? 0.09 : 0.07), at(1, kind === "ridge" ? 0.085 : 0.07), 0.133, 0.084, color, seed));
  }
  for (const tip of tipsOf(cover, near, round)) knob(put, tip, c.boards, 1.25);
  gableWood(put, cover, -0.1, 0.035);
}

/** What closes a roof of boards or tiles where it comes together. */
function knob(put: Put, { at, low }: { at: Vector3; low: boolean }, colors: readonly Color[], wide: number): void {
  if (low) return put(0.9, () => tint(stick(0.08 * wide, 0.13 * wide, 0.08, 9).translate(at.x, at.y + 0.04, at.z), colors[1]));
  put(0.91, () => tint(stick(0.095 * wide, 0.12 * wide, 0.08, 9).translate(at.x, at.y + 0.06, at.z), shade(colors[1], 0.86)));
  put(0.92, () => tint(stick(0.07 * wide, 0.09 * wide, 0.07, 9).translate(at.x, at.y + 0.13, at.z), colors[2], colors[1]));
}

const TILE = 0.06;
/** Tiles in rows, cut where the roof bends, with cap stones over all ridges and corners. */
function stoneRoof(put: Put, cover: Cover, near: Near, round: boolean, r: () => number): void {
  const rows = Math.max(3, Math.round(cover.long / 0.25));
  const dark = shade(c.slate[2], 0.62);
  const row = ({ k, area }: Facet, low: number, high: number, odd: boolean) => {
    const between = (a: number, b: number): Point[] => within(area, [[-1, b], [1, b], [1, a], [-1, a]]);
    const [sheet, part] = [between(low, high), between(low, high)];
    if (part.length < 3) return;
    put(0.7, () => slab(cover, k, sheet.map(([u, v]): Point => [Math.abs(u) > 0.51 ? Math.sign(u) * 0.46 : Math.abs(u) > 0.45 ? u : u * 1.1, v]), () => -0.02, 0.004, dark));
    const reach = (u: number) => (Math.abs(u) > 0.51 ? u + Math.sign(u) * 0.02 : u); // over the wood of a gable
    const [left, right] = [reach(Math.min(...part.map(([u]) => u))), reach(Math.max(...part.map(([u]) => u)))];
    const n = Math.max(1, Math.round((right - left) / 0.29));
    const each = (right - left) / n;
    // Every second row begins and ends with half a one; but not around a round corner, where they are narrow as it is.
    const cuts = Array.from({ length: n + 1 }, (_, i) => left + each * i);
    const joints = odd && n > 1 ? [left, ...cuts.slice(0, -1).map((u) => u + each / 2), right] : cuts;
    const wide = area.map(([u, v]): Point => [reach(u), v]);
    for (let i = 1; i < joints.length; i++) {
      const [tone, more, seed] = [r(), r(), r() * 999];
      const [a, b] = [joints[i - 1] + 0.004, joints[i] - 0.004];
      const own = within(within(wide, [[-1, high], [1, high], [1, low], [-1, low]]), [[a, -2], [b, -2], [b, 2], [a, 2]]);
      if (own.length < 3 || sizeOf(own) < 0.0012) continue;
      put(0.8, () => crumple(slab(cover, k, own, (v) => 0.08 * Math.max(0, (v - high) / (low - high)), TILE, shade(pick(c.slate, tone), 0.94 + more * 0.12), 0.93, dark), 0.016, seed));
    }
  };
  for (const facet of cover.facets) {
    if (facet.area.some(([, v]) => v < 0)) row(facet, 0, -0.29, false), row(facet, -0.24, -0.5, true);
    else for (let i = 0; i < rows; i++) row(facet, cover.away((i - 0.18) / rows), Math.max(0, cover.away((i + 1.15) / rows)), i % 2 === 1);
  }
  for (const { kind, long, at } of crestsOf(cover, near, round)) {
    const n = Math.max(2, Math.round(long / 0.19));
    const wide = kind === "ridge" ? 0.25 : 0.17;
    for (let i = 0; i < n; i++) {
      const [tone, more, seed] = [r(), r(), r() * 999];
      const [from, to] = [at(i / n, 0.085 + more * 0.012), at((i + 1) / n, 0.085 + more * 0.012)];
      put(0.905, () => along(block(wide, from.distanceTo(to) + 0.004, 0.06, shade(pick(c.slate, tone), 0.98 + more * 0.1), seed, 0.9), from, to));
    }
  }
  for (const tip of tipsOf(cover, near, round)) knob(put, tip, c.slate, 1);
  gableWood(put, cover, -0.1, 0.035);
}

/** A thick body, a step for every row, with a layer of straw on it, bent over all ridges and corners. */
function strawRoof(put: Put, cover: Cover, near: Near, round: boolean, r: () => number): void {
  const rows = Math.max(3, Math.round(cover.long / 0.27));
  const straw = (by: number) => shade(c.thatch[1], by);
  /** How far an area reaches to both sides, so far from the ridge; beyond its ends as at them. */
  const span = (area: Point[], v: number): Point => {
    const at = Math.max(Math.min(...area.map((p) => p[1])) + 1e-6, Math.min(Math.max(...area.map((p) => p[1])) - 1e-6, v));
    const us = area.flatMap(([u, w], i) => {
      const [x, y] = area[(i + 1) % area.length];
      return (w - at) * (y - at) < 0 ? [u + ((x - u) * (at - w)) / (y - w)] : [];
    });
    return [Math.min(...us), Math.max(...us)];
  };
  /** A place on the outside of the body and how far that reaches to both sides. What is thick reaches further out than the roof below it, and
   *  so it has to go on until there, or a gap would open at every corner. */
  const rim = ({ k, area }: Facet, v: number, off: number) => {
    const steep = cover.steep(v);
    const [left, right] = span(area, v + (off * steep) / Math.hypot(1, steep));
    return { left: cover.at(k, [left, v], off), right: cover.at(k, [right, v], off), wide: right - left, from: left };
  };
  const row = (facet: Facet, low: number, high: number, step: number, late: boolean) => {
    const { k, area } = facet;
    const over = (low - high) * 0.1;
    const cut: Point[] = [[low, -0.02], [low + over * 0.4, THICK * 0.45], [low - over, THICK * 0.92], [low - over * 4, THICK], [late ? high : high - over, THICK * 0.22]];
    // In small steps, as what lies between two corners bends with them.
    const fine = cut.flatMap(([v, off], i): Point[] => (i ? [1, 2, 3].map((n): Point => [cut[i - 1][0] + ((v - cut[i - 1][0]) * n) / 3, cut[i - 1][1] + ((off - cut[i - 1][1]) * n) / 3]) : [[v, off]]));
    const lines = fine.map(([v, off]) => rim(facet, v, off));
    if (Math.max(...lines.map((l) => l.wide)) < 0.02) return;
    put(0.7, () => {
      const [p, tones]: [number[], Color[]] = [[], []];
      const tri = (a: Vector3, b: Vector3, d: Vector3, by: number) => (p.push(...a.toArray(), ...b.toArray(), ...d.toArray()), tones.push(straw(by)));
      for (let i = 1; i < lines.length; i++) {
        const [a, b, by] = [lines[i - 1], lines[i], [0.42, 0.6, 0.86, 0.8][Math.floor((i - 1) / 3)]];
        tri(a.left, a.right, b.right, by), tri(a.left, b.right, b.left, by);
      }
      // Cut off at a gable.
      if (cover.gable !== null) for (const end of ["left", "right"] as const) if (Math.abs(end === "left" ? lines[0].from : lines[0].from + lines[0].wide) > 0.51) for (let i = 2; i < lines.length; i++) tri(lines[0][end], lines[i - 1][end], lines[i][end], 0.72);
      return colored(p, tones);
    });
    const middle = (low + high) / 2;
    const steep = cover.steep(middle);
    const off = THICK * 0.72 + 0.02;
    const [left, right] = span(area, middle + (off * steep) / Math.hypot(1, steep));
    const n = Math.max(1, Math.round((right - left) / 0.25));
    if (right - left < 0.07) return;
    for (let i = 0; i < n; i++) {
      const [lean, more] = [r() - 0.5, r()];
      const [wide, long] = [(right - left) / n, step * (1.16 + more * 0.3)];
      const make = bundle(wide * 1.25, long, 1, r);
      put(0.8, () => {
        const { up, out } = cover.frame(k, middle);
        return place(make().rotateZ(lean * 0.14).rotateX(tilt(long, THICK * 0.5)), cover.at(k, [left + wide * (i + 0.5), middle], off), up, out);
      });
    }
  };
  for (const facet of cover.facets) {
    if (facet.area.some(([, v]) => v < 0)) row(facet, 0, -0.26, 0.26, false), row(facet, -0.26, -0.5, 0.26, true);
    else for (let i = 0; i < rows; i++) row(facet, cover.away(i / rows), Math.max(0, cover.away((i + 1) / rows)), cover.long / rows, i === rows - 1);
  }
  // Bent over the ridge, which makes it round, and lying down over the corners.
  for (const { kind, long, k, at } of crestsOf(cover, near, round)) {
    if (kind === "ridge") {
      put(0.905, () => pole(at(0, 0.05).toArray(), at(1, 0.05).toArray(), 0.14, straw(0.86), 8));
      const n = Math.max(2, Math.round(long / 0.23));
      const v = cover.away(0.84);
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
        const make = bundle((long / n) * 1.25, 0.4, 1.05, r);
        const u = at((i + 0.5) / n, 0).sub(new Vector3(0, cover.ridge, 0)).dot(turned(k + s, 1, 0, 0));
        put(0.905, () => {
          const { up, out } = cover.frame(k + s, v);
          return place(make().rotateX(tilt(0.4, 0.05)), cover.at(k + s, [u, v], THICK * 0.85), up, out);
        });
      }
      continue;
    }
    if (kind === "inner") continue; // there it hardly bends
    const n = Math.max(2, Math.round(long / 0.24));
    for (let i = 0; i < n; i++) {
      const make = bundle(0.24, 0.36, 1.04, r);
      put(0.905, () => {
        const [a, b] = [at((i + 0.2) / n, 0), at((i + 0.8) / n, 0)];
        const up = b.clone().sub(a).normalize();
        const side = new Vector3().crossVectors(up, new Vector3(0, 1, 0)).normalize();
        const out = new Vector3().crossVectors(side, up);
        return place(make().rotateX(tilt(0.36, 0.06)), a.lerp(b, 0.5).addScaledVector(out, THICK * 1.12), up, out);
      });
    }
  }
  for (const { at, low } of tipsOf(cover, near, round)) {
    for (let i = 0; i < 7; i++) {
      const make = bundle(0.22, 0.3, 1.05, r);
      put(0.91, () => {
        const out = turned((i / 7) * 4, 0, 1, 0.45).normalize();
        const up = turned((i / 7) * 4, 0, 0.45, -1).normalize();
        return place(make().rotateX(tilt(0.27, 0.05)), at.clone().add(turned((i / 7) * 4, 0, THICK * 0.72, 0.13)), up, out);
      });
    }
    if (low) continue;
    put(0.92, () => tint(stick(0.085, 0.11, 0.05, 8).translate(at.x, at.y + 0.2, at.z), c.cord));
    put(0.92, () => tint(stick(0.045, 0.1, 0.1, 7).translate(at.x, at.y + 0.27, at.z), c.thatch[0], c.thatch[1]));
  }
}
const ROOFING: Record<Roof, typeof woodRoof> = { straw: strawRoof, wood: woodRoof, stone: stoneRoof };

/** From the top of the wall up to the roof. */
function closed(put: Put, cover: Cover, top: number, r: () => number, wall: (roll: number) => Color, boards: boolean): void {
  const n = 8;
  for (let i = 0; i < n; i++) {
    const [a, b, tone] = [-top + (2 * top * i) / n, -top + (2 * top * (i + 1)) / n, r()];
    const gap = boards ? 0.005 : 0;
    put(0.6, () => {
      const [p, q, v, w] = [[a + gap, HIGH - 0.05], [b - gap, HIGH - 0.05], [b - gap, cover.high(Math.abs(b)) - 0.03], [a + gap, cover.high(Math.abs(a)) - 0.03]].map(([u, y]) => turned(cover.gable!, u, y, top + (boards ? -0.03 : 0.032)).toArray()); // boards lie behind the stones, clay is flush with the wall
      return colored([...p, ...q, ...v, ...p, ...v, ...w], [wall(tone), wall(tone)]);
    });
  }
}

// ---------- a house among others ----------

/** Doors on two opposite sides, of which `front` is one, and windows on the other two, as far as they are free. */
export function openingsOf({ sides }: Near, front: number): { side: number; kind: "door" | "window" }[] {
  return [0, 1, 2, 3].filter((k) => !sides[k]).map((side) => ({ side, kind: side % 2 === front % 2 ? "door" : "window" }));
}

/** The part of a house that is connected with its neighbours. `front`: the side of one of its doors. */
export function buildJoined(house: House, near: Near, front: number): { solid: BufferGeometry; light: BufferGeometry | null } {
  const { form, walls, roof, paint, seed = 1, round = 1 } = house;
  const [solid, light]: [BufferGeometry[], BufferGeometry[]] = [[], []];
  /** Whatever is made looking along z, turned to a side. */
  const into = (parts: BufferGeometry[], k = 0): Put => (_, make) => void parts.push(k ? make().rotateY((k * Math.PI) / 2) : make());
  const put = into(solid);
  const dice = (part: number) => rolls(seed * 31 + part);
  const openings = openingsOf(near, front);
  const bodies = wallsOf(near, house, openings);
  const one = new Body({ long: 1, a: WALL, b: WALL, at: () => [0, WALL, 0, 1] }, round, [], true);
  const top = WALL * one.swell(HIGH);

  const [marks, laid] = [dice(9), dice(1)];
  for (const body of bodies) {
    for (let s = 0.06; s < body.rim.long; s += 0.24) {
      const k = marks() * 999;
      const { at, out } = body.at(s, 0.03);
      const x = new Vector3().crossVectors(new Vector3(0, 1, 0), out);
      put(0, () => block(0.13, 0.09, 0.1, walls === "stone" ? c.stones[1] : c.clays[1], k).applyMatrix4(new Matrix4().makeBasis(x, new Vector3(0, 1, 0), out).setPosition(at)));
    }
    put(0, () => footing(body));
    if (walls === "stone") stoneWalls(put, body, laid);
    else clayWalls(put, body, laid, paint);
  }
  for (const { side, kind } of openings) {
    if (kind === "door") door(into(solid, side), one, dice(side < 2 ? 2 : 6), walls);
    else window(into(solid, side - 1), into(light, side - 1), one, walls); // it is made looking along x
  }
  const cover = new Cover(near, form === "round", top, roof);
  if (cover.gable !== null) closed(put, cover, top, dice(3), walls === "stone" ? (t) => shade(pick(c.sawn, t), 0.78) : (t) => shade(paint ?? pick(c.clays, t), 0.93 + t * 0.06), walls === "stone");
  ROOFING[roof](put, cover, near, form === "round", dice(4));
  // Behind the ridge, as one first looks at it.
  const { x, z } = turned(0, 0.25, 0, -0.13);
  const vent = stack(put, x, z, cover.over(x, z) - 0.14, Math.max(cover.ridge, cover.over(x, z)) + { straw: 0.3, wood: 0.23, stone: 0.17 }[roof], walls === "stone" ? c.stones : c.clays, dice(5));
  return { solid: vented(merge(solid), vent), light: light.length ? merge(light) : null };
}

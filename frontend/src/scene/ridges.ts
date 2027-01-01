/** Dry strips between two waters. The ground is drawn from the corners of the cells, and a corner that touches water lies as low as its bed (land.ts).
 *  Of a cell with water on both sides nothing would be left: brooks would seem to run over it, and a house on it to stand in them. Such cells get their
 *  own height in the middle, with a bank down to the water on every side. */

import type { Block } from "./block";

type Point = [x: number, z: number];
/** Two ends of an edge beyond which the ground stays as it is, and how wide the way up from it is. */
type Foot = [Point, Point, number];

/** How wide the banks are towards water, and the slopes towards other ground. */
const [BANK, SLOPE] = [0.24, 0.4];
/** So far from the next cell the ground begins to go over into its height. */
const EVEN = 0.2;
/** Every edge of such a cell is divided into so many parts. */
export const PARTS = 6;

const AROUND = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Whether a dry cell lies between two waters, or has water at every corner. */
export function between(b: Pick<Block, "wet" | "over">, x: number, y: number): boolean {
  if (b.wet(...b.over(x, y))) return false;
  const here = AROUND.map(([i, j]) => b.wet(...b.over(x + i, y + j)));
  // Water flows across corners, too: on two sides next to each other it is one and the same brook, going around this cell.
  const wet = here.map((w, i) => w || (i % 2 === 0 && here[(i + 1) % 8] && here[(i + 7) % 8]));
  if (wet.filter((w, i) => w && !wet[(i + 7) % 8]).length > 1) return true;
  return [0, 2, 4, 6].every((i) => wet[i] || wet[(i + 1) % 8] || wet[(i + 7) % 8]);
}

function apart([x, z]: Point, [ax, az]: Point, [bx, bz]: Point): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}

const inside = ([x, z]: Point, area: Point[]): boolean => area.every(([ax, az], i) => {
  const [bx, bz] = area[(i + 1) % area.length];
  return (bx - ax) * (z - az) - (bz - az) * (x - ax) >= -1e-9;
});

export class Ridges {
  private readonly cells = new Map<number, { area: Point[]; high: number; feet: Foot[] }>();

  /** `corner`: where the corners of the cells are drawn. */
  constructor(private readonly b: Block, corner: (i: number, j: number) => Point) {
    const mine = new Set<number>();
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (between(b, x, y)) mine.add(y * b.w + x);
    for (const k of mine) {
      const [x, y] = [k % b.w, Math.floor(k / b.w)];
      const area = [corner(x, y), corner(x + 1, y), corner(x + 1, y + 1), corner(x, y + 1)];
      const feet: Foot[] = [];
      for (const [side, [i, j]] of [[0, -1], [1, 0], [0, 1], [-1, 0]].entries()) {
        const [u, v] = [x + i, y + j];
        if (b.inside(u, v) && mine.has(v * b.w + u)) continue; // the ridge goes on
        feet.push([area[side], area[(side + 1) % 4], b.wet(...b.over(u, v)) ? BANK : SLOPE]);
      }
      this.cells.set(k, { area, high: b.ground(x, y), feet });
    }
  }

  has(x: number, y: number): boolean {
    return this.b.inside(x, y) && this.cells.has(y * this.b.w + x);
  }

  /** How high the ground is at a place in or at the edge of such a cell, where it would be `low` without it. The same from both sides of an edge. */
  raise(x: number, y: number, at: Point, low: number): number {
    let [up, sum, all] = [1, 0, 0];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cell = this.has(x + i, y + j) && this.cells.get((y + j) * this.b.w + x + i);
      if (!cell) continue;
      for (const [a, z, wide] of cell.feet) up = Math.min(up, smooth(apart(at, a, z) / wide));
      const far = inside(at, cell.area) ? 0 : Math.min(...cell.area.map((a, k) => apart(at, a, cell.area[(k + 1) % 4])));
      const counts = Math.max(0, 1 - far / EVEN);
      sum += counts * cell.high;
      all += counts;
    }
    return all ? low + up * Math.max(0, sum / all - low) : low;
  }

  /** The same for any place, in the measures of the corners. */
  on(at: Point, low: number): number {
    if (!this.cells.size) return low;
    const [x, y] = [Math.floor(at[0] + this.b.w / 2), Math.floor(at[1] + this.b.h / 2)];
    // Corners are moved about, so it may belong to the next cell.
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (this.has(x + i, y + j) && inside(at, this.cells.get((y + j) * this.b.w + x + i)!.area)) return this.raise(x + i, y + j, at, low);
    }
    return low;
  }
}

/** A triangle in as many parts along every edge: the corners of each, as shares of its three. */
export const PIECES: [number[], number[], number[]][] = Array.from({ length: PARTS }, (_, i) => Array.from({ length: PARTS - i }, (_, j) => {
  const p = (u: number, v: number) => [1 - (u + v) / PARTS, u / PARTS, v / PARTS];
  const one: [number[], number[], number[]] = [p(i, j), p(i + 1, j), p(i, j + 1)];
  return i + j < PARTS - 1 ? [one, [p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)] as typeof one] : [one];
}).flat()).flat();

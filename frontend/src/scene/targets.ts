/** Everything one can click on besides the living: plants, water, and whatever they have made. */

import type { Vector3 } from "three";
import { type Block, LAYER, Veg } from "./block";
import type { Things } from "./made";
import { standing } from "./plants";

export interface Target {
  /** Its cell in the block. */
  cell: [x: number, y: number];
  /** Its middle, seen from the middle of the block, its foot, and how high and wide (from the middle) it is. */
  x: number;
  z: number;
  foot: number;
  tall: number;
  wide: number;
  /** Nothing but ground, or water. */
  flat?: boolean;
}

export interface Ray {
  from: Vector3;
  /** Of length 1. */
  way: Vector3;
}

type Ground = { heightAt(x: number, y: number): number };

/** How high and wide plants are when full-grown: about as they are drawn. */
const PLANTS: Record<number, [tall: number, wide: number]> = {
  [Veg.TREE]: [3, 0.6], [Veg.FRUIT_TREE]: [2.7, 0.95], [Veg.BUSH]: [0.65, 0.5], [Veg.BERRY]: [0.72, 0.52], [Veg.GRAIN]: [0.8, 0.5], [Veg.ROOTS]: [0.45, 0.4], [Veg.MUSHROOM]: [0.68, 0.45], [Veg.TOADSTOOL]: [0.55, 0.45],
};
const WALL = 1;

export function targets(b: Block, things: Things, ground: Ground): Target[] {
  const out: Target[] = [];
  const add = (cx: number, cy: number, tall: number, wide: number, x = cx + 0.5, y = cy + 0.5) =>
    void (b.inside(cx, cy) && out.push({ cell: [cx, cy], x: x - b.w / 2, z: y - b.h / 2, foot: ground.heightAt(x, y), tall, wide }));
  const made = new Set<string>();
  for (const [x, y] of things.shelters) add(x, y, 1.25, 0.6), made.add(`${x},${y}`);
  for (const [x, y, state] of things.houses ?? []) add(x, y, 0.6 + 1.2 * state, 0.62), made.add(`${x},${y}`);
  for (const [x, y] of [...things.campfires, ...(things.cold ?? [])]) add(x, y, 0.7, 0.45), made.add(`${x},${y}`);
  for (const [x, y, kind] of things.structures) add(x, y, kind === WALL ? 1.1 : 0.25, 0.55), made.add(`${x},${y}`);
  for (const [x, y] of things.spears) add(x, y, 0.15, 0.45);
  for (const [x, y] of things.lying ?? []) add(x, y, 0.3, 0.45);
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      if ((b.broken(x, y) > 0 || b.felled(x, y) > 0) && !PLANTS[b.veg(x, y)]) {
        const at = standing(b, x, y);
        add(x, y, 0.7, 0.4, at.x, at.y);
        continue;
      }
      const size = PLANTS[b.veg(x, y)];
      if (!size || b.wet(x, y) || made.has(`${x},${y}`)) continue;
      const tended = b.tended.has(`${x},${y}`);
      const grown = tended ? 0.6 : 0.4 + 0.6 * b.growth(x, y);
      const at = tended || b.veg(x, y) === Veg.GRAIN ? { x: x + 0.5, y: y + 0.5 } : standing(b, x, y);
      add(x, y, size[0] * grown, tended ? 0.5 : size[1] * (0.4 + 0.6 * grown), at.x, at.y);
    }
  }
  return out;
}

/** What one sees where one points: the first thing the line of sight comes close enough to. */
export function hit(all: readonly Target[], { from, way }: Ray): { target: Target; far: number } | null {
  let best: { target: Target; far: number } | null = null;
  const flat = way.x * way.x + way.z * way.z;
  for (const t of all) {
    const [ax, az] = [t.x - from.x, t.z - from.z];
    // Where the line passes closest to the upright middle of the thing, and how high it is there.
    const along = flat > 1e-9 ? (ax * way.x + az * way.z) / flat : 0;
    const up = Math.min(t.foot + t.tall, Math.max(t.foot, from.y + along * way.y));
    const far = ax * way.x + (up - from.y) * way.y + az * way.z;
    const away = Math.hypot(ax - far * way.x, up - from.y - far * way.y, az - far * way.z);
    // Round at the top: no wider there than it is high.
    if (away < Math.min(t.wide, 0.2 + t.tall) && (!best || far < best.far)) best = { target: t, far };
  }
  return best;
}

/** Where the line of sight meets the ground or the water, as a place in the block; null if it misses the block. */
export function landing(b: Block, ground: Ground, { from, way }: Ray): { x: number; y: number; far: number } | null {
  if (way.y >= 0) return null;
  const [high, low] = [(b.high - b.low) * LAYER + 3, -2]; // the lowest ground is at 0
  for (let far = (high - from.y) / way.y; far < (low - from.y) / way.y; far += 0.12) {
    const [x, y] = [from.x + way.x * far + b.w / 2, from.z + way.z * far + b.h / 2];
    if (!b.inside(Math.floor(x), Math.floor(y))) continue;
    const top = b.wet(Math.floor(x), Math.floor(y)) ? b.level(Math.floor(x), Math.floor(y)) : ground.heightAt(x, y);
    if (from.y + way.y * far <= top) return { x, y, far };
  }
  return null;
}

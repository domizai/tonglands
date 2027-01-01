/** A little fire for the style test, which runs without a simulation. The real one is in systems/fire.py. */

import { type Block, Veg } from "./block";
import type { Burning } from "./wildfire";

/** Steps for which it burns. */
const FUEL: Partial<Record<number, number>> = { [Veg.GRASS]: 26, [Veg.ROOTS]: 26, [Veg.MUSHROOM]: 26, [Veg.TOADSTOOL]: 26, [Veg.GRAIN]: 34, [Veg.BUSH]: 60, [Veg.BERRY]: 60, [Veg.TREE]: 130, [Veg.FRUIT_TREE]: 120 };
/** How readily it catches from a neighbour, in one step. */
const CATCH: Partial<Record<number, number>> = { [Veg.GRASS]: 0.028, [Veg.ROOTS]: 0.02, [Veg.MUSHROOM]: 0.02, [Veg.TOADSTOOL]: 0.02, [Veg.GRAIN]: 0.045, [Veg.BUSH]: 0.03, [Veg.BERRY]: 0.025, [Veg.TREE]: 0.028, [Veg.FRUIT_TREE]: 0.02 };

export class Tinder implements Burning {
  readonly w: number;
  readonly h: number;
  private readonly plants: Uint8Array;
  private readonly left: Float32Array;
  private readonly alight: Uint8Array;
  private readonly cinders: Float32Array;
  /** Something has burnt down since one last asked. */
  private changed = false;

  constructor(private readonly block: Block) {
    [this.w, this.h] = [block.w, block.h];
    const n = this.w * this.h;
    const each = (f: (x: number, y: number) => number) => Array.from({ length: n }, (_, k) => f(k % this.w, Math.floor(k / this.w)));
    this.plants = Uint8Array.from(each((x, y) => (block.wet(x, y) ? Veg.NONE : block.veg(x, y))));
    this.left = Float32Array.from(this.plants, (v) => (FUEL[v] ?? 0) * (0.7 + 0.6 * Math.random()));
    this.alight = new Uint8Array(n);
    this.cinders = new Float32Array(n);
  }

  veg = (x: number, y: number) => this.plants[y * this.w + x];
  burning = (x: number, y: number) => this.alight[y * this.w + x] > 0;
  ash = (x: number, y: number) => this.cinders[y * this.w + x];
  level = (x: number, y: number) => this.block.level(x, y);

  get burns(): boolean {
    return this.alight.some((v) => v > 0);
  }

  light(x: number, y: number): void {
    const k = Math.floor(y) * this.w + Math.floor(x);
    if (this.left[k] > 0) this.alight[k] = 1;
  }

  /** `wind`: it runs ahead faster where the wind blows to. */
  step(wind: { x: number; y: number }): void {
    const caught: number[] = [];
    for (let k = 0; k < this.alight.length; k++) {
      this.cinders[k] *= 0.9996;
      if (!this.alight[k]) continue;
      const [x, y] = [k % this.w, Math.floor(k / this.w)];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [i, j] = [x + dx, y + dy];
          if ((!dx && !dy) || i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
          const n = j * this.w + i;
          if (this.alight[n] || this.left[n] <= 0) continue;
          const along = (dx * wind.x + dy * wind.y) / Math.hypot(dx, dy);
          if (Math.random() < (CATCH[this.plants[n]] ?? 0) * Math.max(0.2, 1 + 1.3 * along)) caught.push(n);
        }
      }
      this.left[k] -= 1;
      if (this.left[k] > 0) continue;
      [this.alight[k], this.left[k], this.cinders[k], this.plants[k]] = [0, 0, 1, Veg.NONE];
      this.changed = true;
    }
    for (const n of caught) this.alight[n] = 1;
  }

  /** The block without what has burnt down, if anything has. */
  after(block: Block): Block | null {
    if (!this.changed) return null;
    this.changed = false;
    const veg = Uint8Array.from(this.plants, (_, k) => (this.cinders[k] > 0 ? Veg.NONE : block.veg(k % this.w, Math.floor(k / this.w))));
    return block.with({ veg, ash: Uint8Array.from(this.cinders, (v) => v * 255) });
  }
}

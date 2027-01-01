/** A rectangular piece of the world, ready to be built as a solid block. */

import { decodeFrame, type Frame } from "../net/frame";
import { ripeness } from "./ripe";

export const Mat = { NONE: 0, SOIL: 1, SAND: 2, CLAY: 3, STONE: 4, ORE: 5, FLINT: 6, PYRITE: 7, BEDROCK: 8 } as const;
export const Veg = { NONE: 0, GRASS: 1, BUSH: 2, TREE: 3, GRAIN: 4, BERRY: 5, FRUIT_TREE: 6, ROOTS: 7, MUSHROOM: 8, TOADSTOOL: 9 } as const;

export interface Side {
  /** Per cell along the edge: what the ground is made of, top layer first. */
  layers: number[][];
  groundwater: number[];
}

export interface Sides {
  north: Side;
  south: Side;
  west: Side;
  east: Side;
}

/** Water this deep is drawn; a thinner film is only wet grass. Once there, it stays until it is clearly
 *  shallower, or shores would flicker. */
const WET = 0.06;
const STAYS_WET = 0.04;
/** Thickness from which ice carries, as in Tonglands (systems/seasons.py). */
const CARRIES = 0.6;
const THICKEST = 2;
/** Height of one layer of ground, in cells. */
export const LAYER = 0.62;

export class Block {
  readonly w: number;
  readonly h: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly l: Frame["layers"];
  /** Heights are counted from here, so that the block sits around zero. */
  readonly low: number;
  readonly high: number;
  private readonly water: Uint8Array;
  /** Cells, as "x,y", where creatures have planted: things grow there in rows. */
  readonly tended = new Set<string>();
  /** Cells where something was built: no boulders or tufts there, which are only for show. */
  readonly built = new Set<string>();
  /** Cells where a tree burnt down a while ago: as long as ash lies there, a stump is seen. */
  readonly charred = new Set<string>();

  constructor(
    readonly frame: Frame,
    readonly sides: Sides,
    /** The same piece as it was before, if there is one. */
    before?: Block,
  ) {
    this.w = frame.header.cols;
    this.h = frame.header.rows;
    this.x0 = frame.header.x;
    this.y0 = frame.header.y;
    this.l = frame.layers;
    this.low = Infinity;
    this.high = -Infinity;
    for (const v of this.l.elev16) {
      this.low = Math.min(this.low, v);
      this.high = Math.max(this.high, v);
    }
    if (before) [this.low, this.high] = [before.low, before.high]; // a new ditch mustn't lift the whole world
    this.water = Uint8Array.from(this.l.water16, (v, i) => Number(v > (before?.water[i] ? STAYS_WET : WET)));
    if (before && before.w === this.w && before.h === this.h && this.l.ash) {
      for (let k = 0; k < this.l.veg.length; k++) {
        if (this.l.ash[k] < 40 || this.l.veg[k] !== Veg.NONE) continue;
        const cell = `${k % this.w},${Math.floor(k / this.w)}`;
        if (before.charred.has(cell) || before.l.veg[k] === Veg.TREE || before.l.veg[k] === Veg.FRUIT_TREE) this.charred.add(cell);
      }
    }
  }

  static async load(name: string): Promise<Block> {
    const [frame, sides] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}samples/${name}.bin`).then((r) => r.arrayBuffer()),
      fetch(`${import.meta.env.BASE_URL}samples/${name}.json`).then((r) => r.json()),
    ]);
    return new Block(decodeFrame(frame), sides as Sides);
  }

  private at(layer: string, x: number, y: number): number {
    const cx = Math.max(0, Math.min(this.w - 1, x));
    const cy = Math.max(0, Math.min(this.h - 1, y));
    return this.l[layer][cy * this.w + cx];
  }

  /** Where its north-west corner is in the world. */
  get from(): [number, number] {
    return [this.x0, this.y0];
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  veg(x: number, y: number): number {
    return this.at("veg", x, y);
  }
  surface(x: number, y: number): number {
    return this.at("surface", x, y);
  }
  growth(x: number, y: number): number {
    return this.at("growth", x, y) / 255;
  }
  /** Units of food on a plant. */
  food(x: number, y: number): number {
    return (this.at("food", x, y) / 255) * 2;
  }
  moisture(x: number, y: number): number {
    return this.at("moisture", x, y) / 255;
  }
  /** Older versions and the still pieces don't tell of fire. */
  burning(x: number, y: number): boolean {
    return this.l.burning !== undefined && this.at("burning", x, y) > 0;
  }
  /** Where the monster has broken a tree: 1 just now, 0 once nothing is left of its stump. */
  broken(x: number, y: number): number {
    return this.l.broken === undefined ? 0 : this.at("broken", x, y) / 255;
  }
  /** The same where somebody has felled one. */
  felled(x: number, y: number): number {
    return this.l.felled === undefined ? 0 : this.at("felled", x, y) / 255;
  }
  ash(x: number, y: number): number {
    return this.l.ash === undefined ? 0 : this.at("ash", x, y) / 255;
  }
  /** Winter, each 0 to 1: how high snow lies, how thick the ice on the water is (1: it carries), and how much of their leaves
   *  those plants have that lose them. Older versions and the still pieces know none. */
  snow(x: number, y: number): number {
    return this.l.snow === undefined ? 0 : this.at("snow", x, y) / 255;
  }
  ice(x: number, y: number): number {
    return this.l.ice === undefined ? 0 : Math.min(1, ((this.at("ice", x, y) / 255) * THICKEST) / CARRIES);
  }
  leaf(x: number, y: number): number {
    return this.l.leaves === undefined ? 1 : this.at("leaves", x, y) / 255;
  }
  /** In °C, or null if it isn't known. */
  warmth(x: number, y: number): number | null {
    return this.l.temperature === undefined ? null : (this.at("temperature", x, y) / 255) * 60 - 20;
  }
  /** Leaves turn yellow and fall; otherwise they are coming. */
  autumn = false;
  /** It is a whole world, which goes on at the other side: its opposite edges have to fit together. */
  round = false;
  /** A cell or a corner beyond the edge: the one it is at the other side. */
  over(x: number, y: number): [number, number] {
    return this.round ? [((x % this.w) + this.w) % this.w, ((y % this.h) + this.h) % this.h] : [x, y];
  }
  /** Whether this is the bed of a river. Older versions and the still pieces don't tell. */
  bed(x: number, y: number): boolean {
    return this.l.river !== undefined && this.at("river", x, y) > 0;
  }
  /** The same piece with other values in some of its layers. */
  with(layers: Frame["layers"]): Block {
    const b = new Block({ header: this.frame.header, layers: { ...this.l, ...layers } }, this.sides, this);
    for (const cell of this.tended) if (b.veg(...(cell.split(",").map(Number) as [number, number])) !== Veg.NONE) b.tended.add(cell);
    for (const cell of this.built) b.built.add(cell);
    [b.autumn, b.round] = [this.autumn, this.round];
    return b;
  }
  depth(x: number, y: number): number {
    return this.at("water16", x, y);
  }
  wet(x: number, y: number): boolean {
    return this.inside(x, y) && this.water[y * this.w + x] === 1;
  }
  /** Height of the ground, in cells. */
  ground(x: number, y: number): number {
    return (this.at("elev16", x, y) - this.low) * LAYER;
  }
  /** Height of the water's surface, in cells. */
  level(x: number, y: number): number {
    return this.ground(x, y) + this.depth(x, y) * LAYER;
  }

  /** What looks different from another state of the same piece, enough to draw it anew. */
  changes(old: Block): { land: boolean; plants: boolean } {
    const [a, b] = [this.l, old.l];
    let land = false;
    let plants = false;
    const other = (p: Set<string>, q: Set<string>) => p.size !== q.size || [...p].some((cell) => !q.has(cell));
    if (other(this.tended, old.tended)) land = plants = true;
    if (other(this.built, old.built)) plants = true;
    // In steps: every time, all plants are put up anew.
    const step = (v: number) => (v > 0 && v < 255 ? 1 + Math.floor(v / 32) : v);
    if (a.leaves && b.leaves && (this.autumn !== old.autumn && a.leaves.some((v) => v < 255))) plants = true;
    for (let i = 0; i < a.veg.length && !(land && plants); i++) {
      if (a.veg[i] !== b.veg[i]) land = plants = true;
      if (this.water[i] !== old.water[i] || Math.abs(a.elev16[i] - b.elev16[i]) > 0.02 || a.surface[i] !== b.surface[i]) land = plants = true;
      if (this.water[i] && Math.abs(a.water16[i] - b.water16[i]) > 0.04) land = true;
      if (Math.abs(a.moisture[i] - b.moisture[i]) > 30) land = true;
      if (Math.abs(a.growth[i] - b.growth[i]) > 18 || a.food[i] > 25 !== b.food[i] > 25) plants = true;
      if (a.veg[i] === Veg.GRAIN) {
        const [x, y] = [i % this.w, Math.floor(i / this.w)];
        if (ripeness(this, x, y) !== ripeness(old, x, y)) [plants, land] = [true, land || !this.tended.has(`${x},${y}`)]; // the ground under wild grain turns as well
      }
      if (a.leaves && b.leaves && a.leaves[i] !== b.leaves[i] && step(a.leaves[i]) !== step(b.leaves[i])) plants = true;
    }
    return { land, plants };
  }

  /** A number from 0 to 1 that always belongs to this place in the world, however the block is cut. */
  random(x: number, y: number, salt = 0): number {
    let n = Math.imul(x + this.x0 + 4096, 374761393) + Math.imul(y + this.y0 + 4096, 668265263) + Math.imul(salt + 1, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  /** Soft patches a few cells wide, 0 to 1: for shades of green and the like. */
  patches(x: number, y: number, size = 5, salt = 50): number {
    const gx = Math.floor((x + this.x0) / size);
    const gy = Math.floor((y + this.y0) / size);
    const fx = (x + this.x0) / size - gx;
    const fy = (y + this.y0) / size - gy;
    const corner = (i: number, j: number) => this.random(gx + i - this.x0, gy + j - this.y0, salt);
    const s = (t: number) => t * t * (3 - 2 * t);
    const top = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * s(fx);
    const low = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * s(fx);
    return top + (low - top) * s(fy);
  }
}

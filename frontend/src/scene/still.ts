/** A made-up meadow for the style test, with everything on it that creatures make and carry. */

import type { Frame } from "../net/frame";
import { Block, Mat, type Side, Veg } from "./block";
import type { Doing, Life, Mood } from "./creature";
import type { Load } from "./loads";
import { BRIDGE, cleared, type Things, WALL } from "./made";

const [W, H] = [24, 18];
const STREAM = [11, 12]; // columns
const DITCH = 3; // row
const FIELD = { x0: 15, x1: 19, y0: 5, y1: 8 };

export interface Actor {
  x: number;
  y: number;
  /** The place it looks at; without one, the viewer. */
  to?: [number, number];
  load?: Load;
  mood?: Mood;
  doing?: Doing;
  /** It calls for help. */
  calls?: boolean;
  life?: Life;
}

/** The first one is the one to go close to. */
export const CAST: Actor[] = [
  { x: 6.5, y: 10.4, load: { wood: 8, spears: 1, food: "fruit" }, mood: "happy" },
  { x: 3.5, y: 6.5, doing: "sleeping", life: { old: 0.7 } },
  { x: 8.5, y: 8.5, to: [6.5, 8.5], load: { food: "meat" }, life: { grown: 0.55 } },
  { x: 4.5, y: 9.5, to: [6.5, 8.5], load: { spears: 2, pot: "wet" }, life: { build: [1.7, 1.2, 1], coat: { hue: 0.6, light: 0.4 } } },
  { x: 12.0, y: 12.5, load: { wood: 3, axe: true } },
  { x: 10.4, y: 6.5, to: [12, 6.7], load: { rod: true }, mood: "happy", life: { build: [1, 1.3, 1] } },
  { x: 9.5, y: 14.5, load: { food: "fish" }, mood: "happy", life: { grown: 0.2 } },
  { x: 14.5, y: 10.5, load: { pot: "done" }, life: { build: [0.9, 1.5, 0.8] } },
  { x: 17.5, y: 11.5, load: { food: "pink mushrooms" }, life: { coat: { hue: 0.76, light: 0.45 } } },
  { x: 7.5, y: 12.5, calls: true, mood: "hungry", life: { build: [0.8, 0.8, 1] } },
  { x: 20.5, y: 9.5, load: { food: "roots", wood: 5 } },
  { x: 16.5, y: 15.2, load: { pickaxe: true, stone: 4 }, life: { build: [1.4, 1, 1], coat: { hue: 0.33, light: 0.5 } } },
  { x: 14.5, y: 13.5, to: [20.5, 11.5], load: { bow: true, arrows: 6 }, mood: "happy", life: { coat: { hue: 0.05, light: 0.7 } } },
];

/** The field is moist beside the ditch and dry further away. */
const moist = (y: number) => Math.max(0, 1 - (y - FIELD.y0) / 3.2);

const layers = [Mat.SOIL, Mat.SOIL, Mat.CLAY, Mat.STONE, Mat.STONE];

export function meadow(): Block {
  const n = W * H;
  const l = {
    surface: new Uint8Array(n).fill(Mat.SOIL), veg: new Uint8Array(n).fill(Veg.GRASS), growth: new Uint8Array(n).fill(220), food: new Uint8Array(n),
    moisture: new Uint8Array(n).fill(150), elev16: new Float32Array(n), water16: new Float32Array(n), felled: new Uint8Array(n),
  };
  // Two stumps, and one that has sprouted again.
  for (const [x, y] of [[19, 14], [3, 10], [2, 12]]) l.felled[y * W + x] = 255;
  const set = (x: number, y: number, veg: number, food = 0) => void ([l.veg[y * W + x], l.food[y * W + x]] = [veg, food]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      l.elev16[k] = 30 + 0.12 * Math.sin(x * 0.7 + y * 0.3) + 0.1 * Math.cos(y * 0.8) + Math.max(0, 5 - x - y * 0.5) * 0.22 - y * 0.012;
      if (STREAM.includes(x)) [l.elev16[k], l.water16[k], l.veg[k]] = [28.9 - y * 0.03, 0.7, Veg.NONE];
      if (y === DITCH && x > 12 && x < 21) [l.elev16[k], l.water16[k], l.veg[k]] = [29.15 - (x > 18 ? -0.1 : 0), x < 19 ? 0.32 : 0, Veg.NONE];
    }
  }
  for (let y = FIELD.y0; y <= FIELD.y1; y++) for (let x = FIELD.x0; x <= FIELD.x1; x++) {
    set(x, y, Veg.GRAIN, 200);
    l.moisture[y * W + x] = moist(y) * 255;
  }
  for (const [x, y] of [[21, 13], [22, 13], [21, 14], [22, 14], [20, 14], [22, 15], [21, 15]]) set(x, y, Veg.GRAIN, 200);
  for (const [x, y] of [[0, 0], [2, 0], [0, 3], [1, 1], [22, 0], [0, 12], [23, 5]]) set(x, y, Veg.TREE);
  set(2, 12, Veg.TREE), (l.growth[12 * W + 2] = 12);
  for (const [x, y] of [[4, 0], [16, 1]]) set(x, y, Veg.FRUIT_TREE, 200);
  for (const [x, y] of [[1, 15], [17, 13], [14, 14]]) set(x, y, Veg.BERRY, 200);
  for (const [x, y] of [[8, 1], [22, 10], [3, 15], [13, 1]]) set(x, y, Veg.BUSH);
  for (const [x, y] of [[18, 15], [19, 11]]) set(x, y, Veg.ROOTS);
  for (const [x, y] of [[2, 14], [3, 13], [16, 14], [1, 11]]) set(x, y, Veg.MUSHROOM, 150);
  for (const [x, y] of [[4, 12], [18, 13], [5, 16], [21, 11]]) set(x, y, Veg.TOADSTOOL, 150);
  for (const [x, y] of [[19, 2], [20, 2], [20, 3]]) set(x, y, Veg.NONE), (l.surface[y * W + x] = Mat.ORE);

  for (const [x, y] of [[10, 14], [10, 15], [10, 16], [9, 15], [13, 15], [13, 16], [14, 16]]) set(x, y, Veg.NONE), (l.surface[y * W + x] = Mat.CLAY);

  const side = (count: number): Side => ({ layers: Array.from({ length: count }, () => layers), groundwater: Array(count).fill(0) });
  const frame: Frame = { header: { x: 0, y: 0, w: W, h: H, cols: W, rows: H, layers: [] }, layers: l };
  const block = new Block(frame, { north: side(W), south: side(W), west: side(H), east: side(H) });
  for (let y = FIELD.y0; y <= FIELD.y1; y++) for (let x = FIELD.x0; x <= FIELD.x1; x++) block.tended.add(`${x},${y}`);
  for (const cell of cleared(things(1, 4))) block.built.add(cell);
  return block;
}

/** A rocky hillside: bare stone with grass around it, some of it steep, and a brook that runs along it. */
export function hillside(): Block {
  const [w, h] = [22, 20];
  const n = w * h;
  const each = (f: (x: number, y: number) => number) => Array.from({ length: n }, (_, k) => f(k % w, Math.floor(k / w)));
  const brook = (x: number, y: number) => Math.abs(y - 15.5 - 1.1 * Math.sin(x * 0.45)) < 1.2;
  const stone = (x: number, y: number) => !brook(x, y) && Math.hypot((x - 10.5) * 0.85, y - 9.5) + 1.3 * Math.sin(x * 1.3 + y * 0.7) < 7.2;
  const side = (count: number): Side => ({ layers: Array.from({ length: count }, () => layers), groundwater: Array(count).fill(0) });
  const l = {
    surface: Uint8Array.from(each((x, y) => (stone(x, y) ? Mat.STONE : Mat.SOIL))),
    veg: Uint8Array.from(each((x, y) => (stone(x, y) || brook(x, y) ? Veg.NONE : (x * 7 + y * 5) % 17 === 0 ? Veg.BUSH : (x * 5 + y * 11) % 37 === 0 ? Veg.TREE : Veg.GRASS))),
    growth: new Uint8Array(n).fill(220), food: new Uint8Array(n), moisture: new Uint8Array(n).fill(150),
    elev16: Float32Array.from(each((x, y) => (brook(x, y) ? 28.6 : 29.4 + 2.6 * Math.max(0, 1 - Math.hypot(x - 7, y - 4) / 9) + 0.12 * Math.sin(x * 0.9 + y * 0.4)))),
    water16: Float32Array.from(each((x, y) => (brook(x, y) ? 0.6 : 0))),
  };
  return new Block({ header: { x: 0, y: 0, w, h, cols: w, rows: h, layers: [] }, layers: l }, { north: side(w), south: side(w), west: side(h), east: side(h) });
}

/** A large lake with an island, deep in the middle: on much water one sees whether its waves repeat. */
/** `slope`: how much deeper it gets with every cell from the shore, where it is `least` deep. */
export function lake(slope = 0.2, least = 0.25): Block {
  const [w, h] = [64, 64];
  const n = w * h;
  /** How far inside the shore, in cells; less than nothing on land. */
  const inside = (x: number, y: number) => {
    const way = Math.atan2(y - 32, x - 32);
    const shore = 27 + 2.2 * Math.sin(way * 3 + 0.6) + 1.3 * Math.sin(way * 7);
    return Math.min(shore - Math.hypot(x - 32, y - 32), Math.hypot(x - 43, y - 24) - 4.2 - 0.7 * Math.sin(3 * Math.atan2(y - 24, x - 43)));
  };
  const each = (f: (x: number, y: number) => number) => Array.from({ length: n }, (_, k) => f(k % w, Math.floor(k / w)));
  const deep = (x: number, y: number) => Math.min(2.4, least + slope * inside(x, y));
  const side = (count: number): Side => ({ layers: Array.from({ length: count }, () => layers), groundwater: Array(count).fill(0) });
  const l = {
    surface: new Uint8Array(n).fill(Mat.SOIL),
    veg: Uint8Array.from(each((x, y) => (inside(x, y) > 0 ? Veg.NONE : (x * 5 + y * 11) % 19 === 0 ? Veg.TREE : (x * 7 + y * 5) % 23 === 0 ? Veg.BUSH : Veg.GRASS))),
    growth: new Uint8Array(n).fill(220), food: new Uint8Array(n), moisture: new Uint8Array(n).fill(150),
    elev16: Float32Array.from(each((x, y) => (inside(x, y) > 0 ? 29.7 - deep(x, y) : 30 + 0.1 * Math.sin(x * 0.7 + y * 0.3)))),
    water16: Float32Array.from(each((x, y) => (inside(x, y) > 0 ? deep(x, y) : 0))),
  };
  return new Block({ header: { x: 0, y: 0, w, h, cols: w, rows: h, layers: [] }, layers: l }, { north: side(w), south: side(w), west: side(h), east: side(h) });
}

/** Open ground on which deer and wolves are shown: bare in the middle, so that grass hides nothing. */
export function paddock(): Block {
  const [w, h] = [20, 20];
  const n = w * h;
  const bare = (x: number, y: number) => {
    // Across the picture, as one sees it at first.
    const [across, along] = [(x - y) / Math.SQRT2, (x + y - 19) / Math.SQRT2];
    return Math.abs(across) < 7.6 && Math.abs(along) < 3.6;
  };
  const each = (f: (x: number, y: number) => number) => Array.from({ length: n }, (_, k) => f(k % w, Math.floor(k / w)));
  const side = (count: number): Side => ({ layers: Array.from({ length: count }, () => layers), groundwater: Array(count).fill(0) });
  const l = {
    surface: Uint8Array.from(each((x, y) => (bare(x, y) ? Mat.SAND : Mat.SOIL))),
    veg: Uint8Array.from(each((x, y) => (bare(x, y) ? Veg.NONE : (x * 7 + y * 5) % 23 === 0 ? Veg.BUSH : Veg.GRASS))),
    growth: new Uint8Array(n).fill(220), food: new Uint8Array(n), moisture: new Uint8Array(n).fill(150),
    elev16: Float32Array.from(each((x, y) => 30 + 0.03 * Math.sin(x * 0.7 + y * 0.3))), water16: new Float32Array(n),
  };
  return new Block({ header: { x: 0, y: 0, w, h, cols: w, rows: h, layers: [] }, layers: l }, { north: side(w), south: side(w), west: side(h), east: side(h) });
}

/** Grain from young to ripe, from left to right: wild at the back, sown by hand in front. */
export function fields(): Block {
  const [w, h] = [28, 28];
  const n = w * h;
  const at = (x: number, y: number) => {
    for (let stage = 0; stage < 5; stage++) for (const sown of [false, true]) {
      const [cx, cy] = [(sown ? 15 : 11) + 3 * (stage - 2), (sown ? 15 : 11) - 3 * (stage - 2)];
      if (Math.abs(x - cx) < 1.5 && Math.abs(y - cy) < 1.5) return { stage, sown };
    }
    return null;
  };
  const each = (f: (x: number, y: number) => number) => Array.from({ length: n }, (_, k) => f(k % w, Math.floor(k / w)));
  const side = (count: number): Side => ({ layers: Array.from({ length: count }, () => layers), groundwater: Array(count).fill(0) });
  const l = {
    surface: new Uint8Array(n).fill(Mat.SOIL), veg: Uint8Array.from(each((x, y) => (at(x, y) ? Veg.GRAIN : Veg.GRASS))),
    growth: Uint8Array.from(each((x, y) => (at(x, y)?.stage === 0 ? 110 : 255))), food: Uint8Array.from(each((x, y) => [0, 0, 38, 77, 128][at(x, y)?.stage ?? 0])),
    moisture: new Uint8Array(n).fill(150), elev16: Float32Array.from(each((x, y) => 30 + 0.05 * Math.sin(x * 0.7 + y * 0.3))), water16: new Float32Array(n),
  };
  const block = new Block({ header: { x: 0, y: 0, w, h, cols: w, rows: h, layers: [] }, layers: l }, { north: side(w), south: side(w), west: side(h), east: side(h) });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)?.sown) block.tended.add(`${x},${y}`);
  return block;
}

/** Where one can hide: on the left a ridge of rock that hides whoever stands behind it, on the right a few trees. Behind the ridge its outline shows, and the trees turn see-through. */
export function thicket(): Block {
  const [w, h] = [20, 20];
  const n = w * h;
  const each = (f: (across: number, along: number, x: number, y: number) => number) => Array.from({ length: n }, (_, k) => {
    const [x, y] = [k % w, Math.floor(k / w)];
    return f((x - y) / Math.SQRT2, (x + y - 19) / Math.SQRT2, x, y);
  });
  const ridge = (across: number, along: number) => across > -6.4 && across < -0.6 && along > 1.1 && along < 3.4;
  const side = (count: number): Side => ({ layers: Array.from({ length: count }, () => layers), groundwater: Array(count).fill(0) });
  const l = {
    surface: Uint8Array.from(each((a, b) => (ridge(a, b) ? Mat.STONE : Mat.SOIL))),
    veg: Uint8Array.from(each((a, b, x, y) => (ridge(a, b) ? Veg.NONE : a > 0.4 && a < 3.4 && b > 1 && b < 2.9 && (x + y) % 2 ? Veg.TREE : (x * 7 + y * 5) % 41 === 0 ? Veg.BUSH : Veg.GRASS))),
    growth: new Uint8Array(n).fill(220), food: new Uint8Array(n), moisture: new Uint8Array(n).fill(150),
    elev16: Float32Array.from(each((a, b, x, y) => 30 + 0.03 * Math.sin(x * 0.7 + y * 0.3) + (ridge(a, b) ? 4.6 + 0.5 * Math.sin(a * 1.9) : 0))), water16: new Float32Array(n),
  };
  return new Block({ header: { x: 0, y: 0, w, h, cols: w, rows: h, layers: [] }, layers: l }, { north: side(w), south: side(w), west: side(h), east: side(h) });
}

/** `state`: how well everything is kept, 0 to 1. `wood`: pieces on the fire. `wet`: how wet it is; at 1 it is out. */
export function things(state: number, wood: number, wet = 0): Things {
  const walls = [...Array.from({ length: 7 }, (_, i) => [2 + i, 3]), ...Array.from({ length: 5 }, (_, i) => [1, 4 + i]), [1, 3], [9, 3], [9, 4]];
  const soil: Things["soil"] = [];
  for (let y = FIELD.y0; y <= FIELD.y1; y++) for (let x = FIELD.x0; x <= FIELD.x1; x++) soil.push([x, y, moist(y)]);
  return {
    campfires: wet < 1 ? [[6, 8, wood * 200, wet]] : [],
    cold: wet < 1 ? [] : [[6, 8, wood * 200]],
    shelters: [[3, 6, state], [6, 5, state * 0.45]],
    structures: [...walls.map(([x, y]): [number, number, number, number] => [x, y, WALL, state]), ...STREAM.map((x): [number, number, number, number] => [x, 12, BRIDGE, state])],
    spears: [[14, 12]],
    lying: [[13, 14, "bow"], [16, 12, "arrows"], [8, 14, "axe"], [6, 14, "metal"], [7, 15, "wood"], [9, 15, "berries"], [5, 15, "grain seeds"], [4, 6, "pot"], [4, 7, "pot"], [2, 7, "empty pot"], [9, 16, "clay"], [11, 15, "stone"], [15, 16, "pickaxe"]],
    soil,
  };
}

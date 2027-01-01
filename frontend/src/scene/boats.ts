/** Rowboats, each just large enough for one: planks that overlap, a light rail around the top, a bench, and two oars. Its keel at zero,
 *  its bow towards positive z, in cells before it is drawn as large as SIZE says. */

import { BoxGeometry, BufferAttribute, BufferGeometry, type Color, Group, Mesh, type Material } from "three";
import * as palette from "./palette";
import { merge, pole, tint } from "./shapes";

const { made: c } = palette;
type P = [number, number, number];

/** How long and how wide it is, and how high its sides are in the middle. */
export const BOAT = { long: 1.42, wide: 0.92, high: 0.46 };
/** How large it is in the world. */
export const SIZE = 0.85;
/** How deep it lies in the water, and the boards one stands on: a little above that, or one would see water inside. */
export const DRAUGHT = 0.1;
const FLOOR = 0.185;
/** Where one sits: so far from the middle towards the bow, and how high. */
export const BENCH = { z: 0.1, y: 0.36 };

const STATIONS = 10;
/** Edges of the planks: how far up the side, and how wide it is there. */
const EDGES = [[0, 0.46], [0.32, 0.8], [0.66, 0.95], [1, 1.02]] as const;
const LAP = 0.016; // so far a plank stands out over the one below

/** Along the boat, from stern (0) to bow (1): how wide, how high the rail and how deep the keel. */
const half = (t: number) => (BOAT.wide / 2) * (t < 0.42 ? 0.66 + 0.34 * Math.sin((t / 0.42) * (Math.PI / 2)) : Math.max(0, Math.cos(((t - 0.42) / 0.58) * (Math.PI / 2))) ** 0.72);
const rail = (t: number) => BOAT.high + 0.15 * t ** 3 + 0.05 * (1 - t) ** 2;
const keel = (t: number) => 0.2 * t ** 5 + 0.04 * (1 - t) ** 3;
/** How wide a side is so far up. */
const broad = (up: number) => {
  const i = Math.max(1, EDGES.findIndex(([at]) => at >= up));
  const [[a, wa], [b, wb]] = [EDGES[i - 1], EDGES[i]];
  return wa + ((wb - wa) * (up - a)) / (b - a);
};
/** A point of a side; bow and stern lean outwards. */
function side(t: number, up: number, s: number, out = 0): P {
  const w = half(t) * broad(up);
  return [s * Math.max(0, w + (w > 0.02 ? out : 0)), keel(t) + (rail(t) - keel(t)) * up, (t - 0.46) * BOAT.long + up * (0.11 * t ** 4 - 0.05 * (1 - t) ** 4)];
}

/** Faces of four corners each, or three. */
function faces(all: P[][], color: Color): BufferGeometry {
  const at = all.flatMap((q) => (q.length === 3 ? [q] : [[q[0], q[1], q[2]], [q[0], q[2], q[3]]])).flat(2);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  return tint(g, color);
}
const board = (w: number, h: number, d: number, at: P, color: Color) => tint(new BoxGeometry(w, h, d).translate(...at), color, color.clone().multiplyScalar(0.86));
const steps = Array.from({ length: STATIONS }, (_, i) => [i / STATIONS, (i + 1) / STATIONS] as const);

/** How far it is from the middle to the planks inside, so high and so far towards the bow. The hull has flat faces: it is narrower than its curve. */
export function room(y: number, z: number): number {
  const t = z / BOAT.long + 0.46;
  const [from, to] = [Math.floor(t * STATIONS) / STATIONS, Math.ceil(t * STATIONS) / STATIONS];
  const at = (s: number) => half(s) * broad(Math.max(0, Math.min(1, (y - keel(s)) / (rail(s) - keel(s)))));
  return (from === to ? at(from) : at(from) + ((at(to) - at(from)) * (t - from)) / (to - from)) - 0.05;
}

export function hull(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const inner = c.boards[1].clone().multiplyScalar(0.8);
  /** How far up the side the floor is. */
  const floor = (t: number) => Math.max(0.04, (FLOOR - keel(t)) / (rail(t) - keel(t)));
  for (const s of [1, -1]) {
    // The planks, each in a tone of its own, and the narrow step under each.
    for (let k = 0; k < EDGES.length - 1; k++) {
      const [low, high] = [EDGES[k][0], EDGES[k + 1][0]];
      parts.push(faces(steps.map(([a, b]) => [side(a, low, s, k ? LAP : 0), side(b, low, s, k ? LAP : 0), side(b, high, s), side(a, high, s)]), [c.boards[3], c.boards[1], c.boards[0]][k]));
      if (k) parts.push(faces(steps.map(([a, b]) => [side(a, low, s), side(b, low, s), side(b, low, s, LAP), side(a, low, s, LAP)]), c.log));
    }
    parts.push(faces(steps.map(([a, b]) => [side(a, 0, 0), side(b, 0, 0), side(b, 0, s), side(a, 0, s)]), c.log));
    // Inside: the sides down to the floor, a few ribs, and half of the floor.
    parts.push(faces(steps.map(([a, b]) => [side(a, floor(a), s, -0.03), side(b, floor(b), s, -0.03), side(b, 1, s, -0.03), side(a, 1, s, -0.03)]), inner));
    for (const t of [0.2, 0.62, 0.8]) parts.push(pole(side(t, floor(t), s, -0.035), side(t, 0.97, s, -0.035), 0.016, c.boards[0], 4));
    parts.push(faces(steps.map(([a, b]) => [side(a, floor(a), 0), side(b, floor(b), 0), side(b, floor(b), s, -0.03), side(a, floor(a), s, -0.03)]), c.boards[3]));
    // The rail, and what an oar lies in.
    for (const [a, b] of steps) parts.push(pole(side(a, 1, s, 0.004), side(b, 1, s, 0.004), 0.037, c.rim, 6));
    const lock = LOCK(s);
    for (const d of [-0.034, 0.034]) parts.push(pole([lock[0], lock[1] - 0.05, lock[2] + d], [lock[0], lock[1] + 0.035, lock[2] + d * 1.25], 0.013, c.log, 4));
  }
  // The stern: boards from one side to the other, a post in the middle, and the rail across.
  const across = (a: number, b: number, z: number) => [side(0, a, -1), side(0, a, 1), side(0, b, 1), side(0, b, -1)].map(([x, y, d]): P => [x, y, d + z]);
  for (let k = 0; k < EDGES.length - 1; k++) for (const z of [0, 0.035]) parts.push(faces([across(EDGES[k][0], EDGES[k + 1][0], z)], z ? inner : [c.boards[1], c.boards[0], c.boards[2]][k]));
  const [low, top] = [side(0, 0, 0), side(0, 1, 0)];
  parts.push(pole([0, low[1] + 0.02, low[2] - 0.012], [0, top[1] + 0.02, top[2] - 0.012], 0.03, c.rim, 4));
  parts.push(pole(side(0, 1, -1, 0.03), side(0, 1, 1, 0.03), 0.037, c.rim, 6));
  // The bow: a post that ends in a small block.
  const stem = [0, 0.35, 0.7, 1].map((up) => side(1, up, 0));
  for (let i = 1; i < stem.length; i++) parts.push(pole(stem[i - 1], stem[i], 0.03, c.rim, 5));
  parts.push(board(0.085, 0.085, 0.085, [0, stem[3][1] + 0.035, stem[3][2] - 0.005], c.rim));
  // Benches.
  const bench = (y: number, z: number, deep: number) => {
    parts.push(board(2 * room(y - 0.04, z + deep / 2), 0.035, deep, [0, y - 0.018, z], c.cut));
  };
  bench(BENCH.y, BENCH.z, 0.17);
  bench(0.33, -0.42, 0.15);
  return merge(parts);
}

/** Where the oars turn: on the rail, towards the stern, which is in front of whoever rows. */
export const LOCK = (s: number): P => {
  const [x, y, z] = side(0.37, 1, s, 0.012);
  return [x, y + 0.05, z];
};
/** From its handle to where it turns, and from there to the tip of the blade. */
const OAR = { inside: 0.36, outside: 0.78 };

/** Lying along x, its blade outside, turning around zero. */
export function oar(): BufferGeometry {
  const { inside, outside } = OAR;
  return merge([
    pole([-inside, 0, 0], [outside - 0.2, 0, 0], 0.02, c.pole, 5),
    pole([-inside - 0.01, 0, 0], [-inside + 0.13, 0, 0], 0.027, c.cut, 5),
    faces([1, -1].flatMap((s): P[][] => {
      // A blade that gets wider towards its end, with rounded corners.
      const edge: P[] = [[outside - 0.27, 0.018, 0], [outside - 0.13, 0.058, 0], [outside - 0.02, 0.058, 0], [outside, 0.03, 0], [outside, -0.03, 0], [outside - 0.02, -0.058, 0], [outside - 0.13, -0.058, 0], [outside - 0.27, -0.018, 0]];
      const middle: P = [outside - 0.12, 0, s * 0.017];
      return edge.map((p, i) => (s > 0 ? [middle, p, edge[(i + 1) % edge.length]] : [middle, edge[(i + 1) % edge.length], p]));
    }), c.cut),
  ]);
}

/** How the oars are held in a stroke: `turn` from the bow (less than 0) to the stern, and how far they point down. In the first half of it the blades
 *  are in the water. */
export const stroke = (phase: number): { turn: number; down: number } => ({ turn: -0.5 * Math.cos(phase), down: 0.49 + 0.17 * Math.sin(phase) });

let shapes: { hull: BufferGeometry; oar: BufferGeometry } | undefined;

export class Boat {
  readonly group = new Group();
  private readonly oars: Mesh[];

  constructor(material: Material) {
    shapes ??= { hull: hull(), oar: oar() };
    const body = new Mesh(shapes.hull, material);
    this.oars = [1, -1].map(() => new Mesh(shapes!.oar, material));
    for (const m of [body, ...this.oars]) m.castShadow = m.receiveShadow = true;
    for (const m of this.oars) m.rotation.order = "YZX";
    this.group.rotation.order = "YXZ";
    this.group.scale.setScalar(SIZE);
    this.group.add(body, ...this.oars);
    this.row(null);
  }

  /** So far into a stroke, or null: the oars lie in the boat. */
  row(phase: number | null): void {
    this.oars.forEach((m, i) => {
      const s = i ? -1 : 1;
      if (phase === null) {
        // The blades towards the bow, close together, where it gets narrow.
        m.position.set(s * 0.15, BENCH.y + 0.045 + i * 0.012, -0.2);
        m.rotation.set(Math.PI / 2, -Math.PI / 2 - s * 0.13, 0.06);
        return;
      }
      const { turn, down } = stroke(phase);
      m.position.set(...LOCK(s));
      m.rotation.set(0, s > 0 ? turn : Math.PI - turn, -down);
    });
  }
}

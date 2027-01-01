/** The kinds of shelters. All are the same ridge of poles, open in front (towards positive z) and at the back; what is laid on its two slanted sides differs. The simulation
 *  knows only one kind; which one is drawn is a matter of chance.
 *
 *  `state`, 0 to 1: how complete one is. Every piece has a share from which on it is there: so it grows piece by piece from the
 *  frame up to the top, and loses them the other way round. */

import { BoxGeometry, BufferAttribute, BufferGeometry, type Color, Matrix4, Vector3 } from "three";
import * as palette from "./palette";
import { merge, pole, rolls, tint } from "./shapes";
import { bundle } from "./straw";

export type Shelter = "leaves" | "straw" | "boards";

const c = palette.made;
const shade = (color: Color, by: number) => color.clone().multiplyScalar(by);
const pick = (from: readonly Color[], roll: number) => from[Math.floor(roll * from.length) % from.length];

/** Half as wide as it is on the ground, how high, and how far it reaches to the front and the back. Smaller than a house. */
export const ROOF = { half: 0.55, high: 1.08, front: 0.47, back: -0.49 };
export type Frame = typeof ROOF;
/** From which state on there is anything laid on the poles. */
export const COVERED = 0.3;
/** The same roof larger or smaller. What lies on it keeps its size: there is just more or less of it. */
export const roofOf = (size: number): Frame => ({ half: ROOF.half * size, high: ROOF.high * size, front: ROOF.front * size, back: ROOF.back * size });
/** From the ground to the top, along the slope. */
const slopeOf = ({ half, high }: Frame) => Math.hypot(half, high);
/** So many of about this width fit into a length. */
const fit = (length: number, each: number) => Math.max(2, Math.round(length / each));

type Put = (from: number, make: () => BufferGeometry) => void;

/** Three pairs of poles that lean together, and one along the top. */
function frame(put: Put, { half, high, front, back }: Frame): void {
  const pair = (z: number, from: number) => {
    for (const s of [-1, 1]) put(from, () => pole([s * half, -0.05, z], [-s * 0.09, high + 0.14, z + s * 0.03], 0.05, s > 0 ? c.pole : shade(c.pole, 0.9)));
  };
  pair(front, 0);
  pair(back, 0.12);
  put(0.2, () => pole([0, high, front + 0.16], [0, high - 0.03, back - 0.12], 0.05, c.pole));
  pair(-0.02, 0.27);
}

/** Collects the pieces that are there, on the frame. Chance has to be asked outside of `make`, or every state would look different. */
function covered(state: number, roof: Frame, cover: (put: Put) => void): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const put: Put = (from, make) => void (state > from && parts.push(make()));
  frame(put, roof);
  cover(put);
  return merge(parts);
}

/** Lays something on one side of the roof, `s`: its own y points up the slope, its z outwards. `up`: how far up its middle is, 0 to 1;
 *  `off`: how far it is from the poles. */
function onRoof(roof: Frame, g: BufferGeometry, s: number, up: number, z: number, off = 0): BufferGeometry {
  const { half, high } = roof;
  const along = new Vector3(-s * half, high, 0).normalize();
  const out = new Vector3(s * along.y, Math.abs(along.x), 0);
  const at = new Vector3(s * half * (1 - up), high * up, z).addScaledVector(out, 0.05 + off);
  return g.applyMatrix4(new Matrix4().makeBasis(new Vector3().crossVectors(along, out), along, out).setPosition(at));
}
/** By how much something so long has to be tilted so that its lower end lies over what is below it. Water runs off it, from one to the
 *  next, as from tiles. */
const overlaps = (long: number, thick: number) => -Math.atan2(thick, long * 0.6);

/** When a piece is there: row by row from below, but not all of a row at once. */
const turn = (row: number, rows: number, roll: number, from = COVERED, till = 0.97) => from + (till - from) * Math.min(0.999, (row + roll * 1.4) / (rows + 0.4));

/** A leaf, 1 long and thin as one, with a rib in the middle; its stem is above and its tip below. */
function leaf(): BufferGeometry {
  const [mid, stem, tip]: number[][] = [[0, 0.05, 0.13], [0, 0.5, 0], [0, -0.5, 0]];
  const right = [[0.27, 0.27, 0], [0.36, -0.02, 0.01], [0.2, -0.29, 0.01]];
  const rim = [stem, ...right.map(([x, y, z]) => [-x, y, z]), tip, ...right.slice().reverse()];
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(rim.flatMap((p, i) => [...mid, ...p, ...rim[(i + 1) % rim.length]])), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(rim.length * 6), 2));
  g.computeVertexNormals();
  return g;
}

/** Large leaves, laid like tiles: each row over the one below. */
const leaves = (state: number, roof: Frame) =>
  covered(state, roof, (put) => {
    const r = rolls(5);
    const { front, back } = roof;
    const [rows, columns, long] = [fit(slopeOf(roof), 0.224), fit(front - back + 0.1, 0.232), 0.5];
    const wide = (front - back + 0.1) / columns;
    const one = (row: number, place: (g: BufferGeometry, slip: number) => BufferGeometry) => {
      const [kind, tone, size, tilt, slip, late] = [r(), r(), r(), r(), r(), r()];
      const color = shade(pick(c.leaves, kind), 0.92 + tone * 0.16);
      put(turn(row, rows, late), () => {
        const l = long * (0.92 + size * 0.22);
        return tint(place(leaf().scale(l * 0.86, l, l * 0.55).rotateZ((tilt - 0.5) * 0.4).rotateX(overlaps(l, 0.05)), slip - 0.5), color, shade(color, 0.86));
      });
    };
    for (const s of [-1, 1])
      for (let i = 0; i < rows; i++) for (let k = 0; k <= columns; k++) one(i, (g, slip) => onRoof(roof, g, s, (i + 0.95 + slip * 0.25) / (rows + 0.35), back - 0.05 + wide * (k + (i % 2 ? 0.5 : 0) + slip * 0.2), 0.012 + 0.002 * i));
  });

/** Bundles of straw, each of single stalks of different lengths. The upper ones lie over the lower ones, the last over the top. */
const straw = (state: number, roof: Frame) =>
  covered(state, roof, (put) => {
    const r = rolls(9);
    const { front, back } = roof;
    const [rows, columns, last] = [fit(slopeOf(roof), 0.269), fit(front - back + 0.16, 0.244), fit(front - back + 0.16, 0.203)];
    const wide = (front - back + 0.16) / columns;
    for (const s of [-1, 1]) {
      for (let i = 0; i < rows; i++) {
        for (let k = 0; k < columns; k++) {
          const [slip, tilt, size, late] = [r(), r(), r(), r()];
          const long = 0.54 + size * 0.1;
          const make = bundle(wide * 1.25, long, 1, r);
          put(turn(i, rows + 1, late), () => onRoof(roof, make().rotateZ((tilt - 0.5) * 0.14).rotateX(overlaps(long, 0.085)), s, (i + 0.86 + slip * 0.1) / (rows + 0.35), back - 0.08 + wide * (k + 0.5), 0.045));
        }
      }
    }
    // Over the top, half of it to each side.
    for (const s of [-1, 1]) {
      for (let k = 0; k < last; k++) {
        const [tilt, late] = [r(), r()];
        const make = bundle(0.25, 0.5, 1.05, r);
        put(turn(rows, rows + 1, late), () => onRoof(roof, make().rotateZ((tilt - 0.5) * 0.24).rotateX(overlaps(0.5, 0.05)), s, 0.92, back - 0.05 + ((k + 0.5) * (front - back + 0.16)) / last, 0.1));
      }
    }
  });

/** A split board, its long side up and down: narrower below, where it is cut off at a slant, and no two edges quite straight. `form`: five
 *  numbers from 0 to 1 that say how. */
function split(wide: number, long: number, color: Color, form: readonly number[]): BufferGeometry {
  const [point, slant, left, right, thick] = form;
  const g = new BoxGeometry(1, 1, 0.034 + thick * 0.026);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const [x, y] = [Math.sign(p.getX(i)), Math.sign(p.getY(i))];
    const half = (wide / 2) * (y > 0 ? 0.9 + (x > 0 ? right : left) * 0.14 : 0.42 + point * 0.5);
    p.setXY(i, x * half + (y < 0 ? (left - right) * wide * 0.16 : 0), y * (long / 2) + (y < 0 ? x * (slant - 0.5) * wide * 0.7 : 0));
  }
  const all = tint(g, color, shade(color, 0.88));
  // The end grain is lighter: the side it stands on, in the order of the box.
  const tone = all.getAttribute("color");
  for (let i = 18; i < 24; i++) tone.setXYZ(i, c.cut.r, c.cut.g, c.cut.b);
  return all;
}

/** Split boards that point down the slope, no two alike and none quite straight. */
const boards = (state: number, roof: Frame) =>
  covered(state, roof, (put) => {
    const r = rolls(21);
    const { front, back } = roof;
    const [rows, columns] = [4, fit(front - back + 0.12, 0.295)]; // with fewer rows the upper ones wouldn't cover the lower ones
    const step = (front - back + 0.12) / columns;
    const one = (tone: number) => {
      const color = shade(pick(c.sawn, r()), tone * (0.82 + r() * 0.3));
      return { color, form: [r(), r(), r(), r(), r()], tilt: r() - 0.5, slip: r() - 0.5, aside: r() - 0.5, wide: r(), long: r(), late: r() };
    };
    for (const s of [-1, 1]) {
      for (let i = 0; i < rows; i++) {
        for (let k = 0; k < columns; k++) {
          const b = one(1);
          const long = (slopeOf(roof) / rows) * (1.5 + b.long * 0.5);
          put(turn(i, rows, b.late), () =>
            onRoof(roof, split(step * (1.02 + b.wide * 0.34), long, b.color, b.form).rotateZ(b.tilt * 0.3).rotateX(overlaps(long, 0.075)), s, (i + 0.62 + b.slip * 0.26) / (rows + 0.12), back - 0.06 + step * (k + 0.5 + (i % 2 ? 0.18 : -0.18) + b.aside * 0.24), 0.035 + 0.012 * (k % 2)),
          );
        }
      }
    }
  });

export const SHELTERS: Record<Shelter, { name: string; build: (state: number, size?: number) => BufferGeometry }> = {
  leaves: { name: "Leaves", build: (state, size = 1) => leaves(state, roofOf(size)) },
  straw: { name: "Straw", build: (state, size = 1) => straw(state, roofOf(size)) },
  boards: { name: "Wood", build: (state, size = 1) => boards(state, roofOf(size)) },
};
export const KINDS = Object.keys(SHELTERS) as Shelter[];

/** A number for a cell: by chance, but always the same one there. */
const chance = (x: number, y: number): number => {
  const mix = Math.imul((Math.imul(x + 101, 73856093) ^ Math.imul(y + 57, 19349663)) >>> 0, 2654435761) >>> 0;
  return (mix ^ (mix >>> 15)) >>> 0;
};
/** Which kind stands in a cell. */
export const kindIn = (x: number, y: number): Shelter => KINDS[chance(x, y) % KINDS.length];
/** Which of the two sides that one sees it is open to: the left one (as one first looks at the world, the south) or the right one (the east). */
export const leftIn = (x: number, y: number): boolean => chance(x + 211, y + 89) % 2 === 0;

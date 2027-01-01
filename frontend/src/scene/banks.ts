/** What grows along the water: clumps of high grass and small bushes. They are only for show: nobody in
 *  the simulation knows of them, and nobody can pick them. They follow the water's edge as it is drawn, not the cells, and stand
 *  in groups, with open bank between them. */

import { BufferAttribute, BufferGeometry, type Color, Vector3 } from "three";
import type { Look } from "../look";
import { type Block, Mat, Veg } from "./block";
import type { Land } from "./land";
import { rolls } from "./shapes";

export interface Banks {
  /** How densely high grass and bushes grow along the water, 0 (none) to 1. */
  grass: number;
  bushes: number;
}
/** As the section [view] of the config says it. */
export const banksOf = (look: Pick<Look, "bank_grass" | "bank_bushes">): Banks => ({ grass: look.bank_grass, bushes: look.bank_bushes });

/** So many clumps, and bushes, stand along a cell of bank where they grow as densely as they can. */
const CLUMPS = 5;
const BUSHES = 1.2;

export interface Growth {
  kind: "reed" | "bush";
  x: number;
  y: number;
  size: number;
  turn: number;
  /** Numbers from 0 to 1 of its own: which shape it has, and how early it turns in autumn. */
  own: number;
  shape: number;
}

type Ground = Pick<Block, "w" | "h" | "wet" | "veg" | "surface" | "inside" | "random" | "patches" | "tended" | "built">;
type Level = Pick<Land, "heightAt" | "waterAt">;

/** Whether something can grow at the edge of this cell: on soil, sand or clay, and only where nothing else stands. */
export function open(b: Ground, x: number, y: number): boolean {
  if (b.wet(x, y) || b.built.has(`${x},${y}`) || b.tended.has(`${x},${y}`)) return false;
  const veg = b.veg(x, y);
  if (veg !== Veg.GRASS && veg !== Veg.NONE) return false;
  const under = b.surface(x, y);
  return under !== Mat.STONE && under !== Mat.ORE && under !== Mat.BEDROCK;
}

/** Everything along the water. The same again each time, and with a higher density only more is added. */
export function along(b: Ground, land: Level, { grass, bushes }: Banks): Growth[] {
  const out: Growth[] = [];
  if (grass <= 0 && bushes <= 0) return out;
  const dry = (x: number, y: number) => {
    const water = land.waterAt(x, y, null);
    return water === null || water <= land.heightAt(x, y) + 0.01;
  };
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      if (!open(b, x, y)) continue;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy], side) => {
        if (!b.inside(x + dx, y + dy) || !b.wet(x + dx, y + dy)) return;
        let salt = 300 + side * 60;
        const roll = () => b.random(x, y, salt++);
        // Here in groups, there hardly any.
        const thick = (of: number) => Math.max(0, Math.min(1, b.patches(x, y, 4, of) * 1.7 - 0.35));
        const place = (kind: Growth["kind"], most: number, much: number, group: number, back: number, ahead: number) => {
          for (let k = 0; k < Math.ceil(most); k++) {
            const [chance, aside, on, size, turn, own, shape] = [roll(), roll(), roll(), roll(), roll(), roll(), roll()];
            if (chance * Math.ceil(most) >= most * Math.min(1, much ** 1.2 * (0.45 + 1.1 * group))) continue;
            const across = (k + aside) / Math.ceil(most) - 0.5;
            const at = (t: number): [number, number] => [x + 0.5 + dx * t - dy * across, y + 0.5 + dy * t + dx * across];
            // Where the water begins, on the way from the middle of the cell to the next.
            let edge = 0;
            while (edge < 1 && dry(...at(edge))) edge += 0.08;
            if (edge >= 1) continue;
            const [px, py] = at(Math.max(-0.3, edge - back + (back + ahead) * on));
            if (px < 0.15 || py < 0.15 || px > b.w - 0.15 || py > b.h - 0.15) continue;
            out.push({ kind, x: px, y: py, size: 0.7 + size * 0.55, turn: turn * Math.PI * 2, own, shape });
          }
        };
        place("reed", CLUMPS, grass, thick(90), 0.24, 0.12);
        place("bush", BUSHES, bushes, thick(120), 0.45, -0.1);
      });
    }
  }
  return out;
}

/** A blade that bends outwards: broad at the foot, pointed at the tip. Lit from above as well as from its side. */
function blade(to: number[], normals: number[], colors: number[], foot: Vector3, turn: number, lean: number, high: number, wide: number, color: Color): void {
  const out = new Vector3(Math.cos(turn), 0, Math.sin(turn));
  const side = new Vector3(-out.z, 0, out.x);
  const steps = [0, 0.45, 0.8, 1];
  const line = steps.map((t) => ({ p: foot.clone().addScaledVector(out, lean * high * t * t).add(new Vector3(0, high * (t - 0.3 * lean * t * t), 0)), half: (wide / 2) * (1 - t ** 1.6), light: 0.62 + 0.62 * t }));
  const up = out.clone().multiplyScalar(0.7).add(new Vector3(0, 0.8, 0)).normalize();
  const corner = (i: number, s: number) => {
    const { p, half, light } = line[i];
    to.push(p.x + side.x * half * s, p.y, p.z + side.z * half * s);
    normals.push(up.x, up.y, up.z);
    colors.push(color.r * light, color.g * light, color.b * light);
  };
  for (let i = 0; i < steps.length - 1; i++) {
    corner(i, -1), corner(i, 1), corner(i + 1, 1);
    if (i < steps.length - 2) corner(i, -1), corner(i + 1, 1), corner(i + 1, -1);
  }
}

/** A clump of high grass, about a cell high. `flat`: how far it has lain down. */
export function clump(seed: number, colors: readonly Color[], flat = 0): BufferGeometry {
  const r = rolls(seed);
  const [at, normals, tints]: number[][] = [[], [], []];
  const n = 15;
  for (let i = 0; i < n; i++) {
    const turn = (i / n) * Math.PI * 2 + r() * 0.6;
    const out = 0.02 + r() * 0.09;
    // The inner ones stand upright, the outer ones hang over.
    const lean = 0.12 + r() * 0.5 + flat * (0.4 + r() * 0.5);
    blade(at, normals, tints, new Vector3(Math.cos(turn) * out, 0, Math.sin(turn) * out), turn, lean, (1.02 - lean * 0.35) * (0.68 + r() * 0.4), 0.075 + r() * 0.03, colors[Math.floor(r() * colors.length)]);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(tints), 3));
  return g;
}

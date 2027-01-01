/** What the dead have left on the ground, metal, clay and stone nobody could carry, and pots that were put down: each kind has its own shape. */

import type { BufferGeometry } from "three";
import { arrow, bow } from "./archery";
import { FOODS, foodShape } from "./loads";
import { axe, pickaxe, stones } from "./made";
import * as palette from "./palette";
import { pot } from "./pot";
import { blob, merge, pole, stick, tint } from "./shapes";

const { made: c } = palette;

const shapes: Record<string, () => BufferGeometry> = {
  // On its side, the blade in the air.
  axe: () => axe().rotateZ(Math.PI / 2 - 0.12).translate(0.42, 0.09, 0),
  pickaxe: () => pickaxe().rotateX(Math.PI / 2 - 0.1).translate(0, 0.06, -0.45).rotateY(1.9),
  bow: () => bow().rotateX(Math.PI / 2 - 0.12).rotateY(0.6).translate(0, 0.08, 0),
  arrows: () => merge([-0.16, 0.04, 0.2].map((turn, i) => arrow().rotateX(Math.PI / 2 - 0.06).translate(i * 0.08 - 0.08, 0.05 + (i % 2) * 0.03, -0.4).rotateY(turn + 0.5))),
  stone: () => stones(4).translate(0, 0.09, 0),
  metal: () => merge([[-0.13, 0, 0.03, 0.15], [0.12, 0.05, 0.13, 0.12], [0.06, -0.02, -0.14, 0.1]].map(([x, y, z, r], i) => tint(blob(r, 0, 0.75, i + 3, 0.25).translate(x, 0.08 + y, z), i % 2 ? c.metal : c.ore, c.ore))),
  wood: () =>
    merge([[-0.12, 0.09, 0], [0.1, 0.09, 0.06], [0, 0.25, 0.02]].flatMap(([z, y, turn], i) => [
      pole([-0.42, y, z + turn], [0.4 - i * 0.05, y, z - turn], 0.09, c.log, 6),
      tint(stick(0.074, 0.074, 0.02, 6).rotateZ(Math.PI / 2).translate(-0.43, y, z + turn), c.cut),
    ])),
  clay: () => merge([[-0.12, 0, 0.04, 0.15], [0.13, -0.01, 0.08, 0.13], [0.03, 0.02, -0.13, 0.12], [0.02, 0.13, 0.02, 0.11]].map(([x, y, z, r], i) => tint(blob(r, 1, 0.72, i + 9, 0.1).translate(x, 0.08 + y, z), palette.ground.clay, palette.ground.clay.clone().multiplyScalar(0.75)))),
  pot: () => pot("full").translate(0, -0.06, 0),
  "empty pot": () => pot("empty").translate(0, -0.06, 0),
  seeds: () => merge([tint(blob(0.17, 1, 0.85, 5, 0.12).translate(0, 0.13, 0), c.cord), tint(stick(0.05, 0.09, 0.08, 6).translate(0, 0.29, 0), c.shaft)]),
};

/** Null for what there is no shape for. */
export function lyingShape(kind: string): BufferGeometry | null {
  const food = FOODS.find((f) => f === kind);
  if (food) return foodShape(food).translate(0, 0.16, 0);
  return shapes[kind.endsWith("seeds") ? "seeds" : kind]?.() ?? null;
}

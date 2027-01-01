/** What a creature carries, each kind in its own place, so that one knows it by its outline: wood across the
 *  back, the spear upright at its side, an axe at the other, food in front in both arms. In the measures of the body
 *  (creature.ts), before that is made smaller. */

import { type BufferGeometry } from "three";
import { bow, quiver } from "./archery";
import { axe, pickaxe, spear, stones } from "./made";
import { pinkMushroom, whiteMushroom } from "./mushrooms";
import * as palette from "./palette";
import { pot } from "./pot";
import { blob, cone, merge, pole, stick, tint } from "./shapes";

export const FOODS = ["fruit", "berries", "grain", "roots", "fish", "meat", "pink mushrooms", "white mushrooms"] as const;
export type Food = (typeof FOODS)[number];

export interface Load {
  /** Pieces, up to 8. */
  wood?: number;
  spears?: number;
  axe?: boolean;
  pickaxe?: boolean;
  bow?: boolean;
  arrows?: number;
  /** Pieces, up to 4, in its arms. */
  stone?: number;
  /** It fishes: only for show, for nobody needs one. */
  rod?: boolean;
  food?: Food;
  /** A clay pot in its arms, or one that is not fired yet. Then one doesn't see what else it has in its hands. Stone hides food, too. */
  pot?: "done" | "wet";
}

const { made: c, plants } = palette;

/** One to three logs, longer than the body is wide: they show from in front as well. */
function bundle(logs: number): BufferGeometry {
  const at = [[0.86, -0.55], [0.67, -0.6], [0.77, -0.72]].slice(0, logs);
  return merge(
    at.flatMap(([y, z], i) => {
      const [a, b] = [-0.66 + i * 0.05, 0.66 - ((i * 2) % 3) * 0.04];
      return [
        pole([a, y - 0.05, z], [b, y + 0.05, z], 0.1, c.log, 6),
        tint(stick(0.082, 0.082, 0.02, 6).rotateZ(Math.PI / 2).translate(a - 0.005, y - 0.05, z), c.cut),
        tint(stick(0.082, 0.082, 0.02, 6).rotateZ(Math.PI / 2).translate(b + 0.005, y + 0.05, z), c.cut),
      ];
    }),
  );
}

const foods: Record<Food, () => BufferGeometry> = {
  fruit: () =>
    merge([
      tint(blob(0.2, 1, 0.95, 2, 0.06), plants.fruit, plants.fruit.clone().multiplyScalar(0.85)),
      tint(stick(0.02, 0.025, 0.1, 4).translate(0, 0.22, 0), plants.trunk),
      tint(blob(1, 0, 1, 1, 0).scale(0.1, 0.025, 0.055).rotateZ(0.4).translate(0.09, 0.25, 0), plants.leaf),
    ]),
  berries: () => merge([[-0.13, 0, 0], [0.13, 0.01, 0], [0, -0.03, 0.1], [-0.06, 0.15, 0.03], [0.09, 0.14, 0.03], [0, 0.03, -0.12]].map(([x, y, z], i) => tint(blob(0.1, 0, 1, i, 0.05).translate(x, y, z), plants.berry))),
  grain: () =>
    merge([
      ...[-0.42, -0.21, 0, 0.21, 0.42].flatMap((a, i) => {
        const z = (i % 2) * 0.07;
        return [tint(stick(0.02, 0.026, 0.56, 3).translate(0, 0.12, z).rotateZ(-a), plants.stalk), tint(cone(0.075, 0.26, 4).translate(0, 0.48, z).rotateZ(-a), plants.ear)];
      }),
      tint(stick(0.09, 0.09, 0.08, 6), c.cord),
    ]).rotateZ(-1.4).scale(0.92, 0.92, 0.92).translate(-0.18, -0.02, 0.03),
  roots: () =>
    merge([
      tint(cone(0.17, 0.42, 6).rotateZ(Math.PI / 2).translate(-0.06, 0, 0), plants.root, plants.root.clone().multiplyScalar(0.86)),
      ...[-0.5, 0, 0.5].map((a) => tint(cone(0.06, 0.26, 3).translate(0, 0.13, 0).rotateZ(-Math.PI / 2 + a).translate(0.13, 0, 0), plants.leaf)),
    ]),
  fish: () =>
    merge([
      tint(blob(1, 1, 1, 1, 0).scale(0.31, 0.135, 0.09), c.fish, c.fishBelly),
      tint(cone(0.15, 0.2, 4).scale(1, 1, 0.35).rotateZ(-Math.PI / 2).translate(0.36, 0, 0), c.fish),
      tint(blob(0.026, 0, 1, 1, 0).translate(-0.2, 0.035, 0.075), palette.creature.ink),
    ]).rotateZ(0.1),
  "pink mushrooms": () => merge([pinkMushroom(0.1).scale(0.76, 0.76, 0.76).rotateZ(0.35).translate(0.1, -0.22, 0), pinkMushroom().scale(0.6, 0.6, 0.6).rotateZ(-0.5).translate(-0.1, -0.16, 0.06)]),
  "white mushrooms": () => merge([whiteMushroom(2).scale(0.76, 0.76, 0.76).rotateZ(0.35).translate(0.12, -0.2, 0), whiteMushroom(5).scale(0.58, 0.58, 0.58).rotateZ(-0.5).translate(-0.12, -0.14, 0.06)]),
  meat: () =>
    merge([
      tint(blob(1, 1, 1, 4, 0.1).scale(0.22, 0.18, 0.16).translate(-0.07, 0, 0), c.meat, c.meat.clone().multiplyScalar(0.8)),
      pole([0.08, 0, 0], [0.32, 0.05, 0], 0.045, c.bone),
      ...[-1, 1].map((s) => tint(blob(0.058, 0, 1, 2, 0).translate(0.34, 0.05 + s * 0.04, 0), c.bone)),
    ]),
};

const shapes = new Map<string, BufferGeometry>();
const once = (key: string, make: () => BufferGeometry) => shapes.get(key) ?? (shapes.set(key, make()), shapes.get(key)!);

/** A bent stick held out in front, with a line that hangs down into the water. */
function rod(): BufferGeometry {
  const bend = [[0.03, 0.36, 0.34], [0.01, 0.62, 0.64], [0, 0.83, 0.94], [0.01, 0.94, 1.2], [0.02, 0.92, 1.4]];
  return merge([
    ...bend.slice(1).map((p, i) => pole(bend[i], p, 0.045 - i * 0.007, c.pole)),
    pole(bend[4], [0.02, -0.7, 1.43], 0.014, c.cord, 3),
  ]);
}

/** Its middle at zero. */
export const foodShape = (food: Food): BufferGeometry => foods[food]();

export type LoadKind = "wood" | "quiver" | "spear" | "axe" | "rod" | "food";

/** How a quiver leans over the shoulder, and how far back one to three logs reach, up to what height. */
export const LEANS = 0.42;
export const LOGS = [[0, 0], [0.65, 0.96], [0.7, 0.96], [0.82, 0.96]] as const;

/** The parts to be hung onto the body: they fit the bean. Only the quiver doesn't: its middle is at zero, and it is laid against the back
 *  of each (creature.ts), over the `logs` if there are any. */
export function loadParts(load: Load): { kind: LoadKind; shape: BufferGeometry; bow?: true; logs?: number }[] {
  const parts: { kind: LoadKind; shape: BufferGeometry; bow?: true; logs?: number }[] = [];
  const logs = Math.min(3, Math.ceil((load.wood ?? 0) / 3));
  if (logs) parts.push({ kind: "wood", shape: once(`wood${logs}`, () => bundle(logs)) });
  for (let i = 0; i < Math.min(2, load.spears ?? 0); i++) {
    parts.push({ kind: "spear", shape: once(`spear${i}`, () => spear().rotateX(i ? -0.1 : 0.05).rotateZ(i ? -0.09 : 0.03).translate(-0.67, 0.02, i ? -0.08 : 0.16)) });
  }
  if (load.axe) parts.push({ kind: "axe", shape: once("axe", () => axe().rotateY(-0.5).rotateZ(-0.1).translate(0.64, 0.1, 0.12)) });
  // Behind the axe, if it has both, and leaning the other way.
  if (load.pickaxe) parts.push({ kind: "axe", shape: once(`pickaxe${load.axe ? 2 : ""}`, () => pickaxe().rotateY(-0.9).rotateZ(-0.12).rotateX(load.axe ? -0.42 : 0).translate(0.64, 0.1, load.axe ? 0 : 0.12)) });
  // The bow where there is a side free, or else behind the spear.
  if (load.bow) {
    const left = !!(load.axe || load.pickaxe);
    const back = left && load.spears ? -0.2 : 0.14;
    parts.push({ kind: left ? "spear" : "axe", bow: true, shape: once(`bow${left}${back}`, () => bow().rotateY(left ? -0.5 : 0.5).rotateZ(left ? 0.1 : -0.1).translate(left ? -0.68 : 0.68, 0.68, back)) });
  }
  if (load.arrows) parts.push({ kind: "quiver", logs, shape: once(`quiver${Math.min(5, load.arrows)}`, () => quiver(load.arrows!).rotateZ(-LEANS)) });
  if (load.rod) parts.push({ kind: "rod", shape: once("rod", rod) });
  const { food } = load;
  if (load.pot && !load.rod) parts.push({ kind: "food", shape: once(`pot ${load.pot}`, () => pot(load.pot === "wet" ? "wet" : "full").scale(1.2, 1.2, 1.2).translate(0, 0.16, 0.72)) });
  else if (load.stone && !load.rod) parts.push({ kind: "food", shape: once(`stone${Math.min(4, load.stone)}`, () => stones(Math.min(4, load.stone!)).translate(0, 0.46, 0.66)) });
  else if (food && !load.rod) parts.push({ kind: "food", shape: once(food, () => foods[food]().translate(0, 0.4, 0.66)) });
  return parts;
}

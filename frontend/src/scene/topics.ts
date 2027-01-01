/** What a lesson is about, as a small model: a house, a fish, a drop. One recognises it from afar, so all of it is a little thicker than it would
 *  be in the world. Each fits into a cube with edges of one, its middle at zero. By the names of the chapters in the simulation (knowledge.py). */

import { BufferAttribute, BufferGeometry, Color } from "three";
import { arrow, bow } from "./archery";
import { chosen } from "./beasts";
import { hull } from "./boats";
import { buildHouse } from "./houses";
import { foodShape } from "./loads";
import { axe, pickaxe, spear } from "./made";
import { monsterOf, STAG } from "./monster";
import { pinkMushroom, whiteMushroom } from "./mushrooms";
import * as palette from "./palette";
import { pot } from "./pot";
import { SHELTERS } from "./shelters";
import { blob, cone, merge, pole, stick, tint } from "./shapes";

const { made: c, plants, creature, water, snow, ground } = palette;
const col = (hex: string) => new Color(hex);

/** Only where it is and which colour it has, as the shapes come from everywhere. */
function plain(g: BufferGeometry, color?: Color): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g.clone();
  if (color || !flat.getAttribute("color")) tint(flat, color ?? new Color("#ffffff"));
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(Float32Array.from(flat.getAttribute("position").array), 3));
  const colors = flat.getAttribute("color");
  const rgb = new Float32Array(colors.count * 3);
  for (let i = 0; i < colors.count; i++) rgb.set([colors.getX(i), colors.getY(i), colors.getZ(i)], i * 3);
  out.setAttribute("color", new BufferAttribute(rgb, 3));
  return out;
}
const all = (...parts: BufferGeometry[]) => merge(parts.map((p) => plain(p)));

/** Into the cube, however large it was. `upright`: how far it is turned beforehand, about the axis one looks along. */
function fitted(g: BufferGeometry, lean = 0): BufferGeometry {
  const flat = plain(g).rotateZ(lean);
  flat.computeBoundingBox();
  const { min, max } = flat.boundingBox!;
  const [size, middle] = [max.clone().sub(min), max.clone().add(min).multiplyScalar(0.5)];
  flat.translate(-middle.x, -middle.y, -middle.z);
  const k = 1 / Math.max(size.x, size.y, size.z);
  flat.scale(k, k, k).computeVertexNormals();
  return flat;
}

/** Without what is in the ground, or a house would stand on a tower. */
function above(g: BufferGeometry, y = -0.06): BufferGeometry {
  const flat = plain(g);
  const p = flat.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setY(i, Math.max(y, p.getY(i)));
  return flat;
}

/** Long things thicker, or one would see a line. */
const stout = (g: BufferGeometry, by: number) => g.scale(by, 1, by);

const flame = (r: number, h: number, color: Color) => merge([tint(cone(r, h * 0.72, 5).translate(0, h * 0.64, 0), color), tint(cone(r, h * 0.28, 5).rotateX(Math.PI).translate(0, h * 0.14, 0), color)]);
const fire = () =>
  all(
    ...[0, 1, 2, 3].map((i) => { const a = (i / 4) * Math.PI * 2 + 0.4; return pole([Math.cos(a) * 0.42, 0.04, Math.sin(a) * 0.42], [-Math.cos(a) * 0.05, 0.3, -Math.sin(a) * 0.05], 0.085, c.log, 6); }),
    flame(0.27, 0.95, c.flame).translate(0, 0.12, 0), flame(0.17, 0.6, c.flame).translate(0.2, 0.1, 0.08), flame(0.15, 0.5, c.heart).translate(-0.02, 0.1, 0.24),
  );
const fir = (white: boolean) =>
  all(
    tint(stick(0.07, 0.09, 0.3, 6).translate(0, 0.1, 0), plants.trunk),
    ...[0, 1, 2].flatMap((i) => {
      const [r, y] = [0.44 - i * 0.11, 0.42 + i * 0.27];
      return [tint(cone(r, 0.46, 7).rotateY(i).translate(0, y, 0), col("#2f7d55"), col("#1f5a44")), ...(white ? [tint(cone(r * 0.72, 0.33, 7).rotateY(i).translate(0, y + 0.085, 0), snow.white, col("#c5d6ee"))] : [])];
    }),
  );
const tree = () => all(tint(stick(0.09, 0.13, 0.55, 6).translate(0, 0.2, 0), plants.trunk), ...[[0, 0.72, 0, 0.36], [-0.26, 0.58, 0.05, 0.25], [0.26, 0.6, -0.04, 0.26], [0.03, 0.98, 0, 0.25]].map(([x, y, z, r], i) => tint(blob(r, 1, 0.95, i + 3, 0.12).translate(x, y, z), col("#5fbf4a"), col("#3a8f45"))));
const sprout = () =>
  all(
    tint(blob(0.42, 1, 0.55, 4, 0.14), c.wetSoil, c.wetSoil.clone().multiplyScalar(0.7)),
    pole([0, 0.15, 0], [0.02, 0.55, 0], 0.045, col("#6fbf45"), 6),
    ...[-1, 1].map((s) => tint(blob(1, 1, 1, 2, 0).scale(0.27, 0.055, 0.14).rotateZ(s * 0.55).translate(s * 0.22, 0.62, 0), col("#86d957"), col("#58b13f"))),
  );
/** Round below, a point above. */
const drop = () => all(tint(blob(0.36, 2, 1, 1, 0), water.shallow, water.deep), tint(cone(0.325, 0.6, 12).translate(0, 0.42, 0), water.drop, water.shallow));
const wall = () => all(...[-0.45, -0.15, 0.15, 0.45].flatMap((x, i) => { const h = 0.8 + (i % 2) * 0.12; return [tint(stick(0.14, 0.15, h, 6).translate(x, h / 2, 0), c.log, c.log.clone().multiplyScalar(0.75)), tint(cone(0.14, 0.24, 6).translate(x, h + 0.12, 0), c.cut)]; }), pole([-0.62, 0.42, 0.14], [0.62, 0.42, 0.14], 0.055, c.cord, 5));
/** A block of rock with veins of metal. */
const rock = (color: Color, seed: number) => tint(blob(0.4, 1, 0.85, seed, 0.2), color, color.clone().multiplyScalar(0.72));

const child = () => {
  const fur = creature.fur;
  const part = (r: number, x: number, y: number, z: number, color: Color, squash = 1) => tint(blob(r, 2, squash, 1, 0).translate(x, y, z), color);
  return all(
    part(0.4, 0, 0.42, 0, fur, 1.12),
    ...[-1, 1].flatMap((s) => [tint(cone(0.11, 0.2, 4).rotateZ(-s * 0.35).translate(s * 0.23, 0.86, 0), fur), tint(blob(1, 1, 1, 1, 0).scale(0.055, 0.075, 0.03).translate(s * 0.14, 0.58, 0.37), creature.ink), tint(blob(1, 1, 1, 1, 0).scale(0.16, 0.035, 0.07).rotateZ(s * 0.75).translate(s * 0.11, 0.98, 0), col("#46b39a"))]),
  );
};

function beast(which: "deer" | "wolf"): BufferGeometry {
  const d = chosen()[which];
  const { x, y, z, out } = d.ears;
  return all(d.body, d.eyes, ...[-1, 1].map((s) => plain(d.ear).rotateZ(-s * out).translate(s * x, y, z)));
}

function skull(): BufferGeometry {
  const { head, jaw, eyes } = monsterOf(STAG);
  const g = all(head.skin, jaw, eyes);
  // The antlers are nearly black: by night one wouldn't see them.
  const colors = g.getAttribute("color");
  const [dark, horn] = [new Color(), col("#8a6a4c")];
  for (let i = 0; i < colors.count; i++) {
    dark.fromBufferAttribute(colors, i);
    dark.lerp(horn, 0.75 * Math.max(0, 1 - Math.max(dark.r, dark.g, dark.b) / 0.12)).toArray(colors.array, i * 3);
  }
  return g;
}

const crossed = (a: BufferGeometry, b: BufferGeometry) => all(plain(a).rotateZ(0.6), plain(b).rotateZ(-0.6).translate(0, 0, 0.08));

/** What fills its cube looks larger than the rest. */
const smaller = (g: BufferGeometry) => g.scale(0.8, 0.8, 0.8);

const MODELS: Record<string, () => BufferGeometry> = {
  shelters: () => fitted(above(SHELTERS.straw.build(1))),
  houses: () => fitted(above(buildHouse({ form: "rect", walls: "clay", roof: "straw", paint: col("#e9b48c"), seed: 5 }).solid)),
  fire: () => fitted(fire()),
  "trees and wood": () => fitted(tree()),
  "metal and axes": () => fitted(stout(plain(axe()), 1.5), -0.5),
  "stone and pickaxes": () => fitted(all(rock(ground.stone, 5).translate(0, -0.1, 0), plain(pickaxe()).scale(1.25, 1.05, 1.6).rotateZ(-0.6).translate(-0.1, 0.05, 0.3))),
  pottery: () => smaller(fitted(pot("empty"))),
  winter: () => fitted(fir(true)),
  farming: () => fitted(sprout()),
  "water and ditches": () => fitted(drop()),
  walls: () => fitted(wall()),
  spears: () => fitted(crossed(stout(plain(spear()), 2.3).translate(0, -0.95, 0), stout(plain(spear()), 2.3).translate(0, -0.95, 0))),
  bows: () => fitted(all(stout(plain(bow(0.35)), 1.7).rotateY(Math.PI / 2), stout(plain(arrow()), 2.2).rotateZ(Math.PI / 2).translate(0.42, 0, 0)), 0.35),
  hunting: () => smaller(fitted(beast("deer"))),
  fishing: () => fitted(foodShape("fish"), 0.25),
  rowboats: () =>
    // From the side, one oar laid across it: with both stretched out it would be tiny.
    fitted(all(plain(hull()), pole([-0.62, 0.62, 0.5], [0.5, 0.42, -0.45], 0.045, c.shaft, 6), tint(blob(1, 1, 1, 1, 0).scale(0.17, 0.035, 0.1).rotateZ(-0.17).rotateY(0.7).translate(-0.7, 0.64, 0.57), c.cut)).rotateY(1.05)),
  Snarls: () => smaller(fitted(beast("wolf"))),
  "the monster": () => fitted(skull()).scale(1.25, 1.25, 1.25),
  mushrooms: () => smaller(fitted(all(plain(pinkMushroom()), plain(whiteMushroom()).scale(0.85, 0.85, 0.85).translate(0.26, 0, 0.12)))),
  children: () => fitted(child()),
};
export const TOPICS = Object.keys(MODELS);

const made = new Map<string, BufferGeometry>();
/** A golden ball for whatever there is no model of. */
export function modelOf(topic: string): BufferGeometry {
  let g = made.get(topic);
  if (!g) made.set(topic, (g = (MODELS[topic] ?? (() => fitted(all(tint(blob(0.4, 1, 1, 1, 0), col("#ffd76a"))))))()));
  return g;
}

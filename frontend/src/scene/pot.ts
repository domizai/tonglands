/** Clay pots: with a cloth tied over them when there is food in them, open when they are empty, and grey-brown while they are made. */

import { type BufferGeometry, type Color, LatheGeometry, Vector2 } from "three";
import * as palette from "./palette";
import { merge, stick, tint } from "./shapes";

const { made: c } = palette;

export type Pot = "full" | "empty" | "wet";

/** A piece of the wall between heights, turned round: [radius, height] from below. */
const wall = (points: [number, number][], color: Color, low?: Color) => tint(new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), 9), color, low);

/** It stands on its foot, 0.46 cells high. */
export function pot(how: Pot): BufferGeometry {
  const [clay, band, rim] = how === "wet" ? [c.wetClay, c.wetClay, c.wetClay.clone().multiplyScalar(0.8)] : [c.pot, c.potBand, c.potRim];
  const parts = [
    wall([[0.001, 0], [0.11, 0], [0.175, 0.09], [0.205, 0.18]], clay, clay.clone().multiplyScalar(0.78)),
    wall([[0.205, 0.18], [0.2, 0.24]], band),
    wall([[0.2, 0.24], [0.165, 0.32], [0.115, 0.37]], clay),
    wall([[0.115, 0.37], [0.14, 0.41], [0.15, 0.43], [0.12, 0.435]], rim),
  ];
  if (how === "full") {
    parts.push(wall([[0.158, 0.4], [0.15, 0.45], [0.08, 0.475], [0.001, 0.48]], c.cord), tint(stick(0.128, 0.128, 0.025, 9).translate(0, 0.385, 0), c.shaft));
  } else {
    parts.push(wall([[0.001, 0.39], [0.118, 0.4], [0.122, 0.435]], c.char)); // one looks inside
  }
  return merge(parts);
}

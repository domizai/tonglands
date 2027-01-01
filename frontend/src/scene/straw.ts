/** The straw that shelters and houses are covered with. */

import type { BufferGeometry, Color } from "three";
import { made as c } from "./palette";
import { cone, merge, tint } from "./shapes";

const shade = (color: Color, by: number) => color.clone().multiplyScalar(by);

/** A bundle of six single stalks of different lengths. It hangs from its upper end, `wide` across where it is spread out. The dice are
 *  asked at once, not when it is made. */
export function bundle(wide: number, long: number, tone: number, r: () => number): () => BufferGeometry {
  const stalks = Array.from({ length: 6 }, (_, n) => ({ at: (n - 2.5) / 2.5, long: long * (0.82 + r() * 0.3), color: shade(c.thatch[Math.floor(r() * c.thatch.length) % c.thatch.length], tone * (0.9 + r() * 0.2)), out: r() }));
  return () => merge(stalks.map(({ at, long: l, color, out }) => tint(cone(0.056, l, 4).rotateX(Math.PI).scale(1, 1, 0.6).translate(0, -l / 2, 0).rotateZ(at * 0.12).translate(at * wide * 0.36, long / 2, out * 0.02), color, shade(color, 0.82))));
}

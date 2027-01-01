/** Bow and arrows: how they look, and how one shoots. The simulation decides at once whether an arrow hits; here somebody first has to draw
 *  the bow, and then the arrow flies there and is gone. In the measures of the body (creature.ts), like everything it carries. */

import { type BufferGeometry, CircleGeometry, type Color, CylinderGeometry, RingGeometry } from "three";
import * as palette from "./palette";
import { cone, merge, pole, stick, tint } from "./shapes";

const { made: c } = palette;
const feather = palette.snow.white;

/** Half as long as it is, how far its ends bend back, and how far the string is drawn at most. */
const [HALF, BENT, PULL] = [0.62, 0.2, 0.34];

/** Upright, its grip at zero, to be shot forwards (towards positive z). `drawn`: 0 to 1; the ends then bend further. */
export function bow(drawn = 0, loaded = false): BufferGeometry {
  const bent = BENT + drawn * 0.13;
  const half = HALF * (1 - drawn * 0.08);
  const limb = [0, 0.25, 0.5, 0.75, 1].map((t) => [0, half * t, -bent * t * t] as const);
  const tip = limb.at(-1)!;
  const nock = [0, 0, -bent - drawn * PULL];
  const parts: BufferGeometry[] = [tint(stick(0.047, 0.047, 0.2, 6), c.cord)];
  for (const s of [-1, 1]) {
    for (let i = 1; i < limb.length; i++) {
      const [a, b] = [limb[i - 1], limb[i]].map(([x, y, z]) => [x, s * y, z]);
      parts.push(pole(a, b, 0.044 - i * 0.0055, i === 4 ? c.shaft.clone().multiplyScalar(0.8) : c.shaft));
    }
    parts.push(pole([0, s * tip[1], tip[2]], nock, 0.011, c.cord, 3));
  }
  if (loaded) parts.push(arrow().rotateX(Math.PI / 2).translate(0, 0, nock[2]));
  return merge(parts);
}

const shapes = new Map<string, BufferGeometry>();
/** The same in a few steps, each made once: so many creatures can shoot at the same time. */
export function drawnBow(drawn: number, loaded: boolean): BufferGeometry {
  const step = Math.round(drawn * 8);
  const key = `${step} ${loaded}`;
  if (!shapes.has(key)) shapes.set(key, bow(step / 8, loaded));
  return shapes.get(key)!;
}

/** Its point up, its end at zero, 0.8 long. */
export function arrow(): BufferGeometry {
  return merge([
    pole([0, 0, 0], [0, 0.7, 0], 0.017, c.shaft, 4),
    tint(cone(0.045, 0.13, 4).scale(1, 1, 0.5).translate(0, 0.75, 0), c.point),
    ...[0, 1, 2].map((k) => tint(cone(0.055, 0.2, 3).scale(0.75, 1, 0.16).translate(0.035, 0.12, 0).rotateY((k * Math.PI * 2) / 3), feather, feather.clone().multiplyScalar(0.8))),
  ]);
}

/** On the back, leaning over the right shoulder, where one sees the feathers. `many`: arrows, up to 5 are to be seen. */
export function quiver(many: number): BufferGeometry {
  const [top, rim, hole] = [0.28, 0.14, 0.108];
  const flat = (g: BufferGeometry, y: number, color: Color) => tint(g.rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(0, y, 0), color);
  const band = (r: number, color: Color) => tint(new CylinderGeometry(r, r, 0.06, 7, 1, true).translate(0, top - 0.03, 0), color);
  const dark = c.log.clone().multiplyScalar(0.3);
  // Hollow at the top. No two surfaces at the same height, or they flicker: the leather ends inside the rim, below the dark one sees in it.
  const parts = [
    tint(stick(0.128, 0.1, 0.49, 7).translate(0, -0.035, 0), c.log, c.log.clone().multiplyScalar(0.75)),
    band(rim, c.cord), band(hole, dark), flat(new RingGeometry(hole, rim, 7, 1), top, c.cord), flat(new RingGeometry(0.11, rim, 7, 1), top - 0.06, c.cord), flat(new CircleGeometry(hole, 7), top - 0.045, dark),
  ];
  const at = [[0, 0], [0.055, 0.03], [-0.05, 0.035], [0.03, -0.05], [-0.035, -0.045]];
  // Upside down: the points are in it.
  for (const [i, [x, z]] of at.slice(0, Math.min(5, many)).entries()) parts.push(arrow().rotateX(Math.PI).translate(x, 0.5 + (i % 3) * 0.035, z));
  return merge(parts);
}

/** Seconds: until the bow is drawn, until the arrow is let go, and until it is put away again. */
export const SHOT = { drawn: 0.32, loose: 0.46, over: 0.95 };

/** How the bow is held so long after one has begun to shoot, or null once that is over. */
export function held(t: number): { drawn: number; loaded: boolean } | null {
  if (t >= SHOT.over) return null;
  if (t >= SHOT.loose) return { drawn: 0, loaded: false };
  const k = Math.min(1, t / SHOT.drawn);
  return { drawn: k * k * (3 - 2 * k), loaded: true };
}

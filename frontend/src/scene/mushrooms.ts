/** Two kinds of mushrooms, about half as high as a Tongling: pink ones with a hat like a bell, narrow at the top and wide at the rim, which are good to eat, and
 *  whitish ones with dark red dots, which are not. */

import { type BufferGeometry, LatheGeometry, Vector2, Vector3 } from "three";
import * as palette from "./palette";
import { blob, merge, stick, tint } from "./shapes";

const { plants: c } = palette;

/** 0.68 high, standing on the ground. `lean`: how crooked it stands. */
export function pinkMushroom(lean = 0.05): BufferGeometry {
  // From the tip down to the rim, and in underneath.
  const bell = [[0, 0.68], [0.045, 0.655], [0.085, 0.59], [0.12, 0.505], [0.155, 0.42], [0.2, 0.34], [0.25, 0.285], [0.21, 0.262], [0.05, 0.3]];
  return merge([
    tint(stick(0.05, 0.07, 0.32, 7).translate(0, 0.16, 0), c.pinkStem, c.pinkStem.clone().multiplyScalar(0.86)),
    tint(new LatheGeometry(bell.map(([r, y]) => new Vector2(r, y)).reverse(), 10), c.pinkTop, c.pinkRim),
  ]).rotateZ(-lean);
}

/** 0.53 high. */
export function whiteMushroom(seed = 1): BufferGeometry {
  const [wide, high, at] = [0.245, 0.19, 0.335];
  const parts = [
    tint(stick(0.062, 0.082, 0.33, 6).translate(0, 0.165, 0), c.whiteStem, c.whiteStem.clone().multiplyScalar(0.85)),
    tint(blob(1, 2, 1, seed, 0).scale(wide, high, wide).translate(0, at, 0), c.whiteCap, c.whiteRim),
  ];
  // Dots all around and one on top, lying on the cap.
  const dots = [[0, 88, 0.072], ...[20, 95, 165, 235, 310].map((a, i) => [a + seed * 17, 36 - (i % 2) * 12, 0.064 - (i % 3) * 0.01])];
  for (const [round, up, r] of dots) {
    const [a, b] = [(round * Math.PI) / 180, (up * Math.PI) / 180];
    const n = new Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a));
    parts.push(tint(blob(r, 0, 1, 1, 0).translate(n.x * wide * 0.93, at + n.y * high * 0.93, n.z * wide * 0.93), c.whiteDot));
  }
  return merge(parts);
}

/** What stands in one cell: two or three of them, one larger than the others. */
export function patch(kind: "pink" | "white", which: number): BufferGeometry {
  const places = [
    [[-0.15, 0.04, 1], [0.24, -0.14, 0.74], [0.13, 0.28, 0.56]],
    [[0.12, -0.08, 0.98], [-0.24, 0.16, 0.7]],
    [[0.03, 0.16, 0.92], [0.27, -0.18, 0.66], [-0.24, -0.14, 0.8]],
  ][which % 3];
  return merge(places.map(([x, z, size], i) => (kind === "pink" ? pinkMushroom(0.03 + i * 0.05) : whiteMushroom(which * 3 + i)).scale(size, size, size).rotateY(i * 2.1 + which).translate(x, 0, z)));
}

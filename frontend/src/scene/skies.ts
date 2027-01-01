/** Made-up rain for the style test: showers that drift with the wind. */

import { MARGIN, type Weather } from "./clouds";

const smooth = (t: number) => t * t * (3 - 2 * t);
const roll = (x: number, y: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
function lumps(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [smooth(x - i), smooth(y - j)];
  const top = roll(i, j) * (1 - fx) + roll(i + 1, j) * fx;
  return top * (1 - fy) + (roll(i, j + 1) * (1 - fx) + roll(i + 1, j + 1) * fx) * fy;
}

/** `share`: over how much of the land it rains, 0 to 1. `x`, `y`: how many cells the wind has carried it. */
export function showers(w: number, h: number, share: number, x: number, y: number): Weather {
  const rain = new Float32Array((w + MARGIN * 2) * (h + MARGIN * 2));
  let k = 0;
  for (let j = -MARGIN; j < h + MARGIN; j++) {
    for (let i = -MARGIN; i < w + MARGIN; i++, k++) {
      const [u, v] = [(i - x) / 9 + 40, (j - y) / 9 + 40];
      const n = lumps(u, v) * 0.68 + lumps(u * 2.1 + 7, v * 2.1) * 0.32;
      rain[k] = share > 0 ? Math.max(0, Math.min(1, (n - 0.81 + share * 0.62) * 3.4)) : 0;
    }
  }
  return rain;
}

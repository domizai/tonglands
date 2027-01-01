/** How much of the sky each spot of the land sees: little at the foot of a cliff, in a gorge and under trees. Less light from the sky arrives
 *  there, and what does takes on the colour of the ground. Worked out from the heights when the land is put up, and then only looked up in a
 *  map, by whatever is clouded (clouds.ts). */

import { ClampToEdgeWrapping, DataTexture, FloatType, LinearFilter, RGBAFormat, Vector2 } from "three";
import { type Block, LAYER, Veg } from "./block";
import type { Work } from "./work";

export const hollows = {
  /** Red: how much of the sky the land leaves free, 0 to 1. Green: the same for the trees. Blue: how high the ground is. */
  hollowMap: { value: null as DataTexture | null },
  hollowSize: { value: new Vector2(1, 1) },
  /** How dark it gets, 0 (off) to 1 (as it is), and under trees; and how much of it the sunlight has to do with. */
  hollow: { value: 0 },
  hollowTrees: { value: 0.9 },
  hollowSun: { value: 0.5 },
};

const WAYS = 12;
const AWAY = [0.5, 1, 1.5, 2, 3, 4, 6, 8];
const CROWN = 1.9; // cells around a trunk in which its crown takes light

/** Four numbers for every point, row by row: as in the map. `fine`: points along each cell. */
export function* skies(b: Block, heightAt: (x: number, y: number) => number, fine: number): Work<Float32Array> {
  const [w, h] = [b.w * fine, b.h * fine];
  const high = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < w; i++) {
      const [x, y] = [(i + 0.5) / fine, (j + 0.5) / fine];
      const [cx, cy] = [Math.floor(x), Math.floor(y)];
      high[j * w + i] = b.wet(cx, cy) ? b.level(cx, cy) : heightAt(x, y);
    }
  }
  const out = new Float32Array(w * h * 4);
  const ways = Array.from({ length: WAYS }, (_, k) => [Math.cos((k / WAYS) * Math.PI * 2), Math.sin((k / WAYS) * Math.PI * 2)]);
  const steps = ways.flatMap(([c, s]) => AWAY.map((d) => [Math.round(c * d * fine), Math.round(s * d * fine), d]));
  for (let j = 0; j < h; j++) {
    if (j % 2 === 0) yield;
    for (let i = 0; i < w; i++) {
      const own = high[j * w + i];
      let open = 0;
      for (let k = 0; k < WAYS; k++) {
        let steep = 0;
        for (let n = k * AWAY.length; n < (k + 1) * AWAY.length; n++) {
          let [x, y] = [i + steps[n][0], j + steps[n][1]];
          if (b.round) [x, y] = [(x + w) % w, (y + h) % h];
          else if (x < 0 || y < 0 || x >= w || y >= h) break; // nothing stands beyond the edge
          steep = Math.max(steep, (high[y * w + x] - own) / steps[n][2]);
        }
        open += 1 / (1 + steep * steep); // the cosine of the angle up to the edge of the land, squared
      }
      const at = (j * w + i) * 4;
      out[at] = open / WAYS;
      out[at + 1] = shaded(b, (i + 0.5) / fine, (j + 0.5) / fine);
      out[at + 2] = own;
      out[at + 3] = 1;
    }
  }
  return out;
}

/** What trees leave of the sky at a place: less under their crowns, and in a wood those of several overlap. */
function shaded(b: Block, x: number, y: number): number {
  let open = 1;
  for (let cy = Math.floor(y - CROWN); cy <= Math.floor(y + CROWN); cy++) {
    for (let cx = Math.floor(x - CROWN); cx <= Math.floor(x + CROWN); cx++) {
      const at = b.over(cx, cy);
      if (!b.inside(...at)) continue;
      const kind = b.veg(...at);
      if (kind !== Veg.TREE && kind !== Veg.FRUIT_TREE) continue;
      const near = 1 - Math.hypot(cx + 0.5 - x, cy + 0.5 - y) / CROWN;
      if (near > 0) open *= 1 - 0.6 * near * near * (3 - 2 * near) * b.growth(...at) * (0.35 + 0.65 * b.leaf(...at));
    }
  }
  return open;
}

/** Twice as fine as the cells where that is quick enough. */
export const finely = (b: Block): number => (Math.max(b.w, b.h) <= 96 ? 2 : 1);

/** From now on it is the map of this block. */
export function hollowed(b: Block, data: Float32Array): void {
  const fine = finely(b);
  hollows.hollowMap.value?.dispose();
  const map = new DataTexture(data as Float32Array<ArrayBuffer>, b.w * fine, b.h * fine, RGBAFormat, FloatType);
  map.minFilter = map.magFilter = LinearFilter;
  map.wrapS = map.wrapT = ClampToEdgeWrapping;
  map.needsUpdate = true;
  hollows.hollowMap.value = map;
  hollows.hollowSize.value.set(b.w, b.h);
}

export const HOLLOWS = `
  uniform sampler2D hollowMap;
  uniform vec2 hollowSize;
  uniform float hollow, hollowTrees, hollowSun;
  float skySeen(vec3 at) {
    vec3 s = texture(hollowMap, at.xz / hollowSize + 0.5).rgb;
    float above = at.y - s.b;
    // Whatever rises out of it sees more: the top of a cliff, and of a tree in a wood. The cut sides of the block lie below the ground.
    float land = mix(s.r * s.r, 1.0, smoothstep(0.2, ${(4 * LAYER).toFixed(2)}, above));
    float trees = mix(mix(1.0, s.g, hollowTrees), 1.0, smoothstep(0.2, 2.5, above));
    return mix(1.0, land * trees, hollow * smoothstep(-1.0, -0.4, above));
  }`;
/** Right after the light has been added up. Dark spots keep more of bright and strong colours, as light goes to and fro there (Jimenez et al. 2016). */
export const IN_HOLLOWS = `#include <aomap_fragment>
  if (hollow > 0.0) {
    float seen = skySeen(transpose(mat3(viewMatrix)) * -vViewPosition + cameraPosition);
    vec3 own = diffuseColor.rgb;
    vec3 kept = max(vec3(seen), ((seen * (2.0404 * own - 0.3324) + (-4.7951 * own + 0.6417)) * seen + (2.7552 * own + 0.6903)) * seen);
    reflectedLight.indirectDiffuse *= kept;
    reflectedLight.directDiffuse *= mix(vec3(1.0), kept, hollowSun);
  }`;

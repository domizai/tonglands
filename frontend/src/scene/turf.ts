/** Pixels in other shades strewn over the ground: greens where grass grows, browns on bare, tilled or burnt soil. Each belongs to its place in the world, so
 *  they stay where they are however one moves; from afar they get larger in small steps, so that each is about one pixel of the picture. */

import type { Material } from "three";

export interface Turf {
  /** How much lighter and darker they are, and how far they go to yellow and to blue, 0 to 1. Both 0: none. */
  noise: number;
  hue: number;
  /** Size of one, in cells. */
  size: number;
  /** How many of all of them differ from the plain ground, 0 to 1. */
  share: number;
  /** 0: evenly strewn, 1: in patches with plain ground between them. */
  clumps: number;
}

const shared = { turfNoise: { value: 0 }, turfHue: { value: 0 }, turfSize: { value: 0.03 }, turfShare: { value: 0.6 }, turfClumps: { value: 0.5 } };
let size = 0.03;

export function setTurf(t: Turf): void {
  [shared.turfNoise.value, shared.turfHue.value, shared.turfShare.value, shared.turfClumps.value] = [t.noise, t.hue, t.share, t.clumps];
  size = t.size;
}

/** How large one is where a pixel of the picture is `pixel` cells wide. Any larger than a pixel, and one sees squares instead of a fine
 *  grain. They may be a little smaller: the view only moves by whole pixels, so none of them flickers. */
export function grain(size: number, pixel: number): number {
  return size * 2 ** (Math.max(0, Math.ceil(2 * Math.log2((pixel * 0.75) / size))) / 2);
}
export const fitTurf = (pixel: number): number => (shared.turfSize.value = grain(size, pixel));

/** For the ground, which has its colour already. */
export function turfed<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vTurf;\nvarying float vTurfHigh;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTurf = position.xz;\nvTurfHigh = position.y;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float turfNoise, turfHue, turfSize, turfShare, turfClumps;
         varying vec2 vTurf;
         varying float vTurfHigh;
         float turfDice(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
         float turfSoft(vec2 p) {
           vec2 i = floor(p), f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(mix(turfDice(i), turfDice(i + vec2(1, 0)), f.x), mix(turfDice(i + vec2(0, 1)), turfDice(i + vec2(1, 1)), f.x), f.y);
         }
         // The colour with its pixels in it; they go to one side and to the other. clear: how much lighter and darker, 1 as in grass.
         vec3 turfOver(vec3 color, vec3 one_, vec3 other_, float clear) {
           if (turfNoise + turfHue <= 0.0) return color;
           vec2 one = floor(vTurf / turfSize + 2000.0);
           // On a slope they would be drawn out long: there each has a height of its own as well.
           vec3 spot = vec3(vTurf.x, vTurfHigh, vTurf.y);
           vec3 upright = normalize(cross(dFdx(spot), dFdy(spot)));
           if (abs(upright.y) < 0.8) one += floor(vTurfHigh / turfSize) * vec2(17.0, 59.0);
           vec2 there = vTurf + 300.0;
           float dense = smoothstep(0.34, 0.66, turfSoft(there * 0.45) * 0.65 + turfSoft(there * 1.3) * 0.35);
           if (turfDice(one + 19.7) >= turfShare * mix(1.0, dense * 1.4, turfClumps)) return color;
           // A few shades, no gradients.
           float light = floor(turfDice(one) * 5.0) * 0.5 - 1.0;
           float hue = floor(turfDice(one + 71.3) * 3.0) - 1.0;
           return color * (1.0 + 0.5 * turfNoise * clear * light) * mix(vec3(1.0), hue > 0.0 ? one_ : other_, abs(hue) * turfHue);
         }`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `// Green, and neither grain nor the bed of a river; or the brown of soil, bare or tilled, dry or wet; clay is lighter.
         bool turfGreen = diffuseColor.g > diffuseColor.r * 1.22 && diffuseColor.g > diffuseColor.b * 1.5;
         bool turfBrown = diffuseColor.r < 0.5 && abs(diffuseColor.r / max(diffuseColor.g, 1e-4) - 2.2) < 0.4 && diffuseColor.g > diffuseColor.b * 1.95;
         // To yellow-green and blue-green, or to ochre and russet.
         if (turfGreen) diffuseColor.rgb = turfOver(diffuseColor.rgb, vec3(1.75, 1.04, 0.6), vec3(0.45, 0.94, 1.7), 1.0);
         else if (turfBrown) diffuseColor.rgb = turfOver(diffuseColor.rgb, vec3(1.08, 1.3, 1.05), vec3(0.98, 0.72, 0.8), 1.0);
         #include <normal_fragment_begin>`,
      );
  };
  material.customProgramCacheKey = () => `${key} turf`;
  return material;
}

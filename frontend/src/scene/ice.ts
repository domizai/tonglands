/** Ice on the water. It begins at the shore and closes over the middle last. The shader of the water draws it. */

import type { Material } from "three";
import * as palette from "./palette";
import { REACH, shore } from "./shore";
import { SNOW, snow } from "./snow";

const rgb = ({ r, g, b }: { r: number; g: number; b: number }) => `vec3(${[r, g, b].map((v) => v.toFixed(4)).join(", ")})`;

/** So many at once, as sent to the graphics card. */
export const HOLES = 8;

/** How far from the shore, in cells, all is frozen when half of it is. */
const HALF = REACH * 0.45;

/** iceAt(place, shore): 0 open water, 1 ice; `shore` is what the map of the shore says there. It goes after SNOW. */
export const ICE = `
  uniform float iceMuch;
  const vec3 icePit = ${rgb(palette.ice.pit)};
  uniform vec3 iceHoles[${HOLES}]; // where somebody fishes: x, z, and how large
  /** How far it is to the edge of the nearest hole, in shares of its size: less than 0 inside. */
  float iceHole(vec2 p) {
    float near = 9.0;
    for (int i = 0; i < ${HOLES}; i++) {
      vec3 h = iceHoles[i];
      if (h.z <= 0.0) break;
      vec2 d = p - h.xy;
      if (dot(d, d) > 1.0) continue;
      // Hacked, not drilled: with corners.
      float turn = atan(d.y, d.x);
      near = min(near, length(d) / (h.z * (1.0 + 0.1 * sin(turn * 5.0 + h.x * 7.0) + 0.07 * sin(turn * 8.0 + h.y * 5.0))) - 1.0);
    }
    return near;
  }
  float iceAt(vec2 p, float shore) {
    float much = iceMuch * snowHere(p).g;
    if (much <= 0.0 || iceHole(p) < 0.0) return 0.0;
    if (much >= 0.99) return 1.0;
    float rough = snowSoft(p * 1.1 + 60.0) * 0.6 + snowSoft(p * 3.7 + 11.0) * 0.4;
    // The map ends at its reach: whatever is further out freezes last of all.
    float front = much * ${(HALF * 2).toFixed(2)} * 1.25;
    return smoothstep(-0.05, 0.05, front - shore * ${REACH.toFixed(1)} - (rough - 0.35) * 1.1 * min(1.0, much * 3.0));
  }
  vec3 iceLook(vec2 p, float deep) {
    float cloudy = snowSoft(p * 0.8 + 5.0) * 0.55 + snowSoft(p * 2.9 + 70.0) * 0.45;
    // Dark and clear over deep water, white where air is frozen in and near the bank.
    vec3 c = mix(${rgb(palette.ice.clear)}, ${rgb(palette.ice.frost)}, clamp(0.25 + cloudy * 0.8 - 0.35 * clamp(deep, 0.0, 1.0), 0.0, 1.0));
    // The wind sweeps some of the snow off it.
    float snowy = smoothstep(0.5, 0.56, snowMuch * snowHere(p).r * 0.45 + (snowSoft(p * 0.9 + 21.0) * 0.6 + snowSoft(p * 3.3 + 44.0) * 0.4 - 0.5) * 0.9);
    c = mix(c, snowWhite, snowy * step(0.001, snowMuch * snowHere(p).r));
    // Crumbs of ice around a hole.
    float rim = iceHole(p);
    return mix(c, vec3(0.93, 0.97, 1.0), (1.0 - smoothstep(0.12, 0.5, rim)) * step(0.3, snowDice(floor(p * 26.0)) + 0.55 * (1.0 - smoothstep(0.0, 0.25, rim))));
  }
  vec3 iceUp(vec2 p) {
    return vec3((snowSoft(p * 1.7) - 0.5) * 0.08, 1.0, (snowSoft(p * 1.7 + 33.0) - 0.5) * 0.08);
  }`;


/** For what swims in the water or drifts on it: where ice has closed over it one sees nothing of it, up to the very edge of the ice. */
export function underIce<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, snow, { shoreMap: shore.shoreMap, shoreSize: shore.shoreSize });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D shoreMap;\nuniform vec2 shoreSize;\n${SNOW}${ICE}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         {
           vec2 swims = (transpose(mat3(viewMatrix)) * -vViewPosition + cameraPosition).xz;
           if (iceAt(swims, texture2D(shoreMap, swims / shoreSize + 0.5).r) > 0.5) discard;
         }`,
      );
  };
  material.customProgramCacheKey = () => `${key} under ice`;
  return material;
}

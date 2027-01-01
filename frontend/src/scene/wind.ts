/** Wind one can see. A field of gusts travels over the land with the wind: wide fronts, and calm between them. Grass,
 *  leaves, trees and grain all ask the same field, so that one can watch a gust run over a meadow and reach a tree.
 *  In a gust they lean away from the wind and flutter; after it they come up again. */

import { type Material, Vector2 } from "three";

/** After so many gusts the field repeats. */
const ROUND = 256;

export const wind = {
  windTime: { value: 0 },
  /** Where it blows to, 1 long, and how strongly. */
  windWay: { value: new Vector2(1, 0) },
  windForce: { value: 0 },
  /** How far the field has come, in gusts. */
  windTravel: { value: 0 },
  /** From one front to the next about twice this, in cells. */
  gustSize: { value: 8 },
  /** How much stronger the wind is in a gust; 0: it blows evenly. */
  gustiness: { value: 1 },
};
const now = new Vector2();

/** `to`: where the wind blows and how strongly, 1 for a fresh one. News of it come only once in a while: it turns
 *  and freshens gradually. */
export function blow(t: number, dt: number, to: Vector2): void {
  now.lerp(to, 1 - Math.exp(-dt * 1.2));
  const force = now.length();
  wind.windTime.value = t;
  wind.windForce.value = Math.min(3, force);
  if (force > 0.02) wind.windWay.value.copy(now).divideScalar(force);
  // Gusts run on even in a light wind, only more slowly.
  wind.windTravel.value = (wind.windTravel.value + (dt * (1.5 + 4.5 * Math.min(3, force))) / wind.gustSize.value) % ROUND;
}

/** For vertex shaders: gust(place), 0 to 1, and push(gust), how far something slender leans: 0 upright, 1 flat. */
export const WIND = `
  uniform float windTime, windForce, windTravel, gustSize, gustiness;
  uniform vec2 windWay;
  float windHash(vec2 i) {
    i = mod(i, ${ROUND.toFixed(1)});
    vec3 q = fract(vec3(i.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float windNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(windHash(i), windHash(i + vec2(1.0, 0.0)), f.x), mix(windHash(i + vec2(0.0, 1.0)), windHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float gust(vec2 place) {
    // Short along the wind, wide across it.
    vec2 p = vec2(dot(place, windWay) / gustSize - windTravel, dot(place, vec2(-windWay.y, windWay.x)) / (gustSize * 1.9));
    return smoothstep(0.38, 0.78, windNoise(p) * 0.72 + windNoise(p * 2.0 + 17.0) * 0.28);
  }
  float push(float g) { return 1.0 - exp(-windForce * (0.12 + 0.75 * g * gustiness)); }
  /** Grass laid over by a gust shines, and what stands upright between two is a little darker: waves of light. */
  float sheen(float g) { return 1.0 + (0.42 * g - 0.13) * min(1.5, gustiness) * min(1.0, windForce); }`;

/** Lets the waves of light run over the green parts of the ground too, under the grass and where from afar there is none. */
export function shining<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vMeadow;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMeadow = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vMeadow;\n${WIND}`)
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
         // Green, and not one of the cut sides.
         if (diffuseColor.g > diffuseColor.r * 1.05 && diffuseColor.g > diffuseColor.b * 1.5 && dot(normal, viewMatrix[1].xyz) > 0.6) diffuseColor.rgb *= sheen(gust(vMeadow));`,
      );
  };
  material.customProgramCacheKey = () => `${key} shining`;
  return material;
}

/** Lets whatever is made of this material sway as a whole, the more the higher up. `tall`: how high it is, `bend`: how
 *  far its top goes in a strong gust, both in cells before it is scaled. */
export function swaying<M extends Material>(material: M, tall: number, bend: number): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const size = { value: [tall, bend] };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, wind, { sways: size });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float sways[2];\n${WIND}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
         {
           vec2 foot = instanceMatrix[3].xz;
           float g = gust(foot);
           float high = max(0.0, position.y) / sways[0];
           float swing = sin(windTime * 2.1 + foot.x * 1.7 + foot.y * 2.3) * 0.18 * (0.2 + g) * min(1.0, windForce);
           // From the world to the plant, which is turned and scaled.
           vec3 way = transpose(mat3(instanceMatrix)) * vec3(windWay.x, 0.0, windWay.y) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
           transformed += way * sways[1] * high * high * (push(g) + swing);
         }
         #endif`,
      );
  };
  material.customProgramCacheKey = () => `${key} sway`;
  return material;
}

/** A dithered hole in trees, right where a creature is behind them: in its middle nothing of them is left, and towards its edge
 *  more and more dots are. The rest of a tree stays as it is, and so does its shadow. Whatever else is in front of a creature
 *  has no hole: its outline shows on it (outlines.ts). */

import { type Material, Vector4 } from "three";
import { LOOK } from "../look";

/** Creatures that are looked out for in all, and behind a single tree. */
export const MOST = 96;
export const EACH = 8;
/** The hole around the middle of a Tongling, in cells: up to the first it is clear, at the second it ends. */
const GAP = [0.62, 1] as const;
/** What is so much nearer to the viewer than the creature is cut, from the first on in part, from the second on wholly. It has to be all gone
 *  before it is in front of its body: a branch that touches it would lie over it in dots otherwise. */
const BEFORE = [-0.12, 0] as const;
/** One looks down at them, so their feet are further away than their middle: by so much for each cell further down on the screen, at 35 degrees. */
const FEET = 0.7;
/** How large the hole is for something with its middle so high above the ground: 1 for a Tongling. */
export const wide = (middle: number): number => Math.max(0.6, Math.min(4, middle / 0.45));

const shared = { hiders: { value: Array.from({ length: MOST }, () => new Vector4()) }, hiding: { value: 0 } };
/** Whether trees have holes. If not, outlines show who is behind them, too. */
export const givesWay = { value: LOOK.see_through };

let known = 0;
/** The middles of the creatures that should be seen, most important first, and in `w` how large a hole each needs. */
export function showBehind(places: readonly Vector4[]): void {
  known = Math.min(MOST, places.length);
  shared.hiding.value = givesWay.value ? known : 0;
  for (let i = 0; i < known; i++) shared.hiders.value[i].copy(places[i]);
}

/** Where they are: whoever is looked out for. */
export const places = (): readonly Vector4[] => shared.hiders.value.slice(0, known);

const step = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** How much of a hole there is at a point, 0 to 1, from where it lies beside a creature: as in the shader below. */
export const gap = (right: number, up: number, nearer: number, size = 1): number => (1 - step(...GAP, Math.hypot(right, up) / size)) * step(...BEFORE, nearer - FEET * Math.min(0, up));

/** Whether a dot stays where only the share `there` of them does. Every value from 0 to 1 once in four by four pixels. */
const DOTS = `
  float grain2(vec2 a) { a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }
  bool stays(vec2 pixel, float there) {
    vec2 dot4 = mod(floor(pixel), 4.0);
    return there >= 0.99 || grain2(dot4 * 0.5) * 0.25 + grain2(dot4) + 0.03 <= there;
  }`;

/** For things that stand there many times. `tall` and `broad` (its radius): the size of one in cells, before it is scaled. */
export function seeThrough<M extends Material>(material: M, tall: number, broad: number): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const size = { value: [tall, broad] };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared, { thing: size });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform vec4 hiders[${MOST}];\nuniform int hiding;\nuniform float thing[2];\nflat varying ivec4 vWho, vWhoElse;\nvarying vec3 vSeen;`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         {
           mat4 own = modelMatrix;
           #ifdef USE_INSTANCING
             own = modelMatrix * instanceMatrix;
           #endif
           vec3 foot = (viewMatrix * own * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
           vec3 rise = (viewMatrix * own * vec4(0.0, thing[0], 0.0, 0.0)).xyz;
           float broad = thing[1] * length(own[0].xyz);
           // Those it can hide: beside its stem on the screen, and not in front of all of it. If there are too many, the closest.
           int who[${EACH}];
           float far[${EACH}];
           for (int n = 0; n < ${EACH}; n++) { who[n] = -1; far[n] = 1e3; }
           for (int i = 0; i < hiding; i++) {
             vec3 to = (viewMatrix * vec4(hiders[i].xyz, 1.0)).xyz - foot;
             float t = clamp(dot(to.xy, rise.xy) / max(1e-4, dot(rise.xy, rise.xy)), 0.0, 1.0);
             float away = length(to.xy - rise.xy * t) - hiders[i].w;
             if (away > broad + 0.5 || to.z > rise.z * t + broad + 0.3 + 0.35 * hiders[i].w) continue;
             int last = 0;
             for (int n = 1; n < ${EACH}; n++) if (far[n] > far[last]) last = n;
             if (away < far[last]) { far[last] = away; who[last] = i; }
           }
           vWho = ivec4(who[0], who[1], who[2], who[3]);
           vWhoElse = ivec4(who[4], who[5], who[6], who[7]);
         }`,
      )
      .replace("#include <project_vertex>", "#include <project_vertex>\nvSeen = mvPosition.xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform vec4 hiders[${MOST}];
         flat varying ivec4 vWho, vWhoElse;
         varying vec3 vSeen;
         float gap(int i) {
           if (i < 0) return 0.0;
           vec3 p = vSeen - (viewMatrix * vec4(hiders[i].xyz, 1.0)).xyz;
           return (1.0 - smoothstep(${GAP[0].toFixed(2)}, ${GAP[1].toFixed(2)}, length(p.xy) / hiders[i].w)) * smoothstep(${BEFORE[0].toFixed(2)}, ${BEFORE[1].toFixed(2)}, p.z - ${FEET.toFixed(2)} * min(0.0, p.y));
         }
         ${DOTS}`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
         float hole = 0.0;
         for (int n = 0; n < 4; n++) hole = max(hole, max(gap(vWho[n]), gap(vWhoElse[n])));
         if (!stays(gl_FragCoord.xy, 1.0 - hole)) discard;`,
      );
  };
  material.customProgramCacheKey = () => `${key} see`;
  return material;
}

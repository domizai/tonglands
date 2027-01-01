/** Borders between two kinds of ground, frayed instead of straight. A facet knows the colours of its three neighbours;
 *  near an edge a pattern of noise decides for every pixel which of the two colours shows. Both sides ask the same noise
 *  with opposite signs, so that a tongue of the one is a bay in the other. */

import { BufferAttribute, type BufferGeometry, type Color, type Material } from "three";
import type { Work } from "./work";

export const fray = {
  /** How far it goes at most, in cells; 0: straight borders. */
  frayWide: { value: 0.5 },
  /** Size of the tongues and bays, in cells. */
  fraySize: { value: 0.5 },
  /** How much of it are single grains, 0 to 1. */
  frayGrain: { value: 0.5 },
  /** Size of a grain, in cells: about a pixel of the picture, as the shades in the grass (see turf.ts). */
  frayFine: { value: 0.015 },
};

/** What is on the other side of an edge. `first`: which of the two gives way where the noise is high. */
export interface Beyond {
  color: Color;
  first: boolean;
}

/** Triangles that are parts of larger ones: which one, its corners and colour, and where in it their own three corners lie. */
export interface Part {
  of: number;
  whole: number[][];
  color: Color;
  shares: number[][];
}

/** `beyond`: for every triangle, what lies across the edge opposite of its first, second and third corner. With `parts`, for
 *  every one of which they are parts. */
export function* neighbouring(g: BufferGeometry, beyond: (Beyond | null)[], parts: Part[]): Work<void> {
  const corners = parts.length * 3;
  const rim = new Float32Array(corners * 3);
  const across = [0, 1, 2].map(() => new Uint16Array(corners * 4));
  for (let t = 0; t < parts.length; t++) {
    if (t % 256 === 255) yield;
    const { of, whole, color, shares } = parts[t];
    const [a, b, c] = whole;
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const sides = [[b, c], [a, c], [a, b]];
    for (let k = 0; k < 3; k++) {
      const [q, r] = sides[k];
      // How far a corner is from the edge opposite; in between it runs evenly.
      const high = area / Math.max(1e-6, Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2]));
      for (let v = 0; v < 3; v++) rim[(t * 3 + v) * 3 + k] = high * shares[v][k];
      const it = beyond[of * 3 + k];
      const [red, green, blue] = it ? [it.color.r, it.color.g, it.color.b] : [color.r, color.g, color.b];
      for (let v = 0; v < 3; v++) across[k].set([red * 65535, green * 65535, blue * 65535, it?.first ? 65535 : 0].map((n) => Math.min(65535, Math.round(n))), (t * 3 + v) * 4);
    }
  }
  g.setAttribute("rim", new BufferAttribute(rim, 3));
  across.forEach((list, k) => g.setAttribute(`across${k}`, new BufferAttribute(list, 4, true)));
}

/** For a material with a colour per facet, on a geometry with neighbours(). */
export function frayed<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, fray);
    const names = "varying vec3 vRim;\nvarying vec4 vAcross0, vAcross1, vAcross2;\nvarying vec3 vSpot;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec3 rim;\nattribute vec4 across0, across1, across2;\n${names}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRim = rim;\nvAcross0 = across0;\nvAcross1 = across1;\nvAcross2 = across2;\nvSpot = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float frayWide, fraySize, frayGrain, frayFine;
         ${names}
         float frayDice(vec3 p) { vec3 q = fract(p * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
         float frayFlat(vec3 i, vec2 f) {
           return mix(mix(frayDice(i), frayDice(i + vec3(1, 0, 0)), f.x), mix(frayDice(i + vec3(0, 0, 1)), frayDice(i + vec3(1, 0, 1)), f.x), f.y);
         }
         // In space, not seen from above: on a slope everything would be drawn out long.
         float frayNoise(vec3 p) {
           vec3 i = floor(p), f = fract(p);
           f = f * f * (3.0 - 2.0 * f);
           return mix(frayFlat(i, f.xz), frayFlat(i + vec3(0, 1, 0), f.xz), f.y);
         }
         void frayTry(float there, float edge, vec4 other, inout float best, inout vec3 color) {
           float over = (other.a > 0.5 ? there : -there) - edge;
           if (over > best) { best = over; color = other.rgb; }
         }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         if (frayWide > 0.0 && min(vRim.x, min(vRim.y, vRim.z)) < frayWide) {
           vec3 p = vSpot / fraySize + 140.0;
           float large = (frayNoise(p) - 0.5) * 1.3 + (frayNoise(p * 2.7 + 7.0) - 0.5) * 0.9;
           // Grains as fine as a pixel, and always at the same place on the ground.
           float grain = (frayDice(floor(vSpot / frayFine + 2000.0)) - 0.5) * 2.0;
           float there = clamp(mix(large, grain, frayGrain), -1.0, 1.0) * frayWide;
           float best = 0.0;
           frayTry(there, vRim.x, vAcross0, best, diffuseColor.rgb);
           frayTry(there, vRim.y, vAcross1, best, diffuseColor.rgb);
           frayTry(there, vRim.z, vAcross2, best, diffuseColor.rgb);
         }`,
      );
  };
  material.customProgramCacheKey = () => `${key} frayed`;
  return material;
}

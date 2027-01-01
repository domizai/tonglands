/** A soft, bright seam where water meets land. The shader of the water draws it; what it has to know is how far every point is
 *  from the nearest shore. That stands in a map, made from the line in which the surface cuts the ground as it is really built. */

import { type Color, DataTexture, LinearFilter, RedFormat, UnsignedByteType, Vector2 } from "three";
import * as palette from "./palette";
import { finish, type Work } from "./work";

/** As far as the map knows, in cells. */
export const REACH = 3;
/** Points of the map along a cell: fewer in large worlds. */
export const fine = (w: number, h: number) => Math.max(2, Math.min(10, Math.floor(1280 / Math.max(w, h))));

export interface Corner {
  x: number;
  z: number;
  ground: number;
  /** Of the water, or NaN if there is none near. */
  level: number;
}
/** From x, z to x, z, from the middle of the block. */
export type Piece = [x0: number, z0: number, x1: number, z1: number];

/** Where the water ends: in every facet of the ground of which one part lies under water and another above. `finer`: the parts of a facet that
 *  is not even, or null. */
export function waterline(w: number, h: number, corner: (i: number, j: number) => Corner, finer?: (x: number, y: number, ps: Corner[]) => Corner[][] | null): Piece[] {
  const out: Piece[] = [];
  const one = (ps: Corner[]) => {
    const deep = ps.map((p) => p.level - p.ground);
    if (deep.some(Number.isNaN)) return;
    const ends: number[] = [];
    for (let k = 0; k < 3; k++) {
      const [a, b, p, q] = [deep[k], deep[(k + 1) % 3], ps[k], ps[(k + 1) % 3]];
      if (a > 0 === b > 0) continue;
      const f = a / (a - b);
      ends.push(p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f);
    }
    if (ends.length === 4) out.push(ends as Piece);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cut = (...ps: Corner[]) => (finer?.(x, y, ps) ?? [ps]).forEach(one);
      const [nw, ne, sw, se] = [corner(x, y), corner(x + 1, y), corner(x, y + 1), corner(x + 1, y + 1)];
      if (Math.abs(nw.ground - se.ground) < Math.abs(ne.ground - sw.ground)) cut(nw, sw, se), cut(nw, se, ne); // split like the ground
      else cut(nw, sw, ne), cut(ne, sw, se);
    }
  }
  return out;
}

/** For every point how far it is to the nearest of these pieces: 0 to 255 for 0 to REACH cells. */
export const away = (...of: Parameters<typeof measuring>): Uint8Array => finish(measuring(...of));
function* measuring(w: number, h: number, pieces: Piece[], per = fine(w, h)): Work<Uint8Array> {
  const [cols, rows] = [w * per, h * per];
  const best = new Float32Array(cols * rows).fill(REACH * REACH);
  for (const [n, [x0, z0, x1, z1]] of pieces.entries()) {
    if (n % 16 === 15) yield;
    const [ax, az, dx, dz] = [x0 + w / 2, z0 + h / 2, x1 - x0, z1 - z0];
    const long = Math.max(1e-9, dx * dx + dz * dz);
    const span = (p: number, d: number, most: number) => [Math.max(0, Math.floor((Math.min(p, p + d) - REACH) * per)), Math.min(most - 1, Math.ceil((Math.max(p, p + d) + REACH) * per))];
    const [[i0, i1], [j0, j1]] = [span(ax, dx, cols), span(az, dz, rows)];
    for (let j = j0; j <= j1; j++) {
      const pz = (j + 0.5) / per - az;
      for (let i = i0; i <= i1; i++) {
        const px = (i + 0.5) / per - ax;
        const f = Math.max(0, Math.min(1, (px * dx + pz * dz) / long));
        const far = (px - f * dx) ** 2 + (pz - f * dz) ** 2;
        const k = j * cols + i;
        if (far < best[k]) best[k] = far;
      }
    }
  }
  return Uint8Array.from(best, (v) => Math.round((Math.sqrt(v) / REACH) * 255));
}

export const shoreMap = (...of: Parameters<typeof mapping>): DataTexture => finish(mapping(...of));
/** The same bit by bit. */
export function* mapping(w: number, h: number, pieces: Piece[]): Work<DataTexture> {
  const per = fine(w, h);
  const map = new DataTexture(yield* measuring(w, h, pieces, per), w * per, h * per, RedFormat, UnsignedByteType);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export interface Shore {
  wide: number;
  white: number;
  strong: number;
  soft: number;
  waves: number;
  uneven: number;
}

/** How it looks; the same for all water. */
export const shore = {
  shoreMap: { value: null as DataTexture | null },
  shoreSize: { value: new Vector2(1, 1) },
  /** In cells. */
  shoreWide: { value: 0.75 },
  /** 0: one doesn't see it, 1: it covers the water. */
  shoreStrong: { value: 0.75 },
  /** 0: with a clear edge, 1: it fades from the shore on. */
  shoreSoft: { value: 1 },
  /** How much it washes in and out, and how clearly thin lines run towards the shore. */
  shoreWaves: { value: 0.35 },
  /** How unevenly wide it is. */
  shoreUneven: { value: 0.35 },
  shoreTint: { value: palette.water.shore.clone() },
};

/** From light blue (0) to white (1). */
export const shoreColor = (white: number): Color => shore.shoreTint.value.copy(palette.water.shore).lerp(palette.water.surf, white);

/** For the fragment shader of the water: how much of the seam there is at a place, 0 to 1. */
export const SHORE = `
  uniform sampler2D shoreMap;
  uniform vec2 shoreSize;
  uniform float shoreWide, shoreStrong, shoreSoft, shoreWaves, shoreUneven;
  uniform vec3 shoreTint;
  float shoreHash(vec2 i) {
    vec3 q = fract(vec3(i.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float shoreNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(shoreHash(i), shoreHash(i + vec2(1.0, 0.0)), f.x), mix(shoreHash(i + vec2(0.0, 1.0)), shoreHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float shoreAt(vec2 p, float time) {
    if (shoreStrong <= 0.0 || shoreWide <= 0.0) return 0.0;
    float away = texture2D(shoreMap, p / shoreSize + 0.5).r * ${REACH.toFixed(1)};
    float rough = shoreNoise(p * 1.7 + vec2(time * 0.11, -time * 0.07)) * 0.65 + shoreNoise(p * 4.9 - vec2(time * 0.16, time * 0.12)) * 0.35;
    float place = shoreNoise(p * 0.45 + 7.0); // not everywhere at the same time
    float wash = sin(time * 0.95 + place * 12.0);
    float wide = shoreWide * max(0.12, 1.0 + shoreUneven * (rough - 0.5) * 2.4 + shoreWaves * 0.4 * wash);
    float seam = 1.0 - smoothstep(wide * (1.0 - shoreSoft) * 0.98, wide, away);
    seam = mix(seam, seam * seam, shoreSoft * 0.5);
    // Thin lines come in from outside, clearer the nearer they are.
    float far = shoreWide * 2.6;
    float run = fract(away / far + time * 0.13 + place * 3.0 + shoreUneven * (rough - 0.5) * 0.5);
    float line = smoothstep(0.0, 0.07, run) * (1.0 - smoothstep(0.07, 0.2, run)) * (1.0 - smoothstep(far * 0.35, far, away));
    return clamp(max(seam, line * shoreWaves * 0.75), 0.0, 1.0) * shoreStrong;
  }`;

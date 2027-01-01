/** Snow: a blanket with a depth of its own over the ground, white on whatever faces up, and tracks that stay in it until new
 *  snow has filled them. How high it lies follows from a few numbers and from the ground; what has trodden on it stands in a map. */

import { BufferAttribute, BufferGeometry, type BufferGeometry as Geometry, ClampToEdgeWrapping, DataTexture, LinearFilter, type Material, Mesh, MeshStandardMaterial, RGBAFormat, UnsignedByteType, Vector2, Vector3 } from "three";
import { type Block, Veg } from "./block";
import { clouded } from "./clouds";
import type { Land } from "./land";
import * as palette from "./palette";
import { finish, type Work } from "./work";

export interface Snowing {
  /** How much of it there is, 0 to 1; with little it lies in patches. */
  much: number;
  /** How high it lies when there is most, in cells. */
  deep: number;
  /** How much stays on trees, rocks and roofs, 0 to 1. */
  cling: number;
  /** How deep one sinks in, as a share of its height, 0 to 1. */
  prints: number;
  /** Seconds until new snow has filled a print; 0: it stays. */
  lasts: number;
  /** How much it glitters in the sun, 0 to 1. */
  glitter: number;
  /** How much of the water is frozen, 0 to 1: from the shore inwards. */
  ice: number;
}

/** From here on the ground counts as white, 0 to 1 of deep snow: as in systems/seasons.py. */
const COVERED = 0.15;
/** Whether it is snow that falls where it is so warm and so much of it lies already. `until`: up to how many degrees, over bare ground and
 *  over snow. */
export const flakes = (warmth: number, lies: number, [bare, covered]: readonly [number, number] = [1, 4]): boolean => warmth < (lies > COVERED ? covered : bare);

/** What is known of a cell, each 0 to 1. */
export interface Cold {
  snow: number;
  ice: number;
  leaf: number;
  /** Whether it is so cold there that snow falls. */
  falls: boolean;
}

/** Points of the blanket along a cell, and of the map of tracks: fewer in large worlds. */
export const meshed = (w: number, h: number) => Math.max(2, Math.min(8, Math.floor(320 / Math.max(w, h))));
export const tracked = (w: number, h: number) => Math.max(4, Math.min(16, Math.floor(1024 / Math.max(w, h))));

/** The map: red how far it is trodden down, green how much is pushed up beside that, blue how warm it is there, alpha how well
 *  a roof keeps the snow off. */
export const snow = {
  snowMap: { value: null as DataTexture | null },
  /** A point for every cell: red how much snow lies there, green how thick the ice is, blue how many leaves there are, alpha whether it
   *  is so cold that snow falls. */
  snowField: { value: null as DataTexture | null },
  snowSize: { value: new Vector2(1, 1) },
  snowMuch: { value: 0 },
  snowDeep: { value: 0.25 },
  snowCling: { value: 1 },
  snowPrints: { value: 0.75 },
  snowGlitter: { value: 0 },
  snowTime: { value: 0 },
  /** Size of a crystal, in cells. */
  snowCrystal: { value: 0.02 },
  iceMuch: { value: 0 },
  /** Holes in the ice: x, z from the middle of the block, and how large, in cells. The first without a size ends the list. */
  iceHoles: { value: Array.from({ length: 8 }, () => new Vector3()) },
  snowWhite: { value: palette.snow.white },
  snowShade: { value: palette.snow.trodden },
};

/** What every shader with snow in it needs. */
export const SNOW = `
  uniform sampler2D snowMap, snowField;
  uniform vec2 snowSize;
  uniform float snowMuch, snowDeep, snowCling, snowPrints, snowGlitter, snowTime, snowCrystal;
  uniform vec3 snowWhite, snowShade;
  float snowDice(vec2 i) {
    vec3 q = fract(vec3(i.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float snowSoft(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(snowDice(i), snowDice(i + vec2(1.0, 0.0)), f.x), mix(snowDice(i + vec2(0.0, 1.0)), snowDice(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  vec4 snowHere(vec2 p) { return texture2D(snowField, p / snowSize + 0.5); }
  /** How high it lies if nobody has been there: thin snow in patches, thick snow in gentle drifts. */
  float snowFresh(vec2 p, float hold) {
    float much = snowMuch * snowHere(p).r;
    if (much <= 0.0) return 0.0;
    float drifts = snowSoft(p * 0.55 + 40.0);
    float rough = snowSoft(p * 1.4 + 90.0) * 0.6 + snowSoft(p * 4.3 + 20.0) * 0.4;
    float share = much * (0.8 + 0.4 * drifts) - (1.0 - hold) * 1.25 - (1.0 - much) * rough * 0.75;
    return snowDeep * max(0.0, share);
  }
  /** And with its tracks. */
  float snowHigh(vec2 p, float hold) {
    vec4 there = texture2D(snowMap, p / snowSize + 0.5);
    // By a fire it has melted, with a ragged edge.
    float fresh = max(0.0, snowFresh(p, hold) - snowDeep * smoothstep(0.0, 0.8, there.b * (0.55 + 0.9 * snowSoft(p * 2.6 + 3.0))) * 1.3);
    if (there.a > 0.0) fresh *= 1.0 - clamp(there.a * (0.8 + 0.4 * snowSoft(p * 3.1 + 7.0)), 0.0, 1.0);
    return fresh * (1.0 - snowPrints * there.r + 0.3 * snowPrints * there.g);
  }`;

const shows = (g: Geometry, name: string) => g.getAttribute(name).array as Float32Array;

/** Heights of a mesh on a grid, `per` points to a cell: of the highest facet over every point. */
export const relief = (...of: Parameters<typeof relieving>): Float32Array => finish(relieving(...of));
function* relieving(at: ArrayLike<number>, w: number, h: number, per: number): Work<Float32Array> {
  const [cols, rows] = [w * per + 1, h * per + 1];
  const out = new Float32Array(cols * rows).fill(NaN);
  for (let o = 0; o < at.length; o += 9) {
    if (o % 2304 === 2295) yield;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => (k % 3 === 0 ? (at[o + k] + w / 2) * per : k % 3 === 2 ? (at[o + k] + h / 2) * per : at[o + k]));
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const [i0, i1] = [Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 1e-3)), Math.min(cols - 1, Math.floor(Math.max(ax, bx, cx) + 1e-3))];
    const [j0, j1] = [Math.max(0, Math.ceil(Math.min(az, bz, cz) - 1e-3)), Math.min(rows - 1, Math.floor(Math.max(az, bz, cz) + 1e-3))];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const s = ((i - ax) * (cz - az) - (j - az) * (cx - ax)) / area;
        const t = ((bx - ax) * (j - az) - (bz - az) * (i - ax)) / area;
        if (s < -2e-3 || t < -2e-3 || s + t > 1.002) continue;
        const y = ay + s * (by - ay) + t * (cy - ay);
        const k = j * cols + i;
        if (!(out[k] >= y)) out[k] = y;
      }
    }
  }
  return out;
}

/** The mean of all points within `reach` of each, twice over: without corners. */
export const evened = (...of: Parameters<typeof evening>): Float32Array => finish(evening(...of));
function* evening(from: Float32Array, cols: number, rows: number, reach: number): Work<Float32Array> {
  let now = from;
  for (let round = 0; round < 2; round++) {
    for (const [step, line, n, m] of [[1, cols, cols, rows], [cols, 1, rows, cols]]) {
      const to = new Float32Array(now.length);
      for (let j = 0; j < m; j++) {
        if (j % 32 === 31) yield;
        for (let i = 0; i < n; i++) {
          const [a, b] = [Math.max(0, i - reach), Math.min(n - 1, i + reach)];
          let sum = 0;
          for (let k = a; k <= b; k++) sum += now[j * line + k * step];
          to[j * line + i * step] = sum / (b - a + 1);
        }
      }
      now = to;
    }
  }
  return now;
}

const smooth = (from: number, to: number, v: number) => {
  const s = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return s * s * (3 - 2 * s);
};

/** Size of a hole somebody fishes through, from its middle, in cells. */
const HOLE = 0.24;
/** Side of the squares in which tracks are filled, in points: only where there are any. */
const TILE = 16;

/** What has trodden on it. Places are counted from the middle of the block, in cells. */
export class Tracks {
  readonly per: number;
  readonly cols: number;
  readonly rows: number;
  readonly data: Uint8Array;
  private readonly trodden: Float32Array;
  private readonly pushed: Float32Array;
  private readonly alive = new Set<number>();
  changed = true;

  constructor(readonly w: number, readonly h: number, per = tracked(w, h)) {
    [this.per, this.cols, this.rows] = [per, w * per, h * per];
    const n = this.cols * this.rows;
    this.data = new Uint8Array(n * 4);
    [this.trodden, this.pushed] = [new Float32Array(n), new Float32Array(n)];
  }

  /** An oval, `wide` across and `long` in the way it is turned to, both from its middle. `deep`: how far down, 0 to 1. */
  stamp(x: number, z: number, wide: number, long: number, turn: number, deep = 1): void {
    const [u, v] = [(x + this.w / 2) * this.per - 0.5, (z + this.h / 2) * this.per - 0.5];
    const reach = Math.max(wide, long) * 1.9 * this.per + 1;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    for (let j = Math.max(0, Math.ceil(v - reach)); j <= Math.min(this.rows - 1, Math.floor(v + reach)); j++) {
      for (let i = Math.max(0, Math.ceil(u - reach)); i <= Math.min(this.cols - 1, Math.floor(u + reach)); i++) {
        const [dx, dz] = [(i - u) / this.per, (j - v) / this.per];
        const away = Math.hypot((dx * cos - dz * sin) / wide, (dx * sin + dz * cos) / long);
        if (away > 1.9) continue;
        const k = j * this.cols + i;
        const down = deep * (1 - smooth(0.7, 1.15, away));
        const up = deep * smooth(0.95, 1.25, away) * (1 - smooth(1.25, 1.85, away));
        const before = this.trodden[k];
        this.trodden[k] = Math.max(before, down);
        // What is trodden down can't stand up beside it.
        this.pushed[k] = Math.max(this.pushed[k] * (1 - down), up * (1 - before));
        this.write(k);
        this.alive.add(Math.floor(j / TILE) * Math.ceil(this.cols / TILE) + Math.floor(i / TILE));
      }
    }
  }

  private write(k: number): void {
    const [r, g] = [Math.round(this.trodden[k] * 255), Math.round(this.pushed[k] * 255)];
    if (this.data[k * 4] === r && this.data[k * 4 + 1] === g) return;
    [this.data[k * 4], this.data[k * 4 + 1]] = [r, g];
    this.changed = true;
  }

  /** New snow: so much of a full print is filled. `lies`: whether there is any left at a place, in cells from the corner; where
   *  it has melted, the tracks are gone with it. */
  fill(amount: number, lies?: (x: number, y: number) => boolean): void {
    const across = Math.ceil(this.cols / TILE);
    for (const tile of this.alive) {
      const [i0, j0] = [(tile % across) * TILE, Math.floor(tile / across) * TILE];
      const much = lies && !lies((i0 + TILE / 2) / this.per, (j0 + TILE / 2) / this.per) ? 2 : amount;
      let left = false;
      for (let j = j0; j < Math.min(this.rows, j0 + TILE); j++) {
        for (let i = i0; i < Math.min(this.cols, i0 + TILE); i++) {
          const k = j * this.cols + i;
          if (!this.trodden[k] && !this.pushed[k]) continue;
          this.trodden[k] = Math.max(0, this.trodden[k] - much);
          this.pushed[k] = Math.max(0, this.pushed[k] - much);
          left ||= this.trodden[k] > 0 || this.pushed[k] > 0;
          this.write(k);
        }
      }
      if (!left) this.alive.delete(tile);
    }
  }

  clear(): void {
    this.fill(2);
  }

  /** Where snow melts, or where a roof keeps it off: 1 at the place itself, 0 from `wide` on. `much`: how well, 0 to 1. */
  free(places: readonly { x: number; z: number; wide: number; roof?: boolean; much?: number }[]): void {
    for (let k = 2; k < this.data.length; k += 4) this.data[k] = this.data[k + 1] = 0;
    for (const { x, z, wide, roof, much = 1 } of places) {
      const [u, v, reach] = [(x + this.w / 2) * this.per - 0.5, (z + this.h / 2) * this.per - 0.5, wide * this.per];
      for (let j = Math.max(0, Math.ceil(v - reach)); j <= Math.min(this.rows - 1, Math.floor(v + reach)); j++) {
        for (let i = Math.max(0, Math.ceil(u - reach)); i <= Math.min(this.cols - 1, Math.floor(u + reach)); i++) {
          const k = (j * this.cols + i) * 4 + (roof ? 3 : 2);
          this.data[k] = Math.max(this.data[k], 255 * much * (1 - smooth(roof ? 0.7 : 0.45, 1, Math.hypot(i - u, j - v) / reach)));
        }
      }
    }
    this.changed = true;
  }

  /** How much of the snow is missing at a place, by a fire or under a roof, 0 to 1. */
  kept(x: number, z: number): number {
    const [i, j] = [Math.floor((x + this.w / 2) * this.per), Math.floor((z + this.h / 2) * this.per)];
    const k = (j * this.cols + i) * 4;
    return i < 0 || j < 0 || i >= this.cols || j >= this.rows ? 0 : Math.max(this.data[k + 2], this.data[k + 3]) / 255;
  }

  /** How far down it is trodden at a place, 0 to 1. */
  at(x: number, z: number): number {
    const [i, j] = [Math.floor((x + this.w / 2) * this.per), Math.floor((z + this.h / 2) * this.per)];
    return i < 0 || j < 0 || i >= this.cols || j >= this.rows ? 0 : this.trodden[j * this.cols + i];
  }
}

function blanketMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, snow);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float even, hold, wall;\nvarying float vHold, vWall;\nvarying vec2 vFlat;\nvarying vec3 vSlope;\n${SNOW}`)
      .replace(
        "#include <begin_vertex>",
        `vFlat = position.xz;
         vHold = hold;
         vWall = step(0.5, wall);
         vSlope = normal;
         float thick = snowHigh(position.xz, hold);
         // Deep snow evens out what lies under it: it fills the hollows.
         float over = mix(position.y, max(position.y, even), smoothstep(0.02, 0.3, snowFresh(position.xz, hold)));
         vec3 transformed = vec3(position.x, wall > 1.5 ? position.y - 0.05 : over + thick + 0.015, position.z);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying float vHold, vWall;\nvarying vec2 vFlat;\nvarying vec3 vSlope;\n${SNOW}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         if (snowHigh(vFlat, vHold) < 0.004) discard;
         float down = texture2D(snowMap, vFlat / snowSize + 0.5).r;
         {
           // Its own slope, finer than the mesh: prints have edges.
           float e = 0.05;
           vec2 tilt = vec2(snowHigh(vFlat + vec2(e, 0.0), vHold) - snowHigh(vFlat - vec2(e, 0.0), vHold), snowHigh(vFlat + vec2(0.0, e), vHold) - snowHigh(vFlat - vec2(0.0, e), vHold)) / (2.0 * e);
           vec3 upright = normalize(vSlope) - (1.0 - vWall) * vec3(tilt.x, 0.0, tilt.y);
           normal = normalize((viewMatrix * vec4(upright, 0.0)).xyz);
         }
         diffuseColor.rgb = mix(snowWhite, snowShade, (1.0 - vWall) * down * snowPrints * smoothstep(0.02, 0.2, snowFresh(vFlat, vHold)));`,
      )
      .replace(
        "#include <opaque_fragment>",
        `#if NUM_DIR_LIGHTS > 0
           if (snowGlitter > 0.0 && vWall < 0.5) {
             // Single crystals, no larger than a pixel. Each lights up slowly, almost white, and fades away again.
             vec2 one = floor(vFlat / snowCrystal + 4000.0);
             if (snowDice(one) > 1.0 - 0.035 * snowGlitter) {
               float own = snowDice(one + 71.0);
               float lit = pow(max(0.0, sin(snowTime * (1.0 + 1.4 * snowDice(one + 13.0)) + own * 6.2832)), 3.0);
               // Only where the sun gets to.
               float sun = smoothstep(0.02, 0.3, dot(reflectedLight.directDiffuse, vec3(0.3333)));
               vec3 white = mix(directionalLights[0].color, vec3(dot(directionalLights[0].color, vec3(0.3333))), 0.7);
               outgoingLight += white * 0.4 * lit * sun;
             }
           }
         #endif
         #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => "snow";
  return clouded(m);
}

/** Lets snow lie on whatever is made of this material, where it faces up. `withers`: it is the ground
 *  or grass: what is green on it is dull in winter, and it is white only in patches when there is little snow. */
export function snowed<M extends Material>(material: M, withers = false): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, snow);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${SNOW}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         vec3 lying = transpose(mat3(viewMatrix)) * -vViewPosition + cameraPosition;
         vec4 snowCell = snowHere(lying.xz);
         ${withers ? `float bare = 1.0 - snowCell.b;
         if (bare > 0.0 && diffuseColor.g > diffuseColor.r * 1.05 && diffuseColor.g > diffuseColor.b * 1.3) {
           float dull = dot(diffuseColor.rgb, vec3(0.35, 0.55, 0.1));
           diffuseColor.rgb = mix(diffuseColor.rgb, dull * vec3(1.12, 0.92, 0.5), 0.75 * bare);
         }` : ""}
         float snowLies = snowMuch * snowCell.r;
         if (snowLies * snowCling > 0.0) {
           float upward = dot(normal, viewMatrix[1].xyz);
           float patchy = snowSoft(lying.xz * 2.7 + lying.y * 1.3) * 0.6 + snowSoft(lying.zx * 7.1 - lying.y * 3.1) * 0.4;
           float from = mix(1.15, 0.12, sqrt(snowLies) * snowCling);
           float on = smoothstep(from - 0.07, from + 0.07, upward + (patchy - 0.5) * 0.5);
           vec4 snowKept = texture2D(snowMap, lying.xz / snowSize + 0.5);
           on *= 1.0 - smoothstep(0.1, 0.5, snowKept.b);
           ${withers ? "on *= smoothstep(0.0, 0.02, snowFresh(lying.xz, 1.0)) * (1.0 - smoothstep(0.5, 0.9, snowKept.a)); // the ground: only where the blanket is" : ""}
           diffuseColor.rgb = mix(diffuseColor.rgb, snowWhite, on * 0.95);
         }`,
      );
  };
  material.customProgramCacheKey = () => `${key} snowed${withers ? " withers" : ""}`;
  return material;
}

/** Without a map a shader would read from nothing. */
const texture = (t: Tracks): DataTexture => {
  const map = new DataTexture(t.data, t.cols, t.rows, RGBAFormat, UnsignedByteType);
  map.minFilter = map.magFilter = LinearFilter;
  map.wrapS = map.wrapT = ClampToEdgeWrapping;
  map.needsUpdate = true;
  return map;
};
snow.snowMap.value = texture(new Tracks(1, 1, 1));

/** What is known of every cell, and what is shown: it follows slowly, for news come only once in a while. */
class Field {
  private readonly goal: Float32Array;
  private readonly now: Float32Array;
  private readonly data: Uint8Array;
  readonly map: DataTexture;
  private moves = false;

  constructor(readonly w: number, readonly h: number) {
    this.goal = new Float32Array(w * h * 4);
    for (let k = 2; k < this.goal.length; k += 4) this.goal[k] = 1; // no snow, no ice, all leaves
    this.now = this.goal.slice();
    this.data = Uint8Array.from(this.now, (v) => v * 255);
    this.map = new DataTexture(this.data, w, h, RGBAFormat, UnsignedByteType);
    this.map.minFilter = this.map.magFilter = LinearFilter;
    this.map.wrapS = this.map.wrapT = ClampToEdgeWrapping;
    this.map.needsUpdate = true;
  }

  set(cell: (x: number, y: number) => Cold, at_once: boolean): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const c = cell(x, y);
        this.goal.set([c.snow, c.ice, c.leaf, c.falls ? 1 : 0], (y * this.w + x) * 4);
      }
    }
    this.moves = true;
    this.pass(at_once ? Infinity : 0);
  }

  pass(dt: number): void {
    if (!this.moves) return;
    this.moves = false;
    const step = dt === Infinity ? 1 : 1 - Math.exp(-dt * 1.2);
    for (let k = 0; k < this.now.length; k++) {
      const left = this.goal[k] - this.now[k];
      if (!left) continue;
      this.now[k] = Math.abs(left) < 0.002 ? this.goal[k] : this.now[k] + left * step;
      if (this.now[k] !== this.goal[k]) this.moves = true;
      this.data[k] = Math.round(this.now[k] * 255);
    }
    this.map.needsUpdate = true;
  }

  /** Between the middles of the cells, as the graphics card reads it. */
  at(x: number, y: number, part: 0 | 1 | 2 | 3): number {
    const [u, v] = [Math.max(0, Math.min(this.w - 1, x - 0.5)), Math.max(0, Math.min(this.h - 1, y - 0.5))];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [i1, j1, f, g] = [Math.min(this.w - 1, i + 1), Math.min(this.h - 1, j + 1), u - i, v - j];
    const get = (a: number, b: number) => this.now[(b * this.w + a) * 4 + part];
    return (get(i, j) * (1 - f) + get(i1, j) * f) * (1 - g) + (get(i, j1) * (1 - f) + get(i1, j1) * f) * g;
  }

  /** The mean of the cells for which something holds, 0 if there are none. */
  mean(part: 0 | 1 | 2 | 3, of: (x: number, y: number) => boolean = () => true): number {
    let [sum, n] = [0, 0];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (of(x, y)) (sum += this.goal[(y * this.w + x) * 4 + part]), n++;
    return n ? sum / n : 0;
  }
  any(part: 0 | 1 | 2 | 3): boolean {
    for (let k = part; k < this.goal.length; k += 4) if (this.goal[k] > 0.004 || this.now[k] > 0.004) return true;
    return false;
  }
}
snow.snowField.value = new Field(1, 1).map;

interface Blanket {
  geometry: BufferGeometry;
  /** How well snow holds at each of its points, 0 to 1. */
  hold: Float32Array;
}

export class Snow {
  readonly mesh = new Mesh(new BufferGeometry(), blanketMaterial());
  private how: Snowing = { much: 1, deep: 0.25, cling: 1, prints: 0.75, lasts: 60, glitter: 0.35, ice: 1 };
  tracks = new Tracks(1, 1, 1);
  private field = new Field(1, 1);
  private block?: Block;
  private land?: Land;
  /** Whether the blanket lies on the land that is there now. */
  private laid = false;
  private hold: Float32Array = new Float32Array(0);
  /** Points of the blanket along a cell. */
  per = 1;
  private waits = 0;
  private since = 0;
  /** On how much of the land snow falls right now, 0 to 1: it fills the tracks. */
  falling = 0;
  /** There is snow now, or none any more. */
  onChange?: () => void;

  constructor() {
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  set(how: Snowing): void {
    this.how = { ...how };
    [snow.snowMuch.value, snow.snowDeep.value, snow.snowCling.value, snow.snowPrints.value] = [how.much, how.deep, how.cling, how.prints];
    [snow.snowGlitter.value, snow.iceMuch.value] = [how.glitter, how.ice];
    this.lay();
  }

  /** The land is new, or not the same any more. Tracks stay as long as it is the same piece. */
  /** `blanket`: made beforehand (making). */
  over(block: Block, land: Land, blanket?: Blanket): void {
    if (this.tracks.w !== block.w || this.tracks.h !== block.h) {
      this.tracks = new Tracks(block.w, block.h);
      snow.snowMap.value?.dispose();
      snow.snowMap.value = texture(this.tracks);
      snow.snowSize.value.set(block.w, block.h);
      this.renewField(block);
      this.holes.clear();
    }
    [this.block, this.land, this.laid] = [block, land, false];
    this.lay(blanket);
  }
  /** The blanket for a land that is about to come, if there is snow: it takes a while. */
  *making(block: Block, land: Land): Work<Blanket | undefined> {
    return this.mesh.visible ? yield* this.blanket(block, land) : undefined;
  }
  private renewField({ w, h }: { w: number; h: number }): void {
    snow.snowField.value?.dispose();
    this.field = new Field(w, h);
    snow.snowField.value = this.field.map;
    this.fresh = true;
  }
  /** Nothing is known of it yet: what comes first is shown at once. */
  private fresh = true;

  /** Holes somebody fishes through right now: they open quickly and freeze over again afterwards. */
  private readonly holes = new Map<string, { x: number; z: number; size: number; used: boolean }>();
  /** Where lines go down into the water, from the middle of the block. */
  lines(at: readonly { x: number; z: number }[]): void {
    for (const h of this.holes.values()) h.used = false;
    const b = this.block;
    for (const { x, z } of at) {
      if (!b || !this.frozen(x + b.w / 2, z + b.h / 2)) continue;
      // A line is never quite still, but its hole is.
      const known = [...this.holes.values()].find((h) => Math.hypot(h.x - x, h.z - z) < 0.3);
      if (known) known.used = true;
      else this.holes.set(`${x},${z}`, { x, z, size: 0, used: true });
    }
  }
  private pierce(dt: number): void {
    const all = snow.iceHoles.value;
    let n = 0;
    for (const [key, h] of this.holes) {
      h.size += ((h.used ? HOLE : -0.05) - h.size) * (1 - Math.exp(-dt * (h.used ? 5 : 1.6)));
      if (h.size <= 0.01 && !h.used) this.holes.delete(key);
      else if (n < all.length) all[n++].set(h.x, h.z, h.size);
    }
    for (; n < all.length; n++) all[n].set(0, 0, 0);
  }

  /** What is known of every cell of the block. Ice reaches onto the bank, and snow over the water's edge, so that neither fades out there. */
  cells(b: Block, cell: (x: number, y: number) => Cold): void {
    if (this.field.w !== b.w || this.field.h !== b.h) this.renewField(b);
    const near = (x: number, y: number, wet: boolean, part: "snow" | "ice"): number | null => {
      let [sum, n] = [0, 0];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (b.inside(x + i, y + j) && b.wet(x + i, y + j) === wet) (sum += cell(x + i, y + j)[part]), n++;
      return n ? sum / n : null;
    };
    this.field.set((x, y) => {
      const c = cell(x, y);
      return b.wet(x, y) ? { ...c, snow: near(x, y, false, "snow") ?? c.snow } : { ...c, ice: near(x, y, true, "ice") ?? 0 };
    }, this.fresh);
    this.fresh = false;
    this.lay();
  }
  /** How much of the water is under ice, 0 to 1. */
  get icy(): number {
    return this.how.ice * this.field.mean(1, (x, y) => this.block?.wet(x, y) ?? false);
  }
  /** Whether ice carries at a place in the block. */
  frozen(x: number, y: number): boolean {
    return this.how.ice * this.field.at(x, y, 1) > 0.9 && (this.block?.wet(Math.floor(x), Math.floor(y)) ?? false);
  }
  /** Whether there is ice at all on the water of that cell, however thin: it begins at the shore. */
  iced(x: number, y: number): boolean {
    return this.how.ice * this.field.at(x, y, 1) > 0.05 && (this.block?.wet(Math.floor(x), Math.floor(y)) ?? false);
  }
  /** Whether it is snow that falls there. */
  snows(x: number, y: number): boolean {
    return this.field.at(x, y, 3) > 0.5;
  }

  clear(): void {
    this.tracks.clear();
    this.tracks.free([]);
  }

  /** The first snow on a land that is shown already: its blanket is made bit by bit (first), and only then it is seen. */
  patient = false;
  wants = false;
  *first(): Work<() => void> {
    const [b, land] = [this.block, this.land];
    const made = b && land ? yield* this.blanket(b, land) : undefined;
    return () => {
      if (made && this.block === b && this.land === land) this.lay(made);
    };
  }

  /** Made only once there is snow. */
  private lay(made?: Blanket): void {
    const [b, land] = [this.block, this.land];
    const before = this.mesh.visible;
    this.mesh.visible = this.how.much > 0 && this.how.deep > 0 && !!b && this.field.any(0);
    this.wants = this.mesh.visible && !this.laid && !made && this.patient;
    if (this.wants) this.mesh.visible = false;
    if (this.mesh.visible && !this.laid && b && land) {
      this.laid = true;
      this.mesh.geometry.dispose();
      const { geometry, hold } = made ?? finish(this.blanket(b, land));
      [this.mesh.geometry, this.hold, this.per] = [geometry, hold, meshed(b.w, b.h)];
    }
    if (before !== this.mesh.visible) this.onChange?.();
  }

  private *blanket(b: Block, land: Land): Work<Blanket> {
    const per = meshed(b.w, b.h);
    const [cols, rows] = [b.w * per + 1, b.h * per + 1];
    const ground = yield* relieving(shows((land.group.children[0] as Mesh).geometry, "position"), b.w, b.h, per);
    for (let k = 0; k < ground.length; k++) if (Number.isNaN(ground[k])) ground[k] = land.heightAt((k % cols) / per, Math.floor(k / cols) / per);
    const even = yield* evening(ground, cols, rows, Math.round(per * 0.45));
    // It holds on slopes that aren't too steep, not in water, and less under trees.
    const hold = new Float32Array(cols * rows);
    const over = (i: number, j: number) => even[Math.max(0, Math.min(rows - 1, j)) * cols + Math.max(0, Math.min(cols - 1, i))];
    for (let j = 0; j < rows; j++) {
      if (j % 8 === 7) yield;
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const [x, y] = [i / per, j / per];
        const slope = Math.hypot(over(i + 1, j) - over(i - 1, j), over(i, j + 1) - over(i, j - 1)) * (per / 2);
        const water = land.waterAt(Math.min(b.w - 1e-3, x), Math.min(b.h - 1e-3, y), null);
        hold[k] = water !== null && water > ground[k] - 0.02 ? 0 : 1 - smooth(1.3, 2.4, slope);
      }
    }
    for (let y = 0; y < b.h; y++) {
      for (let x = 0; x < b.w; x++) {
        const veg = b.veg(x, y);
        if (veg !== Veg.TREE && veg !== Veg.FRUIT_TREE) continue;
        for (let j = Math.max(0, (y - 1) * per); j <= Math.min(rows - 1, (y + 2) * per); j++) {
          for (let i = Math.max(0, (x - 1) * per); i <= Math.min(cols - 1, (x + 2) * per); i++) hold[j * cols + i] *= 1 - 0.45 * (1 - smooth(0.25, 1.1, Math.hypot(i / per - x - 0.5, j / per - y - 0.5)));
        }
      }
    }
    const holding = yield* evening(hold, cols, rows, 1);
    const at: number[] = [];
    const [ups, evens, holds, walls]: number[][] = [[], [], [], []];
    const point = (i: number, j: number, up: [number, number, number], wall: number) => {
      const k = j * cols + i;
      at.push(i / per - b.w / 2, ground[k], j / per - b.h / 2);
      ups.push(...up);
      evens.push(even[k]);
      holds.push(holding[k]);
      walls.push(wall);
      return walls.length - 1;
    };
    for (let j = 0; j < rows; j++) {
      if (j % 8 === 7) yield;
      for (let i = 0; i < cols; i++) point(i, j, [(-(over(i + 1, j) - over(i - 1, j)) * per) / 2, 1, (-(over(i, j + 1) - over(i, j - 1)) * per) / 2], 0);
    }
    const faces: number[] = [];
    yield;
    for (let j = 0; j < rows - 1; j++) {
      if (j % 32 === 31) yield;
      for (let i = 0; i < cols - 1; i++) {
        const k = j * cols + i;
        faces.push(k, k + cols, k + cols + 1, k, k + cols + 1, k + 1);
      }
    }
    // Where the block is cut one sees how high it lies.
    const side = (n: number, place: (i: number) => [number, number], up: [number, number, number], flip: boolean) => {
      for (let i = 0; i < n; i++) {
        const [a, c] = [point(...place(i), up, 1), point(...place(i), up, 2)];
        if (!i) continue;
        if (flip) faces.push(a - 2, a, c, a - 2, c, c - 2);
        else faces.push(a - 2, c, a, a - 2, c - 2, c);
      }
    };
    side(cols, (i) => [i, rows - 1], [0, 0, 1], false);
    side(cols, (i) => [i, 0], [0, 0, -1], true);
    side(rows, (j) => [cols - 1, j], [1, 0, 0], true);
    side(rows, (j) => [0, j], [-1, 0, 0], false);
    const g = new BufferGeometry();
    for (const [name, list, n] of [["position", at, 3], ["normal", ups, 3], ["even", evens, 1], ["hold", holds, 1], ["wall", walls, 1]] as const) {
      yield;
      g.setAttribute(name, new BufferAttribute(new Float32Array(list), n));
    }
    g.setIndex(faces);
    return { geometry: g, hold: holding };
  }

  /** How high fresh snow lies at a place in the block, in cells from its north-west corner, on average; 0 without any. */
  depthAt(x: number, y: number): number {
    const b = this.block;
    if (!this.mesh.visible || !b || x < 0 || y < 0 || x > b.w || y > b.h) return 0;
    const hold = this.hold[Math.round(y * this.per) * (b.w * this.per + 1) + Math.round(x * this.per)] ?? 0;
    const { deep } = this.how;
    const much = this.how.much * this.field.at(x, y, 0);
    return deep * (1 - this.tracks.kept(x - b.w / 2, y - b.h / 2)) * Math.max(0, much - (1 - hold) * 1.25 - (1 - much) * 0.375);
  }
  /** On what one stands there: the snow under one's feet is trodden down. */
  underfoot(x: number, y: number): number {
    return this.depthAt(x, y) * (1 - this.how.prints);
  }

  /** Somebody stands or lands there on two feet. `size`: how large it is, 1 for a grown one. */
  step(x: number, y: number, facing: number, size = 1): void {
    const deep = this.depthAt(x, y);
    if (!deep) return;
    const { w, h, stamp } = { w: this.tracks.w, h: this.tracks.h, stamp: this.tracks.stamp.bind(this.tracks) };
    const [u, v] = [x - w / 2, y - h / 2];
    // Whoever has short legs sinks in up to the belly.
    const belly = smooth(0.05, 0.2, deep / size) * 0.7;
    if (belly > 0.02) stamp(u, v, 0.27 * size, 0.25 * size, facing, belly);
    for (const s of [-1, 1]) stamp(u + Math.cos(facing) * s * 0.135 * size, v - Math.sin(facing) * s * 0.135 * size, 0.085 * size, 0.12 * size, facing);
  }

  /** Somebody lies there. */
  rest(x: number, y: number, _facing: number, size = 1): void {
    this.roll(x, y, 0.32 * size);
  }

  /** Something round rolls over it, or rests there. */
  roll(x: number, y: number, wide: number, much = 0.85): void {
    if (this.depthAt(x, y)) this.tracks.stamp(x - this.tracks.w / 2, y - this.tracks.h / 2, wide, wide, 0, much);
  }

  /** By fires there is none, `strong`: how high each burns; and the better a shelter is kept, 0 to 1, the less lies in it. All in
   *  cells from the north-west corner. */
  free(fires: readonly { x: number; y: number; strong: number }[], shelters: readonly (readonly [x: number, y: number, state: number])[]): void {
    const at = (x: number, y: number) => ({ x: x - this.tracks.w / 2, z: y - this.tracks.h / 2 });
    this.tracks.free([
      ...fires.map(({ x, y, strong }) => ({ ...at(x, y), wide: 0.9 + 1.1 * Math.min(1, strong) })),
      ...shelters.map(([x, y, state]) => ({ ...at(x + 0.5, y + 0.5), wide: 0.79, roof: true, much: Math.min(1, state) })),
    ]);
  }

  /** `pixel`: how wide a pixel of the picture is, in cells. */
  update(dt: number, pixel = 0.02): void {
    snow.snowTime.value = (snow.snowTime.value + dt) % 3600;
    // From afar they get larger in steps, for none can be smaller than a pixel; in between they stay where they are.
    snow.snowCrystal.value = 0.02 * 2 ** Math.max(0, Math.ceil(Math.log2(pixel / 0.02) - 0.3));
    this.field.pass(dt);
    this.pierce(dt);
    this.waits += dt;
    // A map has 256 steps: it needn't be filled in every picture. Without new snow the wind levels tracks, slowly.
    if (this.waits > 0.4) {
      this.tracks.fill(this.how.lasts > 0 ? this.waits * (Math.min(1, this.falling) / this.how.lasts + 1 / (15 * this.how.lasts)) : 0, (x, y) => this.field.at(x, y, 0) * this.how.much > 0.01);
      this.waits = 0;
    }
    // Large maps take a while to hand over.
    this.since += dt;
    if (this.tracks.changed && this.since > (this.tracks.cols * this.tracks.rows) / 2e7) {
      snow.snowMap.value!.needsUpdate = true;
      this.tracks.changed = false;
      this.since = 0;
    }
  }
}

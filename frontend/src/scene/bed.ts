/** What one sees through shallow water: a bed of sand, pebbles and flat stones. It is painted on the ground under the water by
 *  parallax occlusion mapping: for every pixel the shader follows the line of sight, step by step, down into a map of heights,
 *  so that stones hide each other and show their sides. Their shadows are found in the same way, towards the sun. The water
 *  above only has to be clear enough (land.ts), and its waves bend what one sees. */

import { type Block, LAYER } from "./block";
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, type Material, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2 } from "three";
import { RIPPLES, ripples } from "./ripples";
import * as palette from "./palette";

export interface Bed {
  /** How clear shallow water is, 0 to 1; 0: as it was, and no bed. */
  clear: number;
  /** How much of the bed is covered with stones, 0 to 1, and how large they are, 1 as they were made. */
  stones: number;
  size: number;
  /** How far they stand out of the sand, in cells. */
  deep: number;
  /** In how many steps the shader follows the line of sight: the more, the more exact. 0: not at all, the bed is flat. When
   *  pictures come too slowly there are fewer, and in the end none (easeBed). */
  steps: number;
  /** How much the waves bend it, and how bright the ripples of light on it are, 0 to 1. */
  bend: number;
  light: number;
  /** How many real rocks lie in shallow water, 0 to 1. */
  rocks: number;
}
export const bed: Bed = { clear: 0, stones: 0.7, size: 1, deep: 0.16, steps: 16, bend: 0.5, light: 0.4, rocks: 0 };

/** The map repeats after so many cells, for stones of the usual size. */
const TILE = 6;
const FINE = 512;

const shared = {
  bedMap: { value: null as DataTexture | null },
  bedClear: { value: 0 },
  bedTile: { value: TILE },
  bedDeep: { value: 0.16 },
  bedSteps: { value: 16 },
  bedBend: { value: 0.5 },
  bedLight: { value: 0.4 },
  bedFrom: { value: new Vector2() },
  bedSand: { value: palette.bed.sand },
  bedStone0: { value: palette.bed.stones[0] },
  bedStone1: { value: palette.bed.stones[1] },
  bedStone2: { value: palette.bed.stones[2] },
};
/** For the water: how clear it is. */
export const clearness = shared.bedClear;

let share = 1;
/** How many steps there are, and how deep the bed is, if only so much can be shown, 0 to 1. It gets flatter with every step
 *  that is left out: when the last one goes, one doesn't see it go. */
export function eased(steps: number, deep: number, share: number): { steps: number; deep: number } {
  const left = Math.max(0, Math.min(1, (share - 0.15) / 0.6));
  const now = Math.max(0, Math.ceil(Math.round(steps) * left - 1e-9));
  return { steps: now, deep: now ? deep * Math.min(1, left * 1.5) : 0 };
}
/** `share`: how much can be shown at the wanted number of pictures a second (pace.ts). */
export function easeBed(now: number): void {
  share = now;
  const { steps, deep } = eased(bed.steps, bed.deep, share);
  shared.bedSteps.value = steps;
  shared.bedDeep.value = deep;
}
/** In how many steps it is worked out right now; 0: it is flat, or there is none. */
export const bedSteps = () => (bed.clear > 0 && bed.deep > 0 ? shared.bedSteps.value : 0);
/** Whether there is anything to be saved here. */
export const bedCosts = () => bed.clear > 0 && bed.steps > 0 && bed.deep > 0;

let laid = -1;
/** Returns whether plants, and with them the rocks, have to be put up anew. */
export function setBed(to: Bed): boolean {
  const same = bed.rocks === to.rocks && (bed.clear > 0) === (to.clear > 0);
  Object.assign(bed, to);
  shared.bedClear.value = to.clear;
  shared.bedTile.value = TILE * Math.max(0.2, to.size);
  easeBed(share);
  shared.bedBend.value = to.bend;
  shared.bedLight.value = to.light;
  if (to.clear > 0 && laid !== to.stones) {
    laid = to.stones;
    shared.bedMap.value?.dispose();
    const map = new DataTexture(pebbles(to.stones), FINE, FINE, RGBAFormat, UnsignedByteType);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    shared.bedMap.value = map;
  }
  return !same;
}
export const bedFrom = (x: number, y: number, w: number, h: number) => void shared.bedFrom.value.set((x % 512) + w / 2, (y % 512) + h / 2);

/** The map: how high the bed is (red), the shade of each stone (green), which colour it has (blue), and whether it is one or
 *  sand (alpha). It goes on at the other side. `much`: how much of it is stones, 0 to 1. */
export function pebbles(much: number, fine = FINE): Uint8Array<ArrayBuffer> {
  let seed = 20260;
  const roll = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Uint8Array(fine * fine * 4);
  for (let k = 0; k < fine * fine; k++) out.set([10 + roll() * 16, 90 + roll() * 76, 0, 0], k * 4);
  /** One stone: a flat top and slanted sides, five to seven of them, as if it were hewn. */
  const lay = (cx: number, cy: number, round: number, high: number) => {
    const sides = 5 + Math.floor(roll() * 3);
    const [turn, long] = [roll() * 6.28, 0.72 + roll() * 0.28];
    const planes = Array.from({ length: sides }, (_, i) => {
      const a = turn + ((i + (roll() - 0.5) * 0.5) / sides) * Math.PI * 2;
      return [Math.cos(a), Math.sin(a) * long + Math.cos(a) * 0.12, 0.8 + roll() * 0.25];
    });
    const [tx, ty] = [(roll() - 0.5) * 0.35, (roll() - 0.5) * 0.35];
    const [shade, colour] = [70 + roll() * 150, Math.floor(roll() * 3) * 100 + 20];
    const reach = Math.ceil(round * 1.5);
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const [x, y] = [i / round, j / round];
        const far = planes.reduce((most, [a, b, c]) => Math.max(most, (x * a + y * b) / c), 0);
        if (far >= 1) continue;
        const top = high * Math.min(1, (1 - far) * 2.6) * (1 + tx * x + ty * y);
        const k = ((((Math.round(cy) + j) % fine) + fine) % fine) * fine + ((((Math.round(cx) + i) % fine) + fine) % fine);
        const value = Math.min(255, Math.round(top * 255));
        if (value > out[k * 4]) out.set([value, shade, colour, 255], k * 4);
      }
    }
  };
  const strew = (across: number, round: [number, number], high: [number, number], chance: number) => {
    const wide = fine / across;
    for (let y = 0; y < across; y++) for (let x = 0; x < across; x++) {
      const [ox, oy, r, h, c] = [roll(), roll(), roll(), roll(), roll()];
      if (c < chance) lay((x + 0.15 + ox * 0.7) * wide, (y + 0.15 + oy * 0.7) * wide, wide * (round[0] + r * (round[1] - round[0])), high[0] + h * (high[1] - high[0]));
      else for (let n = 0; n < 24; n++) roll();
    }
  };
  if (much > 0) {
    strew(34, [0.28, 0.5], [0.18, 0.34], much);
    strew(18, [0.3, 0.52], [0.3, 0.6], much * 0.75);
    strew(9, [0.3, 0.5], [0.5, 1], much * 0.6);
  }
  return out;
}

/** A real rock in shallow water. */
export interface Boulder {
  x: number;
  y: number;
  size: number;
  turn: number;
  kind: number;
}
/** How deep water may be for one to lie in it, in layers. */
const WADES = 1.1;
export function boulders(b: Block): Boulder[] {
  if (bed.rocks <= 0 || bed.clear <= 0) return [];
  const out: Boulder[] = [];
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      if (!b.wet(x, y) || b.depth(x, y) > WADES || b.built.has(`${x},${y}`)) continue;
      const r = (salt: number) => b.random(x, y, 300 + salt);
      if (r(0) >= bed.rocks * 0.45) continue;
      // Some stay below the surface, others look out of it.
      const size = (b.depth(x, y) * LAYER * (0.9 + r(1) * 1.7)) / 0.52;
      out.push({ x: x + 0.2 + r(2) * 0.6, y: y + 0.2 + r(3) * 0.6, size: Math.min(1.25, Math.max(0.3, size)), turn: r(4) * 6.28, kind: Math.floor(r(5) * 3) });
    }
  }
  return out;
}
/** How wide a rock is where the water ends, that much above the ground on which it lies; 0 if it is all under water. In cells. */
export const girth = (size: number, water: number) => {
  const up = (water - 0.16 * size) / (0.36 * size); // as rock() in plants.ts is made
  return up >= 1 ? 0 : 0.5 * size * Math.sqrt(Math.max(0, 1 - Math.max(0, up) ** 2));
};

/** For the ground, after turfed(), with an attribute `under`: how far it is up to the surface of the water, in cells. */
export function bedded<M extends Material>(material: M, time: { value: number }): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared, ripples, { bedTime: time });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float under;\nvarying float vUnder;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvUnder = under;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <clipping_planes_pars_fragment>",
        `#include <clipping_planes_pars_fragment>
         uniform sampler2D bedMap;
         uniform float bedClear, bedTile, bedDeep, bedBend, bedLight, bedTime;
         uniform int bedSteps;
         uniform vec2 bedFrom;
         uniform vec3 bedSand, bedStone0, bedStone1, bedStone2;
         varying float vUnder;
         ${RIPPLES}
         float bedLod;
         float bedHigh(vec2 p) { return textureLod(bedMap, p, bedLod).r; }
         /** Light gathered by the waves: thin bright lines that run into each other. */
         float bedRipples(vec2 p, float t) {
           vec2 q = mod(p * 2.6, 6.2832) - 250.0, i = q;
           float c = 1.0;
           for (int n = 0; n < 3; n++) {
             float s = t * (1.0 - 3.0 / float(n + 1));
             i = q + vec2(cos(s - i.x) + sin(s + i.y), sin(s - i.y) + cos(s + i.x));
             c += 1.0 / length(vec2(q.x / (sin(i.x + s) / 0.005), q.y / (cos(i.y + s) / 0.005)));
           }
           return pow(abs(1.17 - pow(c / 3.0, 1.4)), 8.0);
         }`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
         float bedThere = bedClear > 0.0 ? smoothstep(-0.03, 0.07, vUnder) * (1.0 - smoothstep(0.9, 1.5, vUnder)) : 0.0;
         if (bedThere > 0.0) {
           mat3 toWorld = transpose(mat3(viewMatrix));
           vec3 flat_ = normalize(toWorld * normal);
           vec3 seen = toWorld * vec3(0.0, 0.0, 1.0); // no perspective: the same line of sight everywhere
           // The slope of the waves above, as in the shader of the water, bends it: the more, the deeper it lies.
           vec2 spot = vTurf;
           vec4 waves = waterSlope(spot, bedTime);
           vec2 slope = waves.xy + 1.4 * waves.zw;
           spot += slope * bedBend * 1.6 * clamp(vUnder, 0.0, 0.7);
           vec2 at = (spot + bedFrom) / bedTile;
           vec2 wideX = dFdx((vTurf + bedFrom) / bedTile), wideY = dFdy((vTurf + bedFrom) / bedTile);
           bedLod = max(0.0, 0.5 * log2(max(dot(wideX, wideX), dot(wideY, wideY)) * ${(FINE * FINE).toFixed(1)}));
           // How far it goes aside until it has gone down from the tops of the stones to the sand; on a slope the ground comes to meet it.
           float meets = max(0.25, dot(flat_, seen) / max(0.05, flat_.y * seen.y));
           vec2 aside = -seen.xz / max(0.2, seen.y) * bedDeep / meets / bedTile;
           float down = 0.0;
           if (bedSteps > 0) {
           float each = 1.0 / float(bedSteps);
           float high = bedHigh(at), last = high;
           for (int n = 0; n < bedSteps; n++) {
             if (1.0 - down <= high) break;
             last = high;
             down += each;
             high = bedHigh(at + aside * down);
           }
           // Between the last step above the stone and the first one within it.
           float inside = high - (1.0 - down), above = (1.0 - down + each) - last;
           down = max(0.0, down - each * (inside / max(1e-4, inside + above)));
           }
           vec2 hit = at + aside * down;
           vec4 stone = textureLod(bedMap, hit, bedLod);

           float step_ = exp2(bedLod) / ${FINE.toFixed(1)} * 1.5;
           vec2 rise = vec2(bedHigh(hit + vec2(step_, 0.0)) - bedHigh(hit - vec2(step_, 0.0)), bedHigh(hit + vec2(0.0, step_)) - bedHigh(hit - vec2(0.0, step_))) / (2.0 * step_) * bedDeep / bedTile;
           vec3 turned = normalize(flat_ + vec3(-rise.x, 0.0, -rise.y));
           normal = normalize(mix(normal, normalize((viewMatrix * vec4(turned, 0.0)).xyz), bedThere));

           float shade = 1.0;
           #if NUM_DIR_LIGHTS > 0
             // Towards the sun: does a stone stand in the way?
             vec3 sun = toWorld * directionalLights[0].direction;
             if (sun.y > 0.05 && bedSteps > 0) {
               vec2 way = sun.xz / max(0.25, sun.y) * bedDeep / bedTile;
               float from = 1.0 - down, most = 0.0;
               int some = max(2, bedSteps / 2);
               for (int n = 1; n <= some; n++) {
                 float up = float(n) / float(some) * (1.0 - from);
                 most = max(most, (bedHigh(hit + way * up) - from - up) * (1.0 - float(n) / float(some + 1)));
               }
               shade = 1.0 - 0.7 * smoothstep(0.0, 0.1, most);
             }
           #endif
           // In the gaps between them it is darker.
           shade *= 0.6 + 0.4 * smoothstep(0.0, 0.4, stone.r);
           vec3 rocky = stone.b < 0.25 ? bedStone0 : stone.b < 0.65 ? bedStone1 : bedStone2;
           vec3 ground_ = mix(bedSand, rocky, smoothstep(0.4, 0.6, stone.a)) * (0.62 + 1.1 * stone.g) * shade;
           ground_ *= 1.0 + bedLight * 4.0 * min(1.2, bedRipples(spot + slope, bedTime * 0.7)) * smoothstep(0.03, 0.2, vUnder);
           ground_ *= mix(vec3(1.0), vec3(0.55, 0.9, 1.12), smoothstep(0.0, 0.7, vUnder)); // water swallows red first
           diffuseColor.rgb = mix(diffuseColor.rgb, ground_, bedThere);
         }`,
      );
  };
  material.customProgramCacheKey = () => `${key} bedded`;
  return material;
}

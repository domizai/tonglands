/** The ground as one faceted mesh, the cut sides with their layers, and the water. */

import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial } from "three";
import { bedded, bedFrom, boulders, clearness, girth } from "./bed";
import { type Block, LAYER, Mat, type Side, Veg } from "./block";
import { clouded } from "./clouds";
import { type Beyond, frayed, neighbouring } from "./fray";
import { earth } from "./made";
import * as palette from "./palette";
import { PIECES, Ridges } from "./ridges";
import { cracked, type Facet, heightOn, rockFrom, type Small, splitting } from "./rock";
import { ripeness } from "./ripe";
import { RIPPLES, ripples } from "./ripples";
import { type Piece, SHORE, shore, mapping, waterline } from "./shore";
import { SNOW, snow, snowed } from "./snow";
import { ICE } from "./ice";
import { turfed } from "./turf";
import { scorched } from "./wildfire";
import { shining } from "./wind";
import { finish, type Work } from "./work";

/** How far down the block goes below its lowest point, in cells. */
const FOOT = 4.2 * LAYER;

/** Collects triangles with one colour each. */
class Facets {
  private readonly at: number[] = [];
  private readonly tint: number[] = [];

  tri(a: number[], b: number[], c: number[], color: Color): void {
    this.at.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.tint.push(color.r, color.g, color.b);
  }

  quad(a: number[], b: number[], c: number[], d: number[], color: Color): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.at), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.tint), 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Corners of the cells, moved about a little so that nothing looks like a grid. */
class Corners {
  readonly w: number;
  private readonly x: Float32Array;
  private readonly z: Float32Array;
  readonly ground: Float32Array;
  readonly level: Float32Array;
  readonly ridges: Ridges;

  constructor(private readonly block: Block) {
    const { w, h } = block;
    this.w = w + 1;
    const n = (w + 1) * (h + 1);
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.ground = new Float32Array(n);
    this.level = new Float32Array(n).fill(NaN);
    for (let j = 0; j <= h; j++) {
      for (let i = 0; i <= w; i++) {
        const k = j * this.w + i;
        const onX = i === 0 || i === w;
        const onZ = j === 0 || j === h;
        const one = block.over(i, j); // on opposite edges of a whole world the same corner
        this.x[k] = i - w / 2 + (onX ? 0 : (block.random(...one, 1) - 0.5) * 0.55);
        this.z[k] = j - h / 2 + (onZ ? 0 : (block.random(...one, 2) - 0.5) * 0.55);
        this.measure(i, j, k);
      }
    }
    this.spreadLevel();
    this.ridges = new Ridges(block, (i, j) => [this.x[j * this.w + i], this.z[j * this.w + i]]);
  }

  private measure(i: number, j: number, k: number): void {
    const b = this.block;
    let dry = 0;
    let dryN = 0;
    let bed = 0;
    let level = 0;
    let wetN = 0;
    for (const [u, v] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) {
      const [x, y] = b.over(u, v);
      if (!b.inside(x, y)) continue;
      if (b.wet(x, y)) {
        bed += b.ground(x, y);
        level += b.level(x, y);
        wetN++;
      } else {
        dry += b.ground(x, y);
        dryN++;
      }
    }
    if (wetN) {
      // The bed reaches to the corners of a wet cell; the bank rises beyond. A brook one cell wide would else be buried.
      this.level[k] = level / wetN;
      this.ground[k] = Math.min(bed / wetN, this.level[k] - 0.12);
    } else {
      this.ground[k] = dry / dryN + (b.random(...b.over(i, j), 3) - 0.5) * 0.12;
    }
  }

  /** The water goes on one corner beyond the shore, into the bank, so that no gap shows. */
  private spreadLevel(): void {
    const { w, h } = this.block;
    const known = this.level.slice();
    for (let j = 0; j <= h; j++) {
      for (let i = 0; i <= w; i++) {
        const k = j * this.w + i;
        if (!Number.isNaN(known[k])) continue;
        let sum = 0;
        let n = 0;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const [p, q] = this.block.over(i + di, j + dj);
            if (p < 0 || q < 0 || p > w || q > h) continue;
            const v = known[q * this.w + p];
            if (!Number.isNaN(v)) {
              sum += v;
              n++;
            }
          }
        }
        if (n) this.level[k] = Math.min(sum / n, this.ground[k] - 0.05);
      }
    }
  }

  point(i: number, j: number, height: ArrayLike<number> = this.ground): number[] {
    const k = j * this.w + i;
    return [this.x[k], height[k], this.z[k]];
  }

  index(i: number, j: number): number {
    return j * this.w + i;
  }
}

function groundColor(b: Block, x: number, y: number): Color {
  const { ground } = palette;
  if (b.wet(x, y)) return ground.bed;
  if (b.tended.has(`${x},${y}`)) return earth(b.moisture(x, y)).multiplyScalar(0.86); // in the gaps between the clods
  const veg = b.veg(x, y);
  if (veg === Veg.NONE) {
    const m = b.surface(x, y);
    if (m === Mat.SAND) return ground.sand;
    if (m === Mat.CLAY) return ground.clay;
    if (m === Mat.SOIL) return ground.soil;
    if (m === Mat.ORE) return ground.ore;
    return ground.stone;
  }
  if (veg === Veg.GRAIN) return ground.ripening[ripeness(b, x, y)];
  if (veg === Veg.TREE) return ground.forest;
  const p = b.patches(x, y) * 2;
  const [light, mid, dark] = ground.grass;
  const green = p < 1 ? light.clone().lerp(mid, p) : mid.clone().lerp(dark, p - 1);
  return green.lerp(ground.dryGrass, Math.max(0, 0.7 - b.moisture(x, y) * 2.2) * 0.9);
}

/** The ground, and the facets of rock by the cell they belong to: only they aren't as even as the corners say. */
function* buildGround(b: Block, corners: Corners): Work<{ ground: BufferGeometry; bumps: Map<number, Small["at"][]>; whole: Whole }> {
  const facets: Facet[] = [];
  const centre = (...ps: number[][]) => ps.reduce((s, p) => [s[0] + p[0] / ps.length, 0, s[2] + p[2] / ps.length], [0, 0, 0]);
  /** Colour of every facet, two to a cell, and whether it is the bed of a river or lake. */
  const colors: Color[] = [];
  const beds: boolean[] = [];
  const like: number[] = [];
  /** Which way the cells are split. */
  const falling: boolean[] = [];
  const paint = (x: number, y: number, n: number, ...ps: number[][]) => {
    // The colour of the cell it is over, give or take: that frays the borders between two kinds of ground.
    const [cx, , cz] = centre(...ps);
    const fray = (salt: number) => (b.random(x, y, salt + n) - 0.5) * 0.7;
    let [i, j] = [Math.floor(cx + b.w / 2 + fray(10)), Math.floor(cz + b.h / 2 + fray(20))];
    // The bed of a river has its colour under water only, not on the bank above.
    if (b.wet(i, j) && !b.wet(x, y) && (corners.ridges.has(x, y) || ps.some((p) => p[1] > b.level(i, j)))) [i, j] = [x, y];
    const plain = groundColor(b, i, j);
    const color = plain.clone().multiplyScalar(0.97 + b.random(x, y, 30 + n) * 0.06);
    beds.push(b.wet(i, j));
    like.push(Math.max(0, Math.min(b.h - 1, j)) * b.w + Math.max(0, Math.min(b.w - 1, i)));
    colors.push(color);
    return { color, rock: plain === palette.ground.stone };
  };
  for (let y = 0; y < b.h; y++) {
    yield;
    for (let x = 0; x < b.w; x++) {
      const nw = corners.point(x, y);
      const ne = corners.point(x + 1, y);
      const sw = corners.point(x, y + 1);
      const se = corners.point(x + 1, y + 1);
      // Split along the flatter diagonal: ridges and banks stay sharp.
      const fall = Math.abs(nw[1] - se[1]) < Math.abs(ne[1] - sw[1]);
      falling.push(fall);
      const [a, c, d, e] = [corners.index(x, y), corners.index(x + 1, y), corners.index(x, y + 1), corners.index(x + 1, y + 1)];
      const add = (n: number, at: Facet["at"], of: Facet["corners"]) => void facets.push({ at, corners: of, ...paint(x, y, n, ...at) });
      if (fall) add(0, [nw, sw, se], [a, d, e]), add(1, [nw, se, ne], [a, e, c]);
      else add(0, [nw, sw, ne], [a, d, c]), add(1, [ne, sw, se], [c, d, e]);
    }
  }
  const row = b.w + 1;
  const onRim = (k: number) => k % row === 0 || k % row === b.w || k < row || k >= row * b.h;
  rockFrom(...b.from, b.w, b.h);
  bedFrom(...b.from, b.w, b.h);
  const raised = (of: number) => corners.ridges.has(Math.floor(of / 2) % b.w, Math.floor(Math.floor(of / 2) / b.w));
  // Ridges are divided evenly instead, or their edges wouldn't fit together.
  const even = yield* splitting(facets.map((q, of) => (q.rock && raised(of) ? { ...q, rock: false } : q)), onRim, (p, q, salt) => b.random(p % 9973, q % 9967, salt));
  const small = even.flatMap((s): Small[] => {
    if (!raised(s.of)) return [s];
    const cell = Math.floor(s.of / 2);
    const [x, y] = [cell % b.w, Math.floor(cell / b.w)];
    return PIECES.map((shares, n) => ({
      of: s.of, shares, shade: facets[s.of].rock ? 0.92 + 0.16 * b.random(x, y, 700 + (s.of % 2) * 100 + n) : 1,
      at: shares.map((share) => {
        const [px, py, pz] = [0, 1, 2].map((axis) => share.reduce((sum, part, k) => sum + part * s.at[k][axis], 0));
        return [px, corners.ridges.raise(x, y, [px, pz], py), pz];
      }) as Small["at"],
    }));
  });
  const f = new Facets();
  const bumps = new Map<number, Small["at"][]>();
  const under: number[] = [];
  for (const [k, s] of small.entries()) {
    if (k % 256 === 255) yield;
    const { color, rock, corners: around } = facets[s.of];
    // How far below the surface each corner lies; where there is no water, clearly above it.
    const deep = around.map((k) => (Number.isNaN(corners.level[k]) ? -1 : corners.level[k] - corners.ground[k]));
    const { at } = facets[s.of];
    for (const [n, share] of s.shares.entries()) under.push(share.reduce((sum, part, k) => sum + part * (deep[k] + (raised(s.of) ? at[k][1] : 0)), raised(s.of) ? -s.at[n][1] : 0));
    f.tri(...s.at, s.shade === 1 ? color : color.clone().multiplyScalar(s.shade));
    if (!rock) continue;
    const cell = Math.floor(s.of / 2);
    const known = bumps.get(cell);
    if (known) known.push(s.at);
    else bumps.set(cell, [s.at]);
  }
  yield;
  const g = f.geometry();
  yield;
  g.setAttribute("under", new BufferAttribute(new Float32Array(under), 1));
  yield* neighbouring(g, across(b, colors, beds, falling), small.map(({ of, shares }) => ({ of, shares, whole: facets[of].at, color: facets[of].color })));
  const whole = { at: Float32Array.from(facets.flatMap((q) => q.at.flat())), tint: Float32Array.from(facets.flatMap(({ color: { r, g, b } }) => [r, g, b])), like: Uint32Array.from(like) };
  return { ground: g, bumps, whole };
}

/** What lies beyond the three edges of every facet, in the order in which buildGround() makes them. */
function across(b: Block, colors: Color[], beds: boolean[], falling: boolean[]): (Beyond | null)[] {
  const out: (Beyond | null)[] = [];
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const cell = y * b.w + x;
      const seen = (from: number, to: number | null): Beyond | null => {
        if (to === null) return null; // the edge of the block
        // The bed of a river doesn't creep up its banks.
        return beds[to] && !beds[from] ? null : { color: colors[to], first: from < to };
      };
      // West of a cell lies the second facet of the next one, east the first; north and south it depends on the split.
      const west = x > 0 ? (cell - 1) * 2 + 1 : null;
      const east = x < b.w - 1 ? (cell + 1) * 2 : null;
      const north = y > 0 ? (cell - b.w) * 2 + (falling[cell - b.w] ? 0 : 1) : null;
      const south = y < b.h - 1 ? (cell + b.w) * 2 + (falling[cell + b.w] ? 1 : 0) : null;
      const [one, two] = [cell * 2, cell * 2 + 1];
      // Opposite of the first, second and third corner.
      if (falling[cell]) out.push(seen(one, south), seen(one, two), seen(one, west), seen(two, east), seen(two, north), seen(two, one));
      else out.push(seen(one, two), seen(one, north), seen(one, west), seen(two, south), seen(two, east), seen(two, one));
    }
  }
  return out;
}

/** The four cut sides: a green rim, then the layers of the ground as they really are. Where there is water
 *  they end at its bed: above it is open, and one looks in under the surface. */
function buildSides(b: Block, corners: Corners): BufferGeometry {
  const f = new Facets();
  const { w, h } = b;
  const TURF = 0.32;
  const wall = (side: Side, n: number, at: (i: number) => [number, number], flip: boolean, cell: (i: number) => [number, number]) => {
    for (let i = 0; i < n; i++) {
      const [ca, cz] = flip ? [at(i + 1), at(i)] : [at(i), at(i + 1)];
      const [a, z] = [corners.point(...ca), corners.point(...cz)];
      const band = (from: number, to: number, color: Color) => {
        const y = (p: number[], d: number) => [p[0], Math.max(-FOOT, p[1] - d), p[2]];
        if (a[1] - from <= -FOOT && z[1] - from <= -FOOT) return;
        f.quad(y(a, from), y(a, to), y(z, to), y(z, from), color);
      };
      const [cx, cy] = cell(i);
      const green = !b.wet(cx, cy) && b.veg(cx, cy) !== Veg.NONE;
      const column = side.layers[i];
      band(0, TURF, green ? palette.turf : palette.layers[column[0] ?? Mat.BEDROCK]);
      for (let k = 0; k < column.length; k++) band(k ? k * LAYER : TURF, (k + 1) * LAYER, palette.layers[column[k]]);
      band(Math.max(TURF, column.length * LAYER), 99, palette.layers[Mat.BEDROCK]);
    }
  };
  const { sides } = b;
  wall(sides.south, w, (i) => [i, h], false, (i) => [i, h - 1]);
  wall(sides.north, w, (i) => [i, 0], true, (i) => [i, 0]);
  wall(sides.east, h, (i) => [w, i], true, (i) => [w - 1, i]);
  wall(sides.west, h, (i) => [0, i], false, (i) => [0, i]);
  return f.geometry();
}

function* buildWater(b: Block, corners: Corners): Work<BufferGeometry> {
  const top = new Facets();
  const near = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (b.wet(...b.over(x + dx, y + dy))) return true;
    return false;
  };
  /** The colour of the water from how deep it is in the cells from x0, y0 to x1, y1. */
  const blue = (x0: number, y0: number, x1: number, y1: number) => {
    let depth = 0;
    let wet = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!b.wet(x, y)) continue;
        depth += b.depth(x, y);
        wet++;
      }
    }
    const deep = Math.min(1, depth / Math.max(1, wet) / 1.6);
    return palette.water.shallow.clone().lerp(palette.water.deep, Math.sqrt(deep));
  };
  const shade = (x: number, y: number, n: number) => blue(x - 1, y - 1, x + 1, y + 1).multiplyScalar(0.96 + b.random(x, y, 40 + n) * 0.08);

  // For smooth water every corner has one direction and one colour, the same for all facets around it.
  const wetAt = (i: number, j: number) => [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]].some(([x, y]) => b.wet(...b.over(x, y)));
  const memo = new Map<number, { up: number[]; tint: number[] }>();
  const soft = (i: number, j: number) => {
    const key = corners.index(i, j);
    const known = memo.get(key);
    if (known) return known;
    const own = corners.point(i, j, corners.level);
    // Out on the bank the surface dips into the ground, only to leave no gap: that is no slope.
    const slope = (di: number, dj: number, axis: 0 | 2) => {
      const [p, q] = [[i - di, j - dj], [i + di, j + dj]].map(([u, v]) => (u >= 0 && v >= 0 && u <= b.w && v <= b.h && wetAt(u, v) ? corners.point(u, v, corners.level) : own));
      return p === q || q[axis] === p[axis] ? 0 : (q[1] - p[1]) / (q[axis] - p[axis]);
    };
    const [sx, sz] = wetAt(i, j) ? [slope(1, 0, 0), slope(0, 1, 2)] : [0, 0];
    const near = wetAt(i, j) ? 1 : 2;
    const it = { up: [-sx, 1, -sz], tint: blue(i - near, j - near, i + near - 1, j + near - 1).toArray() };
    memo.set(key, it);
    return it;
  };
  const ups: number[] = [];
  const deeps: number[] = [];
  const tints: number[] = [];
  for (let y = 0; y < b.h; y++) {
    yield;
    for (let x = 0; x < b.w; x++) {
      if (!near(x, y)) continue;
      const p = [corners.point(x, y, corners.level), corners.point(x, y + 1, corners.level), corners.point(x + 1, y + 1, corners.level), corners.point(x + 1, y, corners.level)];
      if (p.some((q) => Number.isNaN(q[1]))) continue;
      top.tri(p[0], p[1], p[2], shade(x, y, 0));
      top.tri(p[0], p[2], p[3], shade(x, y, 1));
      for (const [i, j] of [[x, y], [x, y + 1], [x + 1, y + 1], [x, y], [x + 1, y + 1], [x + 1, y]]) {
        const { up, tint } = soft(i, j);
        ups.push(...up);
        tints.push(...tint);
        const k = corners.index(i, j);
        deeps.push(corners.level[k] - corners.ground[k]);
      }
    }
  }
  const surface = top.geometry();
  surface.setAttribute("deep", new BufferAttribute(new Float32Array(deeps), 1));
  surface.setAttribute("up", new BufferAttribute(new Float32Array(ups), 3));
  surface.setAttribute("tint", new BufferAttribute(new Float32Array(tints), 3));
  return surface;
}

/** The ground in facets as it is before rock is split into smaller ones: always two to a cell, row by row. `at`: three corners each,
 *  nine numbers; `tint`: their colour, three; `like`: the cell each has its colour from, its own or one next to it. What is drawn has more of them wherever there is rock, so nothing can be counted off there. */
export interface Whole {
  at: Float32Array;
  tint: Float32Array;
  like: Uint32Array;
}

export interface Land {
  group: Group;
  /** All of it but the water. */
  solid: Mesh[];
  whole: Whole;
  dispose(): void;
  /** How high it is at a place that lies `low` by the corners alone, counted from the middle of the block: higher on a ridge. */
  raised(at: [x: number, z: number], low: number): number;
  /** Height of the ground at a place in the block, in cells from its north-west corner. */
  heightAt(x: number, y: number): number;
  /** Height of the water's surface with its waves, or at rest without a time; null where there is none. */
  waterAt(x: number, y: number, seconds: number | null): number | null;
  update(seconds: number): void;
  /** It is shown from now on: the shore belongs to it. */
  enter(): void;
  foot: number;
}

const time = { value: 0 };
/** The waves of the shader, for what floats on them. */
const wave = (x: number, z: number, t: number) => 0.05 * Math.sin(x * 1.7 + t * 1.3) + 0.045 * Math.sin(z * 2.1 - t * 1.1 + x * 0.6);
/** How much of the sky the water throws back. More than half, and the waves become stripes that hide how deep
 *  the water is. */
export const gleam = { value: 0.45 };
/** 0: water made of facets like everything else; 1: smooth, its waves worked out for every pixel. */
export const silk = { value: 1 };

let shared: { solid: MeshStandardMaterial; soil: MeshStandardMaterial; wavy: MeshStandardMaterial } | undefined;

/** The materials stay the same however often the land is built anew. */
function materials() {
  if (shared) return shared;
  const rough = () => new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0 });
  const wavy = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0, transparent: true, opacity: 0.84 });
  wavy.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.uniforms.gleam = gleam;
    shader.uniforms.silk = silk;
    Object.assign(shader.uniforms, ripples);
    Object.assign(shader.uniforms, shore);
    shader.uniforms.clearness = clearness;
    Object.assign(shader.uniforms, snow);
    // Every facet is a small mirror: tilted one way by the waves it shows the bright sky higher up, tilted the
    // other way the water below. Where it catches the sun, it glitters.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float gleam, silk, time, clearness;\nvarying float vDeep;\nvarying vec3 vUp, vTint;\nvarying vec2 vPlace;\n" + RIPPLES + SHORE + SNOW + ICE)
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vTint, silk);\nfloat dense = diffuseColor.a;\n// From afar one looks at water, not at gravel.\nfloat clears = clearness * (1.0 - 0.6 * smoothstep(0.035, 0.11, length(fwidth(vPlace))));\n// The deeper, the more of its own colour lies over the bed.\ndiffuseColor.a = mix(dense, min(dense, 0.05 + 0.85 * (1.0 - exp(-max(0.0, vDeep) * (0.3 + 1.05 * max(0.0, vDeep))))), clears);\nfloat frozen = iceAt(vPlace, texture2D(shoreMap, vPlace / shoreSize + 0.5).r);\nfloat seam = shoreAt(vPlace, time) * (1.0 - frozen);\ndiffuseColor = mix(diffuseColor, vec4(shoreTint, 1.0), seam);\nif (frozen > 0.0) diffuseColor = mix(diffuseColor, vec4(iceLook(vPlace, vDeep), 1.0), frozen);\n// In a hole one looks into dark water.\nfloat pit = iceMuch * snowHere(vPlace).g > 0.9 ? 1.0 - smoothstep(-0.12, 0.0, iceHole(vPlace)) : 0.0;\ndiffuseColor = mix(diffuseColor, vec4(icePit, 0.96), pit);")
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
         if (silk > 0.0) {
           // Waves that are only light: the corners move with two of them, which one hardly sees.
           vec4 waves = waterSlope(vPlace, time);
           vec2 slope = waves.xy + waves.zw;
           vec3 smoothUp = normalize(vUp) + vec3(-slope.x, 0.0, -slope.y);
           normal = normalize(mix(normal, normalize((viewMatrix * vec4(smoothUp, 0.0)).xyz), silk));
         }
         // Ice lies still.
         if (frozen > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(iceUp(vPlace), 0.0)).xyz), frozen));`,
      )
      .replace(
      "#include <opaque_fragment>",
      `#if NUM_HEMI_LIGHTS > 0 && NUM_DIR_LIGHTS > 0
         vec3 mirrored = reflect(-geometryViewDir, normal);
         float high = dot(mirrored, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
         float bright = smoothstep(0.5, 0.7, high);
         float mirror = gleam * (0.05 + 0.6 * bright) * (1.0 - seam); // the seam is no mirror
         mirror *= 1.0 - 0.75 * max(frozen, pit);
         mirror *= 1.0 - 0.6 * clears * exp(-max(0.0, vDeep) * 1.6); // or one would see little of the bed
         // Clear water mirrors the sky as much as any other: that lies over the bed as well.
         float over = 1.0 - (1.0 - mirror) * (1.0 - diffuseColor.a);
         float own = mix(1.0 - mirror, (1.0 - mirror) * diffuseColor.a / max(over, 1e-3), clears);
         outgoingLight = mix(hemisphereLights[0].skyColor * RECIPROCAL_PI * 1.6, outgoingLight, own);
         diffuseColor.a = max(max(frozen, 0.96 * pit), mix(diffuseColor.a, over, clears));
         outgoingLight += directionalLights[0].color * RECIPROCAL_PI * gleam * 0.5 * pow(max(0.0, dot(mirrored, directionalLights[0].direction)), 260.0);
       #endif
       #include <opaque_fragment>`,
    );
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float time;\nattribute vec3 up, tint;\nattribute float deep;\nvarying float vDeep;\nvarying vec3 vUp, vTint;\nvarying vec2 vPlace;\nuniform sampler2D shoreMap;\nuniform vec2 shoreSize;" + SNOW + ICE)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vUp = up;
         vTint = tint;
         vDeep = deep;
         vPlace = position.xz;
         transformed.y += (1.0 - iceAt(position.xz, texture2D(shoreMap, position.xz / shoreSize + 0.5).r)) * (0.05 * sin(position.x * 1.7 + time * 1.3) + 0.045 * sin(position.z * 2.1 - time * 1.1 + position.x * 0.6));`, // as in wave()
      );
  };
  shared = { solid: scorched(shining(clouded(rough()))), soil: snowed(scorched(shining(clouded(bedded(cracked(turfed(frayed(rough()))), time)))), true), wavy: clouded(wavy) };
  return shared;
}

export function buildLand(b: Block): Land {
  const land = finish(landing(b));
  land.enter();
  return land;
}

/** The same bit by bit, while another one is still shown. */
export function* landing(b: Block): Work<Land> {
  const corners = new Corners(b);
  yield;
  const { solid, soil, wavy } = materials();
  const group = new Group();
  const { ground: floor, bumps, whole } = yield* buildGround(b, corners);
  const ground = new Mesh(floor, soil);
  const sides = new Mesh(buildSides(b, corners), solid);
  yield;
  const surface = new Mesh(yield* buildWater(b, corners), wavy);
  ground.castShadow = ground.receiveShadow = sides.receiveShadow = sides.castShadow = surface.receiveShadow = true;
  group.add(ground, sides, surface);
  const heightAt = (x: number, y: number) => {
    const i = Math.max(0, Math.min(b.w - 1, Math.floor(x)));
    const j = Math.max(0, Math.min(b.h - 1, Math.floor(y)));
    // On rock it is the very facet one sees; corners are moved about, so it may belong to the next cell.
    if (bumps.size) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!b.inside(i + di, j + dj)) continue;
      for (const at of bumps.get((j + dj) * b.w + i + di) ?? []) {
        const high = heightOn(at, x - b.w / 2, y - b.h / 2);
        if (high !== null) return high;
      }
    }
    const [fx, fy] = [Math.min(1, Math.max(0, x - i)), Math.min(1, Math.max(0, y - j))];
    const g = corners.ground;
    const top = g[corners.index(i, j)] * (1 - fx) + g[corners.index(i + 1, j)] * fx;
    const low = g[corners.index(i, j + 1)] * (1 - fx) + g[corners.index(i + 1, j + 1)] * fx;
    return corners.ridges.on([x - b.w / 2, y - b.h / 2], top * (1 - fy) + low * fy);
  };
  /** `t`: seconds, or null for water at rest. */
  const waterAt = (x: number, y: number, t: number | null) => {
    const [i, j] = [Math.floor(x), Math.floor(y)];
    if (!b.inside(i, j)) return null;
    // On the very facet that is drawn: its three corners are where the shader has moved them.
    const corner = (u: number, v: number) => {
      const p = corners.point(u, v, corners.level);
      return [p[0], p[1] + (t === null ? 0 : wave(p[0], p[2], t)), p[2]];
    };
    const [nw, se] = [corner(i, j), corner(i + 1, j + 1)];
    const [px, pz] = [x - b.w / 2, y - b.h / 2];
    const other = (se[0] - nw[0]) * (pz - nw[2]) - (se[2] - nw[2]) * (px - nw[0]) > 0 ? corner(i, j + 1) : corner(i + 1, j);
    const h = [nw, se, other].map((p) => p[1]);
    if (h.some(Number.isNaN)) return null;
    const area = (se[0] - nw[0]) * (other[2] - nw[2]) - (se[2] - nw[2]) * (other[0] - nw[0]);
    const s = ((px - nw[0]) * (other[2] - nw[2]) - (pz - nw[2]) * (other[0] - nw[0])) / area;
    const u = ((se[0] - nw[0]) * (pz - nw[2]) - (se[2] - nw[2]) * (px - nw[0])) / area;
    return h[0] + s * (h[1] - h[0]) + u * (h[2] - h[0]);
  };
  yield;
  const line = waterline(b.w, b.h, (i, j) => {
    const [x, y, z] = corners.point(i, j);
    return { x, z, ground: y, level: corners.level[corners.index(i, j)] };
  }, (i, j, ps) => (!corners.ridges.has(i, j) ? null : PIECES.map((parts) => parts.map((share) => {
    const [x, z, ground, level] = (["x", "z", "ground", "level"] as const).map((of) => share.reduce((sum, part, k) => (part ? sum + part * ps[k][of] : sum), 0));
    return { x, z, level, ground: corners.ridges.raise(i, j, [x, z], ground) };
  }))));
  // Around rocks that look out of the water there is a shore as well.
  for (const { x, y, size } of boulders(b)) {
    const level = waterAt(x, y, null);
    const wide = level === null ? 0 : girth(size, level - heightAt(x, y));
    if (wide > 0.05) for (let k = 0; k < 7; k++) line.push([k, k + 1].flatMap((n) => [x - b.w / 2 + Math.cos((n / 7) * 6.2832) * wide, y - b.h / 2 + Math.sin((n / 7) * 6.2832) * wide]) as Piece);
  }
  yield;
  const map = yield* mapping(b.w, b.h, line);
  const enter = () => {
    shore.shoreMap.value = map;
    shore.shoreSize.value.set(b.w, b.h);
  };

  const dispose = () => {
    [ground, sides, surface].forEach((m) => m.geometry.dispose());
    map.dispose();
  };
  return { group, solid: [ground, sides], whole, raised: (at, low) => corners.ridges.on(at, low), heightAt, waterAt, update: (s) => void (time.value = s), foot: -FOOT, enter, dispose };
}

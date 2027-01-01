/** Bare rock. The ground is made of two facets to a cell, too few for stone: where it is rock they are split into many small
 *  ones when the land is built, and moved up and down so that they form slabs, ledges and cracks. Where rock meets anything
 *  else everything stays where it was, so no gap opens and the shore still fits. The shader adds fine cracks and grains. */

import { type Color, type Material, Vector2 } from "three";
import * as palette from "./palette";
import { finish, type Work } from "./work";

export interface Rock {
  /** How far up and down it goes, 1 as it was made; 0: as flat as before. */
  rugged: number;
  /** Into how many pieces every edge of a facet is split. */
  facets: number;
  /** Size of the slabs, in cells. */
  slabs: number;
  /** How clearly one sees cracks between them, and how much their greys differ, 0 to 1. */
  cracks: number;
  greys: number;
}
export const rock: Rock = { rugged: 0, facets: 4, slabs: 1.2, cracks: 0, greys: 0 };
const DEEP = 0.13; // cells

const shared = { rockFrom: { value: new Vector2() }, rockSlab: { value: 1.2 }, rockCracks: { value: 0 }, rockTone: { value: palette.ground.stone } };

/** Returns whether the land has to be built anew for it. */
export function setRock(to: Rock): boolean {
  const same = rock.rugged === to.rugged && rock.facets === to.facets && rock.slabs === to.slabs && rock.greys === to.greys;
  Object.assign(rock, to);
  shared.rockSlab.value = to.slabs;
  shared.rockCracks.value = to.cracks;
  return !same;
}
/** Where the north-west corner of the block is in the world, or the slabs would wander with the piece one looks at. */
export const rockFrom = (x: number, y: number, w: number, h: number) => void shared.rockFrom.value.set((x % 512) + w / 2 + 64, (y % 512) + h / 2 + 64);

// ---------- slabs, worked out here and in the shader in the same way ----------

const fract = (v: number) => v - Math.floor(v);
const dice = (x: number, y: number) => {
  let [a, b, c] = [fract(x * 0.1031), fract(y * 0.1031), fract(x * 0.1031)];
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  [a, b, c] = [a + d, b + d, c + d];
  return fract((a + b) * c);
};
const soft = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [f, g] = [x - i, y - j].map((t) => t * t * (3 - 2 * t));
  const [p, q] = [[dice(i, j), dice(i + 1, j)], [dice(i, j + 1), dice(i + 1, j + 1)]].map(([u, v]) => u + (v - u) * f);
  return p + (q - p) * g;
};

export interface Slab {
  /** Its number, 0 to 1. */
  own: number;
  /** From its middle, in slabs. */
  x: number;
  y: number;
  /** How far it is to the next one, in slabs. */
  edge: number;
}
/** On which slab a place lies. In cells, from the middle of the block. */
export function slabAt(x: number, z: number): Slab {
  const { x: fx, y: fy } = shared.rockFrom.value;
  let [u, v] = [(x + fx) / rock.slabs, (z + fy) / rock.slabs];
  [u, v] = [u + (soft(u * 2.3, v * 2.3) - 0.5) * 0.5, v + (soft(u * 2.3 + 31, v * 2.3 + 17) - 0.5) * 0.5];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  let [first, second] = [Infinity, Infinity];
  const best: Slab = { own: 0, x: 0, y: 0, edge: 0 };
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const [p, q] = [i + di, j + dj];
      const [ox, oy] = [u - (p + 0.12 + 0.76 * dice(p, q)), v - (q + 0.12 + 0.76 * dice(p + 57, q + 113))];
      const far = Math.hypot(ox, oy);
      if (far < first) [second, first] = [first, far], Object.assign(best, { own: dice(p + 11, q + 5), x: ox, y: oy });
      else if (far < second) second = far;
    }
  }
  best.edge = second - first;
  return best;
}

/** How far up or down rock goes at a place, about -1 to 1: slabs at a few heights, each a little tilted, with a dip between. */
export function relief(x: number, z: number): number {
  const s = slabAt(x, z);
  const level = Math.floor(s.own * 4) / 1.5 - 1;
  const [tx, ty] = [fract(s.own * 17.3) - 0.5, fract(s.own * 71.9) - 0.5];
  const dip = Math.max(0, 1 - s.edge / 0.16);
  return level * 0.75 + (tx * s.x + ty * s.y) * 1.3 - dip * 0.45 + (soft((x + 90) * 3.1, (z + 90) * 3.1) - 0.5) * 0.5;
}

// ---------- many facets out of one ----------

export interface Facet {
  at: [number[], number[], number[]];
  /** The numbers of its corners. */
  corners: [number, number, number];
  color: Color;
  rock: boolean;
}
export interface Small {
  /** The facet of which it is a part. */
  of: number;
  at: [number[], number[], number[]];
  /** Where its corners lie in that facet, as shares of its three. */
  shares: [number[], number[], number[]];
  /** Lighter or darker than the facet, 1 the same. */
  shade: number;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** All facets, those of rock split. `rim`: whether a corner lies on the edge of the block. `random`: always the same number
 *  for the same two and a salt. */
export function* splitting(facets: Facet[], rim: (corner: number) => boolean, random: (a: number, b: number, salt: number) => number): Work<Small[]> {
  const n = Math.max(1, Math.round(rock.facets));
  const whole = (f: Facet, of: number): Small => ({ of, at: f.at, shares: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shade: 1 });
  if (n < 2 || (rock.rugged <= 0 && rock.greys <= 0)) return facets.map(whole);
  // A corner moves only if there is nothing but rock around it, an edge only if there is rock on both sides.
  const fixed = new Set<number>();
  const edges = new Map<string, number>();
  const name = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (const f of facets) {
    if (f.rock) for (let k = 0; k < 3; k++) edges.set(name(f.corners[k], f.corners[(k + 1) % 3]), (edges.get(name(f.corners[k], f.corners[(k + 1) % 3])) ?? 0) + 1);
    else for (const c of f.corners) fixed.add(c);
  }
  const free = (c: number) => (fixed.has(c) || rim(c) ? 0 : 1);
  const lift = (x: number, z: number, much: number) => (much > 0 ? DEEP * rock.rugged * much * relief(x, z) : 0);
  const between = (p: number[], q: number[], t: number) => p.map((v, i) => v + (q[i] - v) * t);

  const out: Small[] = [];
  for (const [of, f] of facets.entries()) {
    if (of % 64 === 63) yield;
    if (!f.rock) {
      out.push(whole(f, of));
      continue;
    }
    const [a, b, c] = f.corners;
    const loose = [[b, c], [c, a], [a, b]].map(([p, q]) => edges.get(name(p, q)) === 2); // opposite of each corner
    /** A point of the grid within the facet: `i` steps to the second corner, `j` to the third. */
    const point = (i: number, j: number): { at: number[]; shares: number[] } => {
      const steps = [n - i - j, i, j];
      const corner = steps.indexOf(n);
      if (corner >= 0) {
        const [x, y, z] = f.at[corner];
        return { at: [x, y + lift(x, z, free(f.corners[corner])), z], shares: steps.map((s) => s / n) };
      }
      const off = steps.indexOf(0);
      if (off >= 0) {
        // On an edge: the facet on the other side has to come to the same place.
        let [p, q] = [(off + 1) % 3, (off + 2) % 3];
        if (f.corners[p] > f.corners[q]) [p, q] = [q, p];
        const [u, v] = [f.corners[p], f.corners[q]];
        const t = (steps[q] + (random(u, v, 600 + steps[q]) - 0.5) * 0.5) / n;
        const at = between(f.at[p], f.at[q], t);
        const shares = [0, 0, 0];
        [shares[p], shares[q]] = [1 - t, t];
        if (loose[off]) {
          const aside = ((random(u, v, 620 + steps[q]) - 0.5) * 0.5) / n;
          const [dx, dz] = [f.at[q][0] - f.at[p][0], f.at[q][2] - f.at[p][2]];
          [at[0], at[2]] = [at[0] - dz * aside, at[2] + dx * aside];
          const ends = free(u) * (1 - t) + free(v) * t;
          at[1] += lift(at[0], at[2], ends + (1 - ends) * Math.min(1, 4 * t * (1 - t)) * 0.7);
        }
        return { at, shares };
      }
      const [r, s] = [640, 660].map((salt) => ((random(a * 3 + b, c * 5 + i * 31 + j, salt) - 0.5) * 0.55) / n);
      const shares = [steps[0] / n - r - s, i / n + r, j / n + s];
      const at = [0, 1, 2].map((k) => f.at.reduce((sum, p, m) => sum + p[k] * shares[m], 0));
      const calm = shares.reduce((much, share, k) => much * (loose[k] ? 1 : smooth(share / 0.45)) * (1 - (1 - free(f.corners[k])) * share * share), 1);
      at[1] += lift(at[0], at[2], calm);
      return { at, shares };
    };
    const grid = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 - i }, (_, j) => point(i, j)));
    const add = (...ps: { at: number[]; shares: number[] }[]) => {
      const [x, z] = [0, 2].map((k) => (ps[0].at[k] + ps[1].at[k] + ps[2].at[k]) / 3);
      const own = slabAt(x, z).own;
      const shade = 1 + rock.greys * ((fract(own * 37.7) - 0.5) * 0.36 + (random(a + c, b * 7 + out.length, 680) - 0.5) * 0.2);
      out.push({ of, at: ps.map((p) => p.at) as Small["at"], shares: ps.map((p) => p.shares) as Small["shares"], shade });
    };
    for (let i = 0; i < n; i++) {
      for (let j = 0; i + j < n; j++) {
        add(grid[i][j], grid[i + 1][j], grid[i][j + 1]);
        if (i + j + 1 < n) add(grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
      }
    }
  }
  return out;
}
export const split = (...of: Parameters<typeof splitting>): Small[] => finish(splitting(...of));

/** The height of a facet at a place, or null if it isn't under or over it. */
export function heightOn([p, q, r]: Small["at"], x: number, z: number): number | null {
  const area = (q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0]);
  if (Math.abs(area) < 1e-9) return null;
  const u = ((x - p[0]) * (r[2] - p[2]) - (z - p[2]) * (r[0] - p[0])) / area;
  const v = ((q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])) / area;
  return u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6 ? null : p[1] + u * (q[1] - p[1]) + v * (r[1] - p[1]);
}

// ---------- the shader ----------

/** For the ground, after turfed(): dark lines between the slabs, and grains in other greys like those of grass. */
export function cracked<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <clipping_planes_pars_fragment>",
        `#include <clipping_planes_pars_fragment>
         uniform vec2 rockFrom;
         uniform float rockSlab, rockCracks;
         uniform vec3 rockTone;
         // As slabAt() in rock.ts: how far it is to the next slab, in slabs.
         float rockEdge(vec2 place) {
           vec2 p = (place + rockFrom) / rockSlab;
           p += (vec2(turfSoft(p * 2.3), turfSoft(p * 2.3 + vec2(31.0, 17.0))) - 0.5) * 0.5;
           vec2 i = floor(p);
           float first = 9.0, second = 9.0;
           for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
             vec2 c = i + vec2(x, y);
             float far = length(p - c - 0.12 - 0.76 * vec2(turfDice(c), turfDice(c + vec2(57.0, 113.0))));
             if (far < first) { second = first; first = far; } else if (far < second) second = far;
           }
           return second - first;
         }`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `// Rock keeps the proportions of its colour, however light or dark a facet is.
         vec3 rockLike = diffuseColor.rgb / max(diffuseColor.g, 1e-4) - rockTone / rockTone.g;
         if (rockCracks > 0.0 && max(abs(rockLike.r), abs(rockLike.b)) < 0.05) {
           float edge = rockEdge(vTurf) * rockSlab;
           // Not of the same width everywhere, and gone in some places.
           float wide = 0.075 * smoothstep(0.25, 0.75, turfSoft(vTurf * 1.1 + 200.0)) + 0.012;
           float fine = abs(turfSoft(vTurf * 2.1 + 300.0) - 0.5);
           float line = max(1.0 - smoothstep(wide * 0.4, wide, edge), (1.0 - smoothstep(0.012, 0.03, fine)) * 0.45);
           diffuseColor.rgb = turfOver(diffuseColor.rgb, vec3(1.08, 1.03, 0.94), vec3(0.94, 0.97, 1.08), 1.0);
           diffuseColor.rgb *= 1.0 - 0.6 * rockCracks * line;
         }
         #include <normal_fragment_begin>`,
      );
  };
  material.customProgramCacheKey = () => `${key} cracked`;
  return material;
}

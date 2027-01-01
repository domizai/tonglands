/** Leaves and needles on the crowns of trees and on bushes. They grow on the very facets of a crown and take their colour and
 *  their light, but stick out a little, so that its outline is no longer smooth. They are made once for every shape
 *  of tree and shared by all trees of that shape. From afar there are none, as with grass. */

import { BufferAttribute, BufferGeometry, type Color, DoubleSide, type Material, MeshStandardMaterial, Vector3 } from "three";
import { rolls } from "./shapes";
import { wind } from "./wind";

/** For every cell squared of crown; more than this cannot be shown. */
export const MOST = 140;
/** Size of a cell on the screen, in CSS pixels, between which they come up. */
const COMES_UP = [14, 32] as const;

export interface Crown {
  shape: BufferGeometry;
  /** Needles hang in tufts along the slope, leaves lie like scales. */
  needles: boolean;
  /** Whether a place is hidden inside another part of the crown. */
  inside(p: Vector3): boolean;
  seed: number;
  /** Which colour is bark: no leaves grow on it. Otherwise whatever isn't green. */
  bark?: Color;
  /** How long its leaves are beside those of a tree. The smaller they are, the more there are. */
  fine?: number;
}

const shared = { leafLong: { value: 0.14 } };
let many = 0;
let near = 0;
let share = 1;
const grown: { geometry: BufferGeometry; all: number; corners: number }[] = [];

/** `perCell`: how many for every cell squared of crown. `long`: how long one is, in cells. */
export function setLeaves(perCell: number, long: number): void {
  many = Math.max(0, Math.min(MOST, perCell));
  shared.leafLong.value = long;
  show();
}

function show(): void {
  for (const { geometry, all, corners } of grown) geometry.setDrawRange(0, Math.round((all * near * many * share) / MOST) * corners);
}

/** `cell`: how large a cell is on the screen. `of`: how much of them there is time for,
 *  0 to 1. Tells whether there are any to be seen. */
export function showLeaves(cell: number, of = 1): boolean {
  const s = Math.max(0, Math.min(1, (cell - COMES_UP[0]) / (COMES_UP[1] - COMES_UP[0])));
  const now = s * s * (3 - 2 * s);
  if (now !== near || of !== share) {
    [near, share] = [now, of];
    show();
  }
  return near * many > 0;
}

/** All the leaves of one shape of tree, in no order, so that any number from the first on is spread evenly. */
export function grow({ shape, needles, inside, seed, fine = 1, bark }: Crown): BufferGeometry {
  const roll = rolls(seed);
  const [at, tint] = [shape.getAttribute("position"), shape.getAttribute("color")];
  const items: { order: number; tips: Vector3[]; root: Vector3; out: Vector3; color: number[] }[] = [];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let f = 0; f < at.count; f += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(at, f + k));
    const color = [tint.getX(f), tint.getY(f), tint.getZ(f)];
    if (bark ? Math.abs(color[0] - bark.r) + Math.abs(color[1] - bark.g) < 0.01 : color[1] < color[0] * 1.05) continue; // the trunk
    const out = b.clone().sub(a).cross(c.clone().sub(a));
    const area = out.length() / 2;
    out.normalize();
    if (out.y < (needles ? -0.3 : -0.75)) continue; // from below
    // Down along the slope, and across it.
    const down = new Vector3(0, -1, 0).addScaledVector(out, out.y);
    if (down.lengthSq() < 1e-4) down.set(1, 0, 0);
    down.normalize();
    const across = new Vector3().crossVectors(out, down);
    const exact = (area * MOST) / fine;
    const n = Math.floor(exact) + (roll() < exact % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      let [u, v] = [roll(), roll()];
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const root = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
      if (inside(root)) continue;
      const turn = needles ? (roll() - 0.5) * 1.1 : (roll() - 0.5) * 3.4;
      const lift = needles ? 0.3 + roll() * 0.35 : 0.35 + roll() * 0.55;
      const way = (by: number) => down.clone().multiplyScalar(Math.cos(turn + by)).addScaledVector(across, Math.sin(turn + by));
      const size = (0.65 + roll() * 0.7) * fine;
      const light = (roll() < 0.6 ? 1.12 + 0.2 * roll() : 0.7 + 0.16 * roll()) * (1 + (roll() - 0.5) * 0.06);
      const tips: Vector3[] = [];
      if (needles) {
        // Three thin ones from one root.
        for (const [by, long] of [[-0.55, 0.8], [0, 1.15], [0.5, 0.85]]) {
          const w = way(by);
          const side = new Vector3().crossVectors(out, w).multiplyScalar(0.13 * size);
          tips.push(side.clone(), side.clone().negate(), w.multiplyScalar(long * size).addScaledVector(out, lift * size * long));
        }
      } else {
        // A pointed leaf, bent a little.
        const w = way(0);
        const side = new Vector3().crossVectors(out, w).multiplyScalar(0.34 * size);
        const middle = w.clone().multiplyScalar(0.45 * size).addScaledVector(out, lift * 0.62 * size);
        const tip = w.clone().multiplyScalar(size).addScaledVector(out, lift * size);
        const [left, right] = [middle.clone().add(side), middle.clone().sub(side)];
        tips.push(new Vector3(), right, tip, new Vector3(), tip.clone(), left);
      }
      items.push({ order: roll(), tips, root, out: out.clone(), color: color.map((k) => k * light) });
    }
  }
  items.sort((p, q) => p.order - q.order);
  const corners = needles ? 9 : 6;
  const [roots, reach, normals, colors] = [0, 0, 0, 0].map(() => new Float32Array(items.length * corners * 3));
  items.forEach((it, i) =>
    it.tips.forEach((p, k) => {
      const o = (i * corners + k) * 3;
      it.root.toArray(roots, o);
      p.toArray(reach, o);
      it.out.toArray(normals, o);
      colors.set(it.color, o);
    }),
  );
  const g = new BufferGeometry();
  // Where they are rooted; how far a corner is from there, for one that is 1 long, is added when they are drawn.
  g.setAttribute("position", new BufferAttribute(roots, 3));
  g.setAttribute("reach", new BufferAttribute(reach, 3));
  g.setAttribute("normal", new BufferAttribute(normals, 3));
  g.setAttribute("color", new BufferAttribute(colors, 3));
  grown.push({ geometry: g, all: items.length, corners });
  show();
  return g;
}

export const leafMaterial = (): MeshStandardMaterial => leafing(new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: DoubleSide }));
/** Lets the leaves of whatever is made of this material reach out as far as they are to, and flutter. */
export function leafing<M extends Material>(m: M): M {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, wind);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 reach;\nuniform float leafLong;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         {
           transformed += reach * leafLong;
           #ifdef USE_INSTANCING
             vec3 at = (instanceMatrix * vec4(position, 1.0)).xyz;
             float g = gust(at.xz);
             vec3 way = transpose(mat3(instanceMatrix)) * vec3(windWay.x, 0.0, windWay.y) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
             float flutter = sin(windTime * 9.0 + at.x * 7.0 + at.y * 5.0 - at.z * 6.0) * (0.03 + 0.22 * g * min(1.0, windForce));
             // The further out on the leaf, the more it moves.
             float outer = min(1.5, dot(reach, reach));
             transformed += (way * push(g) * 0.55 + normal * flutter) * outer * leafLong;
           #endif
         }`,
      );
    // The light of the crown they grow on, from whatever side one looks.
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);");
  };
  m.customProgramCacheKey = () => "leaves";
  return m;
}

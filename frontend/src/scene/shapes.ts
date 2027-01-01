/** Small building blocks for low-poly things: coloured, faceted, merged into one geometry each. */

import { BufferAttribute, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Object3D, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** A repeatable random number for the shape of things. */
export function rolls(seed: number): () => number {
  let s = seed * 7919 + 13;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

export function tint(g: BufferGeometry, color: Color, low?: Color): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const p = flat.getAttribute("position");
  flat.computeBoundingBox();
  const { min, max } = flat.boundingBox!;
  const colors = new Float32Array(p.count * 3);
  const mix = new Color();
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    mix.copy(color);
    if (low) mix.lerp(low, 1 - (y - min.y) / Math.max(1e-6, max.y - min.y));
    for (let k = 0; k < 3; k++) mix.toArray(colors, (i + k) * 3);
  }
  flat.setAttribute("color", new BufferAttribute(colors, 3));
  flat.deleteAttribute("uv");
  flat.computeVertexNormals();
  return flat;
}

/** For smooth shading: gives every corner one direction, `soft`, the middle of those of all facets that meet there,
 *  each counting by its angle. The facets themselves stay as they are. */
export function soften(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute("position");
  const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e4)).join();
  const sums = new Map<string, Vector3>();
  for (let f = 0; f < p.count; f += 3) {
    const q = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(p, f + k));
    const n = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).normalize();
    if (!n.lengthSq()) continue; // no area, as at the poles of a turned shape
    q.forEach((at, k) => {
      const angle = q[(k + 1) % 3].clone().sub(at).angleTo(q[(k + 2) % 3].clone().sub(at));
      const sum = sums.get(key(f + k)) ?? new Vector3();
      sums.set(key(f + k), sum.addScaledVector(n, angle));
    });
  }
  const soft = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) (sums.get(key(i)) ?? new Vector3(0, 1, 0)).clone().normalize().toArray(soft, i * 3);
  g.setAttribute("soft", new BufferAttribute(soft, 3));
  return g;
}

/** Pushes corners about; the same corner of neighbouring faces moves the same way. */
export function crumple(g: BufferGeometry, amount: number, seed: number): BufferGeometry {
  const p = g.getAttribute("position");
  const wobble = (x: number, y: number, z: number, n: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + n * 53.3 + seed * 17.17) * 43758.5453;
    return (v - Math.floor(v) - 0.5) * amount;
  };
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1000) / 1000);
    p.setXYZ(i, x + wobble(x, y, z, 1), y + wobble(x, y, z, 2), z + wobble(x, y, z, 3));
  }
  return g;
}

export function blob(radius: number, detail = 1, squash = 1, seed = 1, rough = 0.18): BufferGeometry {
  return crumple(new IcosahedronGeometry(radius, detail), radius * rough, seed).scale(1, squash, 1);
}

export const cone = (r: number, h: number, sides: number) => new ConeGeometry(r, h, sides, 1);
export const stick = (top: number, bottom: number, h: number, sides = 5) => new CylinderGeometry(top, bottom, h, sides, 1);
export const merge = (parts: BufferGeometry[]) => mergeGeometries(parts)!;

/** A pole from one point to another. */
export function pole(a: number[], b: number[], r: number, color: Color, sides = 5): BufferGeometry {
  const [from, to] = [new Vector3(...a), new Vector3(...b)];
  const o = new Object3D();
  o.position.copy(from).lerp(to, 0.5);
  o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
  o.updateMatrix();
  return tint(stick(r * 0.86, r, from.distanceTo(to), sides).applyMatrix4(o.matrix), color);
}

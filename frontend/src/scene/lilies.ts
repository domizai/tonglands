/** Leaves of water lilies: they lie in groups on open, quiet water, away from the banks, and rise and sink with its waves. They are only
 *  for show. Where they may lie is worked out once, when the water has changed, and not again for every picture. */

import { BufferAttribute, BufferGeometry, type Color, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import type { Block } from "./block";
import { clouded } from "./clouds";
import type { Land } from "./land";
import * as palette from "./palette";
import { dress } from "./plants";

/** More than this in a large world aren't drawn. */
const MOST = 6000;
/** Places for a leaf along a cell, each way: so none ever lies on another. */
const PLACES = 3;
/** Water that runs faster than this would carry them away: 0 still, 1 the wildest (Flow.streamAt). */
const CALM = 0.25;

type Ground = Pick<Block, "w" | "h" | "wet" | "random" | "patches" | "leaf"> & { autumn?: boolean };
interface Rock {
  x: number;
  y: number;
  size: number;
}

/** Whether this cell and all eight around it are water. Nothing lies at the edge of the block, where one doesn't know what comes next. */
export function wide(b: Pick<Block, "w" | "h" | "wet">, x: number, y: number): boolean {
  if (x < 1 || y < 1 || x >= b.w - 1 || y >= b.h - 1) return false;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!b.wet(x + i, y + j)) return false;
  return true;
}

export interface Leaf {
  x: number;
  y: number;
  /** Its radius, in cells. */
  size: number;
  turn: number;
  color: Color;
}

/** All leaves. `many`: how much of the open water has some, 0 to 1. The same again each time, and with more only more are added. */
export function leaves(b: Ground, many: number, stream: (x: number, y: number) => number = () => 0, rocks: readonly Rock[] = []): Leaf[] {
  const out: Leaf[] = [];
  if (many <= 0) return out;
  const { green, young, turned } = palette.lilies;
  for (let y = 1; y < b.h - 1; y++) {
    for (let x = 1; x < b.w - 1; x++) {
      if (!wide(b, x, y) || stream(x, y) > CALM) continue;
      // In groups: where the field is high they begin, and there are most.
      const field = 0.8 * b.patches(x, y, 4, 140) + 0.2 * b.random(x, y, 700);
      const thick = Math.min(1, (field - (0.92 - 0.9 * many)) * 3.2);
      if (thick <= 0) continue;
      for (let k = 0; k < PLACES * PLACES; k++) {
        const roll = (n: number) => b.random(x, y, 710 + k * 8 + n);
        if (roll(0) >= thick * 0.75) continue;
        const now = dress(b.leaf(x, y), b.autumn ?? false, roll(5));
        if (now === "bare" || (now === "thin" && roll(6) < 0.6)) continue;
        const size = (0.085 + 0.075 * roll(1)) * (now === "bud" ? 0.65 : 1);
        const free = 1 / PLACES - size * 1.6; // so far it may be from the middle of its place
        const at = { x: x + (k % PLACES + 0.5) / PLACES + (roll(2) - 0.5) * free, y: y + (Math.floor(k / PLACES) + 0.5) / PLACES + (roll(3) - 0.5) * free };
        if (rocks.some((r) => Math.hypot(r.x - at.x, r.y - at.y) < r.size * 0.6 + size)) continue;
        const tones = now === "bud" ? young : now === "full" ? green : turned;
        out.push({ ...at, size, turn: roll(4) * Math.PI * 2, color: tones[Math.floor(roll(7) * tones.length)] });
      }
    }
  }
  return out;
}

/** Nearly round, with a notch down to its middle, its rim turned up a little. Radius 1; light and less light in turn, like veins. */
function pad(): BufferGeometry {
  const [at, normals, colors]: number[][] = [[], [], []];
  const [n, notch] = [9, 0.5];
  const rim = Array.from({ length: n + 1 }, (_, i) => {
    const a = notch / 2 + (i / n) * (Math.PI * 2 - notch);
    const r = i === 0 || i === n ? 0.94 : 1;
    return [Math.sin(a) * r, 0.012, Math.cos(a) * r];
  });
  for (let i = 0; i < n; i++) {
    const light = i % 2 ? 0.88 : 1.06;
    for (const [p, tone] of [[[0, 0, 0.06], 0.8], [rim[i], light], [rim[i + 1], light]] as const) {
      at.push(...p);
      normals.push(0, 1, 0);
      colors.push(tone, tone, tone);
    }
  }
  const g = new BufferGeometry();
  for (const [name, list] of [["position", at], ["normal", normals], ["color", colors]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(list), 3));
  return g;
}

export class Lilies {
  readonly mesh: InstancedMesh;
  private readonly time = { value: 0 };
  private readonly pose = new Object3D();

  constructor() {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.lilyTime = this.time;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float lilyTime;").replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         {
           // It rides on the waves of the water (wave() in land.ts), and tilts with them.
           vec3 mid = instanceMatrix[3].xyz;
           vec2 out2 = (mat3(instanceMatrix) * position).xz;
           float a = mid.x * 1.7 + lilyTime * 1.3, b = mid.z * 2.1 - lilyTime * 1.1 + mid.x * 0.6;
           transformed.y += 0.05 * sin(a) + 0.045 * sin(b) + dot(out2, vec2(0.085 * cos(a) + 0.027 * cos(b), 0.0945 * cos(b)));
         }`,
      );
    };
    m.customProgramCacheKey = () => "lilies";
    this.mesh = new InstancedMesh(pad(), clouded(m), 1);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  get count(): number {
    return this.mesh.count;
  }

  set(b: Ground, land: Pick<Land, "waterAt">, all: readonly Leaf[]): void {
    const shown = all.slice(0, MOST);
    if (this.mesh.instanceMatrix.count < shown.length) {
      this.mesh.instanceMatrix = new InstancedBufferAttribute(new Float32Array(Math.ceil(shown.length * 1.3) * 16), 16);
      this.mesh.instanceColor = null;
    }
    let n = 0;
    for (const { x, y, size, turn, color } of shown) {
      const level = land.waterAt(x, y, null);
      if (level === null) continue;
      this.pose.position.set(x - b.w / 2, level + 0.03, y - b.h / 2);
      this.pose.rotation.set(0, turn, 0);
      this.pose.scale.set(size, 1, size);
      this.pose.updateMatrix();
      this.mesh.setMatrixAt(n, this.pose.matrix);
      this.mesh.setColorAt(n++, color);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(t: number): void {
    this.time.value = t;
  }
}

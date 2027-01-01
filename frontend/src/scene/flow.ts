/** The current, made visible: light flecks that drift with it. Where the water runs down steeply they
 *  are many, quick and long; on a still lake there are none. */

import { BufferAttribute, BufferGeometry, InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import { type Block, LAYER } from "./block";
import { clouded } from "./clouds";
import { underIce } from "./ice";
import type { Land } from "./land";
import * as palette from "./palette";

/** Less run than this is a lake coming to rest, not a river. */
const STILL = 0.006;
const MOST = 2400; // flecks
/** Water that falls by so many layers from cell to cell runs down a slope, bed or not. The surface of a lake is never quite
 *  even while it fills or drains, but it is far from this. */
const STEEP = 0.015;

/** Cells per second. The simulation passes on as much water as the slope asks for, however deep it is
 *  (systems/water.py): the same amount hurries through a shallow bed and hardly stirs a lake. The root
 *  brings slow rivers and rapids close enough together for both to be seen. */
export const speedOf = (slope: number, depth: number) => {
  const run = slope / Math.max(depth, 0.1);
  return run < STILL ? 0 : Math.min(1.7, 0.2 + Math.sqrt(run) * 1.2);
};

/** Which way and how fast the water runs in every cell, from how high it stands in the cells around. */
export class Current {
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** How much the surface falls from cell to cell, in layers. */
  private readonly fall: Float32Array;

  constructor(private readonly b: Block) {
    const n = b.w * b.h;
    this.fall = new Float32Array(n);
    const [sx, sy] = [new Float32Array(n), new Float32Array(n)];
    for (let y = 0; y < b.h; y++) {
      for (let x = 0; x < b.w; x++) {
        if (!b.wet(x, y)) continue;
        const here = b.level(x, y);
        this.around(x, y, (dx, dy) => {
          const far = Math.hypot(dx, dy);
          const fall = (here - b.level(x + dx, y + dy)) / far;
          sx[y * b.w + x] += (dx / far) * fall * 0.5;
          sy[y * b.w + x] += (dy / far) * fall * 0.5;
        });
      }
    }
    // Evened out along the water, or it would zigzag from cell to cell.
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    for (let y = 0; y < b.h; y++) {
      for (let x = 0; x < b.w; x++) {
        if (!b.wet(x, y)) continue;
        const k = y * b.w + x;
        let [vx, vy, depth, m] = [sx[k] * 2, sy[k] * 2, b.depth(x, y) * 2, 2];
        this.around(x, y, (dx, dy) => {
          vx += sx[k + dy * b.w + dx];
          vy += sy[k + dy * b.w + dx];
          depth += b.depth(x + dx, y + dy);
          m++;
        });
        const slope = Math.hypot(vx, vy) / m;
        this.fall[k] = slope / LAYER;
        const speed = speedOf(slope, depth / m);
        if (!speed) continue;
        this.x[k] = (vx / m / slope) * speed;
        this.y[k] = (vy / m / slope) * speed;
      }
    }
  }

  private around(x: number, y: number, each: (dx: number, dy: number) => void): void {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && this.b.wet(x + dx, y + dy)) each(dx, dy);
  }

  speed(k: number): number {
    return Math.hypot(this.x[k], this.y[k]);
  }

  /** Whether this is a river or a stream: water that moves in the bed of a river, or runs down a slope anywhere else. A
   *  lake that is still finding its level moves a little as well, sometimes as much as a calm river; so only the bed
   *  tells them apart. */
  runs(x: number, y: number): boolean {
    const k = y * this.b.w + x;
    return this.b.bed(x, y) ? this.speed(k) > 0 : this.fall[k] > STEEP;
  }

  /** The current at any place, between the middles of the cells; null where there is no water. */
  at(x: number, y: number): [number, number] | null {
    if (!this.b.wet(Math.floor(x), Math.floor(y))) return null;
    const [i, j] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
    const [fx, fy] = [x - 0.5 - i, y - 0.5 - j];
    let [vx, vy, sum] = [0, 0, 0];
    for (const [cx, cy, share] of [[i, j, (1 - fx) * (1 - fy)], [i + 1, j, fx * (1 - fy)], [i, j + 1, (1 - fx) * fy], [i + 1, j + 1, fx * fy]]) {
      if (!this.b.wet(cx, cy)) continue;
      const k = cy * this.b.w + cx;
      vx += this.x[k] * share;
      vy += this.y[k] * share;
      sum += share;
    }
    return sum > 0 ? [vx / sum, vy / sum] : null;
  }
}

interface Fleck {
  x: number;
  y: number;
  age: number;
  life: number;
  size: number;
  turn: number;
  /** How much the water rises along it and across it, per cell, and how much higher it lies than its middle so that no end goes under. */
  rises: number;
  leans: number;
  lift: number;
}

/** Of so many flecks one looks anew at each picture how steep the water under it is; the others go on as they lie. */
const LOOKS = 4;
/** How far from its middle a fleck feels for that at least, in cells: less, and every small facet would make it nod. */
const FEELS = 0.2;

/** How the water lies under a fleck that points `turn` and is `long`: from its height at both ends and beside it. Where there is no water, its
 *  middle counts. */
export function lie(heightAt: (x: number, y: number) => number | null, x: number, y: number, turn: number, long: number): { rises: number; leans: number; lift: number } | null {
  const middle = heightAt(x, y);
  if (middle === null) return null;
  const half = Math.max(FEELS, long / 2);
  const [dx, dy] = [Math.cos(turn), -Math.sin(turn)];
  const slope = (ax: number, ay: number): [number, number] => {
    const [a, b] = [heightAt(x + ax * half, y + ay * half), heightAt(x - ax * half, y - ay * half)];
    if (a === null && b === null) return [0, middle];
    if (a === null) return [(middle - b!) / half, middle];
    if (b === null) return [(a - middle) / half, middle];
    return [(a - b) / (2 * half), (a + b) / 2];
  };
  const [rises, between] = slope(dx, dy);
  return { rises, leans: slope(-dy, dx)[0], lift: Math.max(0, between - middle) };
}

export class Flow {
  readonly mesh: InstancedMesh;
  private readonly flecks: Fleck[] = [];
  private readonly pose = new Object3D();
  private looks = 0;
  private block?: Block;
  private land?: Land;
  private current?: Current;
  /** Whether ice lies over the water at a place. */
  frozen: (x: number, y: number) => boolean = () => false;
  /** Cells to begin in, the quick ones more often. */
  private springs: number[] = [];

  /** How fast a river or a stream runs in a cell, 0 to 1 at its wildest; 0 for land and for lakes. */
  streamAt(x: number, y: number): number {
    const b = this.block;
    return b?.wet(x, y) && this.current?.runs(x, y) && !this.frozen(x + 0.5, y + 0.5) ? this.current.speed(y * b.w + x) / 1.7 : 0;
  }

  constructor() {
    // A narrow, pointed leaf lying on the water.
    const g = new BufferGeometry();
    const p = [[-0.5, 0], [-0.2, 0.5], [0.25, 0.4], [0.5, 0], [0.25, -0.4], [-0.2, -0.5]];
    g.setAttribute("position", new BufferAttribute(new Float32Array([1, 2, 3, 4].flatMap((i) => [p[0], p[i], p[i + 1]].flatMap(([x, z]) => [x, 0, z]))), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(Array.from({ length: 12 }, () => [0, 1, 0]).flat()), 3));
    this.mesh = new InstancedMesh(g, underIce(clouded(new MeshStandardMaterial({ color: palette.water.foam, roughness: 1, transparent: true, opacity: 0.72, depthWrite: false }))), MOST);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2; // after the water
  }

  /** The water has changed. Flecks that are under way stay where they are. */
  set(block: Block, land: Land): void {
    const moved = this.block && (this.block.w !== block.w || this.block.h !== block.h);
    [this.block, this.land, this.current] = [block, land, new Current(block)];
    if (moved) this.flecks.length = 0;
    this.springs = [];
    let wanted = 0;
    for (let k = 0; k < block.w * block.h; k++) {
      const s = this.current.speed(k);
      if (!s) continue;
      for (let i = 0; i < 1 + Math.floor(s * 4); i++) this.springs.push(k);
      wanted += 0.7 + s * 1.3;
    }
    wanted = Math.min(MOST, Math.round(wanted));
    while (this.flecks.length < wanted) this.flecks.push(this.begin({ x: 0, y: 0, age: 0, life: 1, size: 1, turn: 0, rises: 0, leans: 0, lift: 0 }, Math.random()));
    this.flecks.length = wanted;
  }

  private begin(f: Fleck, done = 0): Fleck {
    const k = this.springs[Math.floor(Math.random() * this.springs.length)];
    f.x = (k % this.block!.w) + 0.5 + (Math.random() - 0.5) * 0.7;
    f.y = Math.floor(k / this.block!.w) + 0.5 + (Math.random() - 0.5) * 0.7;
    f.life = 1.6 + Math.random() * 2.2;
    f.age = done * f.life;
    f.size = 0.75 + Math.random() * 0.6;
    f.turn = NaN;
    return f;
  }

  /** `span`: how many cells are in view. From far off the flecks are drawn larger, or they would be lost. */
  update(t: number, dt: number, span: number): void {
    const [b, land, current] = [this.block, this.land, this.current];
    if (!b || !land || !current) return;
    const far = Math.min(2.4, Math.max(1, span / 22));
    const looks = (this.looks = (this.looks + 1) % LOOKS);
    const surface = (x: number, y: number) => land.waterAt(x, y, t);
    this.flecks.forEach((f, i) => {
      f.age += dt;
      let v = current.at(f.x, f.y);
      if (!v || f.age > f.life) {
        this.begin(f);
        v = current.at(f.x, f.y);
      }
      const [vx, vy] = v ?? [0, 0];
      const wet = (x: number, y: number) => b.wet(Math.floor(x), Math.floor(y));
      const [x, y] = [f.x + vx * dt, f.y + vy * dt];
      if (wet(x, y)) [f.x, f.y] = [x, y];
      else if (Math.abs(vx) > Math.abs(vy) && wet(x, f.y)) f.x = x; // along the bank
      else if (wet(f.x, y)) f.y = y;
      else if (wet(x, f.y)) f.x = x;
      else f.age = Math.max(f.age, f.life - f.age); // no way on: from the same size, it goes down now
      const speed = Math.hypot(vx, vy);
      const way = Math.atan2(-vy, vx);
      const fresh = Number.isNaN(f.turn);
      f.turn = fresh ? way : f.turn + Math.atan2(Math.sin(way - f.turn), Math.cos(way - f.turn)) * Math.min(1, dt * 5);
      const height = land.waterAt(f.x, f.y, t);
      // Comes up, drifts, and goes down again.
      const there = speed > 0.05 && height !== null && !this.frozen(f.x, f.y) ? Math.sin(Math.min(1, f.age / f.life) * Math.PI) ** 0.6 : 0;
      if (there && (fresh || i % LOOKS === looks)) {
        const now = lie(surface, f.x, f.y, f.turn, (0.16 + speed * 0.3) * f.size * far);
        // Bit by bit, or it would jerk from one facet of the water to the next.
        const share = fresh ? 1 : 1 - Math.exp(-dt * LOOKS * 6);
        if (now) for (const k of ["rises", "leans", "lift"] as const) f[k] += (now[k] - f[k]) * share;
      }
      this.pose.position.set(f.x - b.w / 2, (height ?? 0) + f.lift + 0.015, f.y - b.h / 2);
      // Where it points first, then up or down the slope.
      this.pose.rotation.set(-Math.atan(f.leans), f.turn, Math.atan(f.rises), "YZX");
      const long = (0.16 + speed * 0.3) * f.size * far * there;
      // None sticks out over the edge of the block: it gets smaller on the way there.
      const fits = Math.min(1, (2 * Math.min(f.x, f.y, b.w - f.x, b.h - f.y)) / Math.max(long, 1e-4));
      this.pose.scale.set(long * fits + 1e-4, 1, 0.1 * f.size * far * there * fits + 1e-4);
      this.pose.updateMatrix();
      this.mesh.setMatrixAt(i, this.pose.matrix);
    });
    this.mesh.count = this.flecks.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

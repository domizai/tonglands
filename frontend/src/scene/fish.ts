/** Small fish in lakes and rivers. As the insects they are only for show: nobody catches them, and the fish that the
 *  simulation counts are others. They live in little shoals that linger in one place for a while and then dart to
 *  another, always through water that is deep enough. */

import { BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import type { Block } from "./block";
import { clouded } from "./clouds";
import { underIce } from "./ice";
import type { Land } from "./land";
import * as palette from "./palette";

const MOST = 600;
const SHOAL = 5;
/** Layers of water they need. */
const DEEP = 0.25;
/** How far from the shore they keep, in cells. */
const SHY = 0.28;

type Water = Pick<Block, "w" | "h" | "wet" | "depth">;

interface Shoal {
  /** Where it is or goes, in cells from the corner of the block. */
  x: number;
  y: number;
  /** Its last stops, the latest first: whoever can't go straight to it takes the same way. */
  trail: [x: number, y: number][];
  /** Seconds until it moves on, as soon as all are there. */
  stays: number;
}

export interface Fish {
  shoal: Shoal;
  x: number;
  y: number;
  to: [x: number, y: number];
  heading: number;
  speed: number;
  /** Where its tail is in its beat. */
  beat: number;
  own: number;
  size: number;
  /** 0: not there. */
  shown: number;
  color: Color;
}

/** Whether a fish has room at a place: deep water all around it. */
export function roomy(b: Water, x: number, y: number): boolean {
  if (x < SHY || y < SHY || x > b.w - SHY || y > b.h - SHY) return false;
  for (const dx of [-SHY, SHY]) {
    for (const dy of [-SHY, SHY]) {
      const [i, j] = [Math.floor(x + dx), Math.floor(y + dy)];
      if (!b.wet(i, j) || b.depth(i, j) < DEEP) return false;
    }
  }
  return true;
}

/** Whether it can swim straight from one place to another. */
export function free(b: Water, x: number, y: number, tx: number, ty: number): boolean {
  const steps = Math.ceil(Math.hypot(tx - x, ty - y) / 0.2);
  for (let i = 1; i <= steps; i++) if (!roomy(b, x + ((tx - x) * i) / steps, y + ((ty - y) * i) / steps)) return false;
  return true;
}

export class Shoals {
  readonly mesh: InstancedMesh;
  readonly all: Fish[] = [];
  private block?: Water;
  private land?: Pick<Land, "waterAt">;
  /** The cells that are deep enough. */
  private cells: number[] = [];
  /** For every hundred of them. */
  private many = 0;
  private readonly bend = new InstancedBufferAttribute(new Float32Array(MOST), 1);
  private readonly pose = new Object3D();

  constructor() {
    // Seen from above, the head at -1: a slender body and a tail.
    const body = [[0, -1], [0.27, -0.62], [0.31, -0.2], [0.07, 0.55], [-0.07, 0.55], [-0.31, -0.2], [-0.27, -0.62]];
    const tail = [[0.05, 0.45], [0.36, 1.05], [0, 0.85], [-0.36, 1.05], [-0.05, 0.45]];
    const fan = (p: number[][]) => p.slice(2).flatMap((q, i) => [p[0], p[i + 1], q]);
    const at = [...fan(body), ...fan([tail[0], tail[1], tail[2]]), ...fan([tail[0], tail[2], tail[4]]), ...fan([tail[4], tail[2], tail[3]])];
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(at.flatMap(([x, z]) => [x, 0, z])), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(at.flatMap(() => [0, 1, 0])), 3));
    g.setAttribute("bend", this.bend);
    // The water is not clear enough to see anything below it. So they lie on it, and let some of it shine through.
    const m = new MeshStandardMaterial({ roughness: 1, side: DoubleSide, transparent: true, opacity: 0.78, depthWrite: false });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float bend;")
        // The beat runs from head to tail and gets wider on its way.
        .replace("#include <begin_vertex>", "float back = position.z * 0.5 + 0.5;\nvec3 transformed = position + vec3(sin(bend - back * 2.6) * (0.04 + 0.26 * back * back), 0.0, 0.0);");
      shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
    };
    m.customProgramCacheKey = () => "fish";
    this.mesh = new InstancedMesh(g, underIce(clouded(m)), MOST);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // after the water
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new Color("#ffffff")); // makes room for one colour each
  }

  /** `many`: how many for every hundred cells of water. */
  set(many: number): void {
    this.many = many;
    this.fill();
  }

  over(block: Water, land: Pick<Land, "waterAt">): void {
    if (this.block && (this.block.w !== block.w || this.block.h !== block.h)) this.all.length = 0;
    [this.block, this.land] = [block, land];
    this.cells = [];
    for (let y = 0; y < block.h; y++) for (let x = 0; x < block.w; x++) if (roomy(block, x + 0.5, y + 0.5)) this.cells.push(y * block.w + x);
    this.fill();
  }

  clear(): void {
    this.all.length = this.cells.length = 0;
    this.block = this.land = undefined;
    this.mesh.count = 0;
  }

  /** Any place they can live, or null if there is none. */
  private anywhere(): [number, number] | null {
    if (!this.cells.length) return null;
    const k = this.cells[Math.floor(Math.random() * this.cells.length)];
    return [(k % this.block!.w) + 0.5, Math.floor(k / this.block!.w) + 0.5];
  }

  private fill(): void {
    if (!this.block) return;
    // Rounded up: the smallest pond has one, if there are to be any.
    const wanted = Math.min(MOST, Math.ceil((this.cells.length * this.many) / 100));
    if (this.all.length > wanted) this.all.length = wanted;
    while (this.all.length < wanted) {
      const last = this.all.at(-1);
      const [x, y] = this.anywhere()!;
      const shoal = last && this.all.length % SHOAL ? last.shoal : { x, y, trail: [], stays: Math.random() * 6 };
      // A shoal is mostly of one kind.
      const { fish } = palette;
      const color = last?.shoal === shoal && Math.random() < 0.7 ? last.color : fish[Math.floor(Math.random() * fish.length)];
      this.all.push({ shoal, x: shoal.x, y: shoal.y, to: [shoal.x, shoal.y], heading: Math.random() * 6, speed: 0, beat: 0, own: Math.random() * 100, size: 0.8 + Math.random() * 0.45, shown: 0, color });
    }
  }

  /** `pixel`: how wide a pixel is, in cells: from afar they are still to be seen. `night`: 0 by day, 1 at midnight. */
  update(t: number, dt: number, pixel: number, night: number): void {
    const [b, land] = [this.block, this.land];
    if (!b || !land) return;
    const calm = 1 - 0.55 * night;
    const late = new Set(this.all.filter((f) => Math.hypot(f.x - f.shoal.x, f.y - f.shoal.y) > 1.6).map((f) => f.shoal));
    for (const shoal of new Set(this.all.map((f) => f.shoal))) this.lead(shoal, dt * calm, late.has(shoal));
    let n = 0;
    for (const f of this.all) {
      const here = roomy(b, f.x, f.y);
      f.shown = Math.min(1, Math.max(0, f.shown + (here ? dt : -dt) * 1.2));
      if (!here && !f.shown) this.move(f); // its water has gone
      if (here) this.swim(f, t, dt, calm);
      const level = f.shown > 0.02 ? land.waterAt(f.x, f.y, t) : null;
      if (level === null) continue;
      const { position, rotation, scale } = this.pose;
      position.set(f.x - b.w / 2, level + 0.05, f.y - b.h / 2);
      rotation.set(0, f.heading, 0);
      scale.setScalar(Math.max(0.17, pixel * 1.4) * f.size * f.shown);
      this.pose.updateMatrix();
      this.mesh.setMatrixAt(n, this.pose.matrix);
      this.mesh.setColorAt(n, f.color);
      this.bend.setX(n++, f.beat);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = this.bend.needsUpdate = true;
  }

  /** When it has been in one place long enough, it goes to another one within reach. */
  private lead(shoal: Shoal, dt: number, late: boolean): void {
    const b = this.block!;
    if (!roomy(b, shoal.x, shoal.y)) {
      const there = this.anywhere();
      if (there) {
        [shoal.x, shoal.y] = there;
        shoal.trail = [];
      }
    }
    if ((shoal.stays -= dt) > 0 || (late && shoal.stays > -12)) return;
    shoal.stays = 3 + Math.random() * 7;
    for (let i = 0; i < 12; i++) {
      const [way, far] = [Math.random() * Math.PI * 2, 1.5 + Math.random() * 5];
      const [x, y] = [shoal.x + Math.cos(way) * far, shoal.y + Math.sin(way) * far];
      if (!free(b, shoal.x, shoal.y, x, y)) continue;
      shoal.trail = [[shoal.x, shoal.y] as [number, number], ...shoal.trail].slice(0, 6);
      [shoal.x, shoal.y] = [x, y];
      return;
    }
  }

  private move(f: Fish): void {
    const there = roomy(this.block!, f.shoal.x, f.shoal.y) ? [f.shoal.x, f.shoal.y] : this.anywhere();
    if (!there) return;
    [f.x, f.y] = there;
    f.to = [f.x, f.y];
  }

  private swim(f: Fish, t: number, dt: number, calm: number): void {
    const b = this.block!;
    const { shoal } = f;
    let [dx, dy] = [f.to[0] - f.x, f.to[1] - f.y];
    let far = Math.hypot(dx, dy);
    const astray = Math.hypot(shoal.x - f.to[0], shoal.y - f.to[1]) > 1.1;
    if (far < 0.12 || astray) {
      // Close to the others, but not on top of them. If the way there is barred, somewhere nearby.
      const stops: [number, number][] = [[shoal.x, shoal.y], [shoal.x, shoal.y], [shoal.x, shoal.y], [shoal.x, shoal.y], ...shoal.trail, [f.x, f.y], [f.x, f.y]];
      for (const [i, [cx, cy]] of stops.entries()) {
        const [way, off] = [Math.random() * Math.PI * 2, i < 3 || i >= stops.length - 2 ? 0.15 + Math.random() * 0.85 : 0];
        const [x, y] = [cx + Math.cos(way) * off, cy + Math.sin(way) * off];
        if (!free(b, f.x, f.y, x, y)) continue;
        f.to = [x, y];
        break;
      }
      [dx, dy] = [f.to[0] - f.x, f.to[1] - f.y];
      far = Math.hypot(dx, dy);
    }
    // Quick over long ways, with a pause now and then when there is nowhere to go.
    const idle = 0.13 + 0.12 * Math.max(0, Math.sin(t * 0.9 + f.own));
    const wanted = (idle + Math.min(1.5, Math.max(0, far - 0.4) * 1.1)) * calm;
    f.speed += (wanted - f.speed) * (1 - Math.exp(-dt * (wanted > f.speed ? 5 : 1.8)));
    if (far > 0.02) {
      const turn = Math.atan2(-dx, -dy) - f.heading;
      f.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * (2.5 + f.speed * 4)));
    }
    const step = f.speed * dt;
    const ahead: [number, number] = [f.x - Math.sin(f.heading) * step, f.y - Math.cos(f.heading) * step];
    // Turning wide it could come too close to the shore; then straight on to where it wants to go.
    const straight: [number, number] = [f.x + (dx / (far || 1)) * Math.min(step, far), f.y + (dy / (far || 1)) * Math.min(step, far)];
    const next = [ahead, straight].find(([x, y]) => roomy(b, x, y));
    if (next) [f.x, f.y] = next;
    else f.to = [f.x, f.y];
    f.beat = (f.beat + dt * (3 + f.speed * 13)) % (Math.PI * 2);
  }
}

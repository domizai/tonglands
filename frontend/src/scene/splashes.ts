/** Somebody hops through shallow water: where they come down drops spray to all sides and a ring spreads, and a few more drops follow
 *  their feet as they push off. Drops and rings have the light of the rain (rain.ts), so that they don't shine at night. */

import { Group, InstancedMesh, Object3D, OctahedronGeometry, RingGeometry } from "three";
import { type Glint, glinting } from "./rain";

const DROPS = 360;
const RINGS = 48;
/** Of one landing in water that is deep enough, if there are as many as they were made for. */
const EACH = 22;
const FALLS = 7; // cells per second, each second
const SPREADS = 0.8; // seconds
/** Whoever pushes off takes so much of a landing along. */
const LEAVES = 0.35;
/** In water as deep as this, in cells, it splashes as much as it can; in less there is less of it to splash. */
const ENOUGH = 0.12;
/** The share of a hop that is spent on the ground (creature.ts). */
const GROUND = 0.38;
/** From so far away that a pixel is wider than this, in cells, a drop would be larger than it is: then there are none. */
const FAR = 0.07;

interface Drop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  /** The water it falls back into. */
  level: number;
}

export interface Water {
  /** Where its surface is, and how far it is down to the ground, in cells. */
  level: number;
  deep: number;
}

export interface Splash {
  /** How many drops, and how high and wide they fly: 1 as they were made, 0 none. */
  many: number;
  high: number;
  size: number;
  rings: number;
}

export class Splashes {
  readonly group = new Group();
  readonly tuning: Splash = { many: 1, high: 1, size: 1, rings: 1 };
  private readonly light: Glint = glinting(1);
  private readonly faint: Glint = glinting(0.6);
  private readonly dots = new InstancedMesh(new OctahedronGeometry(0.5), this.light.material, DROPS);
  private readonly circles = new InstancedMesh(new RingGeometry(0.88, 1, 16).rotateX(-Math.PI / 2), this.faint.material, RINGS);
  private drops: Drop[] = [];
  private rings: { x: number; z: number; level: number; age: number; wide: number }[] = [];
  /** How far along their hop everybody was last time. */
  private readonly was = new WeakMap<object, number | null>();
  private readonly pose = new Object3D();
  private pixel = 0;

  constructor(private readonly dice: () => number = Math.random) {
    this.circles.renderOrder = 3; // as those of the rain
    this.dots.renderOrder = 4;
    for (const m of [this.circles, this.dots]) {
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
    }
  }

  get count(): { drops: number; rings: number } {
    return { drops: this.drops.length, rings: this.rings.length };
  }

  /** Tell it in every picture how far along its hop somebody is (0 to 1, null: it stands), and the water it is in, if any. x and z as in the
   *  scene, `facing` is which way it goes, `big` how large it is. */
  hop(who: object, at: number | null, water: Water | null, x: number, z: number, facing: number, big = 1): void {
    const was = this.was.get(who) ?? null;
    this.was.set(who, at);
    if (!water || was === null || this.pixel > FAR) return;
    if (at === null || at < was) this.splash(water, x, z, facing, big);
    else if (was < GROUND && at >= GROUND) this.splash(water, x, z, facing, big * LEAVES, true);
  }

  /** `off`: it pushes off, and the drops follow it. */
  private splash({ level, deep }: Water, x: number, z: number, facing: number, big: number, off = false): void {
    const much = Math.min(1, Math.max(0, deep) / ENOUGH) * big;
    if (much <= 0) return;
    const { many, high, size, rings } = this.tuning;
    const n = Math.min(DROPS - this.drops.length, Math.round(EACH * many * much));
    const d = this.dice;
    for (let i = 0; i < n; i++) {
      // All around, evenly, but not in step.
      const way = off ? facing + (d() - 0.5) * 2 : ((i + d()) / n) * Math.PI * 2;
      const out = (off ? 0.25 : 0.45) + d() * 0.55;
      const [sin, cos] = [Math.sin(way), Math.cos(way)];
      const from = (off ? 0.2 : 0.3) * Math.sqrt(big) + d() * 0.06; // around its feet, not inside it
      this.drops.push({ x: x + sin * from, y: level, z: z + cos * from, vx: sin * out * Math.sqrt(high), vy: (1.1 + d() * 1.3) * Math.sqrt(high), vz: cos * out * Math.sqrt(high), size: (0.035 + d() * 0.045) * size, level });
    }
    if (rings > 0 && !off && this.rings.length < RINGS) this.rings.push({ x, z, level, age: 0, wide: (0.3 + 0.25 * much) * rings });
  }

  /** `pixel`: how wide a pixel is, in cells; no drop is smaller. `light`: that of the hour. */
  update(dt: number, pixel: number, light: number): void {
    this.light.light.value = this.faint.light.value = light;
    this.pixel = pixel;
    const { pose } = this;
    for (const p of this.drops) {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += p.vy * dt - (FALLS * dt * dt) / 2;
      p.vy -= FALLS * dt;
    }
    this.drops = this.drops.filter((p) => p.y >= p.level);
    pose.rotation.set(0, 0, 0);
    this.drops.forEach((p, i) => {
      pose.position.set(p.x, p.y, p.z);
      pose.scale.setScalar(Math.max(pixel * 1.2, p.size));
      pose.updateMatrix();
      this.dots.setMatrixAt(i, pose.matrix);
    });
    for (const r of this.rings) r.age += dt / SPREADS;
    this.rings = this.rings.filter((r) => r.age < 1);
    this.rings.forEach((r, i) => {
      pose.position.set(r.x, r.level + 0.03, r.z);
      // Fast at first; at the end it is too thin to be seen.
      const wide = 0.26 + r.wide * (1 - (1 - r.age) ** 2);
      pose.scale.set(wide, 1, wide);
      pose.updateMatrix();
      this.circles.setMatrixAt(i, pose.matrix);
      this.circles.setColorAt(i, this.faint.fade(1 - r.age));
    });
    [this.dots.count, this.circles.count] = [this.drops.length, this.rings.length];
    this.dots.instanceMatrix.needsUpdate = this.circles.instanceMatrix.needsUpdate = true;
    if (this.circles.instanceColor) this.circles.instanceColor.needsUpdate = true;
  }

  clear(): void {
    [this.drops, this.rings] = [[], []];
    this.dots.count = this.circles.count = 0;
  }
}

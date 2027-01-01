/** Frogs: in spring and summer they sit along open water, hop a little further now and then, and take to the water, with rings on
 *  it, when somebody comes close. They are only for show, and nobody in the simulation knows of them. */

import { type BufferGeometry, Color, DoubleSide, Group, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, RingGeometry } from "three";
import type { Block } from "./block";
import { clouded } from "./clouds";
import { awake } from "./eyes";
import type { Land } from "./land";
import * as palette from "./palette";
import { blob, merge, stick, tint } from "./shapes";

const MOST = 300;
const RINGS = 24;
/** How near somebody may come, and how far one hop goes at most, in cells. */
export const SHY = 1.7;
const HOP = 0.6;
/** Seconds that a hop takes, and a ring on the water. */
const FLIES = 0.34;
const SPREADS = 0.9;

type Ground = Pick<Block, "w" | "h" | "wet" | "inside" | "built">;
type Level = Pick<Land, "heightAt" | "waterAt">;
type Spot = { x: number; y: number };

/** A place where the water begins, in cells from the corner of the block, and the way into the water from there. */
export interface Shore extends Spot {
  dx: number;
  dy: number;
}

/** The water's edge as it is drawn: three places for every side of a cell that borders on water. */
export function shores(b: Ground, land: Level): Shore[] {
  const out: Shore[] = [];
  const dry = (x: number, y: number) => {
    const water = land.waterAt(x, y, null);
    return water === null || water <= land.heightAt(x, y) + 0.01;
  };
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      if (b.wet(x, y) || b.built.has(`${x},${y}`)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!b.inside(x + dx, y + dy) || !b.wet(x + dx, y + dy)) continue;
        for (const across of [-0.33, 0, 0.33]) {
          let edge = 0;
          while (edge < 1 && dry(x + 0.5 + dx * edge - dy * across, y + 0.5 + dy * edge + dx * across)) edge += 0.08;
          if (edge < 1) out.push({ x: x + 0.5 + dx * edge - dy * across, y: y + 0.5 + dy * edge + dx * across, dx, dy });
        }
      }
    }
  }
  return out;
}

export interface Frog extends Spot {
  /** Where it hops from and to, and how far it has come, 0 to 1; undefined while it sits. */
  hop?: { from: Spot; to: Spot; done: number; dives: boolean };
  /** Seconds until it does something. */
  waits: number;
  /** Under water: one doesn't see it. */
  under: boolean;
  heading: number;
  /** So that no two do the same. */
  own: number;
  size: number;
  color: Color;
}

export interface Day {
  /** How far into the year it is. */
  year: number;
  /** How wide a pixel of the picture is, in cells. */
  pixel: number;
  /** In cells from the corner of the block. */
  beings: readonly Spot[];
}

/** A frog 1 long that looks along z; what is white of it takes the colour of each. `leaps`: with its legs stretched out behind. */
function shape(leaps: boolean): BufferGeometry {
  const { white, belly, eye } = palette.frogs;
  const back = white.clone().multiplyScalar(0.72);
  const parts = [
    tint(blob(0.3, 1, 0.72, 3, 0.05).scale(0.92, 1, 1.25).rotateX(leaps ? -0.1 : -0.42).translate(0, 0.25, -0.02), white, back),
    tint(blob(0.23, 1, 0.68, 5, 0.05).scale(1.08, 1, 1).translate(0, leaps ? 0.3 : 0.38, 0.32), white, back),
    tint(blob(0.19, 0, 0.6, 7, 0.05).translate(0, leaps ? 0.2 : 0.26, 0.36), belly),
  ];
  for (const s of [-1, 1]) {
    parts.push(tint(blob(0.095, 0, 1, 9, 0.05).translate(s * 0.14, leaps ? 0.45 : 0.54, 0.32), white));
    parts.push(tint(blob(0.055, 0, 1, 11, 0.02).translate(s * 0.19, leaps ? 0.47 : 0.56, 0.38), eye));
    if (leaps) {
      parts.push(tint(stick(0.05, 0.075, 0.62, 4).rotateX(Math.PI / 2 + 0.1).translate(s * 0.2, 0.2, -0.55), white, back));
      parts.push(tint(stick(0.03, 0.045, 0.3, 4).rotateX(Math.PI / 2 - 0.4).translate(s * 0.2, 0.18, 0.5), white, back));
    } else {
      // Folded up beside it.
      parts.push(tint(blob(0.17, 0, 0.72, 13, 0.08).scale(0.7, 1, 1.45).translate(s * 0.29, 0.16, -0.17), white, back));
      parts.push(tint(blob(0.09, 0, 0.35, 15, 0.05).scale(1, 1, 1.9).translate(s * 0.34, 0.04, 0.02), white, back));
      parts.push(tint(stick(0.03, 0.045, 0.24, 4).rotateX(-0.25).translate(s * 0.17, 0.12, 0.33), white, back));
    }
  }
  return merge(parts);
}

export class Frogs {
  readonly group = new Group();
  readonly all: Frog[] = [];
  /** For every cell of bank. */
  many = 0;
  /** Whether there is ice on the water at a place. */
  iced: (x: number, y: number) => boolean = () => false;
  private edge: Shore[] = [];
  private block?: Ground;
  private land?: Level;
  private readonly sits: InstancedMesh;
  private readonly leaps: InstancedMesh;
  private readonly rings: InstancedMesh;
  private readonly marks: (Spot & { age: number })[] = [];
  private readonly pose = new Object3D();

  constructor(private readonly dice: () => number = Math.random) {
    const skin = () => clouded(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6 }));
    this.sits = new InstancedMesh(shape(false), skin(), MOST);
    this.leaps = new InstancedMesh(shape(true), skin(), MOST);
    this.rings = new InstancedMesh(new RingGeometry(0.78, 1, 10).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: palette.water.foam, transparent: true, opacity: 0.55, depthWrite: false, side: DoubleSide }), RINGS);
    this.rings.renderOrder = 3; // as those of the rain
    for (const m of [this.sits, this.leaps, this.rings]) {
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
    }
    for (const m of [this.sits, this.leaps]) {
      m.castShadow = m.receiveShadow = true;
      m.setColorAt(0, new Color("#ffffff")); // makes room for one colour each
    }
  }

  over(block: Ground, land: Level): void {
    if (this.block && (this.block.w !== block.w || this.block.h !== block.h)) this.all.length = 0;
    [this.block, this.land, this.edge] = [block, land, shores(block, land)];
  }

  /** How many one sees sit, and in the air. */
  get sitting(): number {
    return this.sits.count;
  }
  get leaping(): number {
    return this.leaps.count;
  }

  get wanted(): number {
    return Math.min(MOST, Math.round((this.edge.length / 3) * this.many));
  }

  private any(): Shore {
    return this.edge[Math.floor(this.dice() * this.edge.length)];
  }

  /** Whether the water there is open: under ice there are no frogs, and none beside it. */
  private open({ x, y, dx, dy }: Shore): boolean {
    return !this.iced(x + dx * 0.4, y + dy * 0.4);
  }

  /** Somewhere on the bank by this place: on the dry side, or with its feet in the water. */
  private beside({ x, y, dx, dy }: Shore): Spot {
    const [back, aside] = [this.dice() * 0.3 - 0.08, (this.dice() - 0.5) * 0.3];
    return { x: x - dx * back - dy * aside, y: y - dy * back + dx * aside };
  }

  /** The nearest open water, if there is any within two hops. */
  private nearest(f: Spot): Shore | null {
    let [best, near]: [Shore | null, number] = [null, 1.4];
    for (const s of this.edge) {
      const far = Math.hypot(s.x - f.x, s.y - f.y);
      if (far < near && this.open(s)) [best, near] = [s, far];
    }
    return best;
  }

  private sets(f: Frog, to: Spot, dives = false): void {
    f.hop = { from: { x: f.x, y: f.y }, to, done: 0, dives };
    f.heading = Math.atan2(to.x - f.x, to.y - f.y);
  }

  private dive(f: Frog): void {
    const s = this.nearest(f);
    if (!s) return void Object.assign(f, { under: true, waits: 4 + this.dice() * 8 });
    const deep = 0.3 + this.dice() * 0.25;
    this.sets(f, { x: s.x + s.dx * deep, y: s.y + s.dy * deep }, true);
  }

  /** What it does next, now that it has sat long enough. */
  private goes(f: Frog, n: Day): void {
    f.waits = 1.5 + this.dice() * 7;
    if (this.dice() < 0.12 || !this.nearest(f)) return this.dive(f);
    if (this.dice() < 0.25) return void (f.heading += (this.dice() - 0.5) * 1.6); // only turns around
    const close = this.edge.filter((s) => Math.hypot(s.x - f.x, s.y - f.y) < 1.3 && this.open(s));
    if (!close.length) return this.dive(f); // the water has gone elsewhere
    const to = this.beside(close[Math.floor(this.dice() * close.length)]);
    const far = Math.hypot(to.x - f.x, to.y - f.y);
    const share = Math.min(1, HOP / Math.max(1e-6, far));
    const spot = { x: f.x + (to.x - f.x) * share, y: f.y + (to.y - f.y) * share };
    if (far < 0.12 || this.scared(spot, n)) return;
    this.sets(f, spot);
    if (share < 1) f.waits = 0.15 + this.dice() * 0.4; // and on, before long
  }

  private scared(at: Spot, { beings }: Day): boolean {
    return beings.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < SHY);
  }

  private level(x: number, y: number): number {
    const water = this.land!.waterAt(x, y, null);
    return Math.max(this.land!.heightAt(x, y), water === null ? -Infinity : water - 0.03);
  }

  /** `t`: seconds. */
  update(t: number, dt: number, n: Day): void {
    const b = this.block;
    if (!b || !this.land) return;
    const time = awake(n.year);
    const wanted = this.edge.length ? this.wanted : 0;
    const { skins } = palette.frogs;
    while (this.all.length < wanted) {
      const by = this.any();
      const at = this.beside(by);
      this.all.push({ ...at, waits: this.dice() * 6, under: !time || !this.open(by) || this.scared(at, n), heading: this.dice() * 6.3, own: this.dice() * 100, size: 0.8 + this.dice() * 0.45, color: skins[Math.floor(this.dice() * skins.length)] });
    }
    if (this.all.length > wanted) this.all.length = wanted;
    let [sits, leaps] = [0, 0];
    for (const f of this.all) {
      if (f.hop) {
        f.hop.done = Math.min(1, f.hop.done + dt / FLIES);
        const { from, to, done, dives } = f.hop;
        [f.x, f.y] = [from.x + (to.x - from.x) * done, from.y + (to.y - from.y) * done];
        if (done >= 1) {
          f.hop = undefined;
          if (dives) {
            Object.assign(f, { under: true, waits: 5 + this.dice() * 14 });
            this.marks.unshift({ x: f.x, y: f.y, age: 0 });
            this.marks.length = Math.min(this.marks.length, RINGS / 2);
          }
        }
      } else if (f.under) {
        f.waits -= dt;
        if (f.waits <= 0) {
          // It comes out somewhere else.
          const by = this.edge.length ? this.any() : null;
          const at = by ? this.beside(by) : f;
          if (time && by && this.open(by) && !this.scared(at, n)) Object.assign(f, at, { under: false, waits: 1 + this.dice() * 6, heading: this.dice() * 6.3 });
          else f.waits = 1 + this.dice() * 3;
        }
      } else if (!time || this.scared(f, n)) this.dive(f);
      else if ((f.waits -= dt) <= 0) this.goes(f, n);
      if (f.under) continue;
      const { position, rotation, scale } = this.pose;
      const size = Math.max(0.26 * f.size, n.pixel * 2.6);
      const up = f.hop ? Math.sin(f.hop.done * Math.PI) * 0.2 : 0;
      position.set(f.x - b.w / 2, this.level(f.x, f.y) + up, f.y - b.h / 2);
      rotation.set(f.hop ? (f.hop.done - 0.5) * 1.1 : 0, f.heading, 0, "YXZ");
      // Its throat goes while it sits.
      scale.set(size * (f.hop ? 0.9 : 1 + 0.035 * Math.sin(t * 7 + f.own)), size, size);
      this.pose.updateMatrix();
      const mesh = f.hop ? this.leaps : this.sits;
      const k = f.hop ? leaps++ : sits++;
      mesh.setMatrixAt(k, this.pose.matrix);
      mesh.setColorAt(k, f.color);
    }
    [this.sits.count, this.leaps.count] = [sits, leaps];
    for (const m of [this.sits, this.leaps]) m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
    this.ripple(dt, b);
  }

  private ripple(dt: number, b: Ground): void {
    let count = 0;
    for (const m of this.marks) {
      m.age += dt / SPREADS;
      // Two rings, one after the other.
      for (const late of [0, 0.3]) {
        const age = m.age - late;
        if (age <= 0 || age >= 1) continue;
        this.pose.position.set(m.x - b.w / 2, (this.land!.waterAt(m.x, m.y, null) ?? 0) + 0.035, m.y - b.h / 2);
        this.pose.rotation.set(0, 0, 0);
        this.pose.scale.setScalar(0.06 + age * 0.3);
        this.pose.updateMatrix();
        this.rings.setMatrixAt(count++, this.pose.matrix);
      }
    }
    while (this.marks.length && this.marks.at(-1)!.age > 1.3) this.marks.pop();
    this.rings.count = count;
    this.rings.instanceMatrix.needsUpdate = true;
  }
}

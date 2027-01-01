/** Creatures on fire: flames that lick up around their body, a few sparks, and a thin trail of smoke that stays behind where
 *  they have run. The flames are those of the wildfires, only smaller. */

import { Color, Group, InstancedBufferAttribute, type InstancedBufferGeometry, InstancedMesh, MathUtils, type Mesh, Object3D, PointLight, type ShaderMaterial, Vector2, Vector3 } from "three";
import { ROLLS, SIZE } from "./creature";
import * as palette from "./palette";
import { blob } from "./shapes";
import { Sparks } from "./sparks";
import { many, smokeMaterial, tongue, flameMaterial } from "./wildfire";
import { wind } from "./wind";

/** What one on fire does: runs around in panic, runs somewhere, or rolls on the ground; "" if it isn't on fire. */
export type Burns = "" | "panics" | "runs" | "rolls";

export interface Torch {
  /** Where its feet are, how it is turned, and how high it is compared with a grown one. */
  at: Vector3;
  facing: number;
  high: number;
  /** How strongly it burns, 0 to 1. */
  strong: number;
  /** While it rolls on the ground: how far it is turned, in radians. */
  rolled?: number;
  /** Its own number, 0 to 1. */
  own: number;
}

const TONGUES = 600;
const EACH = 16;
const GLOWS = 14; // sparks
const PUFFS = 160;
const PUFF = 1.5; // seconds
const LIGHTS = 2;

/** How strongly it burns after another `dt` seconds: up at once, down more slowly. */
export const flare = (strong: number, on: boolean, dt: number) => strong + ((on ? 1 : 0) - strong) * (1 - Math.exp(-dt * (on ? 7 : 3.5)));

/** The body on the ground, in cells: how high its middle is, how thick it is, and how far it goes for each radian. */
const LYING = { high: 0.24, round: 0.25, along: ROLLS * SIZE };

/** Where a flame sits on a body, from the middle of its feet: to its right, up, and to the front, and how large it is there.
 *  Upright they burn on the upper half, at the sides and behind: the face stays free. On the ground they are fixed to the
 *  body and go round with it; those that come to lie under it are smothered, and flare up again on the other side. */
export function seat(i: number, rolled?: number): [right: number, up: number, front: number, size: number] {
  const [share, other] = [(i + 0.5) / EACH, (i * 0.618) % 1];
  if (rolled !== undefined) {
    const a = i * 2.4 - rolled;
    return [(share - 0.5) * 0.72, LYING.high + LYING.round * Math.sin(a), rolled * LYING.along + LYING.round * Math.cos(a), MathUtils.smoothstep(Math.sin(a), -0.35, 0.45)];
  }
  if (i % 4 === 3) return [(other - 0.5) * 0.26, 0.8, -0.05, 1]; // on its head
  const a = Math.PI * (0.42 + 1.16 * share); // from one side over the back to the other
  const up = 0.56 + 0.22 * other;
  const round = 0.31 - 0.1 * other; // narrower at the top
  return [Math.sin(a) * round, up, Math.cos(a) * round, 1];
}

/** The middle of a body: rolling, it goes to and fro. */
function middle({ at, facing, high, rolled = 0 }: Pick<Torch, "at" | "facing" | "high" | "rolled">, to: Vector3): Vector3 {
  const front = rolled * LYING.along * high;
  return to.set(at.x + Math.sin(facing) * front, at.y, at.z + Math.cos(facing) * front);
}

interface Puff {
  at: Vector3;
  s: number;
  own: number;
  size: number;
}

export class Ablaze {
  readonly group = new Group();
  /** How large the flames are, 1 as they were made; 0: none, nor smoke. */
  strength = 1;
  private readonly tongues: Mesh;
  private readonly sparks = new Sparks(400);
  private readonly smoke: InstancedMesh;
  private readonly there = new InstancedBufferAttribute(new Float32Array(PUFFS), 1);
  private readonly lights = Array.from({ length: LIGHTS }, () => new PointLight(palette.made.glow, 0, 6, 1.5));
  private puffs: Puff[] = [];
  private due = 0;
  private readonly mid = new Vector3();
  private readonly pose = new Object3D();
  private readonly tone = new Color();

  constructor() {
    this.tongues = many(tongue(), TONGUES, 4, flameMaterial());
    const puff = blob(0.5, 1, 0.85, 4, 0.3);
    puff.setAttribute("there", this.there);
    this.smoke = new InstancedMesh(puff, smokeMaterial((m) => m), PUFFS);
    this.smoke.frustumCulled = false;
    this.smoke.count = 0;
    this.smoke.setColorAt(0, this.tone.set("#ffffff"));
    this.group.add(this.tongues, this.sparks.mesh, this.smoke, ...this.lights);
  }

  clear(): void {
    this.puffs = [];
  }

  get count(): number {
    return (this.tongues.geometry as InstancedBufferGeometry).instanceCount;
  }

  /** `facing`: where the viewer is; `dark`: 0 by day. */
  update(t: number, dt: number, torches: Torch[], facing: number, dark: number): void {
    const burning = this.strength > 0 ? torches.filter((b) => b.strong > 0.02) : [];
    ((this.tongues.material as ShaderMaterial).uniforms.facing.value as Vector2).set(Math.sin(facing), Math.cos(facing));
    this.lick(burning);
    this.fume(t, dt, burning);
    this.lights.forEach((light, i) => {
      const b = burning[i];
      light.intensity = b ? (1.2 + 3.2 * dark) * b.strong * Math.min(1.5, this.strength) * (1 + 0.12 * Math.sin(t * 11 + i * 3) + 0.08 * Math.sin(t * 17.3)) : 0;
      if (b) middle(b, light.position).setY(b.at.y + 0.9 * b.high);
    });
  }

  private lick(burning: Torch[]): void {
    const [ts, tf] = ["spot", "form"].map((n) => this.tongues.geometry.getAttribute(n) as InstancedBufferAttribute);
    let n = 0;
    this.sparks.begin();
    for (const { at, facing, high, strong, rolled, own } of burning) {
      const [s, c] = [Math.sin(facing), Math.cos(facing)];
      const mid = middle({ at, facing, high, rolled }, this.mid);
      const large = strong * (0.6 + 0.4 * this.strength);
      for (let i = 0; i < EACH && n + 2 < TONGUES; i++) {
        const [right, up, front, there] = seat(i, rolled);
        if (there < 0.03) continue;
        const [x, z] = [at.x + (right * c + front * s) * high, at.z + (front * c - right * s) * high];
        const y = at.y + up * high * 0.95;
        const size = (0.75 + 0.5 * ((own * 7 + i * 0.37) % 1)) * large * high * there;
        const mine = (own + i * 0.173) % 1;
        const tall = 0.6 * size * this.strength;
        ts.setXYZ(n, x, y, z);
        tf.setXYZW(n++, tall, 0.15 * size, mine, 0);
        if (i % 2) continue;
        ts.setXYZ(n, x, y + 0.02, z);
        tf.setXYZW(n++, tall * 0.62, 0.087 * size, mine, 1);
      }
      for (let i = 0; i < Math.round(GLOWS * Math.min(1.5, this.strength)); i++) this.sparks.put(mid.x, at.y + (rolled === undefined ? 0.6 : 0.35) * high, mid.z, (own + i * 0.0719) % 1, strong, 1.5, 0.22);
    }
    this.sparks.end();
    (this.tongues.geometry as InstancedBufferGeometry).instanceCount = n;
    ts.needsUpdate = tf.needsUpdate = true;
  }

  /** Each puff stays where it was let go, rises and drifts with the wind: whoever runs leaves a trail. */
  private fume(t: number, dt: number, burning: Torch[]): void {
    this.due += dt;
    if (this.due > 0.11) {
      this.due = 0;
      for (const b of burning) if (this.puffs.length < PUFFS && b.strong > 0.3) this.puffs.push({ at: middle(b, new Vector3()).setY(b.at.y + (b.rolled === undefined ? 0.95 : 0.45) * b.high), s: 0, own: (b.own * 13 + t) % 1, size: b.high });
    }
    const [way, force] = [wind.windWay.value, wind.windForce.value];
    this.puffs = this.puffs.filter((p) => (p.s += dt) < PUFF);
    this.puffs.forEach((p, n) => {
      const age = p.s / PUFF;
      const size = (0.16 + 0.34 * age) * p.size;
      const { position, rotation, scale } = this.pose;
      position.set(p.at.x + way.x * force * age * 0.8 + Math.sin(age * 5 + p.own * 20) * 0.08, p.at.y + age * 1.5, p.at.z + way.y * force * age * 0.8 + Math.cos(age * 4 + p.own * 30) * 0.08);
      rotation.set(age * 1.5 + p.own * 6, p.own * 20, 0);
      scale.setScalar(size);
      this.pose.updateMatrix();
      this.smoke.setMatrixAt(n, this.pose.matrix);
      this.smoke.setColorAt(n, this.tone.copy(palette.wildfire.soot).lerp(palette.wildfire.smoke, Math.min(1, age * 1.2)));
      this.there.setX(n, (age < 0.1 ? age / 0.1 : (1 - (age - 0.1) / 0.9) ** 0.8) * 0.75);
    });
    this.smoke.count = this.puffs.length;
    this.smoke.instanceMatrix.needsUpdate = this.there.needsUpdate = true;
    this.smoke.instanceColor!.needsUpdate = true;
  }
}

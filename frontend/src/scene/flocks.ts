/** Small birds that fly across the world now and then, a few together: they come from beyond its edge and leave on the
 *  other side. As the insects they are only for show, and nobody in the simulation knows of them. They set out by day
 *  and when it is dry. Their song is heard for as long as one sees them (sound/birds.ts). */

import { BufferAttribute, type BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, MathUtils, MeshStandardMaterial, Object3D, PlaneGeometry, type Vector3 } from "three";
import { clouded } from "./clouds";
import * as palette from "./palette";
import { blob, cone, merge, tint } from "./shapes";

const MOST = 40;
/** So many cells beyond the edge they appear and are gone again. */
const BEYOND = 4;
const SPEED = 4.2; // cells per second
/** Above the highest ground, in cells: over the trees and under the clouds. */
const UP = [3.6, 4.8] as const;

interface Bird {
  /** Its place in the flock, in cells: how far behind the first one, to the side and above. */
  behind: number;
  beside: number;
  above: number;
  size: number;
  /** So that no two do the same. */
  own: number;
  color: Color;
}

export interface Flock {
  /** Where it appears, in cells from the corner of the block, the way it goes (1 long), and how far it is to where it is gone. */
  from: [number, number];
  way: [number, number];
  long: number;
  /** How far it turns aside in the middle of its way. */
  bend: number;
  up: number;
  speed: number;
  /** How far the first one has come. */
  along: number;
  birds: Bird[];
}

/** The straight line through a point, from one side of the world to the other and a little further. */
export function crossing(w: number, h: number, [x, y]: readonly [number, number], angle: number): Pick<Flock, "from" | "way" | "long"> {
  const way: [number, number] = [Math.cos(angle), Math.sin(angle)];
  const to = (sign: number) => Math.min(...([[x, way[0], w], [y, way[1], h]] as const).map(([at, d, size]) => {
    const v = d * sign;
    return Math.abs(v) < 1e-6 ? Infinity : ((v > 0 ? size + BEYOND : -BEYOND) - at) / v;
  }));
  const [back, on] = [to(-1), to(1)];
  return { from: [x - way[0] * back, y - way[1] * back], way, long: back + on };
}

/** Where a bird is, which way it heads and how much of it is there: they come and go little by little. */
export function placeOf(f: Flock, b: Bird, t: number): { x: number; y: number; up: number; vx: number; vy: number; shown: number } {
  const s = f.along - b.behind;
  const turn = (Math.PI * s) / f.long;
  const aside = f.bend * Math.sin(turn) + b.beside + 0.18 * Math.sin(t * 1.3 + b.own);
  const slope = ((f.bend * Math.PI) / f.long) * Math.cos(turn);
  const [wx, wy] = f.way;
  return {
    x: f.from[0] + wx * s - wy * aside, y: f.from[1] + wy * s + wx * aside,
    up: f.up + b.above + 0.16 * Math.sin(t * PULSE + b.own - 0.8),
    vx: wx - wy * slope, vy: wy + wx * slope,
    shown: MathUtils.smoothstep(Math.min(s, f.long - s), 0, BEYOND),
  };
}

/** They beat their wings for a moment and glide for a moment, so they rise and sink. */
const PULSE = 3.4;

/** Looks to the north, with its wings spread to the sides: 1 from tip to tip. */
function shape(): BufferGeometry {
  const white = new Color("#ffffff");
  const shade = (v: number) => white.clone().multiplyScalar(v);
  const wing = (s: number) => {
    const g = new PlaneGeometry(1, 1, 2, 1).toNonIndexed();
    const p = g.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      // From the shoulder over the bend to the narrow tip.
      const [out, back] = [p.getX(i) + 0.5, p.getY(i) < 0];
      const [front, rear] = out < 0.25 ? [-0.13, 0.12] : out < 0.75 ? [-0.17, 0.09] : [0.02, 0.05];
      p.setXYZ(i, s * (0.05 + out * 0.45), 0.03, back ? rear : front);
    }
    return tint(g, shade(0.82));
  };
  const tail = new PlaneGeometry(0.13, 0.2).rotateX(-Math.PI / 2).translate(0, 0.02, 0.27);
  const parts = [
    tint(blob(0.1, 1, 0.85, 3, 0).scale(0.9, 1, 1.9), white, shade(0.9)),
    tint(blob(0.078, 1, 1, 5, 0).translate(0, 0.045, -0.19), white),
    tint(cone(0.028, 0.09, 4).rotateX(-Math.PI / 2).translate(0, 0.035, -0.29), shade(0.35)),
    tint(tail, shade(0.7)),
    wing(1), wing(-1),
  ];
  parts.forEach((g, i) => g.setAttribute("wing", new BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(i > 3 ? 1 : 0), 1)));
  return merge(parts);
}

export class Flocks {
  readonly mesh: InstancedMesh;
  readonly all: Flock[] = [];
  /** How many come in a minute, on average. */
  private often = 0;
  private wait = 0;
  private world?: { w: number; h: number; high: number };
  private readonly flap = new InstancedBufferAttribute(new Float32Array(MOST), 1);
  private readonly pose = new Object3D();

  constructor() {
    const g = shape();
    g.setAttribute("flap", this.flap);
    const m = new MeshStandardMaterial({ roughness: 1, side: DoubleSide, vertexColors: true });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float flap;\nattribute float wing;")
        .replace("#include <begin_vertex>", `vec3 transformed = position;
          if (wing > 0.5) {
            float out_ = abs(position.x) - 0.05;
            transformed.x = sign(position.x) * (0.05 + out_ * cos(flap));
            transformed.y += out_ * sin(flap);
          }`);
      // Light falls through feathers: they are never quite dark.
      shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.22;");
    };
    m.customProgramCacheKey = () => "birds";
    this.mesh = new InstancedMesh(g, clouded(m), MOST);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new Color("#ffffff")); // makes room for one colour each
  }

  /** `often`: how many flocks in a minute, on average; 0: none. */
  set(often: number): void {
    this.often = often;
    this.wait = this.pause() * 0.4; // not long until the first ones
  }
  private pause(): number {
    return this.often > 0 ? (60 / this.often) * (0.5 + Math.random()) : Infinity;
  }

  /** `high`: how high the highest ground is, in cells. */
  over(world: { w: number; h: number; high: number }): void {
    if (this.world && (this.world.w !== world.w || this.world.h !== world.h)) this.clear();
    this.world = world;
  }

  clear(): void {
    this.all.length = 0;
    this.mesh.count = 0;
  }

  /** A flock sets out. `near`: the place above which it passes, at that height; without one, somewhere in the middle. */
  send(near?: (up: number) => [number, number]): void {
    const world = this.world;
    const many = 2 + Math.floor(Math.random() ** 1.5 * 6);
    if (!world || this.all.reduce((n, f) => n + f.birds.length, many) > MOST) return;
    const { w, h, high } = world;
    const spread = (size: number) => size * (0.25 + 0.5 * Math.random());
    const up = high + UP[0] + Math.random() * (UP[1] - UP[0]);
    const [x, y] = near?.(up) ?? [spread(w), spread(h)];
    const inside = (v: number, size: number) => MathUtils.clamp(v, 1, size - 1);
    const color = palette.birds[Math.floor(Math.random() * palette.birds.length)];
    const birds = Array.from({ length: many }, (_, i): Bird => {
      // A loose wedge: the others behind the first one, to both sides.
      const row = Math.ceil(i / 2);
      const loose = () => (Math.random() - 0.5) * 0.5;
      return {
        behind: row * 0.8 + (i ? 0.25 + loose() : 0), beside: (i % 2 ? 1 : -1) * row * 0.75 + (i ? loose() : 0), above: loose() * 0.8,
        size: 0.46 + Math.random() * 0.09, own: Math.random() * 100, color: color.clone().multiplyScalar(0.92 + Math.random() * 0.16),
      };
    });
    this.all.push({ ...crossing(w, h, [inside(x, w), inside(y, h)], Math.random() * Math.PI * 2), bend: (Math.random() - 0.5) * 5, up, speed: SPEED * (0.9 + Math.random() * 0.25), along: 0, birds });
  }

  /** `pixel`: how wide a pixel is, in cells. `may`: whether birds would set out now. */
  update(t: number, dt: number, pixel: number, may: () => boolean, near?: (up: number) => [number, number]): void {
    const world = this.world;
    if (!world) return;
    this.wait -= dt;
    if (this.wait <= 0) {
      if (may()) this.send(near), (this.wait = this.pause());
      else this.wait = 2; // they look again
    }
    let n = 0;
    for (const f of this.all) {
      f.along += f.speed * dt;
      for (const b of f.birds) {
        const at = placeOf(f, b, t);
        if (at.shown < 0.02) continue;
        const { position, rotation, scale } = this.pose;
        position.set(at.x - world.w / 2, at.up, at.y - world.h / 2);
        rotation.set(0, Math.atan2(-at.vx, -at.vy), 0);
        scale.setScalar(Math.max(b.size, pixel * 4) * at.shown);
        this.pose.updateMatrix();
        this.mesh.setMatrixAt(n, this.pose.matrix);
        this.mesh.setColorAt(n, b.color);
        const beats = MathUtils.smoothstep(Math.sin(t * PULSE + b.own), -0.55, -0.1);
        this.flap.setX(n++, 0.12 + beats * (0.1 + 0.85 * Math.sin(t * 30 + b.own)));
      }
    }
    this.mesh.count = n;
    // The last one has left as well.
    for (let i = this.all.length - 1; i >= 0; i--) if (this.all[i].along - Math.max(...this.all[i].birds.map((b) => b.behind)) > this.all[i].long) this.all.splice(i, 1);
    if (!n) return;
    this.flap.needsUpdate = this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }

  /** Where they are, those one can make out. */
  each(tell: (at: Vector3) => void, t: number, spot: Vector3): void {
    const world = this.world;
    if (!world) return;
    for (const f of this.all) {
      for (const b of f.birds) {
        const at = placeOf(f, b, t);
        if (at.shown > 0.3) tell(spot.set(at.x - world.w / 2, at.up, at.y - world.h / 2));
      }
    }
  }
}

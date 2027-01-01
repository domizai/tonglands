/** Butterflies, bugs and fireflies: tiny things that make the world less still. They are only for show and nobody in
 *  the simulation knows of them. By day butterflies flutter from plant to plant and rest there, and bugs buzz about
 *  bushes and shores; at night there are fireflies instead. In the rain they are all gone. */

import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, OctahedronGeometry, type Vector2 } from "three";
import { type Block, Veg } from "./block";
import { clouded } from "./clouds";
import type { Land } from "./land";
import * as palette from "./palette";

const MOST = 800;

type Kind = "butterfly" | "bug" | "firefly";
type Ground = Pick<Block, "w" | "h" | "wet" | "veg" | "tended">;

export interface Insect {
  kind: Kind;
  /** In cells from the corner of the block, and above the ground. */
  x: number;
  y: number;
  up: number;
  /** Where it is going. */
  to: [x: number, y: number, up: number];
  resting: number;
  heading: number;
  /** So that no two do the same. */
  own: number;
  /** 0: not there. */
  shown: number;
  color: Color;
}

/** How much a kind of insect likes a cell: 0 not at all. */
export function liking(b: Ground, kind: Kind, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= b.w || y >= b.h) return 0;
  const veg = b.veg(x, y);
  const plant = veg === Veg.BERRY || veg === Veg.BUSH || veg === Veg.ROOTS;
  if (b.wet(x, y)) return kind === "bug" ? 1.5 : 0;
  if (veg === Veg.TREE) return 0;
  if (plant) return kind === "firefly" ? 2 : 6;
  if (veg === Veg.FRUIT_TREE) return kind === "butterfly" ? 3 : 1;
  if (b.tended.has(`${x},${y}`)) return 3;
  return veg === Veg.GRASS || veg === Veg.GRAIN ? 1 : 0;
}

/** What it flies above there, in cells. */
const over = (veg: number) => (veg === Veg.FRUIT_TREE ? 0.5 : veg === Veg.BERRY || veg === Veg.BUSH ? 0.72 : veg === Veg.GRAIN ? 0.7 : 0.3);

export class Insects {
  readonly group = new Group();
  readonly all: Insect[] = [];
  private block?: Ground;
  private land?: Pick<Land, "heightAt">;
  /** For every hundred cells. */
  private many = 0;
  private readonly wings: InstancedMesh;
  private readonly flap = new InstancedBufferAttribute(new Float32Array(MOST), 1);
  private readonly sparks: InstancedMesh;
  private readonly pose = new Object3D();
  private readonly tone = new Color();

  constructor() {
    // Two wings on a hinge that runs along the body.
    const wing = (s: number) => [[0, 0, -0.35], [s, 0, -0.75], [s * 0.85, 0, 0.1], [0, 0, -0.35], [s * 0.85, 0, 0.1], [s * 0.7, 0, 0.7], [0, 0, -0.35], [s * 0.7, 0, 0.7], [0, 0, 0.4]].flat();
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([...wing(1), ...wing(-1)]), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(Array.from({ length: 18 }, () => [0, 1, 0]).flat()), 3));
    g.setAttribute("flap", this.flap);
    const m = new MeshStandardMaterial({ roughness: 1, side: DoubleSide });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float flap;")
        .replace("#include <begin_vertex>", "vec3 transformed = vec3(position.x * cos(flap), abs(position.x) * sin(flap), position.z);");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);")
        // Light falls through wings: they are never quite dark.
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.25;");
    };
    m.customProgramCacheKey = () => "wings";
    this.wings = new InstancedMesh(g, clouded(m), MOST);
    this.sparks = new InstancedMesh(new OctahedronGeometry(1, 0), new MeshBasicMaterial(), MOST);
    for (const mesh of [this.wings, this.sparks]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, this.tone.set("#ffffff")); // makes room for one colour each
      this.group.add(mesh);
    }
  }

  /** `many`: how many for every hundred cells, of those of the day and of those of the night. */
  set(many: number): void {
    this.many = many;
    this.fill();
  }

  over(block: Ground, land: Pick<Land, "heightAt">): void {
    if (this.block && (this.block.w !== block.w || this.block.h !== block.h)) this.all.length = 0;
    [this.block, this.land] = [block, land];
    this.fill();
  }

  clear(): void {
    this.all.length = 0;
    this.block = this.land = undefined;
    this.wings.count = this.sparks.count = 0;
  }

  private fill(): void {
    const b = this.block;
    if (!b) return;
    const wanted = Math.min(MOST, Math.round((b.w * b.h * this.many) / 100));
    if (this.all.length > wanted * 2) this.all.length = wanted * 2;
    while (this.all.length < wanted * 2) {
      const i = this.all.length;
      const kind: Kind = i % 2 ? "firefly" : i % 6 === 0 ? "bug" : "butterfly";
      const [x, y, up] = this.place(kind) ?? [b.w / 2, b.h / 2, 1];
      const { butterfly, bug } = palette.insects;
      const color = kind === "butterfly" ? butterfly[Math.floor(Math.random() * butterfly.length)] : kind === "bug" ? bug : palette.insects.firefly;
      this.all.push({ kind, x, y, up, to: [x, y, up], resting: 0, heading: Math.random() * 6, own: Math.random() * 100, shown: 0, color });
    }
  }

  /** Somewhere it likes: anywhere, or not far from where it is. */
  private place(kind: Kind, near?: Insect): [number, number, number] | null {
    const b = this.block!;
    let best: [number, number, number] | null = null;
    let most = 0;
    for (let k = 0; k < 6; k++) {
      const x = near ? near.x + (Math.random() - 0.5) * 9 : Math.random() * b.w;
      const y = near ? near.y + (Math.random() - 0.5) * 9 : Math.random() * b.h;
      if (x < 0.4 || y < 0.4 || x > b.w - 0.4 || y > b.h - 0.4) continue;
      const [i, j] = [Math.floor(x), Math.floor(y)];
      const score = liking(b, kind, i, j) * (0.3 + Math.random());
      if (score <= most) continue;
      most = score;
      best = [x, y, over(b.veg(i, j)) + (kind === "butterfly" ? 0 : Math.random() * 0.6)];
    }
    return best;
  }

  /** `pixel`: how wide a pixel is, in cells; none gets smaller than that. `night`: 0 by day, 1 at midnight. */
  update(t: number, dt: number, pixel: number, night: number, wind: Vector2, rain: (x: number, y: number) => number): void {
    const [b, land] = [this.block, this.land];
    if (!b || !land) return;
    let [wings, sparks] = [0, 0];
    for (const it of this.all) {
      this.fly(it, t, dt, wind);
      // They come and go one after the other.
      const early = (it.own % 1) * 0.3;
      const awake = it.kind === "firefly" ? night > 0.45 + early : night < 0.15 + early;
      const there = awake && rain(it.x, it.y) < 0.03;
      it.shown += (Number(there) - it.shown) * (1 - Math.exp(-dt * 1.5));
      if (it.shown < 0.02) continue;
      const { position, rotation, scale } = this.pose;
      const bob = it.resting > 0 ? 0 : Math.sin(t * 5.3 + it.own) * 0.09 + Math.sin(t * 2.1 + it.own * 3) * 0.1;
      position.set(it.x - b.w / 2, land.heightAt(it.x, it.y) + Math.max(0.12, it.up + bob), it.y - b.h / 2);
      if (it.kind === "firefly") {
        // Lights up for a moment every few seconds.
        const glow = Math.max(0, Math.sin(t * 1.1 + it.own * 7)) ** 2 * it.shown;
        if (glow < 0.03) continue;
        rotation.set(0, 0, 0);
        scale.setScalar(Math.max(0.035, pixel * 0.75));
        this.pose.updateMatrix();
        this.sparks.setMatrixAt(sparks, this.pose.matrix);
        this.sparks.setColorAt(sparks++, this.tone.copy(it.color).multiplyScalar(0.15 + 1.1 * glow));
        continue;
      }
      const small = it.kind === "bug";
      rotation.set(0, it.heading, 0);
      scale.setScalar(Math.max(small ? 0.05 : 0.14, pixel * (small ? 0.55 : 0.8)) * it.shown);
      this.pose.updateMatrix();
      this.wings.setMatrixAt(wings, this.pose.matrix);
      this.wings.setColorAt(wings, it.color);
      // At rest it opens and shuts its wings slowly.
      this.flap.setX(wings++, it.resting > 0 ? 0.75 + 0.6 * Math.sin(t * 2.2 + it.own) : 0.35 + 0.95 * Math.sin(t * (small ? 60 : 17) + it.own));
    }
    [this.wings.count, this.sparks.count] = [wings, sparks];
    this.flap.needsUpdate = true;
    for (const m of [this.wings, this.sparks]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
  }

  private fly(it: Insect, t: number, dt: number, wind: Vector2): void {
    const b = this.block!;
    if (it.resting > 0) {
      it.resting -= dt;
      return;
    }
    const [dx, dy] = [it.to[0] - it.x, it.to[1] - it.y];
    const far = Math.hypot(dx, dy);
    if (far < 0.25) {
      it.to = this.place(it.kind, it) ?? it.to;
      if (it.kind === "butterfly" && Math.random() < 0.55) {
        it.up = over(b.veg(Math.floor(it.x), Math.floor(it.y)));
        it.resting = 1 + Math.random() * 4;
      }
      return;
    }
    const speed = it.kind === "butterfly" ? 1.15 : it.kind === "bug" ? 1.9 : 0.55;
    // Never straight on: it reels to both sides, less as it arrives.
    const reel = (Math.sin(t * 2.7 + it.own) + Math.sin(t * 6.1 + it.own * 2.3) * 0.8) * Math.min(1, far) * (it.kind === "bug" ? 1.3 : 0.9);
    const way = Math.atan2(dy, dx) + reel;
    const [vx, vy] = [Math.cos(way) * speed + wind.x * 0.18, Math.sin(way) * speed + wind.y * 0.18];
    it.x = Math.max(0.3, Math.min(b.w - 0.3, it.x + vx * dt));
    it.y = Math.max(0.3, Math.min(b.h - 0.3, it.y + vy * dt));
    it.up += (it.to[2] + Math.min(0.7, far * 0.3) - it.up) * (1 - Math.exp(-dt * 1.6));
    const turn = Math.atan2(-vx, -vy) - it.heading;
    it.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 8));
  }
}

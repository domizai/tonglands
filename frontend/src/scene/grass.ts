/** Short grass: small tufts of three blades, one triangle each. They stand on the very facets of the ground
 *  and take their colour, so that grass and ground are one. From afar a blade is smaller than a pixel; then
 *  there is none, and it costs nothing.
 *
 *  It grows in square patches. Each is drawn at once, only where it is in view, and planted anew only when
 *  something in it has changed: a little in every picture, so that none takes long. Every tuft belongs to its
 *  place in the world and is the same again each time. */

import { BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardMaterial, Sphere, Vector3 } from "three";
import { type Block, Veg } from "./block";
import { clouded } from "./clouds";
import type { Land } from "./land";
import { pressed } from "./pressed";
import { snowed } from "./snow";
import { scorched } from "./wildfire";
import { WIND, wind } from "./wind";

const PATCH = 8; // cells
/** Size of a cell on the screen, in CSS pixels, between which the grass comes up. */
const COMES_UP = [10, 32] as const; // a world of 48 x 48, all of it in view, has about 18
/** Milliseconds in every picture for planting. */
const TIME = 2.5;

/** How much of the full number of tufts grows in a cell, 0 to 1, and how tall they are. */
export function growing(b: Block, x: number, y: number): { many: number; tall: number } {
  if (b.wet(x, y) || b.tended.has(`${x},${y}`)) return { many: 0, tall: 0 };
  const veg = b.veg(x, y);
  const many = veg === Veg.GRASS ? 1 : veg === Veg.TREE ? 0.4 : veg === Veg.BUSH || veg === Veg.BERRY || veg === Veg.FRUIT_TREE || veg === Veg.ROOTS ? 0.8 : veg === Veg.MUSHROOM || veg === Veg.TOADSTOOL ? 0.45 : 0;
  const thick = 0.45 + 0.75 * b.patches(x, y, 3, 70); // here in tufts, there thin
  const trodden = b.built.has(`${x},${y}`) ? 0.3 : 1;
  // In steps, or every drop of rain would plant it anew.
  const lush = Math.min(1, 0.45 + (Math.round(b.moisture(x, y) * 5) / 5) * 1.1);
  const grown = veg === Veg.GRASS ? Math.round(b.growth(x, y) * 4) / 4 : 0.7;
  return { many: Math.min(1, many * thick * trodden * lush), tall: (0.45 + 0.55 * grown) * (trodden < 1 ? 0.6 : 1) * (0.7 + 0.3 * lush) };
}

/** How much of the grass grows on ground that is so upright, 1 flat and 0 a wall. Without any, a slope shows the bare texture of the ground.
 *  The steepest land there is in new worlds (max_step in the config) is at about 0.5, only some banks are steeper. */
export const clings = (up: number): number => (up >= 0.78 ? 1 : up <= 0.15 ? 0 : 0.45 + (0.55 * (up - 0.15)) / 0.63);

/** What grows on a facet of the cell x, y that has its colour from the cell `like`. Where nothing grows in its own, at the edge of water or rock,
 *  it is as in the other one: whatever is green has grass on it. */
export function growingOn(b: Block, x: number, y: number, like: number): { many: number; tall: number } {
  const own = growing(b, x, y);
  if (own.many || b.tended.has(`${x},${y}`) || b.veg(x, y) === Veg.GRAIN) return own;
  return growing(b, like % b.w, Math.floor(like / b.w));
}

const shared = { facing: { value: 0 }, up: { value: 1 } };
let material: MeshStandardMaterial | undefined;

function blades(): MeshStandardMaterial {
  if (material) return material;
  material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, wind, pressed);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec3 spot;\nattribute vec3 form;\nuniform float facing, up;\nuniform sampler2D pressMap;\nuniform vec2 pressSize;\n${WIND}`)
      // Darker at the foot, lighter at the tip, and brighter still where a gust lays it over: a wave of light.
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
         float g = gust(spot.xz);
         float lean = push(g);
         vColor.rgb *= mix(0.8, 1.3, position.y) * sheen(g) * (1.0 + 0.2 * g * position.y);`,
      )
      .replace(
        "#include <begin_vertex>",
        `float turned = facing + form.y;
         vec3 side = vec3(cos(turned), 0.0, -sin(turned));
         float flutter = sin(windTime * 8.0 + spot.x * 5.1 + spot.z * 4.3 + form.y * 7.0) * (0.02 + 0.13 * g * min(1.0, windForce));
         vec2 blown = windWay * (lean * 1.15 + flutter) + vec2(-windWay.y, windWay.x) * flutter * 0.6;
         float high = form.x * up * (1.0 - 0.72 * texture2D(pressMap, spot.xz / pressSize + 0.5).r) * grown(spot.xz);
         vec3 transformed = spot + side * position.x * high + vec3(0.0, position.y * high * (1.0 - 0.3 * lean * lean), 0.0);
         transformed.xz += (side.xz * form.z + blown) * position.y * position.y * high;`,
      );
    // Lit like flat ground, from whatever side one looks.
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
  };
  material.customProgramCacheKey = () => "grass";
  return snowed(scorched(clouded(material)), true);
}

/** Three blades fanning out from one root. Everything in shares of their height. */
const FAN = new BufferAttribute(new Float32Array([[-0.1, -0.52, 0.72], [0.02, 0.04, 1], [0.13, 0.58, 0.8]].flatMap(([foot, tip, high]) => [foot - 0.17, 0, 0, foot + 0.17, 0, 0, tip, high, 0])), 3);

interface Patch {
  x: number;
  y: number;
  /** What it was planted from. */
  key: number;
  all: number;
  mesh?: Mesh;
}

export class Grass {
  readonly group = new Group();
  private patches: Patch[] = [];
  /** Those still to be looked at since the land has changed. */
  private due: Patch[] = [];
  private block?: Block;
  private land?: Land;
  private many = 0;
  private tall = 0;

  /** `many`: tufts in a cell where it grows best. `tall`: height of a full-grown one, in cells. */
  set(many: number, tall: number): void {
    if (many === this.many && tall === this.tall) return;
    [this.many, this.tall] = [many, tall];
    for (const p of this.patches) p.key = NaN;
    this.due = this.patches.slice();
  }

  /** The land is new, or not the same any more. */
  over(block: Block, land: Land): void {
    if (this.block?.w !== block.w || this.block.h !== block.h) {
      this.clear();
      for (let y = 0; y < block.h; y += PATCH) for (let x = 0; x < block.w; x += PATCH) this.patches.push({ x, y, key: NaN, all: 0 });
    }
    [this.block, this.land] = [block, land];
    this.due = this.patches.slice();
  }

  clear(): void {
    for (const p of this.patches) this.pull(p);
    [this.patches, this.due] = [[], []];
    this.block = this.land = undefined;
  }

  get tufts(): number {
    return this.patches.reduce((sum, p) => sum + p.all, 0);
  }

  /** `cell`: how large a cell is on the screen. `facing`: the direction towards the viewer. `middle`: what one
   *  looks at, and `reach`: how far from there one sees, in cells. `share`: how much of it there is time for, 0 to 1. `busy`:
   *  something else is being made in this picture, planting has to wait. */
  update(cell: number, facing: number, middle: Vector3, reach: number, share = 1, busy = false): void {
    const s = Math.max(0, Math.min(1, (cell - COMES_UP[0]) / (COMES_UP[1] - COMES_UP[0])));
    const near = s * s * (3 - 2 * s);
    this.group.visible = near > 0 && this.many > 0;
    if (!this.group.visible) return;
    if (!busy) this.plant(middle, reach);
    for (const { mesh, all } of this.patches) if (mesh) (mesh.geometry as InstancedBufferGeometry).instanceCount = Math.ceil(all * near * share);
    shared.facing.value = facing;
    shared.up.value = 0.55 + 0.45 * near;
  }

  /** As many patches as there is time for; those out of view have to wait until one looks there. */
  private plant(middle: Vector3, reach: number): void {
    const b = this.block;
    if (!b || !this.due.length) return;
    const end = performance.now() + TIME;
    const waiting: Patch[] = [];
    for (const p of this.due) {
      const away = Math.hypot(p.x + PATCH / 2 - b.w / 2 - middle.x, p.y + PATCH / 2 - b.h / 2 - middle.z);
      if (away > reach + PATCH || performance.now() > end) {
        waiting.push(p);
        continue;
      }
      const key = this.keyOf(p);
      if (key === p.key) continue;
      this.pull(p);
      p.key = key;
      this.sow(p);
    }
    this.due = waiting;
  }

  /** A number for everything that the grass of a patch depends on. */
  private keyOf(p: Patch): number {
    const b = this.block!;
    let n = 17;
    const add = (v: number) => void (n = (Math.imul(n, 31) + Math.round(v)) | 0);
    // One cell further: the corners at its edge belong to the neighbours as well.
    for (let y = p.y - 1; y <= p.y + PATCH; y++) {
      for (let x = p.x - 1; x <= p.x + PATCH; x++) {
        if (!b.inside(x, y)) continue;
        const { many, tall } = growing(b, x, y);
        add(many * 997);
        add(tall * 499);
        add(b.ground(x, y) * 40);
        add(b.veg(x, y) * 8 + b.surface(x, y));
        if (b.wet(x, y)) add(b.level(x, y) * 10);
      }
    }
    return n;
  }

  private pull(p: Patch): void {
    if (!p.mesh) return;
    this.group.remove(p.mesh);
    p.mesh.geometry.dispose();
    p.mesh = undefined;
    p.all = 0;
  }

  private sow(p: Patch): void {
    const b = this.block!;
    const { at, tint, like } = this.land!.whole;
    const tufts: number[][] = [];
    let [low, high] = [Infinity, -Infinity];
    for (let y = p.y; y < Math.min(b.h, p.y + PATCH); y++) {
      for (let x = p.x; x < Math.min(b.w, p.x + PATCH); x++) {
        let shore = false;
        for (let v = y - 1; v <= y + 1; v++) for (let u = x - 1; u <= x + 1; u++) shore ||= b.wet(u, v);
        // Two facets to a cell, three corners each.
        for (const side of [0, 1]) {
          const g = growingOn(b, x, y, like[(y * b.w + x) * 2 + side]);
          if (!g.many) continue;
          const f = ((y * b.w + x) * 2 + side) * 3;
          const o = f * 3;
          const [red, green, blue] = [tint[f], tint[f + 1], tint[f + 2]];
          // The borders between two kinds of ground are frayed: what counts is whether this facet is green.
          if (green < red * 1.05 || green < blue * 1.5) continue;
          const [ax, ay, az] = [at[o + 3] - at[o], at[o + 4] - at[o + 1], at[o + 5] - at[o + 2]];
          const [bx, by, bz] = [at[o + 6] - at[o], at[o + 7] - at[o + 1], at[o + 8] - at[o + 2]];
          const [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
          const size = Math.hypot(nx, ny, nz); // twice what it measures: about 1
          const holds = clings(ny / size);
          if (!holds) continue; // too steep
          let salt = 500 + side * 1000;
          const roll = () => b.random(x, y, salt++);
          const exact = (g.many * this.many * size * holds) / 2;
          const n = Math.floor(exact) + (roll() < exact % 1 ? 1 : 0);
          for (let k = 0; k < n; k++) {
            let [u, v] = [roll(), roll()];
            if (u + v > 1) [u, v] = [1 - u, 1 - v];
            const light = (roll() < 0.62 ? 1.16 : 0.74) + 0.14 * roll(); // most a little lighter than the ground, some darker
            const dry = roll() > 0.9 ? 0.35 : 0; // a yellow one now and then
            const [east, south] = [at[o] + ax * u + bx * v, at[o + 2] + az * u + bz * v];
            const height = this.land!.raised([east, south], at[o + 1] + ay * u + by * v) - 0.01;
            // On the bank, not in the water.
            if (shore && height < (this.land!.waterAt(east + b.w / 2, south + b.h / 2, null) ?? -Infinity) + 0.03) continue;
            low = Math.min(low, height);
            high = Math.max(high, height);
            tufts.push([
              roll(),
              east, height, south,
              this.tall * g.tall * (0.6 + 0.7 * roll()), (roll() - 0.5) * 1.6, (roll() - 0.5) * 0.7,
              red * light * (1 + dry), green * light, blue * light * (1 - dry),
            ]);
          }
        }
      }
    }
    if (!tufts.length) return;
    // Mixed, so that any number of them from the first on is spread evenly.
    tufts.sort((q, r) => q[0] - r[0]);
    const part = (from: number) => {
      const to = new Float32Array(tufts.length * 3);
      tufts.forEach((q, i) => to.set([q[from], q[from + 1], q[from + 2]], i * 3));
      return new InstancedBufferAttribute(to, 3);
    };
    const g = new InstancedBufferGeometry();
    g.setAttribute("position", FAN);
    g.setAttribute("spot", part(1));
    g.setAttribute("form", part(4));
    g.setAttribute("color", part(7));
    g.instanceCount = p.all = tufts.length;
    g.boundingSphere = new Sphere(new Vector3(p.x + PATCH / 2 - b.w / 2, (low + high) / 2, p.y + PATCH / 2 - b.h / 2), PATCH * 0.75 + (high - low) / 2 + this.tall);
    p.mesh = new Mesh(g, blades());
    p.mesh.receiveShadow = true;
    this.group.add(p.mesh);
  }
}

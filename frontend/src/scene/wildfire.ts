/** Wildfires, as the simulation has them: which cells burn, and where ash lies. Flames as tall as what burns, sparks
 *  and smoke that go with the wind, and a map of light and scorched ground that everything else asks: any number of
 *  cells can burn without a single lamp. */

import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, DoubleSide, FloatType, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter, type Material, Mesh, MeshStandardMaterial, Object3D, RGBAFormat, ShaderMaterial, Vector2 } from "three";
import { type Block, Veg } from "./block";
import { fire } from "./firelight";
import { spread } from "./fog";
import * as palette from "./palette";
import { Sparks } from "./sparks";
import { blob } from "./shapes";
import { wind } from "./wind";

export type Burning = Pick<Block, "w" | "h" | "veg" | "level" | "burning" | "ash">;

const TONGUES = 5000;
const SPARKS = 14000;
/** Sparks over a burning cell, if there are as many as they were made for. */
const EACH = 16;
const PUFFS = 420;
/** Seconds between two maps of the light. */
const EVERY = 0.08;

/** How something burns: how many flames, how high up they start, how tall and wide they are, in cells. */
interface Fuel {
  flames: number;
  from: number;
  tall: number;
  wide: number;
  smoke: number;
}
const GRASS: Fuel = { flames: 4, from: 0, tall: 0.55, wide: 0.17, smoke: 0.45 };
const fuels: Partial<Record<number, Fuel>> = {
  [Veg.GRAIN]: { flames: 5, from: 0, tall: 0.85, wide: 0.18, smoke: 0.6 },
  [Veg.BUSH]: { flames: 5, from: 0.05, tall: 0.95, wide: 0.26, smoke: 0.8 },
  [Veg.BERRY]: { flames: 5, from: 0.05, tall: 0.95, wide: 0.26, smoke: 0.8 },
  [Veg.TREE]: { flames: 12, from: 2.3, tall: 1.6, wide: 0.3, smoke: 1.25 },
  [Veg.FRUIT_TREE]: { flames: 12, from: 2.0, tall: 1.35, wide: 0.3, smoke: 1.15 },
};
export const fuelOf = (veg: number): Fuel => fuels[veg] ?? GRASS;

/** Repeatable random numbers for a cell. */
const roll = (cell: number, n: number) => {
  let k = Math.imul(cell + 1, 374761393) ^ Math.imul(n + 7, 668265263);
  k = Math.imul(k ^ (k >>> 13), 1274126177);
  return ((k ^ (k >>> 16)) >>> 0) / 4294967296;
};

export const flameMaterial = () =>
  new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...wind, ...fire, facing: { value: new Vector2(0, 1) } },
    vertexShader: `
      attribute vec3 spot;
      attribute vec4 form; // how tall and wide, its own number, and whether it is the bright heart of another
      uniform vec2 windWay, facing;
      uniform float windForce, fireTime;
      varying float vHigh, vHeart;
      void main() {
        float own = form.z;
        float high = position.y;
        float leap = 1.0 + 0.2 * sin(fireTime * (6.0 + own * 4.0) + own * 40.0) + 0.14 * sin(fireTime * 13.0 + own * 91.0);
        float tall = form.x * leap;
        vec3 p = spot + vec3(position.x * form.y, high * tall, position.z * form.y);
        // It licks to and fro, and leans with the wind.
        p.x += sin(fireTime * 5.0 + own * 30.0 + high * 3.5) * 0.35 * high * form.y;
        p.z += cos(fireTime * 4.3 + own * 50.0 + high * 3.5) * 0.35 * high * form.y;
        p.xz += windWay * min(1.6, windForce) * 0.42 * high * high * tall + facing * form.w * form.y * 1.5;
        vHigh = high;
        vHeart = form.w;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 fireTip, fireBody, fireHeart;
      varying float vHigh, vHeart;
      void main() {
        // Three clear tones, as flat as a flame of paper.
        vec3 color = mix(fireBody, fireTip, smoothstep(0.7, 0.78, vHigh));
        color = mix(color, fireHeart, max(step(0.5, vHeart), 1.0 - smoothstep(0.2, 0.28, vHigh))) * 1.12;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

/** Smoke has holes instead of being transparent, in a regular pattern: more and more of them until it is gone. */
export function smokeMaterial(clouded: <M extends Material>(m: M) => M): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ flatShading: true, roughness: 1 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float there;\nvarying float vThick;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvThick = there;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vThick;\nfloat hole2(vec2 a) { a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }")
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nvec2 hole4 = mod(floor(gl_FragCoord.xy), 4.0);\nif (hole2(hole4 * 0.5) * 0.25 + hole2(hole4) + 0.03 > vThick) discard;");
  };
  m.customProgramCacheKey = () => "smoke";
  return clouded(m);
}

/** A slender drop, bent only by the shader. */
export function tongue(): BufferGeometry {
  const rings: [number, number][] = [[0, 0.62], [0.22, 1], [0.55, 0.66], [0.82, 0.28], [1, 0]];
  const at: number[] = [];
  const sides = 5;
  const p = (r: number, i: number) => {
    const a = (i / sides) * Math.PI * 2;
    return [Math.sin(a) * rings[r][1], rings[r][0], Math.cos(a) * rings[r][1]];
  };
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < sides; i++) at.push(...p(r, i), ...p(r, i + 1), ...p(r + 1, i + 1), ...p(r, i), ...p(r + 1, i + 1), ...p(r + 1, i));
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  return g;
}

/** One shape drawn many times by a shader of its own: `spot`, where each is, and `form`, so many numbers of what it is like. */
export function many(from: BufferGeometry, most: number, form: number, material: Material): Mesh {
  const g = new InstancedBufferGeometry();
  g.index = from.index;
  g.setAttribute("position", from.getAttribute("position"));
  g.setAttribute("spot", new InstancedBufferAttribute(new Float32Array(most * 3), 3));
  g.setAttribute("form", new InstancedBufferAttribute(new Float32Array(most * form), form));
  g.instanceCount = 0;
  const m = new Mesh(g, material);
  m.frustumCulled = false;
  return m;
}

export class Wildfire {
  readonly group = new Group();
  /** How large flames are, and how much smoke there is; 1 as they were made. */
  flames = 1;
  smoke = 1;
  /** And how many sparks. */
  sparking = 1;
  private w = 0;
  private h = 0;
  private wanted = { burn: new Uint8Array(0), ash: new Float32Array(0) };
  /** What is shown: everything comes and goes gradually. */
  private burn = new Float32Array(0);
  private char = new Float32Array(0);
  private level = new Float32Array(0);
  /** What burns there, also after it is gone. */
  private kind = new Uint8Array(0);
  private data = new Float32Array(0);
  private since = Infinity;
  private quiet = true;

  private readonly tongues: Mesh;
  private readonly sparks = new Sparks(SPARKS);
  private readonly puffs: InstancedMesh;
  private readonly there = new InstancedBufferAttribute(new Float32Array(PUFFS), 1);
  private readonly pose = new Object3D();
  private readonly tone = new Color();

  constructor(clouded: <M extends Material>(m: M) => M) {
    this.tongues = many(tongue(), TONGUES, 4, flameMaterial());
    this.group.add(this.tongues, this.sparks.mesh);
    const puff = blob(0.5, 2, 0.8, 9, 0.3);
    puff.setAttribute("there", this.there);
    this.puffs = new InstancedMesh(puff, smokeMaterial(clouded), PUFFS);
    this.puffs.frustumCulled = false;
    this.puffs.count = 0;
    this.puffs.setColorAt(0, this.tone.set("#ffffff"));
    this.group.add(this.puffs);
    this.group.visible = false;
  }

  /** The fire as it is now. */
  set(b: Burning): void {
    const n = b.w * b.h;
    if (this.w !== b.w || this.h !== b.h) {
      [this.w, this.h] = [b.w, b.h];
      this.wanted = { burn: new Uint8Array(n), ash: new Float32Array(n) };
      [this.burn, this.char, this.level] = [0, 0, 0].map(() => new Float32Array(n));
      this.kind = new Uint8Array(n);
      this.data = new Float32Array(n * 4);
      fire.fireMap.value?.dispose();
      const map = new DataTexture(this.data, b.w, b.h, RGBAFormat, FloatType);
      map.minFilter = map.magFilter = LinearFilter;
      map.wrapS = map.wrapT = ClampToEdgeWrapping;
      fire.fireMap.value = map;
      fire.fireSize.value.set(b.w, b.h);
    }
    let any = false;
    for (let y = 0, k = 0; y < b.h; y++) {
      for (let x = 0; x < b.w; x++, k++) {
        const burning = b.burning(x, y);
        const ash = b.ash(x, y);
        if (burning && b.veg(x, y) !== Veg.NONE) this.kind[k] = b.veg(x, y);
        this.wanted.burn[k] = burning ? 1 : 0;
        this.wanted.ash[k] = ash;
        any ||= burning || ash > 0.02;
        this.level[k] = b.level(x, y);
      }
    }
    if (any) this.quiet = false;
  }

  /** Another world: as if nothing had ever burnt. */
  clear(): void {
    this.w = this.h = 0;
    this.quiet = true;
    this.group.visible = false;
    fire.fireThere.value = 0;
  }

  /** Every cell that burns, and how strongly, 0 to 1. */
  each(tell: (x: number, y: number, strong: number) => void): void {
    if (this.quiet) return;
    for (let k = 0; k < this.w * this.h; k++) if (this.burn[k] > 0.03) tell(k % this.w, Math.floor(k / this.w), this.burn[k]);
  }

  /** `dark`: 0 by day; a fire outshines the night, not the sun. */
  update(t: number, dt: number, dark: number, facing: number): void {
    fire.fireTime.value = t;
    if (this.quiet) {
      this.group.visible = false;
      fire.fireThere.value = 0;
      return;
    }
    const [up, down, singe, fade] = [1.3, 0.7, 0.3, 0.8].map((r) => 1 - Math.exp(-dt * r));
    const cells: number[] = [];
    let left = 0;
    for (let k = 0; k < this.burn.length; k++) {
      const burning = this.wanted.burn[k];
      if (!burning && this.burn[k] < 0.004 && this.char[k] < 0.004 && this.wanted.ash[k] < 0.02) {
        this.burn[k] = this.char[k] = 0;
        continue;
      }
      left++;
      this.burn[k] += (burning - this.burn[k]) * (burning ? up : down);
      const black = Math.max(this.wanted.ash[k], burning ? 0.8 : 0);
      this.char[k] += (black - this.char[k]) * (black > this.char[k] ? (burning ? singe : fade) : fade);
      if (this.burn[k] > 0.03) cells.push(k);
    }
    this.quiet = left === 0;
    this.group.visible = cells.length > 0;
    fire.fireThere.value = left ? 1 : 0;
    fire.fireLight.value = 0.3 + 0.55 * dark;
    this.since += dt;
    if (this.since > EVERY || this.quiet) {
      this.since = 0;
      this.shine();
    }
    ((this.tongues.material as ShaderMaterial).uniforms.facing.value as Vector2).set(Math.sin(facing), Math.cos(facing));
    this.blaze(cells);
    this.fume(cells, t);
  }

  /** The map: light in the red, scorched ground in the green, the height of the ground, and what burns. */
  private shine(): void {
    const light = spread(this.burn, this.w, this.h, 2, 2);
    for (let k = 0; k < this.burn.length; k++) {
      this.data[k * 4] = 1 - Math.exp(-light[k] * 9);
      this.data[k * 4 + 1] = this.char[k];
      this.data[k * 4 + 2] = this.level[k];
      this.data[k * 4 + 3] = this.burn[k];
    }
    fire.fireMap.value!.needsUpdate = true;
  }

  private place(k: number): [x: number, z: number] {
    return [(k % this.w) + 0.5 - this.w / 2, Math.floor(k / this.w) + 0.5 - this.h / 2];
  }

  private blaze(cells: number[]): void {
    const [ts, tf] = ["spot", "form"].map((n) => this.tongues.geometry.getAttribute(n) as InstancedBufferAttribute);
    let n = 0;
    this.sparks.begin();
    const wanted = cells.reduce((sum, k) => sum + fuelOf(this.kind[k]).flames, 0) * 1.55;
    const share = Math.min(1, TONGUES / Math.max(1, wanted)) * (this.flames > 0 ? 1 : 0);
    // Of a very large fire each cell has fewer, and not every cell some.
    const each = Math.min(EACH * this.sparking, SPARKS / Math.max(1, cells.length)) * Math.min(1, this.flames * 2);
    for (const k of cells) {
      const fuel = fuelOf(this.kind[k]);
      const strong = this.burn[k] ** 0.7 * (0.55 + 0.45 * this.flames);
      const [cx, cz] = this.place(k);
      const count = Math.max(1, Math.round(fuel.flames * share));
      for (let i = 0; i < count && n + 2 < TONGUES && share > 0; i++) {
        // On a tree they go up the crown, which gets narrower.
        const up = fuel.from * (i / count) * (0.7 + 0.6 * roll(k, i));
        const wide = fuel.from > 1 ? 1.35 * (1 - up / 3.4) : 0.85;
        const a = roll(k, i + 20) * Math.PI * 2;
        const r = Math.sqrt(roll(k, i + 40)) * 0.5 * wide;
        const [x, z] = [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
        const size = (0.65 + 0.7 * roll(k, i + 60)) * strong;
        const own = roll(k, i + 80);
        const tall = fuel.tall * size * this.flames;
        ts.setXYZ(n, x, this.level[k] + up * strong - 0.04, z);
        tf.setXYZW(n++, tall, fuel.wide * size, own, 0);
        if (i % 2 === 0) {
          ts.setXYZ(n, x, this.level[k] + up * strong - 0.02, z);
          tf.setXYZW(n++, tall * 0.62, fuel.wide * size * 0.58, own, 1);
        }
      }
      // What burns fiercely, such as trees, throws up more of them, and higher.
      const many = each * (0.7 + 0.35 * fuel.smoke);
      const own = Math.floor(many) + (roll(k, 99) < many % 1 ? 1 : 0);
      for (let i = 0; i < own; i++) {
        this.sparks.put(cx + roll(k, i + 300) - 0.5, this.level[k] + 0.25 + fuel.from * roll(k, i + 400), cz + roll(k, i + 500) - 0.5, roll(k, i + 600), this.burn[k], 2.4 + 2.6 * fuel.smoke, 0.32);
      }
    }
    this.sparks.end();
    (this.tongues.geometry as InstancedBufferGeometry).instanceCount = n;
    ts.needsUpdate = tf.needsUpdate = true;
  }

  private fume(cells: number[], t: number): void {
    const [way, force] = [wind.windWay.value, wind.windForce.value];
    let n = 0;
    // Of a large fire not every cell sends up smoke of its own: always the same ones, so that no puff jumps.
    const share = Math.min(1, PUFFS / 2 / Math.max(1, cells.length));
    if (this.smoke > 0) {
      for (const k of cells) {
        if (roll(k, 200) > share) continue;
        const fuel = fuelOf(this.kind[k]);
        const [cx, cz] = this.place(k);
        for (let i = 0; i < 2 && n < PUFFS; i++) {
          const own = roll(k, 210 + i);
          const p = (t * (0.1 + 0.05 * own) + own * 9 + i / 2) % 1;
          const size = (0.45 + 1.15 * p) * (0.6 + 0.6 * fuel.smoke) * (0.8 + 0.5 * roll(k, 220 + i)) / Math.sqrt(Math.max(0.35, share));
          const { position, rotation, scale } = this.pose;
          const far = p * (0.5 + 2.6 * force) + Math.sin(p * 5 + own * 20) * 0.25;
          position.set(cx + way.x * far, this.level[k] + 0.7 + fuel.from * 0.8 + p * (2.6 + 1.6 * fuel.smoke), cz + way.y * far);
          rotation.set(p * 1.6 + own * 6, own * 20 + p, 0);
          scale.set(size * (0.8 + 0.35 * roll(k, 230 + i)), size * 0.8, size * (0.8 + 0.35 * roll(k, 240 + i)));
          this.pose.updateMatrix();
          this.puffs.setMatrixAt(n, this.pose.matrix);
          this.puffs.setColorAt(n, this.tone.copy(palette.wildfire.soot).lerp(palette.wildfire.smoke, Math.min(1, p * 1.3)));
          this.there.setX(n++, (p < 0.12 ? p / 0.12 : (1 - (p - 0.12) / 0.88) ** 0.75) * 0.82 * Math.min(1.5, this.smoke) * this.burn[k]);
        }
      }
    }
    this.puffs.count = n;
    this.puffs.instanceMatrix.needsUpdate = this.there.needsUpdate = true;
    this.puffs.instanceColor!.needsUpdate = true;
  }
}

/** Lets fire blacken whatever is made of this material, and leaves embers glowing in it. */
export function scorched<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, fire);
    const ground = shader.fragmentShader.includes("turfOver"); // and not a plant or a blade of grass
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
         float ember = 0.0;
         if (fireThere > 0.0) {
           vec3 where = transpose(mat3(viewMatrix)) * -vViewPosition + cameraPosition;
           vec4 burnt = fireAt(where.xz);
           if (where.y > burnt.b - 0.34 && burnt.g > 0.003) {
             vec2 fine = where.xz / fireCoarse;
             float grit = fireGrit(fine * 2.1) * 0.4 + fireGrit(fine * 5.3) * 0.3 + fireGrit(fine * 13.0) * 0.3;
             float black = smoothstep(0.12, 0.62, burnt.g + (grit - 0.5) * 0.45);
             // Without any pattern it is the same mixture, only evenly spread.
             float pale = mix(0.17, smoothstep(0.42, 0.85, grit), fireMottled);
             vec3 left = mix(fireSoot, fireAsh, pale * smoothstep(0.5, 0.9, burnt.g));
             ${ground ? "left = mix(left, turfOver(fireSinged, vec3(1.35, 1.2, 0.9), vec3(0.72, 0.62, 0.66), 1.8), fireSoil);" : ""}
             diffuseColor.rgb = mix(diffuseColor.rgb, left, black * 0.94);
             ember = burnt.a * smoothstep(0.56, 0.74, fireGrit(where.xz * 5.3 + 9.0)) * (0.6 + 0.4 * sin(fireTime * 2.6 + where.x * 5.0 + where.z * 3.0));
           }
         }`,
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += fireBody * ember * 1.1;");
  };
  material.customProgramCacheKey = () => `${key} scorched`;
  return material;
}

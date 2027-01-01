/** Lightning. Large, dense clouds flicker from within: that is only for show. A bolt down to the ground is
 *  drawn when the simulation has one strike, for that is what sets things on fire. */

import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PointLight, ShaderMaterial, Vector3, Vector4 } from "three";
import * as palette from "./palette";

/** Flashes at the same time. The shader of the clouds knows them all. */
export const FLASHES = 3;
/** A cloud has to be this large to have lightning, in cells of full density. */
const LARGE = 45;

export interface Storm {
  /** Where it is dense, in cells of the map. */
  cells: [number, number][];
  /** Its size, a dense cell counting more than a thin one. */
  mass: number;
}

/** The clouds that are large and dense enough. `density`: 1 where they begin to rain. `round`: the map goes on
 *  at the other side. */
export function storms(density: ArrayLike<number>, cover: ArrayLike<number>, w: number, h: number, round: boolean): Storm[] {
  const seen = new Uint8Array(w * h);
  const out: Storm[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || cover[start] < 0.6) continue;
    const storm: Storm = { cells: [], mass: 0 };
    const open = [start];
    seen[start] = 1;
    while (open.length) {
      const k = open.pop()!;
      const [x, y] = [k % w, Math.floor(k / w)];
      const thick = Math.min(1, density[k]) ** 2;
      storm.mass += thick;
      if (cover[k] > 0.9 && thick > 0.15) storm.cells.push([x, y]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let [i, j] = [x + dx, y + dy];
        if (round) [i, j] = [(i + w) % w, (j + h) % h];
        else if (i < 0 || j < 0 || i >= w || j >= h) continue;
        const n = j * w + i;
        if (seen[n] || cover[n] < 0.6) continue;
        seen[n] = 1;
        open.push(n);
      }
    }
    if (storm.mass >= LARGE && storm.cells.length) out.push(storm);
  }
  return out;
}

/** The nearest place with a cloud, going round in ever larger circles; the place itself if there is none
 *  near. */
export function nearest(x: number, y: number, cloudy: (x: number, y: number) => boolean): [number, number] {
  for (let r = 0; r <= 9; r += 0.75) {
    for (let i = 0; i < (r ? 16 : 1); i++) {
      const a = (i / 16) * Math.PI * 2;
      const [u, v] = [x + Math.cos(a) * r, y + Math.sin(a) * r];
      if (cloudy(u, v)) return [u, v];
    }
  }
  return [x, y];
}

/** How often a storm flickers, in flashes per second: a small one every ten seconds, a huge one every two. */
export const often = (mass: number) => Math.min(0.5, mass / 450);

/** The light of one flash over time: a few quick strokes, each fading at once. */
export function stroke(t: number, strokes: readonly [at: number, power: number][]): number {
  return strokes.reduce((sum, [at, power]) => sum + (t < at ? 0 : power * Math.exp(-(t - at) * 16)), 0);
}

/** A crooked way from above to below, and what branches off. In cells; every point is x, y, z. */
export function crooked(from: Vector3, to: Vector3, roll: () => number): Vector3[][] {
  const bend = (a: Vector3, b: Vector3, times: number): Vector3[] => {
    if (!times) return [a, b];
    const off = a.distanceTo(b) * 0.2;
    const middle = a.clone().lerp(b, 0.4 + roll() * 0.2).add(new Vector3((roll() - 0.5) * off * 2, (roll() - 0.5) * off * 0.5, (roll() - 0.5) * off * 2));
    return [...bend(a, middle, times - 1).slice(0, -1), ...bend(middle, b, times - 1)];
  };
  const main = bend(from, to, 4);
  const lines = [main];
  for (let i = 0; i < 4; i++) {
    const at = main[2 + Math.floor(roll() * (main.length * 0.65))];
    const a = roll() * Math.PI * 2;
    const long = 1 + roll() * 2.2;
    const end = at.clone().add(new Vector3(Math.cos(a) * long, -long * (0.7 + roll() * 0.6), Math.sin(a) * long));
    end.y = Math.max(end.y, to.y + 0.6); // only the main one reaches the ground
    lines.push(bend(at, end, 2));
  }
  return lines;
}

/** How strongly a bolt glows: 1 as it was made, 0 not at all. */
export const glow = { value: 3 };

/** Soft light on both sides of a bolt. The shader makes it wide, across the line as one sees it, and it has no seams. */
function aura(lines: Vector3[][]): Mesh<BufferGeometry, ShaderMaterial> {
  const [at, along, side, order]: number[][] = [[], [], [], []];
  lines.forEach((line, n) => line.forEach((p, i) => {
    const way = line[Math.min(line.length - 1, i + 1)].clone().sub(line[Math.max(0, i - 1)]).normalize();
    // What branches off glows less, and least at its end.
    const strong = n ? 0.6 * (1 - i / (line.length - 1)) : 1;
    for (const s of [-1, 1]) at.push(p.x, p.y, p.z), along.push(way.x, way.y, way.z), side.push(s, strong);
    const k = at.length / 3;
    if (i) order.push(k - 4, k - 3, k - 2, k - 3, k - 1, k - 2);
  }));
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("along", new BufferAttribute(new Float32Array(along), 3));
  g.setAttribute("side", new BufferAttribute(new Float32Array(side), 2));
  g.setIndex(order);
  return new Mesh(g, new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { glow, power: { value: 1 }, near: { value: palette.bolt.spark }, far: { value: palette.bolt.ember } },
    vertexShader: `
      attribute vec3 along;
      attribute vec2 side;
      uniform float glow;
      varying vec2 vSide;
      void main() {
        vec4 p = viewMatrix * modelMatrix * vec4(position, 1.0);
        vec2 way = (viewMatrix * vec4(along, 0.0)).xy;
        way = length(way) > 0.001 ? normalize(way) : vec2(0.0, 1.0);
        p.xy += vec2(-way.y, way.x) * side.x * 0.42 * (0.6 + 0.4 * glow) * (0.5 + 0.5 * side.y);
        vSide = side;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 near, far;
      uniform float glow, power;
      varying vec2 vSide;
      void main() {
        float close = 1.0 - abs(vSide.x);
        gl_FragColor = vec4(mix(far, near, close), min(1.0, (0.35 * close * close + 0.65 * pow(close, 5.0)) * vSide.y * glow * power * 0.9));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}

interface Flash {
  at: Vector3;
  t: number;
  strokes: [number, number][];
  bolt?: Mesh;
  aura?: ShaderMaterial;
}

const LASTS = 0.75; // seconds

export class Lightning {
  readonly group = new Group();
  /** For the shader: place and power. */
  readonly flashes = Array.from({ length: FLASHES }, () => new Vector4());
  private readonly lights = [0, 1].map(() => new PointLight(palette.bolt.glow, 0, 26, 1.1));
  private readonly white = new MeshBasicMaterial({ color: palette.bolt.core, side: DoubleSide });
  private active: Flash[] = [];
  /** The storms over the block, and where a cell of theirs is: from the middle of the block. */
  storms: Storm[] = [];
  place: (cell: [number, number]) => [number, number] = ([x, y]) => [x, y];
  /** A cloud flashes inside, at x and z from the middle of the block. */
  onFlicker?: (x: number, z: number) => void;

  constructor() {
    this.group.add(...this.lights);
  }

  /** Returns whether it is seen: there may be too many already. */
  private flash(at: Vector3, power: number, bolt?: Mesh, aura?: ShaderMaterial): boolean {
    if (this.active.length >= FLASHES) {
      if (!bolt) return false;
      this.end(this.active.shift()!);
    }
    const strokes: [number, number][] = [[0, power]];
    let t = 0;
    for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) strokes.push([(t += 0.05 + Math.random() * 0.13), power * (0.45 + Math.random() * 0.6)]);
    this.active.push({ at, t: 0, strokes, bolt, aura });
    return true;
  }

  /** A real strike, down to a place on the ground. `cloud`: where it comes from, as x and z. */
  strike(ground: Vector3, cloud: [number, number], base: number, right: Vector3, pixel: number): void {
    const from = new Vector3(cloud[0], base + 0.8, cloud[1]);
    const lines = crooked(from, ground, Math.random);
    const mesh = new Mesh(ribbons(lines, right, pixel), this.white);
    const light = aura(lines);
    light.renderOrder = 4.4;
    light.frustumCulled = false;
    mesh.add(light);
    mesh.renderOrder = 4.5; // the cloud hides where it comes from
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.flash(from.setY(base + 1), 1.5, mesh, light.material);
  }

  /** `base`: height of the clouds. `dark`: 0 by day. */
  update(dt: number, base: number, dark: number): void {
    for (const s of this.storms) {
      if (Math.random() > often(s.mass) * dt) continue;
      const [x, z] = this.place(s.cells[Math.floor(Math.random() * s.cells.length)]);
      if (this.flash(new Vector3(x, base + 0.7 + Math.random() * 1.6, z), 0.55 + Math.random() * 0.45)) this.onFlicker?.(x, z);
    }
    this.active = this.active.filter((f) => {
      f.t += dt;
      if (f.t > LASTS) this.end(f);
      return f.t <= LASTS;
    });
    this.flashes.forEach((u, i) => {
      const f = this.active[i];
      const power = f ? stroke(f.t, f.strokes) : 0;
      if (f) u.set(f.at.x, f.at.y, f.at.z, power);
      else u.w = 0;
      if (f?.bolt) f.bolt.visible = power > 0.12;
      if (f?.aura) f.aura.uniforms.power.value = Math.min(1.3, power);
      const light = this.lights[i];
      if (!light) return;
      light.intensity = power * (14 + 46 * dark);
      if (f) light.position.set(f.at.x, base - 1.2, f.at.z);
    });
  }

  get flashing(): boolean {
    return this.active.length > 0;
  }

  clear(): void {
    for (const f of this.active) this.end(f);
    this.active = [];
    this.storms = [];
    for (const u of this.flashes) u.w = 0;
    for (const l of this.lights) l.intensity = 0;
  }

  private end(f: Flash): void {
    if (!f.bolt) return;
    this.group.remove(f.bolt);
    f.bolt.geometry.dispose();
    for (const c of f.bolt.children) (c as Mesh).geometry.dispose();
    f.aura?.dispose();
  }
}

/** Lines as flat bands that face the viewer: the first one two pixels wide, the others one. */
function ribbons(lines: Vector3[][], right: Vector3, pixel: number): BufferGeometry {
  const at: number[] = [];
  lines.forEach((line, n) => {
    for (let i = 0; i + 1 < line.length; i++) {
      const thin = n ? 1 : 2.2 - (i / line.length) * 0.9;
      const [a, b] = [line[i], line[i + 1]];
      const side = right.clone().multiplyScalar((pixel * thin) / 2);
      const up = new Vector3(0, (pixel * thin) / 2, 0); // so that level pieces have a width as well
      const [p, q, r, s] = [a.clone().sub(side).add(up), a.clone().add(side).add(up), b.clone().add(side).sub(up), b.clone().sub(side).sub(up)];
      for (const v of [p, q, r, p, r, s]) at.push(v.x, v.y, v.z);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  return g;
}

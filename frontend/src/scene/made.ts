/** What the creatures make: campfires, shelters, walls, bridges, tilled soil, and spears lying about. The
 *  lists have the form in which the simulation sends them (src/tonglands/protocol.py). How things stand
 *  shows on the things themselves: a fire burns down, a roof loses its leaves, planks go missing. */

import { BufferGeometry, Color, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, PointLight, Vector3 } from "three";
import { clouded } from "./clouds";
import { buildHouse, type House, nameOf, ventOf } from "./houses";
import { buildJoined, CORNERS, nearName, SIDES } from "./joined";
import { lyingShape } from "./lying";
import * as palette from "./palette";
import { blob, cone, merge, pole, rolls, stick, tint } from "./shapes";
import { COVERED, type Frame, kindIn, leftIn, roofOf, type Shelter, SHELTERS } from "./shelters";
import { snowed } from "./snow";
import { Sparks } from "./sparks";

type Cell = [x: number, y: number];
export interface Things {
  /** Ticks left to burn, and how wet from the rain, 0 to 1. */
  campfires: [...Cell, ticks: number, wet?: number][];
  /** Gone out in the rain, with wood for so many ticks. */
  cold?: [...Cell, ticks: number][];
  /** How complete, 0 to 1. */
  shelters: [...Cell, state: number][];
  /** How complete, 0 to 1, and what it is like. */
  houses?: [...Cell, state: number, house: House][];
  /** 1 wall or 2 bridge, and how much of it is left. */
  structures: [...Cell, kind: number, state: number][];
  spears: Cell[];
  /** What the dead have left, and metal: its kind. */
  lying?: [...Cell, kind: string][];
  /** Tilled soil: how moist it is, 0 to 1. */
  soil: [...Cell, moisture: number][];
}
export const WALL = 1;
export const BRIDGE = 2;
export const nothing = (): Things => ({ campfires: [], shelters: [], structures: [], spears: [], soil: [] });

/** Cells to be kept clear of what is only for show: where something stands, and all around fires and shelters. */
export function cleared(things: Things): Set<string> {
  const out = new Set<string>();
  for (const [x, y] of [...things.structures, ...things.soil]) out.add(`${x},${y}`);
  for (const [x, y] of [...things.campfires, ...(things.cold ?? []), ...things.shelters, ...(things.houses ?? [])]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.add(`${x + dx},${y + dy}`);
  return out;
}

/** What it needs to know of the ground. In cells from the corner of the block. */
export interface Ground {
  heightAt(x: number, y: number): number;
  /** Height of the water in a cell, or null where it is dry. */
  waterIn(x: number, y: number): number | null;
}

/** From here on a house is finished and connects with its neighbours. */
const WHOLE = 0.95;
/** So much lower than the highest of a group the ground of a house in it may be. Its footing hides that. */
const UNEVEN = 0.35;
export const FULL_FIRE = 800; // ticks: four pieces of wood
const c = palette.made;
const shade = (color: Color, by: number) => color.clone().multiplyScalar(by);
const step = (v: number, steps: number) => Math.ceil(MathUtils.clamp(v, 0, 1) * steps - 1e-6);

// ---------- shapes ----------

/** `cold`: only charred logs are left. */
function hearth(logs: number, cold = false): BufferGeometry {
  const r = rolls(3);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + r() * 0.2;
    parts.push(tint(blob(0.1 + r() * 0.035, 0, 0.8, i, 0.3).translate(Math.cos(a) * 0.4, 0.05, Math.sin(a) * 0.4), palette.plants.rock[i % 3]));
  }
  parts.push(tint(stick(0.3, 0.33, 0.05, 8).translate(0, 0.02, 0), c.ash));
  for (let i = 0; i < Math.max(1, logs); i++) {
    const a = (i / Math.max(3, logs)) * Math.PI * 2 + 0.4;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    // Leaning together while there are enough of them, charred at the end.
    const top = logs > 1 ? 0.34 : 0.1;
    parts.push(pole([x * 0.3, 0.05, z * 0.3], [-x * 0.05, top, -z * 0.05], 0.06, logs && !cold ? c.log : c.char));
  }
  return merge(parts);
}

/** A tongue of flame, one high, standing on the ground. */
const tongue = (r: number, h: number) => merge([cone(r, h * 0.72, 5).translate(0, h * 0.28 + h * 0.36, 0), cone(r, h * 0.28, 5).rotateX(Math.PI).translate(0, h * 0.14, 0)].map((g) => tint(g, new Color("#ffffff"))));

/** Stakes in a row towards every neighbour that is a wall as well. `sides`: bits for E, S, W, N. */
function palisade(state: number, sides: number, seed: number): BufferGeometry {
  const r = rolls(seed + 11);
  const parts: BufferGeometry[] = [];
  const ways: Cell[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const open = ways.filter((_, i) => sides & (1 << i));
  const arms = open.length ? open : ways.filter((_, i) => i % 2 === 0); // alone it stands across
  const stake = (x: number, z: number, last = false) => {
    const [tall, lean, turn, luck, tone] = [r(), r(), r(), r(), r()];
    if (luck > state * 1.25 + 0.05 && !last) return; // gone
    const h = 1.02 + tall * 0.2;
    const color = shade(c.stake, 0.88 + tone * 0.2);
    const g = merge([tint(stick(0.095, 0.105, h, 6).translate(0, h / 2, 0), color), tint(cone(0.095, 0.2, 6).translate(0, h + 0.1, 0), c.cut)]);
    parts.push(g.rotateX((lean - 0.5) * (1 - state) * 1.1).rotateZ((turn - 0.5) * (1 - state) * 1.1).translate(x, -0.08, z));
  };
  stake(0, 0, true);
  for (const [dx, dz] of arms) for (const d of [0.2, 0.4]) stake(dx * d, dz * d);
  return merge(parts);
}

/** One cell of a bridge that runs along x, its deck at zero. `deep`: how far down its posts reach; `from`, `to`:
 *  where it begins and ends, further out at the banks. */
function planks(state: number, seed: number, deep: number, from: number, to: number): BufferGeometry {
  const r = rolls(seed + 31);
  const parts: BufferGeometry[] = [];
  for (const z of [-0.3, 0.3]) {
    parts.push(pole([from - 0.02, -0.09, z], [to + 0.02, -0.09, z], 0.055, c.log));
    parts.push(pole([0, -deep, z * 1.25], [0, 0.0, z * 1.25], 0.06, shade(c.log, 0.85)));
  }
  for (let x = from + 0.1; x < to; x += 0.2) {
    const [luck, tone, turn, slip] = [r(), r(), r(), r()];
    if (luck > state * 1.2 + 0.08) continue;
    const g = stick(0.1, 0.1, 0.92 + slip * 0.12, 4).rotateY(Math.PI / 4).scale(1.18, 1, 0.42).rotateX(Math.PI / 2);
    g.rotateY((turn - 0.5) * (0.1 + (1 - state) * 0.5)).rotateX((slip - 0.5) * (1 - state) * 0.4);
    parts.push(tint(g.translate(x, 0, (slip - 0.5) * 0.06), shade(c.plank, 0.86 + tone * 0.22)));
  }
  return merge(parts);
}

/** The colour of tilled soil. */
export const earth = (moisture: number) => c.drySoil.clone().lerp(c.wetSoil, MathUtils.clamp(moisture, 0, 1));

/** Turned earth: flat, round clods of all sizes, larger ones heaped up loosely where the rows are, crumbs in
 *  between. They reach a little over the edge of the cell, so that a field has no seams and no straight rim. */
function clods(moisture: number, seed: number): BufferGeometry {
  const r = rolls(seed * 5 + 51);
  const color = earth(moisture);
  const parts: BufferGeometry[] = [];
  const clod = (x: number, z: number, long: number, wide: number, high: number, detail: number) => {
    const tone = 0.84 + r() * 0.34;
    const g = blob(1, detail, 1, Math.floor(r() * 90), 0.24).scale(long, high, wide).rotateY((r() - 0.5) * 1.5).rotateZ((r() - 0.5) * 0.3);
    parts.push(tint(g.translate(x, high * 0.25, z), shade(color, tone), shade(color, tone * 0.8)));
  };
  for (const row of [-0.33, 0, 0.33]) {
    for (let x = -0.46; x < 0.5; x += 0.15 + r() * 0.07) clod(x, row + (r() - 0.5) * 0.12, 0.09 + r() * 0.08, 0.075 + r() * 0.055, 0.05 + r() * 0.055, 1);
  }
  for (let i = 0; i < 11; i++) {
    const size = 0.028 + r() * 0.035;
    clod((r() - 0.5) * 1.12, (r() - 0.5) * 1.12, size * 1.3, size, size * 0.8, 0);
  }
  return merge(parts);
}

/** Its point up, standing on the ground, 1.9 long. */
export function spear(): BufferGeometry {
  return merge([
    pole([0, 0, 0], [0, 1.62, 0], 0.036, c.shaft),
    tint(stick(0.052, 0.052, 0.13, 5).translate(0, 1.58, 0), c.cord),
    tint(cone(0.085, 0.32, 4).scale(1, 1, 0.55).translate(0, 1.78, 0), c.point),
  ]);
}

/** Standing on the end of its handle, the blade to the right, 0.95 long. */
export function axe(): BufferGeometry {
  return merge([
    pole([0, 0, 0], [0, 0.95, 0], 0.042, c.shaft),
    tint(stick(0.062, 0.062, 0.1, 5).translate(0, 0.74, 0), c.cord),
    // The head: thick at the handle, wide and thin at the edge.
    tint(cone(0.24, 0.36, 4).rotateY(Math.PI / 4).scale(1, 1, 0.3).rotateZ(Math.PI / 2).translate(0.15, 0.8, 0), c.blade, c.point),
  ]);
}

/** Standing on the end of its handle like the axe, with a point to each side, both bent down a little. */
export function pickaxe(): BufferGeometry {
  const point = (s: 1 | -1) => tint(cone(0.062, 0.36, 4).scale(1, 1, 0.8).translate(0, 0.18, 0).rotateZ(-s * (Math.PI / 2 + 0.24)).translate(s * 0.03, 0.86, 0), c.blade, c.point);
  return merge([pole([0, 0, 0], [0, 0.96, 0], 0.042, c.shaft), tint(stick(0.07, 0.07, 0.13, 5).translate(0, 0.85, 0), c.point), point(1), point(-1)]);
}

/** Broken stones, as many as somebody carries at most, close together. */
export function stones(many = 3): BufferGeometry {
  const at = [[-0.14, 0, 0.03, 0.15], [0.14, 0, 0.06, 0.14], [0.01, 0.17, -0.02, 0.135], [0.02, 0.01, -0.15, 0.13]];
  return merge(at.slice(0, Math.max(1, many)).map(([x, y, z, r], i) => tint(blob(r, 0, 0.82, i + 21, 0.22).translate(x, y, z), palette.plants.rock[i % 3], palette.plants.rock[1])));
}

// ---------- everything that stands about ----------

const made = new Map<string, BufferGeometry>();
/** What drifts on water instead of lying at the bottom, as in the simulation (kinds.py). */
const FLOATS = new Set(["wood", "arrows", "bow"]);
/** Every shape is made once. */
function once(key: string, make: () => BufferGeometry): BufferGeometry {
  if (!made.has(key)) made.set(key, make());
  return made.get(key)!;
}

const wooden = () => snowed(clouded(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, side: DoubleSide, shadowSide: DoubleSide })));
export const wood = wooden();
const walls = wooden();
const roofs = wooden();
/** The light in a window: a glimmer by day, bright at night. */
const glowing = new MeshStandardMaterial({ vertexColors: true, flatShading: true, side: DoubleSide, emissive: c.window, emissiveIntensity: 0.2 });
const unlit = new MeshStandardMaterial({ color: c.char, flatShading: true, side: DoubleSide });
const flame = [c.flame, c.heart].map((color) => new MeshBasicMaterial({ color }));
const haze = new MeshStandardMaterial({ color: c.smoke, flatShading: true });
/** Fires that light up what is around them. More would cost too much; the others only glow. Of fires close
 *  together only the strongest does, or the light would add up to a glare. */
const LIGHTS = 6;
const APART = 5; // cells

/** Which of the fires get a light. */
export function lit(fires: { at: Vector3; left: number }[]): number[] {
  const chosen: number[] = [];
  const order = fires.map((_, i) => i).filter((i) => fires[i].left > 0).sort((i, j) => fires[j].left - fires[i].left || i - j);
  for (const i of order) if (chosen.length < LIGHTS && chosen.every((k) => fires[k].at.distanceTo(fires[i].at) > APART)) chosen.push(i);
  return chosen;
}

/** How strongly a fire burns with so much of its wood left, 0 to 1, and how much the rain has already got of it. */
export const strength = (left: number, wet = 0) => (0.42 + 0.58 * Math.sqrt(left)) * (1 - 0.6 * wet ** 1.5);

/** A puff of smoke: so far on its way, `p` from 0 to 1, from where it came out. `size`: how thick it is. */
function drift(m: Mesh, p: number, n: number, from: Vector3, size: number): void {
  m.position.set(from.x + Math.sin(p * 5 + n) * 0.1 + p * 0.35, from.y + p * 1.9, from.z - p * 0.2);
  m.scale.setScalar(Math.sin(p * Math.PI) * (0.7 + p * 0.7) * size + 1e-3);
  m.rotation.set(p * 2, n, p);
}
const PUFFS = [0, 1, 2];
const puff = () => new Mesh(once("puff", () => blob(0.11, 0, 1, 4, 0.3)), haze);
/** How far the smoke of a fire is at a moment. */
const risen = (t: number, n: number, own: number) => (t * 0.22 + n / PUFFS.length + own) % 1;

/** The smoke of a chimney. Each puff that has come out goes its way, also when nobody is at home any more. */
interface Plume {
  puffs: Mesh[];
  /** Which of them are out, and how far they were a moment ago. */
  out: boolean[];
  before: number[];
  /** Where each came out: when the world is turned, the chimney is elsewhere, but not what rises already. */
  from: Vector3[];
}

interface Fire {
  at: Vector3;
  left: number;
  wet: number;
  tongues: Mesh[];
  smoke: Mesh[];
  own: number;
}

export class Made {
  readonly group = new Group();
  private readonly still = new Group();
  private readonly lights = Array.from({ length: LIGHTS }, () => new PointLight(c.glow, 0, 11, 1.5));
  private fires: Fire[] = [];
  private lamps: number[] = [];
  /** Which way each shelter opens, and the cells where something stands in front of that, or of a door. */
  private readonly ways = new Map<string, number>();
  private readonly blocked = new Set<string>();
  /** Whether houses next to each other become one. */
  connect = true;
  private decks = new Map<string, number>();
  private covers = new Map<string, Frame>();
  /** The light in the window of each house. */
  private windows = new Map<string, Mesh>();
  /** Each house, where somebody is at home, and the smoke over them. */
  private readonly houses = new Map<string, Mesh>();
  private lived: ReadonlySet<string> | null = null;
  private readonly plumes = new Map<string, Plume>();
  private readonly smoke = new Group();
  /** How large houses and shelters are, 1 as they were made. */
  houseSize = 1;
  shelterSize = 1;
  /** Which kind of shelter stands in a cell. */
  kindOf: (x: number, y: number) => Shelter = kindIn;
  /** Whether it opens to the left or to the right. */
  leftOf: (x: number, y: number) => boolean = leftIn;

  /** Sparks over the campfires: how many, 1 as they were made. */
  private readonly sparks = new Sparks(1500);
  private many = 1;

  constructor() {
    this.group.add(this.still, this.smoke, ...this.lights, this.sparks.mesh);
  }

  setSparks(many: number): void {
    this.many = many;
    this.sparkle();
  }
  private sparkle(): void {
    const roll = rolls(5);
    this.sparks.begin();
    for (const f of this.fires) {
      const strong = f.left > 0 ? strength(f.left, f.wet) : 0;
      for (let i = 0; i < Math.round(40 * strong * this.many); i++) {
        const [way, out] = [roll() * Math.PI * 2, Math.sqrt(roll()) * 0.2];
        this.sparks.put(f.at.x + Math.sin(way) * out, f.at.y + 0.3 * strong, f.at.z + Math.cos(way) * out, roll(), 1, 1.2 + 1.7 * strong, 0.2);
      }
    }
    this.sparks.end();
  }

  /** `w`, `h`: size of the block; its middle is at zero. */
  set(things: Things, ground: Ground, w: number, h: number): void {
    this.still.clear();
    this.fires = [];
    const used = new Set<string>();
    this.decks.clear();
    this.covers.clear();
    this.windows.clear();
    this.houses.clear();
    this.ways.clear();
    this.blocked.clear();
    for (const [x, y] of [...things.shelters, ...(things.houses ?? []), ...things.structures.filter(([, , kind]) => kind === WALL)]) this.blocked.add(`${x},${y}`);
    /** On which side a house has a door or a shelter an opening; the other one is opposite. By chance, but rather where nothing stands in front of
     *  it. `shut`: where there can be none. It stays there however one turns the world. */
    const frontOf = (x: number, y: number, shut: (k: number) => boolean = () => false): number => {
      const sides = (this.leftOf(x, y) ? [0, 1, 3, 2] : [1, 0, 2, 3]).filter((k) => !shut(k));
      return sides.find((k) => !this.blocked.has(`${x + SIDES[k][0]},${y + SIDES[k][1]}`)) ?? sides[0] ?? 0;
    };
    const at = (x: number, y: number, up = 0) => new Vector3(x + 0.5 - w / 2, ground.heightAt(x + 0.5, y + 0.5) + up, y + 0.5 - h / 2);
    const add = (g: BufferGeometry, p: Vector3, turn = 0, material = wood) => {
      const m = new Mesh(g, material);
      m.position.copy(p);
      m.rotation.y = turn;
      m.castShadow = m.receiveShadow = true;
      this.still.add(m);
      return m;
    };
    const seed = (x: number, y: number) => (x * 7 + y * 13) % 5;

    for (const [x, y, ticks] of (things.cold ?? [])) add(once(`cold${step(ticks / FULL_FIRE, 4)}`, () => hearth(step(ticks / FULL_FIRE, 4), true)), at(x, y), seed(x, y));
    for (const [x, y, ticks, wet = 0] of things.campfires) {
      const left = MathUtils.clamp(ticks / FULL_FIRE, 0, 1);
      const p = at(x, y);
      add(once(`hearth${step(left, 4)}`, () => hearth(step(left, 4))), p, seed(x, y));
      const piece = (g: BufferGeometry, m: MeshBasicMaterial | MeshStandardMaterial) => {
        const mesh = new Mesh(g, m);
        this.still.add(mesh);
        return mesh;
      };
      this.fires.push({
        at: p,
        left,
        wet,
        own: x * 3.7 + y * 1.9,
        tongues: left > 0 ? [0, 1, 2, 3].map((i) => piece(once(`tongue${i ? 1 : 0}`, () => tongue(i ? 0.15 : 0.22, 1)), flame[i === 3 ? 1 : 0])) : [],
        smoke: left > 0 ? PUFFS.map(() => { const m = puff(); this.still.add(m); return m; }) : [],
      });
    }
    this.lamps = lit(this.fires);
    this.sparkle();
    for (const [x, y, state] of things.shelters) {
      const n = step(state, 16);
      if (!n) continue;
      const kind = this.kindOf(x, y);
      const way = (frontOf(x, y) * Math.PI) / 2;
      add(once(`shelter ${kind}${n} ${this.shelterSize}`, () => SHELTERS[kind].build(n / 16, this.shelterSize)), at(x, y), way, roofs);
      this.ways.set(`${x},${y}`, way);
      if (state > COVERED) this.covers.set(`${x},${y}`, roofOf(this.shelterSize));
    }
    const ready = new Map((things.houses ?? []).filter(([, , state]) => this.connect && state >= WHOLE).map(([x, y, , house]) => [`${x},${y}`, { house, high: ground.heightAt(x + 0.5, y + 0.5) }]));
    // All that are connected stand equally high, as high as the highest, or their roofs would show steps. What lies much lower stands apart.
    const level = new Map<string, number>();
    for (const [start, { house, high }] of [...ready].sort((a, b) => b[1].high - a[1].high)) {
      if (level.has(start)) continue;
      level.set(start, high);
      const open = [start];
      for (const c of open) for (const [dx, dy] of SIDES) {
        const [x, y] = c.split(",").map(Number);
        const [name, next] = [`${x + dx},${y + dy}`, ready.get(`${x + dx},${y + dy}`)];
        if (next && !level.has(name) && next.house.roof === house.roof && high - next.high < UNEVEN) level.set(name, high), open.push(name);
      }
    }
    /** Whether the roof runs on from one cell to another: both are finished, covered alike and stand on one level. */
    const joins = (x: number, y: number, [dx, dy]: readonly [number, number]) => {
      const [a, b] = [`${x},${y}`, `${x + dx},${y + dy}`];
      return level.has(a) && level.get(a) === level.get(b) && ready.get(a)!.house.roof === ready.get(b)!.house.roof;
    };
    /** The solid part of a house and the light in its windows. Both are made at once, but kept each on its own. */
    const put = (x: number, y: number, name: string, make: () => { solid: BufferGeometry; light: BufferGeometry | null }, p: Vector3, turn = 0): Mesh[] => {
      const names = [name, `${name} light`];
      if (!made.has(name)) {
        const { solid, light } = make();
        made.set(name, solid).set(names[1], light ?? new BufferGeometry());
      }
      const [solid, light] = names.map((key, i) => add(made.get(key)!, p, turn, [roofs, glowing][i]));
      light.castShadow = false;
      for (const key of names) used.add(key);
      this.houses.set(`${x},${y}`, solid);
      this.windows.set(`${x},${y}`, light);
      return [solid, light];
    };
    for (const [x, y, state, house] of things.houses ?? []) {
      const n = step(state, 32);
      if (!n) continue;
      const near = { sides: SIDES.map((d) => joins(x, y, d)), corners: CORNERS.map((d) => joins(x, y, d)) };
      if (near.sides.some(Boolean)) {
        const front = frontOf(x, y, (k) => near.sides[k]) % 2;
        put(x, y, `house ${nameOf(house)} ${nearName(near)} ${front}`, () => buildJoined(house, near, front), at(x, y).setY(level.get(`${x},${y}`)!));
        continue;
      }
      for (const m of put(x, y, `house ${nameOf(house)} ${n}`, () => buildHouse(house, n / 32), at(x, y), ((frontOf(x, y) % 2) * Math.PI) / 2)) m.scale.setScalar(this.houseSize);
    }
    // Every house has a shape of its own at every stage. Those that are no longer to be seen would only take up room.
    for (const [key, g] of made) if (key.startsWith("house ") && !used.has(key)) g.dispose(), made.delete(key);
    const kinds = new Map(things.structures.map(([x, y, kind]) => [`${x},${y}`, kind]));
    const is = (x: number, y: number, kind: number) => kinds.get(`${x},${y}`) === kind;
    for (const [x, y, kind, state] of things.structures) {
      const n = step(state, 10);
      if (kind === WALL) {
        const sides = [is(x + 1, y, WALL), is(x, y + 1, WALL), is(x - 1, y, WALL), is(x, y - 1, WALL)].reduce((s, on, i) => s + (on ? 1 << i : 0), 0);
        add(once(`wall${n},${sides},${seed(x, y)}`, () => palisade(n / 10, sides, seed(x, y))), at(x, y), 0, walls);
      } else if (kind === BRIDGE) {
        const { along, height } = this.span(x, y, is, ground);
        const p = at(x, y);
        const deep = Math.ceil((height - p.y + 0.1) * 4) / 4;
        this.decks.set(`${x},${y}`, height);
        p.y = height;
        // Turned by a quarter, its x runs against y.
        const [behind, ahead] = along ? [is(x - 1, y, BRIDGE), is(x + 1, y, BRIDGE)] : [is(x, y + 1, BRIDGE), is(x, y - 1, BRIDGE)];
        const [from, to] = [behind ? -0.5 : -0.9, ahead ? 0.5 : 0.9];
        add(once(`bridge${n},${seed(x, y)},${deep},${from},${to}`, () => planks(n / 10, seed(x, y), deep, from, to)), p, along ? 0 : Math.PI / 2);
      }
    }
    for (const [x, y, moisture] of things.soil) {
      const n = step(moisture, 5);
      const kind = (x * 5 + y * 3) % 8;
      const m = add(once(`soil${n},${kind}`, () => clods(n / 5, kind)), at(x, y, 0));
      // It lies on the slope.
      const [x0, x1, y0, y1] = [ground.heightAt(x + 0.1, y + 0.5), ground.heightAt(x + 0.9, y + 0.5), ground.heightAt(x + 0.5, y + 0.1), ground.heightAt(x + 0.5, y + 0.9)];
      m.rotation.set(-Math.atan((y1 - y0) / 0.8), 0, Math.atan((x1 - x0) / 0.8));
    }
    for (const [x, y] of things.spears) {
      const m = add(once("spear", spear), at(x, y, 0.2)); // it hit the ground at a slant
      m.scale.setScalar(0.72);
      const afloat = ground.waterIn(x, y);
      if (afloat === null) {
        m.rotation.set(Math.PI - 0.6, x * 2.4 + y, 0, "YXZ");
        m.position.y += 1.0;
      } else {
        // On water it lies flat, and drifts.
        m.rotation.set(Math.PI / 2, x * 2.4 + y, 0, "YXZ");
        m.position.y = afloat + 0.02;
      }
    }
    for (const [x, y, kind] of things.lying ?? []) {
      if (!made.has(`lying ${kind}`) && !lyingShape(kind)) continue;
      const m = add(once(`lying ${kind}`, () => lyingShape(kind)!), at(x, y, 0.07), (x * 2.7 + y * 1.3) % 6.28);
      if (FLOATS.has(kind)) m.position.y = Math.max(m.position.y, (ground.waterIn(x, y) ?? -Infinity) + 0.02);
    }
  }

  /** Which way a bridge runs, and how high: level from bank to bank, and always above the water. */
  private span(x: number, y: number, is: (x: number, y: number, kind: number) => boolean, ground: Ground): { along: boolean; height: number } {
    const reach = (dx: number, dy: number) => {
      const ends: number[] = [];
      let water = -Infinity;
      for (const s of [-1, 1]) {
        let [i, j] = [x, y];
        while (is(i, j, BRIDGE)) {
          water = Math.max(water, ground.waterIn(i, j) ?? -Infinity);
          [i, j] = [i + s * dx, j + s * dy];
        }
        if (ground.waterIn(i, j) === null) ends.push(ground.heightAt(i + 0.5 - (s * dx) / 2, j + 0.5 - (s * dy) / 2), ground.heightAt(i + 0.5, j + 0.5));
      }
      return { ends, water };
    };
    const [a, b] = [reach(1, 0), reach(0, 1)];
    const along = a.ends.length >= b.ends.length;
    const { ends, water } = along ? a : b;
    return { along, height: Math.max(water + 0.2, ends.length ? Math.max(...ends) + 0.06 : -Infinity, ground.heightAt(x + 0.5, y + 0.5)) };
  }

  /** What one stands on in a cell, if it isn't the ground. */
  deckAt(x: number, y: number): number | null {
    return this.decks.get(`${Math.floor(x)},${Math.floor(y)}`) ?? null;
  }

  /** The roof of the shelter in a cell, if there is one and anything lies on its poles yet. */
  roofOver(x: number, y: number): Frame | null {
    return this.covers.get(`${Math.floor(x)},${Math.floor(y)}`) ?? null;
  }

  /** Only where somebody is at home is there light in the window, and smoke over the chimney. Until one says who is, there is light everywhere. */
  home(places: readonly (readonly [number, number])[]): void {
    const lived = (this.lived = new Set(places.map(([x, y]) => `${Math.floor(x)},${Math.floor(y)}`)));
    for (const [c, m] of this.windows) m.material = lived.has(c) ? glowing : unlit;
  }

  /** What is so large that somebody can stand behind it. */
  get large(): Object3D[] {
    return this.still.children.filter((o) => o instanceof Mesh && (o.material === walls || o.material === roofs));
  }

  /** The campfires that burn: where, and how strongly, 0 to 1. */
  get burning(): { at: Vector3; strong: number }[] {
    return this.fires.filter((f) => f.left > 0).map((f) => ({ at: f.at, strong: strength(f.left, f.wet) }));
  }

  /** Which way is out of the shelter in a cell, or null where there is none. It is open at the other end, too. */
  wayOut(x: number, y: number): number | null {
    return this.ways.get(`${Math.floor(x)},${Math.floor(y)}`) ?? null;
  }

  /** `viewer`: the direction towards the one who looks. `dark`: 0 by day; a fire outshines the night, not the sun. */
  update(t: number, viewer: number, dark: number): void {
    glowing.emissiveIntensity = 0.2 + 0.9 * dark;
    this.fires.forEach((f, i) => {
      const strong = strength(f.left, f.wet);
      const flicker = (n: number, speed: number) => Math.sin(t * speed + f.own + n * 2.1) * 0.5 + Math.sin(t * speed * 1.73 + f.own * 2 + n) * 0.5;
      f.tongues.forEach((m, n) => {
        const a = n * 2.4 + f.own;
        const off = n === 0 ? 0 : 0.2;
        const tall = [0.95, 0.66, 0.56, 0.52][n] * strong * (1 + flicker(n, 7) * 0.17);
        // The bright heart lies in front, towards the viewer, or the others would hide it.
        const way = n === 3 ? viewer : a;
        const out = n === 3 ? 0.2 * strong : off;
        m.position.set(f.at.x + Math.sin(way) * out, f.at.y + 0.08, f.at.z + Math.cos(way) * out);
        m.rotation.set(flicker(n + 4, 4) * 0.09, a + t * 0.5, flicker(n + 7, 5) * 0.09);
        m.scale.set(strong * (n === 3 ? 0.8 : 1), tall, strong * (n === 3 ? 0.8 : 1));
      });
      const top = f.at.clone().setY(f.at.y + 0.9 * strong);
      f.smoke.forEach((m, n) => drift(m, risen(t, n, f.own), n, top, (1.15 - f.left * 0.4) * (1 + 0.9 * f.wet))); // little wood smokes most, and wet wood
      const light = this.lights[this.lamps.indexOf(i)];
      if (light) {
        light.position.set(f.at.x, f.at.y + 1.5, f.at.z);
        light.intensity = (5 + 34 * dark) * strong * strong * (1 + flicker(9, 9) * 0.1);
      }
    });
    for (let i = this.lamps.length; i < LIGHTS; i++) this.lights[i].intensity = 0;
    this.heat(t);
  }

  /** Where somebody is at home, the chimney smokes like a campfire. */
  private heat(t: number): void {
    for (const cell of this.lived ?? []) if (this.houses.has(cell) && !this.plumes.has(cell)) {
      const puffs = PUFFS.map(puff);
      for (const m of puffs) m.visible = false;
      this.smoke.add(...puffs);
      this.plumes.set(cell, { puffs, out: PUFFS.map(() => false), before: PUFFS.map(() => 0), from: PUFFS.map(() => new Vector3()) });
    }
    for (const [cell, plume] of this.plumes) {
      const house = this.houses.get(cell);
      const vent = house && ventOf(house.geometry);
      const lived = !!vent && !!this.lived?.has(cell);
      const [x, y] = cell.split(",").map(Number);
      plume.puffs.forEach((m, n) => {
        const p = risen(t, n, x * 3.7 + y * 1.9);
        if (p < plume.before[n]) {
          // One has dissolved, and the next would come out.
          plume.out[n] = lived;
          if (lived) plume.from[n].copy(vent).multiply(house!.scale).applyEuler(house!.rotation).add(house!.position);
        }
        plume.before[n] = p;
        m.visible = plume.out[n];
        if (m.visible) drift(m, p, n, plume.from[n], 0.9);
      });
      if (lived || plume.out.some(Boolean)) continue;
      this.smoke.remove(...plume.puffs);
      this.plumes.delete(cell);
    }
  }
}

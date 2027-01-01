/** Trees, bushes, grain, roots and rocks: a few shapes, each drawn many times. */

import { type BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, type Material, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three";
import { along, type Banks, clump } from "./banks";
import { boulders } from "./bed";
import { type Block, Mat, Veg } from "./block";
import { clouded } from "./clouds";
import { sownGrain, wildGrain } from "./crops";
import type { Land } from "./land";
import { grow, leafMaterial } from "./leaves";
import { patch } from "./mushrooms";
import * as palette from "./palette";
import { ripeness } from "./ripe";
import { seeThrough } from "./see";
import { blob, cone, merge, rolls, stick, tint } from "./shapes";
import { snowed } from "./snow";
import { scorched } from "./wildfire";
import { swaying } from "./wind";
import { finish, type Work } from "./work";

const { plants } = palette;

/** The names of the shapes that make up trees. */
export const TREES = /^(pine|spire|crown|fall|thin|bud|bare|fruits)/;

/** Tiers of skirts around a short trunk. */
function pine(seed: number, color: Color): BufferGeometry {
  const r = rolls(seed);
  const parts = [tint(stick(0.11, 0.17, 0.6).translate(0, 0.3, 0), plants.trunk)];
  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const skirt = cone(0.92 - t * 0.42, 1.25 - t * 0.15, 7).rotateY(r() * 2).rotateZ((r() - 0.5) * 0.09);
    parts.push(tint(skirt.translate(0, 1.05 + i * 0.74, 0), color.clone().lerp(new Color("#ffffff"), t * 0.1), color.clone().multiplyScalar(0.82)));
  }
  return merge(parts);
}

/** Whether a place on a pine is under one of the skirts above. */
const underSkirt = (p: Vector3) =>
  [1, 2].some((i) => {
    const [wide, high] = [0.92 - (i / 2) * 0.42, 1.25 - (i / 2) * 0.15];
    const up = p.y - (1.05 + i * 0.74 - high / 2); // from its hem
    return up > 0 && Math.hypot(p.x, p.z) < wide * (1 - up / high) * 0.86;
  });
const inBall = (full: number) => (p: Vector3) => BALLS.some(([x, y, z, size]) => Math.hypot(p.x - x, p.y - y, p.z - z) < size * full * 0.8);

/** One slim, light pyramid. */
function spire(seed: number, color: Color): BufferGeometry {
  const r = rolls(seed);
  return merge([
    tint(stick(0.12, 0.16, 0.5).translate(0, 0.25, 0), plants.trunk),
    tint(cone(0.62, 3.0, 6).rotateY(r() * 2).translate(0, 1.9, 0), color, color.clone().multiplyScalar(0.8)),
  ]);
}

/** Where they are, how large, and which green. */
const BALLS: [number, number, number, number, number][] = [[0, 1.95, 0, 0.78, 0], [0.62, 1.55, 0.25, 0.52, 1], [-0.55, 1.6, 0.3, 0.55, 2], [0.1, 1.5, -0.6, 0.5, 1], [-0.25, 1.35, 0.62, 0.4, 2]];

const UP = new Vector3(0, 1, 0);
/** A piece of wood from one place to another. */
function bough(from: Vector3, to: Vector3, thick: number, thin: number, color: Color): BufferGeometry {
  const way = to.clone().sub(from);
  const long = way.length();
  return tint(stick(thin, thick, long, 4).translate(0, long / 2, 0).applyQuaternion(new Quaternion().setFromUnitVectors(UP, way.normalize())).translate(from.x, from.y, from.z), color);
}

/** The trunk of a broadleaf, and the boughs one sees once the leaves are gone. */
function wood(seed: number): BufferGeometry[] {
  const r = rolls(seed + 50);
  const parts = [tint(stick(0.11, 0.2, 1.3).translate(0, 0.65, 0).rotateZ(0.08), plants.trunk)];
  const fork = new Vector3(-0.1, 1.22, 0);
  for (const [x, y, z, size] of BALLS) {
    const tip = new Vector3(x, y + size * 0.25, z);
    parts.push(bough(fork, tip, 0.09, 0.055, plants.trunk));
    for (let i = 0; i < 6; i++) {
      // Twigs leave the outer half of a bough, up and outwards.
      const from = fork.clone().lerp(tip, 0.5 + 0.5 * r());
      const out = new Vector3(r() - 0.5, 0.25 + r() * 0.55, r() - 0.5).normalize().addScaledVector(tip.clone().sub(fork).normalize(), 0.6).normalize();
      parts.push(bough(from, from.clone().addScaledVector(out, size * (0.6 + 0.5 * r())), 0.048, 0.024, plants.trunk));
    }
  }
  return parts;
}

/** A round crown of several balls on a leaning trunk. `colors`: of the balls. `full`: how large they are; if some leaves are gone,
 *  one sees the boughs between them. */
function crown(seed: number, colors: readonly Color[] = plants.fruitTree, full = 1): BufferGeometry {
  const r = rolls(seed);
  const parts = full < 1 ? wood(seed) : [tint(stick(0.11, 0.2, 1.3).translate(0, 0.65, 0).rotateZ(0.08), plants.trunk)];
  for (const [x, y, z, size, k] of BALLS) {
    const c = colors[k % colors.length];
    parts.push(tint(blob(size * full, 1, 0.94, seed + size * 10).rotateY(r() * 6).translate(x, y, z), c, c.clone().multiplyScalar(0.86)));
  }
  return merge(parts);
}

function fruits(): BufferGeometry {
  const at = [[0.55, 1.95, 0.5], [-0.3, 1.75, 0.75], [0.95, 1.45, 0.45], [-0.95, 1.55, 0.4], [0.2, 2.4, 0.55], [-0.6, 2.2, 0.35], [0.5, 1.6, -0.75], [-0.2, 2.3, -0.6]];
  return merge(at.map(([x, y, z], i) => tint(blob(0.13, 0, 1, i, 0.05).translate(x, y, z), plants.fruit)));
}

/** Where the balls of a bush are, how large, and how light above and below. */
const TUFTS: [number, number, number, number, number, number][] = [[0, 0.26, 0, 0.36, 1, 0.8], [0.31, 0.18, 0.12, 0.26, 1.06, 0.85], [-0.24, 0.16, 0.24, 0.23, 0.95, 0.8]];
const inTuft = (p: Vector3) => p.y < 0.02 || TUFTS.some(([x, y, z, size]) => Math.hypot(p.x - x, (p.y - y) / 0.85, p.z - z) < size * 0.8);

function bush(seed: number, color: Color, size = 1): BufferGeometry {
  const c = (t: number) => color.clone().multiplyScalar(t);
  return merge(TUFTS.map(([x, y, z, r, light, low], i) => tint(blob(r * size, 1, 0.85, seed + i).translate(x * size, y * size, z), c(light), c(low))));
}

/** What is left of a bush in winter. */
function twigs(seed: number): BufferGeometry {
  const r = rolls(seed);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const turn = (i / 11) * Math.PI * 2 + r();
    const out = 0.12 + 0.3 * r();
    const from = new Vector3(Math.cos(turn) * 0.06, 0, Math.sin(turn) * 0.06);
    const tip = new Vector3(Math.cos(turn) * out, 0.36 + 0.26 * r(), Math.sin(turn) * out);
    parts.push(bough(from, tip, 0.038, 0.02, plants.twig));
    const half = from.clone().lerp(tip, 0.55);
    parts.push(bough(half, half.clone().add(new Vector3((r() - 0.5) * 0.3, 0.16 + 0.1 * r(), (r() - 0.5) * 0.3)), 0.028, 0.016, plants.twig));
  }
  return merge(parts);
}

/** Outside on the leaves, so that one sees whether there is anything to eat. */
function berries(): BufferGeometry {
  const at = [[0.1, 0.62, 0.12], [0.33, 0.4, 0.3], [-0.2, 0.5, 0.22], [-0.3, 0.32, 0.4], [0.5, 0.32, 0.02], [0.05, 0.42, 0.38], [-0.08, 0.58, -0.22], [0.3, 0.5, -0.12]];
  return merge(at.map(([x, y, z], i) => tint(blob(0.082, 0, 1, i, 0.05).translate(x * 1.13, y * 1.1, z * 1.13), plants.berry)));
}

function rosette(): BufferGeometry {
  const parts = [tint(blob(0.13, 0, 0.8, 3, 0.1).translate(0, 0.05, 0), plants.root)];
  for (let i = 0; i < 5; i++) parts.push(tint(cone(0.09, 0.42, 3).translate(0, 0.21, 0).rotateZ(0.75).rotateY((i / 5) * Math.PI * 2), plants.leaf));
  return merge(parts);
}

function tuft(): BufferGeometry {
  return merge([-0.35, 0, 0.4].map((a, i) => tint(cone(0.035, 0.26 + i * 0.04, 3).translate(0, 0.13, 0).rotateZ(a).translate(i * 0.05, 0, i * 0.03), palette.ground.grass[2])));
}

/** What is left of a tree after a fire. */
/** What the monster leaves of a tree: the bark still on it, and where it broke long pale splinters, higher on one side. */
export function snag(seed: number): BufferGeometry {
  const r = rolls(seed);
  const { trunk } = palette.plants;
  const { split, splinter } = palette.broken;
  const high = 0.42 + r() * 0.22;
  const splinters = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2 + r() * 0.5;
    const tall = 0.16 + 0.34 * Math.max(0, Math.cos(a)) + r() * 0.12;
    return tint(cone(0.045 + r() * 0.02, tall, 3).rotateZ(-Math.sin(a) * 0.2 * r()).translate(Math.cos(a) * 0.1, high + tall / 2 - 0.03, Math.sin(a) * 0.1), i % 3 ? split : splinter);
  });
  return merge([
    tint(stick(0.15, 0.22, high, 7).translate(0, high / 2, 0), trunk),
    tint(stick(0.13, 0.145, 0.04, 7).translate(0, high + 0.005, 0), split),
    ...splinters,
    // Some of them lie around it.
    ...Array.from({ length: 4 }, () => tint(stick(0.012, 0.03, 0.22 + r() * 0.16, 3).rotateZ(Math.PI / 2).rotateY(r() * 6).translate((r() - 0.5) * 0.8, 0.03, (r() - 0.5) * 0.8), r() < 0.5 ? split : splinter)),
  ]);
}
/** And beside some of them the trunk, torn off, with a few bare branches. */
export function felled(seed: number): BufferGeometry {
  const r = rolls(seed);
  const { trunk } = palette.plants;
  const { split } = palette.broken;
  const long = 1.15 + r() * 0.35;
  const along = (g: BufferGeometry) => g.rotateZ(Math.PI / 2 - 0.06).rotateY(0.5).translate(0.55, 0.16, 0.1);
  return merge([
    along(tint(stick(0.07, 0.14, long, 6), trunk)),
    along(tint(cone(0.12, 0.24, 5).rotateX(Math.PI).translate(0, -long / 2 - 0.08, 0), split)),
    ...Array.from({ length: 4 }, (_, i) => along(tint(stick(0.015, 0.035, 0.34 + r() * 0.2, 4).translate(0, 0.17, 0).rotateZ((i % 2 ? 1 : -1) * 0.9).rotateY(r() * 1.2 - 0.6 + (i % 2 ? 0 : 0.4)).translate(0, long * (0.05 + i * 0.11), 0), trunk))),
  ]);
}
/** What an axe leaves of a tree: cut off nearly flat, with its rings and the notch, roots that run into the ground, and a few chips. */
export function cutOff(seed: number): BufferGeometry {
  const r = rolls(seed);
  const { trunk } = palette.plants;
  const { split, splinter } = palette.broken;
  const [high, lean] = [0.34 + r() * 0.1, (r() - 0.5) * 0.24];
  const disc = (wide: number, up: number, color: Color) => tint(stick(wide, wide, 0.02, 9).translate(0, up, 0), color);
  const top = merge([disc(0.2, 0, split), disc(0.145, 0.006, splinter), disc(0.105, 0.012, split), disc(0.045, 0.018, splinter)]);
  return merge([
    tint(stick(0.21, 0.27, high, 9).translate(0, high / 2 - 0.02, 0), trunk, trunk.clone().multiplyScalar(0.8)),
    top.rotateZ(lean).translate(0, high - 0.012, 0),
    // Where the last fibres tore.
    tint(cone(0.03, 0.12, 3).translate(Math.sign(lean) * 0.15, high + 0.05, 0.03), split),
    ...Array.from({ length: 5 }, (_, i) => tint(cone(0.075, 0.34 + r() * 0.12, 4).rotateZ(Math.PI / 2 + 0.42).translate(-0.27, 0.06, 0).rotateY((i / 5) * Math.PI * 2 + r() * 0.6), trunk)),
    ...Array.from({ length: 6 }, () => tint(stick(0.012, 0.045, 0.02, 3).rotateY(r() * 6).translate((r() < 0.5 ? -1 : 1) * (0.34 + r() * 0.2), 0.03, (r() - 0.5) * 0.9), r() < 0.5 ? split : splinter)),
  ]);
}
function stump(seed: number): BufferGeometry {
  const r = rolls(seed);
  const { char } = palette.made;
  return merge([
    tint(stick(0.1, 0.2, 0.5 + r() * 0.5, 6).translate(0, 0.3, 0).rotateZ((r() - 0.5) * 0.2), char),
    tint(cone(0.07, 0.3, 4).translate(0.05, 0.62 + r() * 0.2, 0).rotateZ((r() - 0.5) * 0.5), char),
    tint(stick(0.03, 0.05, 0.4, 4).translate(0, 0.2, 0).rotateZ(-1).rotateY(r() * 6).translate(0, 0.35, 0), char),
  ]);
}

/** Reddish rock with metal in it: low lumps, with pale pieces that catch the eye. */
const vein = () =>
  merge([
    ...[[0, 0.1, 0, 0.3], [-0.26, 0.05, 0.16, 0.2], [0.25, 0.06, 0.12, 0.22], [0.1, 0.05, -0.27, 0.19]].map(([x, y, z, r], i) => tint(blob(r, 1, 0.75, 30 + i, 0.4).translate(x, y, z), palette.made.ore, palette.made.ore.clone().multiplyScalar(0.75))),
    ...[[0.08, 0.31, 0.12, 0.075], [-0.14, 0.23, 0.17, 0.06], [0.27, 0.2, 0.2, 0.065], [-0.05, 0.26, -0.17, 0.06], [0.17, 0.17, -0.3, 0.05]].map(([x, y, z, r], i) => tint(blob(r, 0, 1, 40 + i, 0.2).translate(x, y, z), palette.made.metal)),
  ]);
/** The colours of a tree in autumn: one above all, and the next. */
const turned = (k: number) => [plants.autumn[k], plants.autumn[k], plants.autumn[(k + 1) % plants.autumn.length]];
const rock = (seed: number, color: Color) => tint(blob(0.5, 1, 0.72, seed, 0.42).translate(0, 0.16, 0), color, color.clone().multiplyScalar(0.8));

let shared: { shape(kind: string): BufferGeometry; leaves(kind: string): BufferGeometry; material: MeshStandardMaterial; trees: MeshStandardMaterial; grain: MeshStandardMaterial; reeds: MeshStandardMaterial; foliage: MeshStandardMaterial; bushes: MeshStandardMaterial; twigs: MeshStandardMaterial } | undefined;

/** Every shape is made once, however often the plants are set anew. */
function store() {
  if (shared) return shared;
  const shapes: Record<string, () => BufferGeometry> = {
    pine0: () => pine(1, plants.pine[0]), pine1: () => pine(2, plants.pine[1]), pine2: () => pine(3, plants.pine[2]),
    spire0: () => spire(4, plants.tall[0]), spire1: () => spire(5, plants.tall[1]),
    crown0: () => crown(6), crown1: () => crown(7), fruits,
    fall0: () => crown(6, turned(0)), fall1: () => crown(7, turned(1)), fall2: () => crown(6, turned(2)),
    thin0: () => crown(6, turned(0), 0.66), thin1: () => crown(7, turned(1), 0.66), thin2: () => crown(6, turned(2), 0.66),
    bud0: () => crown(6, plants.bud, 0.62), bud1: () => crown(7, plants.bud, 0.62),
    bare0: () => merge(wood(6)), bare1: () => merge(wood(7)),
    bushFall0: () => bush(8, plants.autumnBush[0]), bushFall1: () => bush(11, plants.autumnBush[1]),
    twigs0: () => twigs(31), twigs1: () => twigs(32),
    bush0: () => bush(8, plants.bush[0]), bush1: () => bush(11, plants.bush[1]),
    berryBush: () => bush(14, plants.berryBush, 1.05), berries,
    roots: rosette, tuft, stump0: () => stump(26), stump1: () => stump(27), cut0: () => cutOff(41), cut1: () => cutOff(44), cut2: () => cutOff(47), snag0: () => snag(31), snag1: () => snag(33), snag2: () => snag(38), felled0: () => felled(34), felled1: () => felled(35),
    bankBush0: () => bush(41, palette.reeds.bush[0]), bankBush1: () => bush(44, palette.reeds.bush[1]),
    reed0: () => clump(61, palette.reeds.green), reed1: () => clump(62, palette.reeds.green), reed2: () => clump(63, palette.reeds.green), reed3: () => clump(67, palette.reeds.green),
    reedYoung0: () => clump(64, palette.reeds.young), reedYoung1: () => clump(65, palette.reeds.young), reedYoung2: () => clump(66, palette.reeds.young), reedYoung3: () => clump(68, palette.reeds.young),
    reedTurned0: () => clump(61, palette.reeds.turned), reedTurned1: () => clump(62, palette.reeds.turned), reedTurned2: () => clump(63, palette.reeds.turned), reedTurned3: () => clump(67, palette.reeds.turned),
    reedStraw0: () => clump(61, palette.reeds.straw, 0.5), reedStraw1: () => clump(62, palette.reeds.straw, 0.35), reedStraw2: () => clump(63, palette.reeds.straw, 0.7), reedStraw3: () => clump(67, palette.reeds.straw, 0.3),
    ...Object.fromEntries([0, 1].flatMap((i) => [0, 1, 2, 3, 4].flatMap((stage) => [[`grain${i}-${stage}`, () => wildGrain(17 + i, stage)], [`sown${i}-${stage}`, () => sownGrain(19 + 4 * i, stage)]]))),
    vein,
    pink0: () => patch("pink", 0), pink1: () => patch("pink", 1), pink2: () => patch("pink", 2),
    white0: () => patch("white", 0), white1: () => patch("white", 1), white2: () => patch("white", 2),
    rock0: () => rock(20, plants.rock[0]), rock1: () => rock(21, plants.rock[1]), rock2: () => rock(22, plants.rock[2]),
  };
  const made = new Map<string, BufferGeometry>();
  const shape = (kind: string) => {
    if (!made.has(kind)) made.set(kind, shapes[kind]());
    return made.get(kind)!;
  };
  const leafy = () => snowed(scorched(clouded(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, shadowSide: DoubleSide }))));
  // Thin blades, lit alike from both sides.
  const bladed = () => {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: DoubleSide });
    m.onBeforeCompile = (shader) => void (shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);"));
    m.customProgramCacheKey = () => "blades";
    return snowed(scorched(clouded(m)));
  };
  const sprouted = new Map<string, BufferGeometry>();
  const leaves = (kind: string) => {
    if (!sprouted.has(kind)) {
      const low = LOW.test(kind);
      const inside = low ? inTuft : /^(crown|fall)/.test(kind) ? inBall(1) : /^(thin|bud)/.test(kind) ? inBall(0.65) : kind.startsWith("pine") ? underSkirt : () => false;
      sprouted.set(kind, grow({ shape: shape(kind), needles: /^(pine|spire)/.test(kind), inside, seed: 40 + sprouted.size, fine: low ? 0.45 : 1, ...(/^(fall|thin|bushFall)/.test(kind) ? { bark: plants.trunk } : {}) }));
    }
    return sprouted.get(kind)!;
  };
  shared = { shape, leaves, material: leafy(), trees: seeThrough(asTree(leafy()), 2.8, 0.85), grain: swaying(leafy(), 0.8, 0.3), reeds: swaying(bladed(), 1, 0.38), foliage: seeThrough(asTree(snowed(scorched(clouded(leafMaterial())))), 2.8, 0.85), bushes: swaying(leafy(), 0.7, 0.05), twigs: swaying(snowed(scorched(clouded(leafMaterial()))), 0.7, 0.05) };
  return shared;
}

const LOW = /^(bush|berryBush|bankBush)/;
/** How far the top of a tree goes in a strong gust, in cells. */
const SWAY = 0.16;
/** Moves with the wind as trees do. */
export const asTree = <M extends Material>(material: M): M => swaying(material, 2.8, SWAY);

/** What a plant that loses its leaves looks like. `leaf`: how many there are where it stands, `own`: a number from 0 to 1 of its own,
 *  so that not all of them turn on the same day. */
export function dress(leaf: number, autumn: boolean, own: number): "full" | "turned" | "thin" | "bud" | "bare" {
  if (leaf >= 0.999) return "full";
  if (leaf <= 0.001) return "bare";
  const left = leaf + (own - 0.5) * 0.3;
  if (autumn) return left > 0.95 ? "full" : left > 0.5 ? "turned" : left > 0.15 ? "thin" : "bare";
  return left > 0.75 ? "full" : left > 0.25 ? "bud" : "bare";
}

interface Spot {
  x: number;
  y: number;
  size: number;
  turn: number;
  tall?: number;
  /** It lies on the slope instead of standing upright: tilted with it, and further in the steeper it is. */
  lies?: boolean;
}

/** Where in its cell a plant stands: not all of them in the middle. */
export const standing = (b: Pick<Block, "random">, x: number, y: number) => ({ x: x + 0.5 + (b.random(x, y, 101) - 0.5) * 0.6, y: y + 0.5 + (b.random(x, y, 102) - 0.5) * 0.6 });

/** How large a needle tree is there, 1 for a usual one, and how much taller than that. */
export const treeSize = (b: Pick<Block, "growth" | "random">, x: number, y: number) => ({ size: (0.4 + 0.6 * b.growth(x, y)) * (0.78 + b.random(x, y, 106) * 0.45), tall: 0.9 + b.random(x, y, 107) * 0.3 });

/** A tree that has sprouted from a stump begins as a small shoot beside it. As it grows, it takes the place of the stump. */
const SHOOT = 0.3; // so much of its growth
function sprouting(b: Block, x: number, y: number, at: { x: number; y: number }, { size, tall }: { size: number; tall: number }) {
  const young = b.felled(x, y) > 0 ? Math.max(0, 1 - b.growth(x, y) / SHOOT) : 0;
  return { x: at.x + 0.24 * young, y: at.y + 0.1 * young, size: size * (1 - 0.5 * young), tall };
}

/** The part of the plants that is only there from close up. */
export const LEAVES = "leaves";
/** There are thousands of leaves on a tree. They are kept in squares of so many cells, and those out of view aren't drawn. */
const PATCH = 32;

export const buildPlants = (...of: Parameters<typeof planting>): Group => finish(planting(...of));
/** The same, bit by bit. */
/** How far a rock of size 1 is sunk into the ground on a slope of 45 degrees, in cells, besides what it is on level ground. */
export const SUNK = 0.32;
/** How a rock lies on a slope: which way is up for it, and how far it is pushed into the ground that way. Level, it would stick out below; and the
 *  steeper it is, the deeper it has to sit, or it looks as if it were about to roll off. */
export function bedding(heightAt: (x: number, y: number) => number, x: number, y: number, size: number): { up: Vector3; sunk: number } {
  const r = 0.4 * size;
  const [dx, dy] = [(heightAt(x + r, y) - heightAt(x - r, y)) / (2 * r), (heightAt(x, y + r) - heightAt(x, y - r)) / (2 * r)];
  return { up: new Vector3(-dx, 1, -dy).normalize(), sunk: SUNK * size * Math.min(1.2, Math.hypot(dx, dy)) };
}

export function* planting(b: Block, land: Land, banks: Banks = { grass: 0, bushes: 0 }): Work<Group> {
  const spots = new Map<string, Spot[]>();
  const put = (kind: string, s: Spot) => void (spots.get(kind)?.push(s) ?? spots.set(kind, [s]));

  for (let y = 0; y < b.h; y++) {
    yield;
    for (let x = 0; x < b.w; x++) {
      if (b.wet(x, y)) continue;
      const r = (salt: number) => b.random(x, y, 100 + salt);
      const at = { ...standing(b, x, y), turn: r(3) * Math.PI * 2 };
      const grown = 0.4 + 0.6 * b.growth(x, y);
      const veg = b.veg(x, y);
      const built = b.built.has(`${x},${y}`);
      if (veg === Veg.TREE) {
        const light = b.patches(x, y, 7, 60) + r(4) * 0.35 > 0.98;
        put(light ? `spire${Math.floor(r(5) * 2)}` : `pine${Math.floor(r(5) * 3)}`, { ...at, ...sprouting(b, x, y, at, treeSize(b, x, y)) });
      } else if (veg === Veg.FRUIT_TREE) {
        const s = { ...at, ...sprouting(b, x, y, at, { size: grown * (0.95 + r(6) * 0.3), tall: 1 }) };
        const now = dress(b.leaf(x, y), b.autumn, r(10));
        const [two, three] = [Math.floor(r(5) * 2), Math.floor(r(11) * 3)];
        put(now === "full" ? `crown${two}` : now === "turned" ? `fall${three}` : now === "thin" ? `thin${three}` : `${now}${two}`, s);
        if (b.food(x, y) > 0.25 && now !== "bare") put("fruits", s);
      } else if (veg === Veg.BUSH) {
        const now = dress(b.leaf(x, y), b.autumn, r(10));
        put(`${now === "bare" ? "twigs" : now === "turned" || now === "thin" ? "bushFall" : "bush"}${Math.floor(r(5) * 2)}`, { ...at, size: grown * (0.8 + r(6) * 0.5) });
      } else if (veg === Veg.BERRY) {
        const s = { ...at, size: grown * (0.95 + r(6) * 0.3) };
        const now = dress(b.leaf(x, y), b.autumn, r(10));
        put(now === "bare" ? `twigs${Math.floor(r(5) * 2)}` : now === "turned" || now === "thin" ? "bushFall1" : "berryBush", s);
        if (b.food(x, y) > 0.15 && now !== "bare") put("berries", s);
      } else if (veg === Veg.GRAIN && b.tended.has(`${x},${y}`)) {
        put(`sown${Math.floor(r(5) * 2)}-${ripeness(b, x, y)}`, { x: x + 0.5, y: y + 0.5, turn: 0, size: 1, tall: 0.35 + 0.75 * b.growth(x, y) });
      } else if (veg === Veg.GRAIN) {
        put(`grain${Math.floor(r(5) * 2)}-${ripeness(b, x, y)}`, { ...at, x: x + 0.5, y: y + 0.5, size: 0.6 + 0.5 * b.growth(x, y) });
      } else if (veg === Veg.MUSHROOM || veg === Veg.TOADSTOOL) {
        // They come out of the ground small and are soon full-grown.
        put(`${veg === Veg.MUSHROOM ? "pink" : "white"}${Math.floor(r(5) * 3)}`, { x: x + 0.5, y: y + 0.5, turn: r(7) * 6.28, size: (0.25 + 0.75 * b.growth(x, y)) * (0.92 + r(6) * 0.2) });
      } else if (veg === Veg.ROOTS) {
        put("roots", { ...at, size: grown });
      } else if (veg === Veg.GRASS && !built && r(8) < 0.1) {
        put("tuft", { ...at, size: 0.8 + r(6) * 0.6 });
      }
      if (b.charred.has(`${x},${y}`)) put(`stump${Math.floor(r(5) * 2)}`, { ...at, size: 0.8 + r(6) * 0.5 });
      // It stays to be seen at the foot of a tree that has sprouted from it, as long as that is young.
      if (b.felled(x, y) > 0 && !built && ((veg !== Veg.TREE && veg !== Veg.FRUIT_TREE) || b.growth(x, y) < SHOOT)) put(`cut${Math.floor(r(5) * 3)}`, { ...at, size: 0.85 + r(6) * 0.4 });
      if (b.broken(x, y) > 0 && veg !== Veg.TREE && veg !== Veg.FRUIT_TREE) {
        put(`snag${Math.floor(r(5) * 3)}`, { ...at, size: 0.85 + r(6) * 0.4 });
        if (r(12) < 0.45) put(`felled${Math.floor(r(13) * 2)}`, { ...at, size: 0.85 + r(6) * 0.3 });
      }
      // Bare stone carries boulders; a few lie about elsewhere.
      if (veg === Veg.NONE && b.surface(x, y) === Mat.ORE && !b.wet(x, y)) {
        put("vein", { x: x + 0.5, y: y + 0.5, turn: r(7) * 6.28, size: 0.9 + r(6) * 0.25, lies: true });
        continue;
      }
      const stony = veg === Veg.NONE && b.surface(x, y) === Mat.STONE;
      if (!built && r(9) < (stony ? 0.4 : veg === Veg.GRASS ? 0.008 : 0)) put(`rock${Math.floor(r(5) * 3)}`, { ...at, size: 0.5 + r(6) ** 2 * 1.3, lies: true });
    }
  }

  for (const { kind, x, y, size, turn, own, shape } of along(b, land, banks)) {
    const now = dress(b.leaf(Math.min(b.w - 1, Math.floor(x)), Math.min(b.h - 1, Math.floor(y))), b.autumn, own);
    if (kind === "reed") {
      const [name, tall] = now === "full" ? ["reed", 1] : now === "bud" ? ["reedYoung", 0.6] : now === "bare" ? ["reedStraw", 0.8] : ["reedTurned", 0.95];
      put(`${name}${Math.floor(shape * 4)}`, { x, y, turn, size: size * 0.95, tall });
    } else put(now === "bare" ? `twigs${Math.floor(shape * 2)}` : now === "turned" || now === "thin" ? `bushFall${Math.floor(shape * 2)}` : `bankBush${Math.floor(shape * 2)}`, { x, y, turn, size: size * (now === "bud" ? 0.4 : 0.5) });
  }

  for (const { x, y, size, turn, kind } of boulders(b)) put(`rock${kind}`, { x, y, size, turn });

  const { shape, leaves, material, trees, grain: stalks, reeds, foliage, bushes, twigs: small } = store();
  const group = new Group();
  const foliageOf = new Group();
  foliageOf.name = LEAVES;
  group.add(foliageOf);
  const patch = (s: Spot) => Math.floor(s.y / PATCH) * Math.ceil(b.w / PATCH) + Math.floor(s.x / PATCH);
  const [pose, tilt] = [new Object3D(), new Quaternion()];
  for (const [kind, list] of spots) {
    yield;
    const leafy = /^(pine|spire|crown|fall|thin|bud)/.test(kind) || LOW.test(kind);
    if (leafy) list.sort((p, q) => patch(p) - patch(q));
    const mesh = new InstancedMesh(shape(kind), TREES.test(kind) ? trees : /^(grain|sown|tuft)/.test(kind) ? stalks : kind.startsWith("reed") ? reeds : LOW.test(kind) || kind === "berries" || kind.startsWith("twigs") ? bushes : material, list.length);
    for (const [i, s] of list.entries()) {
      if (i % 128 === 127) yield;
      pose.position.set(s.x - b.w / 2, land.heightAt(s.x, s.y) - 0.04, s.y - b.h / 2);
      pose.rotation.set(0, s.turn, 0);
      if (s.lies) {
        const { up, sunk } = bedding(land.heightAt, s.x, s.y, s.size);
        pose.quaternion.premultiply(tilt.setFromUnitVectors(UP, up));
        pose.position.addScaledVector(up, -sunk);
      }
      pose.scale.set(s.size, s.size * (s.tall ?? 1), s.size);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    }
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = kind;
    group.add(mesh);
    if (!leafy) continue;
    for (let from = 0, to = 0; from < list.length; from = to) {
      while (to < list.length && patch(list[to]) === patch(list[from])) to++;
      const on = new InstancedMesh(leaves(kind), LOW.test(kind) ? small : foliage, 0);
      on.instanceMatrix = new InstancedBufferAttribute((mesh.instanceMatrix.array as Float32Array).slice(from * 16, to * 16), 16);
      on.count = to - from;
      on.receiveShadow = true;
      on.name = `leaves of ${kind}`;
      on.computeBoundingSphere();
      on.boundingSphere!.radius += 1; // they stick out, and sway
      foliageOf.add(on);
    }
  }
  return group;
}

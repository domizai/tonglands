/** The monster: half bear, half gorilla, with the skull and the antlers of a stag. It walks on the fists of its long, strong arms, while
 *  its short hind legs are nearly starved. It has joints, and puts its fists and feet where it wants them; elbows and knees follow.
 *
 *  Measured in cells. Its fur is drawn twice: as fine hairs that aren't there (fur.ts), and over them as tufts of thin strands that are,
 *  each a small fan from one root, bent like blades of grass. */

import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Group, IcosahedronGeometry, type Material, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { darkness, hard } from "./beasts";
import { bright } from "./creature";
import { coatValues, comb, type Fur, groom } from "./fur";
import { around, PACE, type Stance, type Strike, striking, STRIKES } from "./strikes";
import { Trails } from "./trails";
import { cone, merge, rolls, soften, tint } from "./shapes";

const c = (hex: string) => new Color(hex);
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
type Side = 1 | -1;
const SIDES = [-1, 1] as const;

const FUR = c("#3b453d");
const DARK = c("#232a29");
const LIGHT = c("#5d6a55");
const SKIN = c("#1f2221");
const BONE = c("#d3c6a4");
const OLD = BONE.clone().multiplyScalar(0.62);
export const TOOTH = BONE.clone().lerp(c("#fff8e8"), 0.35);
const HORN = c("#33352c");
const TIP = c("#7f7f66");
const EYES = c("#ff5a36");
/** What is left of the light of its eyes, just before it goes out. */
const EMBER = c("#a3122a");
const INK = c("#120d10");
const THROAT = c("#5a1f22");

/** Its tufts. */
export interface Pelage {
  /** How many of them grow on a surface as large as a cell. */
  many: number;
  /** How long and how thick a strand is, in cells. */
  long: number;
  thick: number;
  /** How far they stand off, 0 lying flat to 1. */
  lift: number;
  /** How much longer they are on its neck and shoulders, and where they hang from its arms. */
  wild: number;
}
export interface Look {
  /** How long its snout is, 1 being that of a stag. */
  nose: number;
  /** How thin its trunk and its arms are, and its legs: 0 all muscle, 1 skin and bone. */
  upper: number;
  legs: number;
  hair: Pelage;
}
/** What it looks like: fur like tall grass. */
export const STAG: Look = { nose: 0.5, upper: 0.2, legs: 0.8, hair: { many: 157, long: 0.42, thick: 0.04, lift: 0.5, wild: 1.4 } };

/** The lengths of its bones. */
const ARM = [1.02, 1.0] as const;
const LEG = [0.5, 0.46] as const;
const HIP = 0.96;
const LEAN = 0.42;
/** On the trunk, which turns about the hips. */
const NECK = v(0, 1.6, 0.74);
const HEAD = 1.42;
/** Where its joints are to the side: the thinner, the closer. */
const stance = ({ upper, legs }: Look) => ({
  shoulder: v(MathUtils.lerp(0.98, 0.7, upper), 1.3, 0.04), hand: v(MathUtils.lerp(1.42, 1.12, upper), 0.2, 0.9), hip: MathUtils.lerp(0.4, 0.27, legs), foot: v(MathUtils.lerp(0.52, 0.42, legs), 0.12, -0.2),
});

// ---------- the parts ----------

/** Not hairy. */
const bald = (g: BufferGeometry) => g.setAttribute("fuzz", new BufferAttribute(new Float32Array(g.getAttribute("position").count * 3), 3));
/** Something with hard edges. */
const solid = (g: BufferGeometry, color: Color, low?: Color) => bald(hard(tint(g, color, low)));
const mirrored = (f: (s: Side) => BufferGeometry[]) => SIDES.flatMap(f);

/** A round piece of a body with fur on it, around an upright axis. */
function flesh([rx, ry, rz]: [number, number, number], [x, y, z]: [number, number, number], fur = FUR, dark = DARK): BufferGeometry {
  const r = (rx + rz) / 2;
  return comb(soften(tint(new IcosahedronGeometry(1, 3).scale(rx, ry, rz), fur, dark)), r, (out, up) => Math.atan2(up / ry, out / r) * ry).translate(x, y, z);
}

/** A bone along the z axis from cross-sections: how far ahead, how high its middle is, half its width and half its height. */
function carved(rings: [z: number, y: number, w: number, h: number][], sides = 8): BufferGeometry {
  const at: number[] = [];
  const round = (i: number, [z, y, w, h]: number[]) => {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.8 * w, y + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.8 * h, z];
  };
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) {
    const [a, b, d, e] = [round(i, rings[k]), round(i + 1, rings[k]), round(i + 1, rings[k + 1]), round(i, rings[k + 1])];
    at.push(...a, ...b, ...d, ...a, ...d, ...e);
  }
  for (const [ring, way] of [[rings[0], -1], [rings.at(-1)!, 1]] as const) for (let i = 1; i + 1 < sides; i++) {
    const [a, b, d] = [round(0, ring), round(i, ring), round(i + 1, ring)];
    at.push(...a, ...(way > 0 ? b : d), ...(way > 0 ? d : b));
  }
  const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.computeVertexNormals();
  return g;
}

/** A horn, a claw or a rib through some points, getting thinner towards its tip and changing colour. */
export function horn(points: Vector3[], thick: number, from: Color, to = from, sides = 5, thin = 0.06): BufferGeometry {
  const curve = new CatmullRomCurve3(points);
  const n = Math.max(3, points.length * 2);
  const { normals, binormals } = curve.computeFrenetFrames(n);
  const rings = Array.from({ length: n + 1 }, (_, k) => {
    const p = curve.getPointAt(k / n);
    const r = thick * MathUtils.lerp(1, thin, (k / n) ** 1.2);
    return Array.from({ length: sides }, (_, i) => p.clone().addScaledVector(normals[k], Math.cos((i / sides) * Math.PI * 2) * r).addScaledVector(binormals[k], Math.sin((i / sides) * Math.PI * 2) * r));
  });
  const [at, colors]: [number[], number[]] = [[], []];
  for (let k = 0; k < n; k++) for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    for (const p of [rings[k][i], rings[k][j], rings[k + 1][j], rings[k][i], rings[k + 1][j], rings[k + 1][i]]) at.push(p.x, p.y, p.z);
    const tone = from.clone().lerp(to, (k / (n - 1)) ** 1.5);
    for (let q = 0; q < 6; q++) colors.push(tone.r, tone.g, tone.b);
  }
  const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.computeVertexNormals();
  return bald(hard(g));
}
/** So many strands grow from one root: how far each leans to the side, and how long it is. */
const FAN: [lean: number, long: number][] = [[-0.5, 0.72], [-0.2, 0.94], [0.06, 1.1], [0.3, 0.88], [0.58, 0.7]];

/** Tufts of thin strands on a surface. `down`, `back`: which way they lie; `not`: where none grow. Mixed, so that any number of them from
 *  the first on is spread evenly. */
export function strands(on: BufferGeometry, how: Pelage, down: number, back: number, longer = 1, not: (p: Vector3) => boolean = () => false): BufferGeometry {
  const roll = rolls(77);
  const [at, soft] = [on.getAttribute("position"), on.getAttribute("soft")];
  const [a, b, d, sa, sb, sd] = Array.from({ length: 6 }, () => new Vector3());
  const tufts: { order: number; position: number[]; soft: number[]; color: number[] }[] = [];
  for (let f = 0; f < at.count; f += 3) {
    [a, b, d].forEach((q, k) => q.fromBufferAttribute(at, f + k));
    [sa, sb, sd].forEach((q, k) => q.fromBufferAttribute(soft, f + k));
    const exact = (b.clone().sub(a).cross(d.clone().sub(a)).length() / 2) * how.many;
    const n = Math.floor(exact) + (roll() < exact % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      let [u, w] = [roll(), roll()];
      if (u + w > 1) [u, w] = [1 - u, 1 - w];
      const root = a.clone().multiplyScalar(1 - u - w).addScaledVector(b, u).addScaledVector(d, w);
      if (not(root)) continue;
      const up = sa.clone().multiplyScalar(1 - u - w).addScaledVector(sb, u).addScaledVector(sd, w).normalize();
      // Along the skin, all of them roughly the same way, as if combed by hand.
      const way = v((roll() - 0.5) * 0.7, -down + (roll() - 0.5) * 0.5, -back);
      way.addScaledVector(up, -way.dot(up));
      if (way.lengthSq() < 1e-4) continue;
      way.normalize();
      const side = new Vector3().crossVectors(up, way);
      const size = how.long * longer * (0.65 + 0.7 * roll());
      const light = roll();
      const tone = (light < 0.55 ? FUR : light < 0.8 ? DARK : LIGHT).clone().multiplyScalar(0.9 + 0.3 * roll());
      const tuft: (typeof tufts)[number] = { order: roll(), position: [], soft: [], color: [] };
      for (const [lean, long] of FAN) {
        const l = size * long * (0.85 + 0.3 * roll());
        const bent = lean + (roll() - 0.5) * 0.3;
        const thick = how.thick * (0.8 + 0.4 * roll());
        const from = root.clone().addScaledVector(side, lean * thick * 2.5);
        // It rises first and then bends over.
        const middle = from.clone().addScaledVector(way, l * 0.5).addScaledVector(side, bent * l * 0.32).addScaledVector(up, how.lift * l * 0.46);
        const tip = from.clone().addScaledVector(way, l * 0.98).addScaledVector(side, bent * l * 0.8).addScaledVector(up, how.lift * l * 0.5);
        const [l1, r1] = [from.clone().addScaledVector(side, -thick), from.clone().addScaledVector(side, thick)];
        const [l2, r2] = [middle.clone().addScaledVector(side, -thick * 0.72), middle.clone().addScaledVector(side, thick * 0.72)];
        const shine = up.clone().addScaledVector(side, bent * 0.5).normalize();
        for (const [p, how_light] of [[l1, 0.62], [r1, 0.62], [r2, 1], [l1, 0.62], [r2, 1], [l2, 1], [l2, 1], [r2, 1], [tip, 1.5]] as const) {
          tuft.position.push(p.x, p.y, p.z);
          tuft.soft.push(shine.x, shine.y, shine.z);
          tuft.color.push(tone.r * how_light, tone.g * how_light, tone.b * how_light);
        }
      }
      tufts.push(tuft);
    }
  }
  tufts.sort((p, q) => p.order - q.order);
  const g = new BufferGeometry();
  const all = (key: "position" | "soft" | "color") => new BufferAttribute(Float32Array.from(tufts.flatMap((t) => t[key])), 3);
  g.setAttribute("position", all("position")).setAttribute("color", all("color")).setAttribute("soft", all("soft"));
  g.setAttribute("normal", g.getAttribute("soft").clone());
  return bald(g);
}

/** Ribs around an upright egg: `r` its half width, height and depth. Each goes around the side, sinks towards the front, and ends at the
 *  breastbone. */
function ribcage([rx, ry, rz]: [number, number, number], y0: number, z0: number, bone: Color, thick: number, many = 6): BufferGeometry[] {
  const shade = bone.clone().multiplyScalar(0.6);
  const egg = (y: number) => Math.sqrt(Math.max(0, 1 - ((y - y0) / ry) ** 2));
  return [
    ...mirrored((s) => Array.from({ length: many }, (_, i) => {
      const y = y0 + ry * 0.62 - (i * ry * 1.28) / many;
      const at = (a: number, drop: number) => v(s * Math.sin(a) * rx * egg(y - drop), y - drop, z0 - Math.cos(a) * rz * egg(y - drop));
      return horn([at(0.35, 0), at(0.95, 0.05), at(1.6, 0.14), at(2.2, 0.2), at(2.75, 0.15 - i * 0.012)], thick, bone, shade, 5, 0.75);
    })),
    horn([v(0, y0 + ry * 0.5, z0 + rz * 0.84), v(0, y0 + 0.05, z0 + rz * 1.02), v(0, y0 - ry * 0.42, z0 + rz * 0.92)], thick * 1.1, bone, shade, 5, 0.6),
  ];
}

const antlers = () => mirrored((s) => {
  const beam = [v(s * 0.12, 0.16, 0.01), v(s * 0.42, 0.55, -0.2), v(s * 0.78, 0.86, -0.18), v(s * 0.88, 1.3, 0.02), v(s * 0.72, 1.62, 0.2)];
  const tine = (from: Vector3, by: Vector3, thick = 0.045) => horn([from, from.clone().addScaledVector(by, 0.55).add(v(0, 0.02, 0.04)), from.clone().add(by)], thick, HORN, TIP, 4);
  return [
    horn(beam, 0.085, HORN, TIP),
    tine(v(s * 0.22, 0.32, -0.08), v(s * 0.06, 0.26, 0.36)), tine(v(s * 0.46, 0.58, -0.2), v(-s * 0.1, 0.42, 0.16)), tine(v(s * 0.74, 0.82, -0.18), v(s * 0.36, 0.22, 0.1)),
    tine(v(s * 0.84, 1.02, -0.12), v(-s * 0.26, 0.36, 0.04)), tine(v(s * 0.88, 1.26, 0), v(s * 0.26, 0.26, -0.04), 0.036),
  ];
});

// Bone of one piece: a shape that is told by how far a place is from its surface, less than 0 inside, so that ridges run into it and
// hollows are cut out of it without a seam.

type Field = (p: Vector3) => number;
/** Both as one, flowing into each other over a width of `k`. */
const join = (a: number, b: number, k: number) => Math.min(a, b) - Math.max(0, k - Math.abs(a - b)) ** 2 / (4 * k);
/** The first without the second. */
const without = (a: number, b: number, k: number) => -join(-a, b, k);
const ball = (at: Vector3, r: number): Field => (p) => p.distanceTo(at) - r;
/** A ridge along some points, `from` thick at its start and `to` at its end. */
function ridge(points: Vector3[], from: number, to: number): Field {
  const [way, off] = [new Vector3(), new Vector3()];
  return (p) => {
    let least = Infinity;
    for (let i = 0; i + 1 < points.length; i++) {
      way.subVectors(points[i + 1], points[i]);
      const t = MathUtils.clamp(off.subVectors(p, points[i]).dot(way) / way.lengthSq(), 0, 1);
      least = Math.min(least, off.addScaledVector(way, -t).length() - MathUtils.lerp(from, to, (i + t) / (points.length - 1)));
    }
    return least;
  };
}
/** The skin of such a shape: a net of even facets, `fine` wide, over every cell of a grid the surface passes through. The grid is the same
 *  on both sides of the middle, x = 0. */
function skinned(shape: Field, from: Vector3, to: Vector3, fine: number, color: (p: Vector3) => Color): BufferGeometry {
  const n = [Math.ceil(to.x / fine) * 2, Math.ceil((to.y - from.y) / fine), Math.ceil((to.z - from.z) / fine)];
  const place = (i: number, j: number, k: number) => v((i - n[0] / 2) * fine, from.y + j * fine, from.z + k * fine);
  const index = (i: number, j: number, k: number) => i + (n[0] + 1) * (j + (n[1] + 1) * k);
  const far = new Float32Array((n[0] + 1) * (n[1] + 1) * (n[2] + 1));
  const each = (more: number, f: (i: number, j: number, k: number) => void) => {
    for (let k = 0; k < n[2] + more; k++) for (let j = 0; j < n[1] + more; j++) for (let i = 0; i < n[0] + more; i++) f(i, j, k);
  };
  each(1, (i, j, k) => (far[index(i, j, k)] = shape(place(i, j, k))));
  // One corner of the net in each of these cells, drawn onto the surface.
  const corners = new Map<number, Vector3>();
  const [slope, h] = [new Vector3(), 1e-3];
  each(0, (i, j, k) => {
    const sum = v(0, 0, 0);
    let crossed = 0;
    for (const axis of [0, 1, 2]) for (const [s, t] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      const at = [[i, j + s, k + t], [i + s, j, k + t], [i + s, j + t, k]][axis] as [number, number, number];
      const on = at.map((q, d) => q + Number(d === axis)) as [number, number, number];
      const [a, b] = [far[index(...at)], far[index(...on)]];
      if (a < 0 === b < 0) continue;
      sum.add(place(...at).lerp(place(...on), a / (a - b)));
      crossed++;
    }
    if (!crossed) return;
    const p = sum.divideScalar(crossed);
    for (let turn = 0; turn < 3; turn++) {
      const d = shape(p);
      slope.set(shape(p.clone().setX(p.x + h)) - d, shape(p.clone().setY(p.y + h)) - d, shape(p.clone().setZ(p.z + h)) - d).divideScalar(h);
      p.addScaledVector(slope, -MathUtils.clamp(d / Math.max(0.2, slope.lengthSq()), -fine / 3, fine / 3));
    }
    corners.set(index(i, j, k), p);
  });
  const at: Vector3[] = [];
  each(0, (i, j, k) => {
    const inside = far[index(i, j, k)] < 0;
    for (const axis of [0, 1, 2]) {
      const c = [i, j, k];
      const [s, t] = [(axis + 1) % 3, (axis + 2) % 3];
      const on = c.map((q, d) => q + Number(d === axis)) as [number, number, number];
      if (!c[s] || !c[t] || far[index(...on)] < 0 === inside) continue;
      const cell = (ds: number, dt: number) => corners.get(index(...(c.map((q, d) => q - (d === s ? ds : d === t ? dt : 0)) as [number, number, number])))!;
      const [a, b, d, e] = inside ? [cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)] : [cell(1, 1), cell(1, 0), cell(0, 0), cell(0, 1)];
      // Along the shorter diagonal: it follows ridges and hollows.
      if (a.distanceTo(d) < b.distanceTo(e)) at.push(a, b, d, a, d, e);
      else at.push(a, b, e, b, d, e);
    }
  });
  const g = new BufferGeometry().setAttribute("position", new BufferAttribute(Float32Array.from(at.flatMap((q) => q.toArray())), 3));
  g.setAttribute("color", new BufferAttribute(Float32Array.from(at.flatMap((q) => color(q).toArray())), 3));
  g.computeVertexNormals();
  return bald(soften(g));
}

type Ring = [z: number, y: number, w: number, h: number];
/** The cross-section of a bone at a place along it. */
function section(rings: Ring[], z: number): { y: number; w: number; h: number } {
  const i = Math.max(1, rings.findIndex((r) => r[0] >= z));
  const [a, b] = [rings[i - 1], rings[i]];
  const t = MathUtils.clamp((z - a[0]) / (b[0] - a[0]), 0, 1);
  return { y: MathUtils.lerp(a[1], b[1], t), w: MathUtils.lerp(a[2], b[2], t), h: MathUtils.lerp(a[3], b[3], t) };
}
const JAW = v(0, -0.15, -0.02); // where it hinges
const EYE = { x: 0.235, y: 0.08, z: 0.16, size: 0.1 };
/** Of its two eyes, the light in the hollow. */
const GLOW = SIDES.map((s) => v(s * (EYE.x + EYE.size * 0.05), EYE.y - EYE.size * 0.05, EYE.z + EYE.size * 0.5));
const GLOWS = EYE.size * 0.42;

/** A shorter snout: everything in front of the eyes moves closer to them. */
const shorter = (nose: number) => (z: number) => (z > 0.26 ? 0.26 + (z - 0.26) * nose : z);
const upperJaw = (nose: number) => ([[-0.34, 0.04, 0.16, 0.16], [-0.16, 0.08, 0.27, 0.25], [0.08, 0.07, 0.29, 0.23], [0.26, 0.02, 0.21, 0.17], [0.6, -0.04, 0.13, 0.11], [0.92, -0.08, 0.105, 0.075]] as Ring[]).map(([z, ...r]): Ring => [shorter(nose)(z), ...r]);

/** The upper skull, all of one bone: brows that fall towards the nose, so that it looks angry without a face, the arches of its cheeks
 *  and the stubs its antlers grow from belong to it, and its eyes, its nose and the roof of its mouth are hollows in it. */
export function cranium(nose: number): BufferGeometry {
  const [top, near] = [upperJaw(nose), shorter(nose)];
  const { x, y, z, size } = EYE;
  const [start, end] = [top[0][0], top.at(-1)![0]];
  const box: Field = (p) => {
    const { y: my, w, h } = section(top, p.z);
    const d = ((Math.abs(p.x / w) ** 2.4 + Math.abs((p.y - my) / h) ** 2.4) ** (1 / 2.4) - 1) * Math.min(w, h);
    return without(d, Math.min(end - p.z, p.z - start), 0.07);
  };
  const brow = ridge([v(x + 0.1, y + 0.16, z - 0.08), v(x + 0.05, y + 0.125, z + 0.06), v(x - 0.1, y + 0.035, z + 0.13)], 0.055, 0.032);
  const cheek = ridge([v(x - 0.06, y - 0.13, z + 0.2), v(x + 0.05, y - 0.155, z + 0.07), v(x + 0.1, y - 0.13, z - 0.1), v(x + 0.02, y - 0.08, z - 0.32)], 0.04, 0.036);
  // What lies between them, so that its eyes are holes in bone and not gaps between ridges.
  const orbit = ridge([v(0.12, y + 0.02, z - 0.02), v(x + 0.015, y + 0.01, z - 0.02)], 0.17, 0.135);
  // Behind the eye, from the brow down to the cheek.
  const post = ridge([v(x + 0.1, y + 0.13, z - 0.1), v(x + 0.1, y - 0.12, z - 0.1)], 0.04, 0.034);
  const stub = ridge([v(0.1, 0.12, 0), v(0.2, 0.26, -0.05)], 0.12, 0.095);
  const eye = ridge([v(x + 0.01, y, z + 0.05), v(x + 0.09, y - 0.01, z + 0.07)], size, size * 1.05);
  // Behind the bar, where the muscles of its jaw would be.
  const temple = ball(v(x + 0.14, y + 0.01, z - 0.24), 0.13);
  const nostril = ridge([v(0.03, 0.02, near(0.7)), v(0.043, -0.05, end + 0.01)], 0.015, 0.034);
  const palate = ridge([v(0, -0.18, 0.04), v(0, -0.175, 0.26), v(0, -0.165, end - 0.13)], 0.13, 0.06);
  const q = new Vector3();
  const half = (f: Field): Field => (p) => f(q.set(Math.abs(p.x), p.y, p.z));
  const whole = half((p) => [orbit, cheek, post, stub].reduce((d, part) => join(d, part(p), 0.05), box(p)));
  const holes = half((p) => Math.min(eye(p), nostril(p), palate(p)));
  const [dents, brows] = [half(temple), half(brow)];
  // The brows come last: they hang over its eyes.
  return skinned((p) => join(without(without(whole(p), dents(p), 0.05), holes(p), 0.015), brows(p), 0.04), v(0, -0.3, start - 0.05), v(0.45, 0.45, end + 0.05), 0.026, (p) =>
    BONE.clone().lerp(OLD, 1 - MathUtils.smoothstep(p.y, -0.16, 0.3)).lerp(INK, (1 - MathUtils.smoothstep(holes(p), 0.002, 0.016)) * MathUtils.smoothstep(brows(p), 0, 0.012)));
}

type Skull = Record<"head" | "jaw" | "eyes", BufferGeometry>;
const skulls = new Map<number, Skull>();
/** Those with the same nose have the same skull. */
const skullOf = (nose: number): Skull => skulls.get(nose) ?? (skulls.set(nose, skull(nose)), skulls.get(nose)!);
function skull(nose: number): Skull {
  const [top, near] = [upperJaw(nose), shorter(nose)];
  const low = ([[-0.02, 0, 0.2, 0.06], [0.4, -0.02, 0.12, 0.05], [0.88, 0.02, 0.08, 0.035]] as Ring[]).map(([z, ...r]): Ring => [near(z), ...r]);
  // Its fangs stand well behind the tip of its snout, the lower ones in front of the upper ones, and the others from there back to its cheeks.
  const [fang, back] = [near(0.62), 0.16];
  const count = Math.max(4, Math.round(6 * (0.4 + 0.6 * nose)));
  const along = (i: number) => back + ((fang - 0.055 - back) * i) / (count - 1);
  /** A tooth in the edge of a jaw, `out` from its middle, 1 being its side, with its root in the bone. */
  const tooth = (jaw: Ring[], k: Side, out: number, z: number, high: number, up: boolean) => {
    const { y, w, h } = section(jaw, z);
    const [way, root] = [up ? 1 : -1, 0.025];
    const edge = y + way * h * (1 - out ** 2.4) ** (1 / 2.4);
    return solid(cone(0.03 + high * 0.09, high + root, 4).rotateX(up ? 0 : Math.PI).translate(k * w * out, edge + way * (high / 2 - root / 2), z), TOOTH);
  };
  const head = merge([
    cranium(nose),
    ...mirrored((k) => [
      ...Array.from({ length: count }, (_, i) => tooth(top, k, 0.76, along(i), 0.1 * (0.8 + (0.4 * ((i * 7) % 3)) / 2), false)),
      tooth(top, k, 0.68, fang, 0.2, false),
    ]),
    ...antlers(),
  ]);
  const jaw = merge([
    solid(carved(low), BONE.clone().multiplyScalar(0.9), OLD),
    solid(carved(low.map(([z, y, w, h]) => [z * 0.96 + 0.01, y + h * 0.75, w * 0.72, h * 0.4])), THROAT),
    ...mirrored((k) => [
      ...Array.from({ length: count }, (_, i) => tooth(low, k, 0.8, along(i) - JAW.z + 0.02, 0.08, true)),
      tooth(low, k, 0.74, fang - JAW.z + 0.045, 0.15, true),
    ]),
    // Its tongue, wide and flat, stays in its mouth.
    horn([v(0, 0.09, 0.04), v(0, 0.13, 0.18), v(0, 0.13, near(0.44)), v(0, 0.11, near(0.66))], 0.07, c("#5a2226"), c("#8c3a3c"), 6, 0.45).scale(1, 0.5, 1),
  ]);
  const eyes = merge(GLOW.map(({ x, y, z }) => tint(new IcosahedronGeometry(GLOWS, 1).translate(x, y, z), EYES)));
  return { head, jaw, eyes };
}

interface Piece {
  skin: BufferGeometry;
  /** Tufts, which can be left out. */
  tufts?: BufferGeometry;
}
export type Built = Record<"trunk" | "head" | "upper" | "lower" | "thigh" | "shin", Piece> & Record<"jaw" | "eyes" | "hand" | "foot", BufferGeometry>;

function build({ nose, upper: thin, legs, hair }: Look): Built {
  /** From the strong to the starved. */
  const less = (from: number, to: number, t = thin) => MathUtils.lerp(from, to, t);
  const b = 0.94; // a little slimmer than a bear
  const grow = (g: BufferGeometry, down: number, back: number, longer = 1, not?: (p: Vector3) => boolean) => strands(g, hair, down, back, longer, not);
  const wild = hair.wild;

  // The flesh of its chest sinks in between the ribs, which stay where they are: first they show under the skin, then they lie bare.
  const cage: [number, number, number] = [less(0.86, 0.68) * b, 0.76, less(0.68, 0.6)];
  const [sunk, hollow] = [MathUtils.smoothstep(thin, 0, 0.5), MathUtils.smoothstep(thin, 0.45, 1)];
  const breast = [b, 0.8, 0.74].map((r, i) => MathUtils.lerp(MathUtils.lerp(r, cage[i] * 0.99, sunk), cage[i] * 0.82, hollow)) as [number, number, number];
  const lungs = flesh(breast, [0, 1.06, 0.04], FUR.clone().lerp(c("#17110f"), hollow), DARK.clone().lerp(c("#0f0b0b"), hollow));
  const chest = hollow > 0.3 ? bald(lungs) : lungs;
  const rib = c("#8e8f80").lerp(FUR, 0.45).lerp(BONE, hollow);
  const cape = flesh([less(0.8, 0.6) * b, less(0.42, 0.3), less(0.52, 0.42)], [0, 1.5, -0.1]);
  const belly = flesh([less(0.66, 0.21) * b, less(0.64, 0.5), less(0.56, 0.2)], [0, less(0.4, 0.26), less(0, -0.06)]);
  const neck = flesh([less(0.48, 0.27), 0.46, less(0.52, 0.36)], [0, 1.52, 0.34]);
  // Where the strong trunk meets the thin legs.
  const middle = (thin + legs) / 2;
  const pelvis = flesh([less(0.5, 0.36, middle), 0.3, less(0.44, 0.28, middle)], [0, 0, -0.02]);
  const mounds = SIDES.map((s) => flesh([less(0.5, 0.27), less(0.46, 0.29), less(0.5, 0.29)], [s * less(0.74, 0.62) * b, 1.32, 0]));
  const backbone = thin > 0.5 ? Array.from({ length: 7 }, (_, i) => solid(new IcosahedronGeometry(1, 0).scale(0.07, 0.055, 0.085).translate(0, 0.02 + i * 0.09, -less(0.4, 0.22) - i * 0.03), rib)) : [];
  // Down its back, from the neck.
  const spine = Array.from({ length: 6 }, (_, i) => {
    const a = 1.25 - (i / 5) * 1.75;
    const [at, way, high] = [v(0, 1.06 + Math.sin(a) * 0.8, 0.04 - Math.cos(a) * (Math.max(breast[2], cage[2]) + 0.02)), v(0, Math.sin(a) * 0.8 + 0.35, -Math.cos(a)).normalize(), 0.12 + 0.27 * (1 - Math.abs(i / 6 - 0.3) * 0.7)];
    return horn([at, at.clone().addScaledVector(way, high * 0.55).add(v(0, high * 0.06, 0)), at.clone().addScaledVector(way, high)], 0.06 + high * 0.15, HORN, TIP, 4);
  });

  const upper = flesh([less(0.36, 0.17), less(0.64, 0.58), less(0.38, 0.19)], [0, -0.46, 0]);
  const lower = flesh([less(0.42, 0.18), less(0.64, 0.58), less(0.45, 0.2)], [0, -0.44, 0.02]);
  const thigh = flesh([less(0.38, 0.22, legs), less(0.46, 0.38, legs), less(0.42, 0.26, legs)], [0, -0.22, 0.02]);
  const shin = flesh([less(0.24, 0.14, legs), 0.36, less(0.26, 0.16, legs)], [0, -0.2, 0]);
  // Elbows and knees stand out on thin limbs.
  const joint = (r: number, y: number, t: number) => (t > 0.3 ? [flesh([r, r, r], [0, y, 0])] : []);
  const [paw, sole] = [less(1, 0.82), less(1, 0.82, legs)];
  const claw = (x: number, z: number, high = 0.26) => horn([v(x, 0, z), v(x * 1.08, 0.03, z + high * 0.55), v(x * 1.1, -0.1, z + high)], 0.055, HORN, TIP, 4);
  const { head, jaw, eyes } = skullOf(nose);
  return {
    jaw, eyes,
    trunk: {
      skin: merge([chest, belly, neck, cape, pelvis, ...mounds, ...(thin > 0.12 ? ribcage(cage, 1.06, 0.04, rib, less(0.03, 0.055)) : []), ...backbone, ...spine]),
      tufts: merge([
        ...(hollow > 0.3 ? [] : [grow(chest, 0.9, 0.8)]), grow(belly, 1, 0.3), grow(pelvis, 1.1, 0.3), grow(cape, 0.9, 0.8, wild), grow(neck, 0.8, 0.7, wild), ...mounds.map((m) => grow(m, 1, 0.45, less(wild, 1))),
      ]),
    },
    // Around the skull, a mane.
    head: { skin: head, tufts: grow(flesh([0.34, 0.32, 0.25], [0, 0, -0.32]), 0.25, 1, wild * 0.8) },
    upper: { skin: merge([upper, ...joint(less(0.3, 0.19), -ARM[0], thin)]), tufts: grow(upper, 1.2, 0.3) },
    // What hangs from its forearms is longer behind.
    lower: { skin: lower, tufts: merge([grow(lower, 1.3, 0.35), grow(lower, 1.2, 0.9, wild * 1.15, (p) => p.z > -0.12 || p.y < -0.75)]) },
    // A fist: the back of the hand up, the knuckles in front, claws bent under.
    hand: merge([solid(new IcosahedronGeometry(1, 1).scale(0.3, 0.2, 0.3).translate(0, 0, 0.02), SKIN), ...[-0.2, -0.07, 0.07, 0.2].map((x) => solid(new IcosahedronGeometry(0.105, 1).translate(x, -0.03, 0.24), SKIN)), ...[-0.21, -0.07, 0.07, 0.21].map((x) => claw(x, 0.3))]).scale(paw, paw, paw),
    thigh: { skin: merge([thigh, ...joint(less(0.26, 0.17, legs), -LEG[0], legs)]), tufts: grow(thigh, 1.2, 0.3, less(1, 0.5, legs)) },
    shin: { skin: shin, tufts: grow(shin, 1.2, 0.2, less(0.8, 0.4, legs)) },
    foot: merge([solid(new IcosahedronGeometry(1, 1).scale(0.24, 0.13, 0.36).translate(0, 0, 0.12), SKIN), ...[-0.15, 0, 0.15].map((x) => claw(x, 0.38, 0.2))]).scale(sole, sole, sole),
  };
}

const built = new Map<Look, Built>();
/** Every look is built once. */
export const monsterOf = (look: Look): Built => built.get(look) ?? (built.set(look, build(look)), built.get(look)!);
/** It won't be needed again. */
export function forget(look: Look): void {
  const b = built.get(look);
  if (!b) return;
  for (const part of Object.values(b)) for (const g of part instanceof BufferGeometry ? [part] : [part.skin, part.tufts]) g?.dispose();
  built.delete(look);
}

// ---------- its fur ----------

export const PELTS = ["tufts", "hairs", "both"] as const;
export type Pelt = (typeof PELTS)[number];
const coat = coatValues();
/** Hairs that are only drawn, as those of the Tonglings are, but coarser. */
export const PELT: Fur = { coat: "parallax", long: 0.7, deep: 0.08, thick: 3.2, relief: 1, shade: 0.55, frayed: 0.35 };
let tufted = true;
/** Tufts that stick out, hairs that are only drawn, or both. */
export function dress(pelt: Pelt, how: Fur = PELT): void {
  tufted = pelt !== "hairs";
  groom({ ...how, coat: pelt === "tufts" ? "none" : how.coat }, coat);
}

// ---------- movement ----------

/** Where the middle joint of a limb is, if its ends are to be at two places: bent towards `pole`. If they are too far apart, the limb
 *  is stretched out and ends on the way. `out`: the way the joint points. */
export function bend(from: Vector3, to: Vector3, first: number, second: number, pole: Vector3): { joint: Vector3; end: Vector3; out: Vector3 } {
  const way = to.clone().sub(from);
  const far = MathUtils.clamp(way.length(), Math.abs(first - second) + 1e-3, first + second - 1e-3);
  way.normalize();
  const along = (first ** 2 - second ** 2 + far ** 2) / (2 * far);
  const out = pole.clone().addScaledVector(way, -pole.dot(way)).normalize();
  return { joint: from.clone().addScaledVector(way, along).addScaledVector(out, Math.sqrt(Math.max(0, first ** 2 - along ** 2))), end: from.clone().addScaledVector(way, far), out };
}

export type Act = "standing" | "walking" | "roaring" | "striking" | "dead";
/** Of a step, the share for which a fist or a foot is on the ground. */
const PLANTED = 0.64;
const STRIDE = 0.62; // how far ahead and back of its place it is set down
/** Where one of its feet is in a step, `p` from 0 to 1: how far ahead, and how high. */
export function step(p: number): { ahead: number; up: number } {
  const q = ((p % 1) + 1) % 1;
  if (q < PLANTED) return { ahead: 1 - (2 * q) / PLANTED, up: 0 };
  const f = (q - PLANTED) / (1 - PLANTED);
  return { ahead: -1 + 2 * f * f * (3 - 2 * f), up: Math.sin(f * Math.PI) };
}
const swell = (t: number, a: number, b: number) => MathUtils.smoothstep(t, a, b);
const DOWN = v(0, -1, 0);
const X = v(1, 0, 0);
/** From how an arm lies to how its claws reach on from it. */
const REACHING = new Quaternion().setFromAxisAngle(X, Math.PI / 2);
/** Where an elbow points while a fist swings from the ground to above its head: back at first, then down, then ahead. */
const elbows = (way: Vector3, s: Side) => v(s * 0.9, -way.z, way.y);
/** It roars every so many seconds, and so long after it has begun to rear up one hears it. */
const [ROAR, VOICE] = [4.6, 0.4];
/** How it lies there when it is dead: on its belly, its arms spread, its skull on the ground. */
const FALLEN: Stance = { lean: 0.9, nod: -0.2, turn: 0.12, tilt: 0.1, ahead: 0, rise: -0.42, gape: 0.25 };
/** How fast a hand turns at most, and an elbow around its arm, in radians a second. */
const [WRIST, ELBOW] = [40, 25];
/** Where an elbow gets to that points along `from` and is to point along `to`, turning around the arm (`way`) by `most` at most. */
export function round(from: Vector3, to: Vector3, way: Vector3, most: number): Vector3 {
  const flat = (p: Vector3) => p.clone().addScaledVector(way, -p.dot(way));
  const [a, b] = [flat(from), flat(to)];
  if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) return to.clone();
  const angle = Math.atan2(way.dot(a.clone().cross(b)), a.dot(b));
  return a.normalize().applyAxisAngle(way, MathUtils.clamp(angle, -most, most));
}
/** An arm that hangs down has its front ahead, though its elbow points outwards as well. */
const FRONT = Math.atan2(0.9, 1);

export class Monster {
  readonly group = new Group();
  private readonly all = new Group();
  /** Itself, without the light its eyes trail behind them. */
  get body(): Group {
    return this.all;
  }
  readonly tone = FUR;
  private readonly trunk = new Group();
  private readonly head = new Group();
  private readonly jaw = new Group();
  private readonly arms: { upper: Group; lower: Group; hand: Group }[];
  private readonly legs: { thigh: Group; shin: Group; foot: Group }[];
  private readonly tufts: Mesh[] = [];
  private readonly material: MeshStandardMaterial;
  /** Of its tufts, which one sees from both sides. */
  private readonly thin: MeshStandardMaterial;
  private readonly light = new MeshBasicMaterial({ vertexColors: true });
  private readonly trails = new Trails(GLOW.length, GLOWS * HEAD, EYES, EMBER);
  /** So that not all of them breathe together. */
  private readonly own = Math.random() * 50;
  private readonly at: ReturnType<typeof stance>;
  act: Act = "standing";
  /** Cells per second. */
  speed = 0;
  size = 1;
  /** How it strikes, and how many times as fast as its poses say. */
  strike: Strike = STRIKES.slam;
  pace = PACE;
  /** A blow has just landed. */
  onSlam?: () => void;
  /** It opens its mouth and roars, and it breaks off or is done. */
  onRoar?: () => void;
  onHush?: () => void;

  /** What it does begins anew. */
  again(): void {
    [this.since, this.landed, this.roared] = [0, 0, -1];
  }

  // What it does glides from one thing to the next.
  private walks = 0;
  private stepped = 0;
  /** How far it has fallen, 0 to 1. */
  private fallen = 0;
  private lean = LEAN;
  private gape = 0.1;
  private since = 0;
  private before: Act = "standing";
  private landed = 0;
  /** Which roar this is, from 0 on; -1: it doesn't. */
  private roared = -1;
  private readonly hands: Vector3[];
  /** Where its elbows are told to point, and how strictly. */
  private readonly told = SIDES.map(() => ({ elbow: v(0, 0, 0), held: 0, air: 0, out: v(0, 0, 0), hand: new Quaternion() }));
  private readonly stance: Stance = { lean: 0, nod: 0, turn: 0, tilt: 0, ahead: 0, rise: 0, gape: 0 };
  private struck: Strike = this.strike;

  constructor(readonly look: Look) {
    const m = monsterOf(look);
    this.at = stance(look);
    this.hands = SIDES.map((s) => this.at.hand.clone().multiply(v(s, 1, 1)));
    const made = (side: { side?: typeof DoubleSide }) => bright(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, shadowSide: DoubleSide, ...side }), 0, undefined, undefined, undefined, coat);
    [this.material, this.thin] = [made({}), made({ side: DoubleSide })];
    const add = (to: Group, p: Piece | BufferGeometry): Group => {
      const mesh = (g: BufferGeometry, material: Material, shadow = true) => {
        const q = new Mesh(g, material);
        q.castShadow = shadow;
        q.receiveShadow = true;
        to.add(q);
        return q;
      };
      if (p instanceof BufferGeometry) mesh(p, this.material);
      else {
        mesh(p.skin, this.material);
        if (p.tufts) this.tufts.push(mesh(p.tufts, this.thin));
      }
      return to;
    };
    add(this.trunk, m.trunk);
    add(this.head, m.head);
    add(this.jaw, m.jaw).position.copy(JAW);
    this.head.add(this.jaw, new Mesh(m.eyes, this.light));
    this.head.position.copy(NECK);
    this.head.scale.setScalar(HEAD);
    this.trunk.add(this.head);
    this.arms = SIDES.map(() => ({ upper: add(new Group(), m.upper), lower: add(new Group(), m.lower), hand: add(new Group(), m.hand) }));
    this.legs = SIDES.map(() => ({ thigh: add(new Group(), m.thigh), shin: add(new Group(), m.shin), foot: add(new Group(), m.foot) }));
    this.all.add(this.trunk, ...this.arms.flatMap((a) => Object.values(a)), ...this.legs.flatMap((l) => Object.values(l)));
    this.group.add(this.all, this.trails.mesh);
  }

  dispose(): void {
    this.material.dispose();
    this.thin.dispose();
    this.light.dispose();
    this.trails.dispose();
  }

  /** Lays a limb between two places. */
  private readonly turn = new Quaternion();
  private lay(limb: Group, from: Vector3, to: Vector3): void {
    limb.position.copy(from);
    limb.quaternion.copy(this.turn.setFromUnitVectors(DOWN, to.clone().sub(from).normalize()));
  }

  /** Lays a part of an arm between two places, with its front away from where the elbow points: so it never turns about itself. */
  private readonly basis = new Matrix4();
  private wield(limb: Group, from: Vector3, to: Vector3, elbow: Vector3, s: Side): void {
    limb.position.copy(from);
    const up = from.clone().sub(to).normalize();
    const front = elbow.clone().addScaledVector(up, -elbow.dot(up)).normalize().negate();
    limb.quaternion.setFromRotationMatrix(this.basis.makeBasis(up.clone().cross(front), up, front));
    limb.rotateY(s * FRONT);
  }

  update(t: number, dt: number): void {
    const own = t + this.own;
    const near = (rate: number) => 1 - Math.exp(-dt * rate);
    if (this.act !== this.before || this.strike !== this.struck) [this.before, this.struck, this.since, this.landed] = [this.act, this.strike, 0, 0];
    this.since += this.act === "striking" ? dt * this.pace : dt;
    const nth = this.act === "roaring" ? Math.floor((this.since - VOICE) / ROAR) : -1;
    if (nth > this.roared) this.onRoar?.();
    else if (nth < 0 && this.roared >= 0) this.onHush?.();
    this.roared = nth;
    const walking = this.act === "walking" && this.speed > 0.02;
    this.walks += (Number(walking) - this.walks) * near(6);
    // As fast as its way asks for, so that a fist on the ground stays where it is.
    this.stepped += (this.speed * dt * PLANTED) / (2 * STRIDE * this.size);

    // Roars and blows, over and over, as long as it is told to.
    const roar = this.act === "roaring" ? this.since % ROAR : -1;
    const roars = roar < 0 ? 0 : swell(roar, 0.15, 0.8) * (1 - swell(roar, 3, 3.7));
    const blow = this.act === "striking" ? striking(this.strike, this.since) : undefined;
    // Only at first does it glide into it; then every pose is where it is meant to be, and a blow lands when it is meant to.
    const quick = blow && (25 + this.since * 150) * this.pace;
    const brisk = blow ? Math.max(1, this.pace) : 1;
    const now = this.stance;
    const dies = this.act === "dead";
    this.fallen += (Number(dies) - this.fallen) * near(2.2);
    const falls = dies ? FALLEN : undefined;
    for (const key of Object.keys(now) as (keyof Stance)[]) now[key] += ((blow?.stance[key] ?? falls?.[key] ?? 0) - now[key]) * near(quick ?? (dies ? 3.5 : 9));
    if (blow && blow.landed > this.landed) (this.landed = blow.landed), this.onSlam?.();

    const breath = Math.sin(own * 1.7) * 0.02 * (1 - this.fallen);
    const sway = Math.sin(this.stepped * Math.PI * 2) * this.walks;
    const lean = LEAN + breath + this.walks * 0.08 - roars * 0.62;
    this.lean += (lean - this.lean) * near(14);
    const leans = this.lean + now.lean;
    const bob = Math.cos(this.stepped * Math.PI * 4) * 0.045 * this.walks;
    this.trunk.position.set(sway * 0.05, HIP + bob + roars * 0.02 + now.rise, now.ahead);
    this.trunk.rotation.set(leans, sway * 0.07 + now.turn, -sway * 0.05 + now.tilt);
    this.trunk.scale.set(1 + breath * 0.6, 1, 1 + breath);
    this.trunk.updateMatrix();

    const shake = roars * Math.sin(t * 43) * 0.03;
    const looks = this.act === "standing" ? Math.sin(own * 0.43) * 0.35 * swell(Math.abs(Math.sin(own * 0.21)), 0.4, 0.8) : 0;
    this.head.rotation.set(-leans - 0.12 - roars * 0.42 + now.nod + Math.sin(this.stepped * Math.PI * 4 + 0.6) * 0.03 * this.walks, looks + shake - sway * 0.06 - now.turn * 0.7, shake * 0.7 + looks * 0.12 - now.tilt * 0.5);
    const gape = 0.1 + breath * 1.5 + roars * 0.6;
    this.gape += (gape - this.gape) * near(18);
    this.jaw.rotation.x = this.gape + now.gape + shake * 1.6;

    const { shoulder: joins, hand: rests, hip: side, foot: stands } = this.at;
    this.arms.forEach((arm, i) => {
      const s = SIDES[i];
      const shoulder = v(s * joins.x, joins.y, joins.z).applyMatrix4(this.trunk.matrix);
      // Left fist and right foot go together.
      const p = step(this.stepped + (i ? 0.5 : 0));
      const aim = v(s * rests.x, rests.y, rests.z).lerp(v(s * rests.x * 0.88, rests.y + p.up * 0.36, rests.z + 0.02 + p.ahead * STRIDE), this.walks);
      aim.lerp(v(s * (1.75 + shake), 2.35 + Math.sin(t * 3 + i) * 0.06, 0.55), roars);
      if (dies) aim.set(s * 1.75, 0.2, 1.25);
      const fist = blow?.fist(i as 0 | 1, shoulder, aim);
      const told = this.told[i];
      if (this.walks > 0.9) this.hands[i].copy(aim);
      else this.hands[i].copy(around(shoulder, this.hands[i], fist?.at ?? aim, near(quick ?? (dies ? 4 : 10)), fist?.swing ?? "over", s, true));
      const elbow = roars ? v(s * 0.9, -0.45, -0.75) : fist?.elbow;
      const held = roars || (fist?.held ?? 0);
      if (elbow && held) told.elbow.lerp(elbow, told.held < 0.05 ? 1 : near(20));
      told.held += (held - told.held) * near(20);
      told.air += (Math.max(roars, fist?.air ?? 0) - told.air) * near(blow ? 30 : 9);
      const way = this.hands[i].clone().sub(shoulder).normalize();
      told.out.copy(round(told.out, elbows(way, s).lerp(told.elbow, told.held), way, ELBOW * brisk * dt));
      const { joint, end, out } = bend(shoulder, this.hands[i], ARM[0], ARM[1], told.out);
      this.wield(arm.upper, shoulder, joint, out, s);
      this.wield(arm.lower, joint, end, out, s);
      arm.hand.position.copy(end);
      // On the ground it lies flat; in the air the claws reach on from the arm.
      arm.hand.rotation.set(p.up * this.walks * 0.8, -s * 0.12, 0);
      if (told.air > 0.001) {
        arm.hand.quaternion.slerp(this.turn.copy(arm.lower.quaternion).multiply(REACHING), told.air);
        arm.hand.position.addScaledVector(end.clone().sub(joint).normalize(), told.air * 0.14);
      }
      // A wrist can only turn so fast.
      arm.hand.quaternion.copy(told.hand.rotateTowards(arm.hand.quaternion, WRIST * brisk * dt));
    });
    this.legs.forEach((leg, i) => {
      const s = SIDES[i];
      const p = step(this.stepped + (i ? 0 : 0.5));
      const hip = v(s * side + sway * 0.05, HIP - 0.06 + bob + now.rise, now.ahead - 0.02);
      const foot = v(s * stands.x, stands.y + p.up * 0.2 * this.walks, stands.z + p.ahead * STRIDE * 0.86 * this.walks);
      const { joint, end } = bend(hip, foot, LEG[0], LEG[1], v(s * 0.55, 0.1, 1));
      this.lay(leg.thigh, hip, joint);
      this.lay(leg.shin, joint, end);
      leg.foot.position.copy(end);
      leg.foot.rotation.set(p.up * 0.5 * this.walks, s * 0.24, 0);
    });
    for (const m of this.tufts) m.visible = tufted;
    this.all.scale.setScalar(this.size);
    this.light.color.setScalar((1 - 0.25 * darkness.value) * (1 - 0.9 * this.fallen));
    // The light leaves its eyes outwards, back along its head, and up.
    this.group.updateMatrixWorld(true);
    this.head.getWorldQuaternion(this.turn);
    this.trails.update(dt, this.group, GLOW.map((eye, i) => ({
      spot: this.head.localToWorld(eye.clone()),
      way: v(SIDES[i] * 0.6, 0, -0.3).applyQuaternion(this.turn).add(v(0, 0.75, 0)).normalize(),
      out: v(SIDES[i], 0, 0).applyQuaternion(this.turn),
    })), this.size, 1 - this.fallen);
  }
}

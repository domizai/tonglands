/** Deer and wolves of this world: round little beings without legs or tails that roll. At rest they sit upright with
 *  their ears out; to roll they tuck them in and go head over heels, face and all.
 *
 *  Several designs of each, to choose from. */

import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, IcosahedronGeometry, LatheGeometry, type Material, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector2, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { box, bright, type Flat, lay, type Point, shape } from "./creature";
import { letsGo, menace, type Pose, type Pounce, pose, POUNCES } from "./pounce";
import { cone, merge, rolls, soften, tint } from "./shapes";

const c = (hex: string) => new Color(hex);
const ink = c("#1c191b");
const white = c("#ffffff");
const nose = c("#f23a32");

type Side = 1 | -1;
const both = (f: (s: Side) => Flat): Flat => [...f(-1), ...f(1)];
const oval = (x: number, y: number, rx: number, ry = rx, corners = 10): Flat => shape(...Array.from({ length: corners }, (_, i): Point => [x + Math.cos(((i + 0.5) / corners) * Math.PI * 2) * rx, y + Math.sin(((i + 0.5) / corners) * Math.PI * 2) * ry]));
/** Corners may be given either way round. */
const poly = (...p: Point[]): Flat => {
  const area = p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0);
  return shape(...(area < 0 ? p.slice().reverse() : p));
};
/** The same on the other side. */
const flip = (p: Point[], s: Side): Point[] => p.map(([x, y]) => [x * s, y]);

/** A ball, 1 in radius before it is pressed into shape; darker below. */
const ball = (x: number, y: number, z: number, fur: Color, low = fur.clone().multiplyScalar(0.82)) => soften(tint(new IcosahedronGeometry(1, 4).scale(x, y, z), fur, low));

/** Puts a flat patch on a body from any side: `yaw` around it, `pitch` up over the top. */
function patch(on: BufferGeometry, flat: Flat, color: Color, yaw = 0, pitch = 0, lift = 0.012): BufferGeometry {
  const turned = on.clone().rotateY(-yaw).rotateX(pitch);
  const spin = (g: BufferGeometry, how: (g: BufferGeometry) => void) => {
    // `soft` is a direction like the normal, but three doesn't know.
    const soft = g.getAttribute("soft").clone();
    const helper = new BufferGeometry().setAttribute("position", soft);
    how(helper);
    g.setAttribute("soft", helper.getAttribute("position"));
  };
  spin(turned, (g) => g.rotateY(-yaw).rotateX(pitch));
  const laid = lay(turned, flat, color, lift);
  spin(laid, (g) => g.rotateX(-pitch).rotateY(yaw));
  return laid.rotateX(-pitch).rotateY(yaw);
}

/** Rounded ear, a thick disc with a lighter one in it, standing on its lower edge. */
const roundEar = (size: number, fur: Color, inner: Color, tall = 1): BufferGeometry =>
  merge([
    soften(tint(new IcosahedronGeometry(size, 2).scale(1, tall, 0.42).translate(0, size * tall * 0.8, 0), fur)),
    soften(tint(new IcosahedronGeometry(size * 0.62, 2).scale(1, tall, 0.4).translate(0, size * tall * 0.78, size * 0.27), inner)),
  ]);
const pointEar = (wide: number, high: number, fur: Color, inner: Color): BufferGeometry =>
  merge([
    soften(tint(cone(wide, high, 4).translate(0, high / 2, 0).scale(1, 1, 0.55), fur)),
    soften(tint(cone(wide * 0.6, high * 0.68, 4).translate(0, high * 0.36, 0).scale(1, 1, 0.45).translate(0, 0, wide * 0.32), inner)),
  ]);
/** A tuft of fur or a tooth: a small pointed cone, lying where it is put. */
const spike = (wide: number, high: number, color: Color) => soften(tint(cone(wide, high, 4).translate(0, high / 2, 0), color));

export interface Design {
  name: string;
  /** Radius of the ball it rolls on, in cells. */
  size: number;
  /** Its outline has this colour where something hides it. */
  tone: Color;
  /** How far it is pressed out of the round: across, up and lengthwise. */
  form?: [across: number, up: number, along: number];
  /** 0: it rolls like a ball, 1: it tumbles over its edges like a box. */
  boxy?: number;
  body: BufferGeometry;
  ear: BufferGeometry;
  /** Where the ears are, how far they lean outwards, and to the front. */
  ears: { x: number; y: number; z: number; out: number; turn?: number };
  eyes: BufferGeometry;
  shut: BufferGeometry;
  /** Crosses, for the dead. */
  crossed: BufferGeometry;
  /** Its eyes shine by themselves, so that one sees them in the dark. */
  shining?: boolean;
  /** A large mouth that can snap. */
  maw?: { open: BufferGeometry; closed: BufferGeometry };
}

// ---------- deer ----------

/** Places on the back and over the top, as yaw and pitch. */
const SPOTS: [number, number, number][] = [[2.5, 0.75, 0.1], [3.15, 1.05, 0.11], [3.8, 0.7, 0.1], [2.75, 0.15, 0.1], [3.45, 0.3, 0.11], [2.1, 0.35, 0.09], [4.2, 0.2, 0.09], [3.1, -0.35, 0.09], [1.7, 0.85, 0.08], [4.6, 0.9, 0.08]];
/** And on the forehead and the sides, where one sees them from in front. */
const BROW: [number, number, number][] = [[0, 0.98, 0.085], [0.46, 0.8, 0.095], [-0.46, 0.8, 0.095], [0.3, 1.22, 0.08], [-0.34, 1.2, 0.08], [0.98, 0.52, 0.1], [-0.98, 0.52, 0.1], [1.3, 0.12, 0.09], [-1.3, 0.12, 0.09], [1.42, 0.75, 0.085], [-1.42, 0.75, 0.085], [1.15, -0.32, 0.07], [-1.15, -0.32, 0.07]];
const freckles = (on: BufferGeometry, color: Color, grow = 1) => [...BROW, ...SPOTS].map(([yaw, pitch, r]) => patch(on, oval(0, 0, r * grow, r * grow, 6), color, yaw, pitch));
const crosses = (x: number, y: number, r = 0.13, half = 0.055) => (on: BufferGeometry) =>
  lay(on, both((s) => [...shape([s * x - r, y - r - half], [s * x + r, y + r - half], [s * x + r, y + r + half], [s * x - r, y - r + half]), ...shape([s * x + r, y - r - half], [s * x + r, y - r + half], [s * x - r, y + r + half], [s * x - r, y + r - half])]), ink, 0.03);
const snout = (x: number, y: number, z: number, r: number, color = nose) => soften(tint(new IcosahedronGeometry(r, 1).scale(1.15, 0.9, 0.8).translate(x, y, z), color));

/** Large googly eyes: a white ring, a black pupil, a light in it. */
const googly = (x: number, y: number, r: number) => ({
  open: (on: BufferGeometry) =>
    merge([lay(on, both((s) => oval(s * x, y, r, r, 12)), white, 0.014), lay(on, both((s) => oval(s * x + 0.01, y - 0.01, r * 0.68, r * 0.7, 10)), ink, 0.028), lay(on, both((s) => box(s * x + r * 0.22, y + r * 0.28, 0.06, 0.06)), white, 0.042)]),
  shut: (on: BufferGeometry) => lay(on, both((s) => box(s * x, y - 0.03, r * 0.85, 0.055)), ink, 0.014),
  crossed: crosses(x, y, r * 0.7, 0.085),
});

interface Box {
  name: string;
  fur: Color;
  low: Color;
  form: [number, number, number];
  /** How much of its edges is cut off, and whether they are round instead of bevelled. */
  bevel: number;
  round?: boolean;
  spots?: boolean;
  nose?: number;
}

/** A small box with large eyes. */
function crate({ name, fur: coat, low, form, bevel, round = false, spots = true, nose: large = 0.13 }: Box): Design {
  const [x, y, z] = form;
  const shaped = tint(new RoundedBoxGeometry(x * 2, y * 2, z * 2, round ? 5 : 1, bevel), coat, low);
  const on = round ? soften(shaped) : hard(shaped);
  const high = Math.min(0.36, y * 0.12 + Math.max(0, y - 0.9) * 0.7); // on a tall one further up
  const eyes = googly(x * 0.44, high, 0.31);
  return {
    name, size: 0.175, tone: coat, form, boxy: round ? 0.6 : 1,
    body: merge([on, ...(large ? [snout(0, high - 0.24, z, large)] : []), ...(spots ? freckles(on, c("#f6fffb"), 1.1) : [])]),
    ear: roundEar(0.3, low, c("#e2fbf5")), ears: { x: x * 0.74, y: y * 0.86, z: -0.05, out: 0.5 }, eyes: eyes.open(on), shut: eyes.shut(on), crossed: eyes.crossed(on),
  };
}

const turquoise = { fur: c("#8fe3dd"), low: c("#5fbfc2") };
const sky = { fur: c("#a5dcf7"), low: c("#74b4da") };
const BOXES: Box[] = [
  { name: "Soft box", ...turquoise, form: [1.02, 0.86, 0.9], bevel: 0.45, round: true },
  { name: "Tall", ...turquoise, form: [0.86, 1.12, 0.82], bevel: 0.45, round: true },
  { name: "Very tall", ...turquoise, form: [0.78, 1.38, 0.76], bevel: 0.45, round: true, nose: 0 },
  { name: "Light blue", ...sky, form: [1.02, 0.86, 0.9], bevel: 0.45, round: true },
  { name: "Tall light blue", ...sky, form: [0.86, 1.12, 0.82], bevel: 0.45, round: true },
];

// ---------- wolves ----------

const pelt = { amber: c("#ffc531") };

/** Narrow eyes that fall towards the nose, with a slit in them. */
const glare = (x: number, y: number, wide: number, high: number, iris: Color, brow?: Color) => ({
  open: (on: BufferGeometry) =>
    merge([
      lay(on, both((s) => poly(...flip([[x - wide, y - high * 0.55], [x + wide * 0.9, y + high * 0.1], [x + wide, y + high], [x - wide * 0.9, y + high * 0.15]], s))), iris, 0.02),
      lay(on, both((s) => box(s * (x + wide * 0.1), y + high * 0.12, 0.04, high * 0.55)), ink, 0.032),
      ...(brow ? [lay(on, both((s) => poly(...flip([[x - wide * 1.15, y + high * 0.05], [x + wide * 1.1, y + high * 1.05], [x + wide * 1.15, y + high * 1.75], [x - wide * 1.2, y + high * 0.7]], s))), brow, 0.026)] : []),
    ]),
  shut: (on: BufferGeometry) => lay(on, both((s) => poly(...flip([[x - wide, y - high * 0.2], [x + wide, y + high * 0.35], [x + wide, y + high * 0.65], [x - wide, y + high * 0.1]], s))), ink, 0.02),
  crossed: crosses(x, y + high * 0.2),
});
/** The white mask of a wolf: two cheeks and a muzzle, with a peak between the eyes. */
const mask = (low = 0): Flat => [...both((s) => poly(...flip([[0, -0.72], [0.55, -0.55], [0.78, -0.12], [0.62, 0.16], [0.3, 0.12], [0, -0.12]], s).map(([x, y]): Point => [x, y + low]))), ...both((s) => oval(s * 0.42, 0.3 + low, 0.13, 0.08, 8))];
const teeth = (y: number, xs: number[], long: number, z: number, lean = 0) => xs.flatMap((x) => ([-1, 1] as const).map((s) => spike(0.05, long, white).rotateX(Math.PI - lean).translate(s * x, y, z)));

/** Tufts of fur on a body, running back from the face. They leave out the face itself. `long`: in shares of the
 *  radius; `many`: for every part of the surface as large as the radius squared. */
function fur(on: BufferGeometry, long: number, many: number, tones: Color[], face: (x: number, y: number, z: number) => boolean): BufferGeometry {
  const roll = rolls(77);
  const [at, soft] = [on.getAttribute("position"), on.getAttribute("soft")];
  const [a, b, d] = [new Vector3(), new Vector3(), new Vector3()];
  const out: { position: number[]; normal: number[]; color: number[] } = { position: [], normal: [], color: [] };
  for (let f = 0; f < at.count; f += 3) {
    [a, b, d].forEach((v, k) => v.fromBufferAttribute(at, f + k));
    const exact = (b.clone().sub(a).cross(d.clone().sub(a)).length() / 2) * many;
    const n = Math.floor(exact) + (roll() < exact % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      let [u, v] = [roll(), roll()];
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const root = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(d, v);
      if (face(root.x, root.y, root.z)) continue;
      const up = new Vector3().fromBufferAttribute(soft, f).normalize();
      // Away from the face, and a little down.
      const way = new Vector3((roll() - 0.5) * 0.9, -0.45 + (roll() - 0.5) * 0.7, -1);
      way.addScaledVector(up, -way.dot(up)).normalize();
      const side = new Vector3().crossVectors(up, way);
      const size = long * (0.6 + 0.8 * roll());
      const wide = Math.min(0.085, 0.035 + long * 0.16) * (0.8 + 0.5 * roll());
      const tip = root.clone().addScaledVector(way, size).addScaledVector(up, size * (0.3 + 0.35 * roll()));
      const [l, r] = [root.clone().addScaledVector(side, wide), root.clone().addScaledVector(side, -wide)];
      const tone = tones[Math.floor(roll() * tones.length)];
      // From both sides.
      for (const p of [l, r, tip, r, l, tip]) {
        out.position.push(p.x, p.y, p.z);
        out.normal.push(up.x, up.y, up.z);
        out.color.push(tone.r, tone.g, tone.b);
      }
    }
  }
  const g = new BufferGeometry();
  for (const [key, list] of Object.entries(out)) g.setAttribute(key, new BufferAttribute(new Float32Array(list), 3));
  return g.setAttribute("soft", new BufferAttribute(new Float32Array(out.normal), 3));
}

const wine = { fur: c("#6e3540"), dark: c("#47232c"), light: c("#8a4a54"), pale: c("#f1e6e1"), ear: c("#d99c88") };

/** Dark poison green. */
const venom: typeof wine = { fur: c("#3f5a1f"), dark: c("#263a17"), light: c("#5f7f2b"), pale: c("#e9ecd2"), ear: c("#a9b35c") };

/** The colour of dark wine, with a light mask. `long`: of its fur, 0 none. */
function masked(name: string, long: number, many = 0): Design {
  const form: [number, number, number] = [1.07, 0.88, 1.0];
  const on = ball(...form, wine.fur, wine.dark);
  const eyes = glare(0.37, 0.05, 0.17, 0.17, pelt.amber, ink);
  const cheeks = ([-1, 1] as const).flatMap((s) => [0, 1, 2].map((i) => spike(0.13, 0.34 - i * 0.03, i === 1 ? wine.pale : wine.fur).rotateZ(-s * (1.35 + i * 0.32)).translate(s * 0.92, 0.02 - i * 0.19, 0.34)));
  // Nothing grows over the eyes, the nose and the mask.
  const face = (x: number, y: number, z: number) => z > 0.25 && Math.abs(x) < 0.8 && y < 0.42 - Math.abs(x) * 0.12;
  const coat = long > 0 ? [fur(on, long, many, [wine.fur, wine.fur, wine.dark, wine.light], face)] : [];
  // A ruff of the mask's colour around the face.
  const ruff = long > 0.2 ? [fur(on, long * 0.9, many * 0.8, [wine.pale, wine.pale, c("#d9c3bd")], (x, y, z) => !(z > 0.2 && z < 0.62 && y < 0.02 && Math.abs(x) > 0.5) && !(z > 0.05 && z < 0.5 && y < -0.5))] : [];
  return {
    name, size: 0.21, tone: wine.light, form,
    body: merge([on, lay(on, mask(), wine.pale), snout(0, -0.14, 1.0, 0.1, ink), lay(on, [...box(0, -0.36, 0.2, 0.024), ...both((s) => box(s * 0.2, -0.32, 0.03, 0.05))], ink, 0.024), ...teeth(-0.36, [0.12], 0.13, 0.92, 0.2), ...cheeks, ...coat, ...ruff]),
    ear: pointEar(0.31 + long * 0.12, 0.62 + long * 0.85, wine.fur, wine.ear), ears: { x: 0.56, y: 0.62 + long * 0.12, z: 0.06, out: 0.32 }, eyes: eyes.open(on), shut: eyes.shut(on), crossed: eyes.crossed(on), shining: true,
  };
}

// Wolves that are all mouth: a chunky body with hard edges, a dark maw across the whole front, a few large teeth.

/** Hard edges: every facet has a light of its own, also where everything else is smooth. */
export const hard = (g: BufferGeometry) => g.setAttribute("soft", g.getAttribute("normal").clone());
const tooth = (wide: number, high: number, color: Color) => hard(tint(cone(wide, high, 4).rotateY(Math.PI / 4).translate(0, high / 2, 0), color));
/** How far in front the surface of a body lies at a place of its front. */
function front(on: BufferGeometry, x: number, y: number): number {
  const p = on.getAttribute("position");
  let best = -Infinity;
  const [a, b, d] = [new Vector3(), new Vector3(), new Vector3()];
  for (let f = 0; f < p.count; f += 3) {
    [a, b, d].forEach((v, k) => v.fromBufferAttribute(p, f + k));
    const area = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
    if (area < 1e-6) continue;
    const u = ((x - a.x) * (d.y - a.y) - (y - a.y) * (d.x - a.x)) / area;
    const v = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / area;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    best = Math.max(best, a.z + (b.z - a.z) * u + (d.z - a.z) * v);
  }
  return best;
}

interface Jaws {
  name: string;
  /** The upper lip, and the lowest point of the lower one. */
  top: number;
  bottom: number;
  /** Half its width above and below. */
  wide: number;
  narrow: number;
  upper: number[];
  lower: number[];
  /** Of the teeth: length and width. */
  long: number;
  thick: number;
  eyes: "dull" | "glowing" | "inside";
  /** Where the eyes end, in shares of the width of the mouth: less than 1 brings them closer together. */
  apart?: number;
  fur?: number;
  tones?: typeof wine;
}

function jaws({ name, top, bottom, wide, narrow, upper, lower, long, thick, eyes, fur: coat = 0, tones = wine, apart = 1 }: Jaws): Design {
  const form: [number, number, number] = [1.04, 0.93, 1.0];
  // Eight sides, one of them flat in front, as with the agents.
  const outline = [[0, -0.93], [0.6, -0.9], [0.92, -0.55], [1.04, 0.02], [0.96, 0.46], [0.62, 0.84], [0, 0.93]];
  const on = hard(tint(new LatheGeometry(outline.map(([r, y]) => new Vector2(r, y)), 8).rotateY(Math.PI / 8).scale(1, 1, 0.97), tones.fur, tones.dark));
  const bone = c("#f4ece2");
  const deep = c("#1a1114");
  const throat = c("#3a1a22");
  const gape: Point[] = [[-wide, top], [wide, top], [wide * 0.98, top - (top - bottom) * 0.45], [narrow, bottom], [-narrow, bottom], [-wide * 0.98, top - (top - bottom) * 0.45]];
  const down = (x: number, y: number, grow = 1) => tooth(thick * grow, long * grow, bone).rotateX(Math.PI - 0.1).translate(x, y, front(on, x, y - 0.02) - 0.02);
  const up = (x: number, y: number, grow = 1, color = bone) => tooth(thick * grow, long * grow, color).rotateX(0.12).translate(x, y, front(on, x, y + 0.02) - 0.03);
  const edge = (x: number) => (Math.abs(x) <= narrow ? bottom : bottom + ((Math.abs(x) - narrow) / (wide * 0.98 - narrow)) * (top - bottom) * 0.55);
  const open = merge([
    lay(on, poly(...gape), deep, 0.012),
    // A little light on the floor of the mouth, or it would be a hole.
    lay(on, poly([-narrow * 0.9, bottom + 0.05], [narrow * 0.9, bottom + 0.05], [narrow * 0.55, bottom + 0.2], [-narrow * 0.55, bottom + 0.2]), throat, 0.02),
    ...upper.map((x) => down(x, top + 0.02, 1 - Math.abs(x) * 0.12)),
    ...lower.map((x) => up(x, edge(x) - 0.01, 0.88)),
    up(0, bottom + 0.0, 0.7, c("#cf6a63")),
  ]);
  // Shut: a dark line with the teeth over it, from above and below.
  const middle = (top + bottom) / 2 + 0.06;
  const closed = merge([
    lay(on, poly([-wide * 0.96, middle + 0.07], [wide * 0.96, middle + 0.07], [narrow * 1.2, middle - 0.09], [-narrow * 1.2, middle - 0.09]), deep, 0.012),
    ...upper.map((x) => down(x, middle + 0.09, 0.8)),
    ...lower.map((x) => up(x, middle - 0.11, 0.62)),
  ]);
  // Slanted corners over the ends of the mouth: hardly eyes, but one feels looked at.
  const out = wide * apart;
  const inner = wide * 0.42 - (wide - out);
  const over = (color: Color, lift = 0.014) => lay(on, both((s) => poly(...flip([[inner, top + 0.05], [out, top + 0.05], [out * 0.98, top + 0.33]], s))), color, lift);
  const lids = lay(on, both((s) => poly(...flip([[inner, top + 0.07], [out, top + 0.16], [out, top + 0.22], [inner, top + 0.13]], s))), ink, 0.014);
  const within = lay(on, both((s) => poly(...flip([[0.12, top - 0.3], [0.46, top - 0.22], [0.48, top - 0.08], [0.16, top - 0.2]], s))), pelt.amber, 0.022);
  const none = over(tones.dark);
  const look = eyes === "dull" ? over(c("#8b7f86")) : eyes === "glowing" ? over(pelt.amber) : within;
  const hair = coat > 0 ? [fur(on, coat, 80, [tones.fur, tones.fur, tones.dark, tones.light], (x, y, z) => z > 0.3 && y < 0.5 && Math.abs(x) < 1.1)] : [];
  const ear = merge([
    hard(tint(cone(0.3 + coat * 0.1, 0.56 + coat * 0.8, 4).translate(0, (0.56 + coat * 0.8) / 2, 0).scale(1, 1, 0.6), tones.fur, tones.dark)),
    hard(tint(cone(0.17, 0.36 + coat * 0.5, 4).translate(0, (0.36 + coat * 0.5) / 2 + 0.03, 0).scale(1, 1, 0.5).translate(0, 0, 0.11), tones.ear)),
  ]);
  return {
    name, size: 0.215, tone: tones.light, form, body: merge([on, ...hair]), ear,
    ears: { x: 0.56, y: 0.66 + coat * 0.12, z: 0.02, out: 0.34 },
    eyes: look, shut: eyes === "inside" ? none : lids, crossed: crosses(0.5, top + 0.24, 0.12, 0.05)(on), shining: eyes !== "dull", maw: { open, closed },
  };
}

const JAWS: Jaws[] = [
  // As in the picture: three teeth above, two below, the tongue between them.
  { name: "Maw", top: 0.12, bottom: -0.56, wide: 0.86, narrow: 0.46, upper: [-0.48, 0, 0.48], lower: [-0.3, 0.3], long: 0.36, thick: 0.17, eyes: "dull" },
  { name: "Glowing maw", top: 0.1, bottom: -0.56, wide: 0.86, narrow: 0.46, upper: [-0.48, 0, 0.48], lower: [-0.3, 0.3], long: 0.36, thick: 0.17, eyes: "glowing" },
  { name: "Eyes in the dark", top: 0.26, bottom: -0.58, wide: 0.88, narrow: 0.48, upper: [-0.6, 0.6], lower: [-0.44, -0.16, 0.16, 0.44], long: 0.3, thick: 0.14, eyes: "inside" },
  { name: "Furry maw", top: 0.1, bottom: -0.56, wide: 0.86, narrow: 0.46, upper: [-0.48, 0, 0.48], lower: [-0.3, 0.3], long: 0.36, thick: 0.17, eyes: "glowing", apart: 0.86, fur: 0.36, tones: venom },
  { name: "Many teeth", top: 0.04, bottom: -0.5, wide: 0.93, narrow: 0.56, upper: [-0.66, -0.33, 0, 0.33, 0.66], lower: [-0.5, -0.17, 0.17, 0.5], long: 0.25, thick: 0.125, eyes: "glowing" },
];

let made: { deer: Design[]; wolves: Design[] } | undefined;
/** Every design is built once. */
export const designs = () => (made ??= { deer: BOXES.map(crate), wolves: [...JAWS.map(jaws), masked("Thick fur", 0.34, 95)] });
/** Those that live in the world. */
export const chosen = () => ({ deer: designs().deer[2], wolf: designs().wolves[3] });

export type Way = "awake" | "eating" | "asleep" | "dead";

/** At rest it leans back a little: one sees it from above, and so into its face. */
const LOOKS_UP = 0.36;

/** How dark it is: the eyes of wolves are lights of their own, dimmer by night so that they don't glare. */
export const darkness = { value: 0 };

export class Beast {
  readonly group = new Group();
  /** The ball, about its own middle. */
  private readonly roll = new Group();
  private readonly ears: Mesh[];
  private readonly eyes: Mesh;
  private readonly shut: Mesh;
  private readonly crossed: Mesh;
  private readonly maw?: { open: Mesh; closed: Mesh };
  private readonly material: MeshStandardMaterial;
  /** When it is dead. */
  private readonly pale: MeshStandardMaterial;
  private readonly light?: MeshBasicMaterial;
  private readonly own = Math.random() * 100;
  private nextBlink = 1 + Math.random() * 3;
  /** How far it has turned, in radians, how much faster or slower than its way asks for, and how much its ears are
   *  tucked in. */
  private turned = 0;
  private slip = 1;
  private tucked = 0;
  /** How far it has tipped forward to eat, and how far it lies on its side. */
  private bowed = 0;
  private fallen = 0;
  /** Cells per second; 0: it sits. */
  speed = 0;
  /** How many cells it still has to go, if one knows: then it arrives with its face up. */
  left = Infinity;
  way: Way = "awake";
  /** While it is beside its prey: how far it can throw itself at it, in cells. Its group has to face it. */
  prey: number | null = null;
  /** The attack it is in, and for how long. */
  private pounce?: { kind: Pounce; since: number };
  /** How much it holds itself like that instead of sitting there. */
  private fierce = 0;
  private held?: Pose;
  private last = 0;
  /** 1: grown. */
  grown = 1;

  constructor(readonly design: Design) {
    const coat = (grey: number) => bright(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, shadowSide: DoubleSide }), grey);
    [this.material, this.pale] = [coat(0), coat(0.75)];
    const add = (g: BufferGeometry, shadow = true) => {
      const m = new Mesh<BufferGeometry, Material>(g, this.material);
      m.castShadow = shadow;
      m.receiveShadow = true;
      this.roll.add(m);
      return m;
    };
    add(design.body);
    this.ears = [-1, 1].map(() => add(design.ear));
    this.eyes = add(design.eyes, false);
    this.shut = add(design.shut, false);
    this.crossed = add(design.crossed, false);
    if (design.maw) this.maw = { open: add(design.maw.open, false), closed: add(design.maw.closed, false) };
    if (design.shining) this.eyes.material = this.light = new MeshBasicMaterial({ vertexColors: true });
    this.group.add(this.roll);
  }

  /** Its radius as it is now, in cells. */
  get radius(): number {
    return this.design.size * this.grown;
  }

  /** How far it gets with one radian. The way around a box is longer than around a ball. */
  private get stride(): number {
    return this.radius * (1 + 0.2 * (this.design.boxy ?? 0));
  }

  /** How many cells it has to roll until its face is up again. */
  get untilUp(): number {
    const turn = Math.PI * 2;
    return (Math.ceil(this.turned / turn - 1e-6) * turn - this.turned) * this.stride;
  }

  /** How much faster or slower it has to turn to end its way with its face up. Whole turns, as many as come closest
   *  to what the way asks for: spread over all of it, nobody sees the difference. */
  private get evened(): number {
    const turn = Math.PI * 2;
    const asks = this.left / this.stride;
    if (!Number.isFinite(asks) || asks < 1e-3) return this.slip;
    const end = (this.turned + asks) / turn;
    const [less, more] = [Math.floor(end), Math.floor(end) + 1].map((n) => Math.max(0.05, (n * turn - this.turned) / asks));
    return MathUtils.clamp(Math.abs(Math.log(less)) < Math.abs(Math.log(more)) ? less : more, 0.4, 2.5);
  }

  /** Attacks its prey once. Not in the middle of another attack. */
  pounces(kind: Pounce): void {
    if (this.prey !== null && (!this.pounce || this.pounce.since > POUNCES[this.pounce.kind].lasts * 0.7)) this.pounce = { kind, since: 0 };
  }
  get pouncing(): boolean {
    return this.pounce !== undefined;
  }
  /** Its prey has got away. */
  loses(): void {
    if (this.pounce?.kind === "shake") this.pounce.since = letsGo(this.pounce.since);
  }
  breaksOff(): void {
    this.pounce = undefined;
  }

  /** How it holds itself as it attacks; nothing if it doesn't. */
  private stance(own: number, dt: number, able: boolean): Pose | undefined {
    if (this.pounce && ((this.pounce.since += dt) >= POUNCES[this.pounce.kind].lasts || !able)) this.pounce = undefined;
    const wants = able && this.prey !== null;
    this.fierce += (Number(wants) - this.fierce) * (1 - Math.exp(-dt * (wants ? 9 : 6)));
    if (this.fierce < 0.01) return (this.held = undefined);
    if (wants) this.held = this.pounce ? pose(this.pounce.kind, this.pounce.since) : menace(own);
    return this.held;
  }

  update(t: number, dt: number): void {
    const { ears } = this.design;
    const size = this.radius;
    const dead = this.way === "dead";
    const rolling = this.speed > 0.05 && !dead;
    const near = (rate: number) => 1 - Math.exp(-dt * rate);
    this.tucked += (Number(rolling) - this.tucked) * near(9);
    this.fallen += (Number(dead) - this.fallen) * near(4);
    const boxy = this.design.boxy ?? 0;
    if (rolling) {
      this.slip += (this.evened - this.slip) * near(12);
      this.turned += ((this.speed * dt) / this.stride) * this.slip;
    } else {
      // What little is missing until its face is up; more only if it was killed on the way, and then it rolls on.
      const turns = this.turned / (Math.PI * 2);
      this.turned += ((dead ? Math.ceil(turns - 0.12) : Math.round(turns)) * Math.PI * 2 - this.turned) * near(6);
      this.slip = 1;
    }
    const own = t + this.own;
    const calm = 1 - this.tucked;
    // It bends down for a few bites, then looks up again.
    const bites = this.way === "eating" && !rolling && Math.sin(own * 0.55) > 0.15;
    this.bowed += (Number(bites) - this.bowed) * near(5);
    const munch = this.bowed * Math.sin(own * 9) * 0.07;
    const asleep = this.way === "asleep" && !rolling;
    const held = this.stance(own, dt, !rolling && !dead);
    const f = held ? this.fierce : 0;
    const sunk = (asleep ? 0.9 : 1) * (1 + ((held?.tall ?? 1) - 1) * f);
    const breath = dead ? 1 : 1 + Math.sin(own * (asleep ? 1.3 : 2.6)) * (asleep ? 0.03 : 0.018) * calm;
    // Whoever is tall stands more upright, or it would seem to tip over.
    const stout = Math.min(1, 1 / (this.design.form?.[1] ?? 1) ** 3);
    // A box rests on every side for a moment and then tips over the edge.
    const over = this.turned - Math.sin(this.turned * 4) * 0.2 * boxy;
    this.roll.rotation.set((held?.bent ?? 0) * f + over + calm * (this.bowed * 0.72 * Math.sqrt(stout) + munch - LOOKS_UP * stout * (1 - this.fallen * 0.3) * (asleep ? 0.55 : 1) * (1 - f * 0.6)), (held?.turned ?? 0) * f, (held?.tipped ?? 0) * f + Math.sin(own * 1.1) * 0.03 * calm * (1 - this.fallen) + this.fallen * 1.35);
    const wide = size / Math.sqrt(breath * sunk);
    this.roll.scale.set(wide, size * breath * sunk, wide);
    // Pressed flat, it is higher while it stands on its edge: that makes it bob.
    const [across, up, along] = this.design.form ?? [1, 0.97, 1];
    const tilt = this.roll.rotation.x;
    const [rise, reach] = [Math.abs(up * Math.cos(tilt)), Math.abs(along * Math.sin(tilt))];
    const upright = MathUtils.lerp(Math.hypot(rise, reach), Math.max(rise, reach) + Math.min(rise, reach) * 0.72, boxy);
    this.roll.position.y = size * MathUtils.lerp(upright, across * 0.96, this.fallen) * breath * sunk + (held?.up ?? 0) * f;
    this.roll.position.x = (held?.aside ?? 0) * f;
    this.roll.position.z = (held?.ahead ?? 0) * (this.prey ?? this.last) * f;
    this.last = this.prey ?? this.last;
    const droop = this.fallen * 0.7 + (asleep ? 0.45 : 0);
    this.ears.forEach((ear, i) => {
      const s = i ? 1 : -1;
      const twitch = dead || asleep ? 0 : Math.max(0, Math.sin(own * 0.9 + i * 2.2) - 0.93) * 4 * Math.sin(own * 30) * calm;
      ear.position.set(s * ears.x * (1 - 0.2 * this.tucked), ears.y * (1 - 0.18 * this.tucked), ears.z);
      ear.rotation.set(-0.12 - 1.1 * this.tucked - 0.75 * f, s * (ears.turn ?? 0), -s * (ears.out + droop + twitch * 0.25));
      ear.scale.setScalar(MathUtils.lerp(1, 0.5, this.tucked));
    });
    if (t > this.nextBlink + 0.13) this.nextBlink = t + 1.8 + Math.random() * 4;
    const closed = asleep || (t > this.nextBlink && !rolling && f < 0.5);
    this.crossed.visible = dead;
    this.shut.visible = closed && !dead;
    this.eyes.visible = !closed && !dead;
    if (this.maw) {
      // Shut while it sleeps; open, but not for long at a time, while it lurks; snapping at what it eats.
      const gapes = dead || (asleep ? false : this.way === "eating" ? Math.sin(own * 11) > -0.1 : rolling || Math.sin(own * 1.3) + Math.sin(own * 3.1) * 0.5 > -0.75);
      const open = held && f > 0.5 ? held.gapes : gapes;
      this.maw.open.visible = open;
      this.maw.closed.visible = !open;
    }
    this.light?.color.setScalar(0.9 - 0.35 * darkness.value);
    const coat = dead ? this.pale : this.material;
    for (const m of this.roll.children as Mesh[]) if (m !== this.eyes || !this.light) m.material = coat;
  }

  dispose(): void {
    this.material.dispose();
    this.pale.dispose();
    this.light?.dispose();
  }
}

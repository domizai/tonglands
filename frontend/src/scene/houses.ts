/** Houses, put together like a kit: an outline, round or rectangular with round corners, that bulges a little on its way up; on it walls of stone
 *  or clay, which can be painted; a roof of straw, wood or stone; a door, a window and a chimney.
 *
 *  Every part only asks the outline and the roof where they are at a place, so that each goes with each. `state`, 0 to 1: how complete a
 *  house is. Every piece has a share from which on it is there, from the ground up, as with shelters.
 *
 *  A house stands on the ground at zero; its door looks along z and its window along x. Houses that are connected: joined.ts. */

import { BoxGeometry, BufferAttribute, BufferGeometry, type Color, Matrix4, Vector3 } from "three";
import * as palette from "./palette";
import { bundle } from "./straw";
import { crumple, merge, pole, rolls, stick, tint } from "./shapes";

/** All of them are the same kind of house, of wood, clay and stone: shape, walls and roof only make them look different. */
export type Form = "round" | "rect";
export type Walls = "stone" | "clay";
export type Roof = "straw" | "wood" | "stone";
export const FORMS: Record<Form, string> = { round: "Round", rect: "Rectangular" };
export const WALLS: Record<Walls, string> = { stone: "Stone", clay: "Clay" };
export const ROOFS: Record<Roof, string> = { straw: "Straw", wood: "Wood", stone: "Stone" };

export interface House {
  form: Form;
  walls: Walls;
  roof: Roof;
  /** The colour a clay wall is painted in; without one it stays as clay is. */
  paint?: Color;
  /** Which of all that look alike: where its stones and boards lie. */
  seed?: number;
  /** How much its walls bulge: 0 upright, 1 as it was made. */
  round?: number;
}

const c = palette.made;
export const shade = (color: Color, by: number) => color.clone().multiplyScalar(by);
export const pick = (from: readonly Color[], roll: number) => from[Math.floor(roll * from.length) % from.length];
export type Put = (from: number, make: () => BufferGeometry) => void;

/** How high the walls are, and how far the roof rises above where its eaves hang. */
export const HIGH = 1.02;
export const RISE = { straw: 0.66, wood: 0.66, stone: 0.6 };
/** How far the eaves stand out, and how much the roof is a dome instead of a tent. */
export const EAVES = { straw: 0.01, wood: 0.13, stone: 0.12 };
export const DOME = { straw: 0.8, wood: 0, stone: 0.8 };
/** How thick the straw is at the edge of each row. */
export const THICK = 0.23;
/** A dome doesn't start upright, or its eaves would hang down over the door. */
export const LEANS = 0.55;
const DOOR = { half: 0.2, high: 0.52, rim: 0.08 }; // and above that its arch
const WINDOW = { half: 0.16, from: 0.44, to: 0.76 };

// ---------- where things are ----------

/** Moves a piece to a place: its own y points along `up`, its z along `out`. */
export function place(g: BufferGeometry, at: Vector3, up: Vector3, out: Vector3): BufferGeometry {
  return g.applyMatrix4(new Matrix4().makeBasis(new Vector3().crossVectors(up, out).normalize(), up, out).setPosition(at));
}

export interface Rim {
  /** How long it is all around. */
  long: number;
  /** The place so far along it, starting in the middle of the front towards the window, and which way is out. */
  at(s: number): [x: number, z: number, outX: number, outZ: number];
  /** Half as wide and as deep as it is. */
  a: number;
  b: number;
}

const circle = (r: number): Rim => ({ long: 2 * Math.PI * r, a: r, b: r, at: (s) => [Math.sin(s / r) * r, Math.cos(s / r) * r, Math.sin(s / r), Math.cos(s / r)] });

/** With round corners. */
function box(a: number, b: number, r: number): Rim {
  const [wide, deep, arc] = [2 * (a - r), 2 * (b - r), (Math.PI / 2) * r];
  const long = 2 * (wide + deep) + 4 * arc;
  return {
    long, a, b,
    at: (s) => {
      let left = (((s % long) + long) % long) + wide / 2; // from the left end of the front
      if (left >= long) left -= long;
      // Four times a side and the corner after it, each turned by a quarter.
      for (let k = 0; k < 4; k++) {
        const [side, half, out] = k % 2 ? [deep, deep / 2, a] : [wide, wide / 2, b];
        const [sin, cos] = [[0, 1], [1, 0], [0, -1], [-1, 0]][k];
        const turned = (along: number, away: number, ix: number, iz: number): [number, number, number, number] => [along * cos + away * sin, away * cos - along * sin, ix * cos + iz * sin, iz * cos - ix * sin];
        if (left < side) return turned(left - half, out, 0, 1);
        left -= side;
        if (left < arc) {
          const t = left / r;
          return turned(half + Math.sin(t) * r, out - r + Math.cos(t) * r, Math.sin(t), Math.cos(t));
        }
        left -= arc;
      }
      return [0, b, 0, 1];
    },
  };
}

/** Walls: where they are at so much of the way along them and up. Those of a house on its own go all around it, those of connected ones are
 *  `open`: they begin and end where a neighbour goes on. `holes`: door and window are not in yet, and one sees through where they will be. */
export class Body {
  constructor(readonly rim: Rim, private readonly bulge: number, readonly openings: { at: number; kind: "door" | "window" }[], readonly open = false, readonly holes = false) {}
  /** A house on its own. Its walls stand on a single cell. Door, window, stones and tiles don't get smaller with it: there are just fewer of them. */
  static alone(form: Form, bulge: number, holes = false): Body {
    const rim = form === "round" ? circle(0.49) : box(0.45, 0.41, 0.12);
    return new Body(rim, bulge, [0, 1, 2, 3].map((k) => ({ at: (k * rim.long) / 4, kind: k % 2 ? "window" : "door" })), false, holes);
  }
  /** Widest a little below the middle, narrower at the top than at the bottom. */
  swell(y: number): number {
    const t = Math.max(0, Math.min(1, y / HIGH));
    return 1 + this.bulge * (0.1 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.1)) - 0.045 * t);
  }
  at(s: number, y: number, off = 0): { at: Vector3; out: Vector3 } {
    const [x, z, ox, oz] = this.rim.at(s);
    const k = this.swell(y);
    // Open ones only bulge outwards, not along themselves, or they would not meet those of the neighbour.
    if (this.open) off += this.rim.a * (k - 1);
    return { at: this.open ? new Vector3(x + ox * off, y, z + oz * off) : new Vector3(x * k + ox * off, y, z * k + oz * off), out: new Vector3(ox, 0, oz) };
  }
  /** How far out it reaches at most between two heights, in front or on the side of the window. */
  reach(half: number, low: number, high: number): number {
    return half * Math.max(...[0, 0.25, 0.5, 0.75, 1].map((t) => this.swell(low + (high - low) * t)));
  }
  /** A stretch of wall all around from one height to another. `rough`: how uneven; `thick`: how far in it reaches, 0 if only its face is
   *  ever to be seen; `sunk`: how much lower it lies, so that it stays hidden behind the stones in front of it. */
  band(low: number, high: number, off: number, colors: (roll: number) => Color, r: () => number, rough = 0, parts = this.open ? Math.max(2, Math.ceil(this.rim.long / 0.08)) : 44, thick = 0, sunk = 0): BufferGeometry {
    const [p, tones]: [number[], Color[]] = [[], []];
    const each = this.rim.long / parts;
    const round = (i: number) => ((i % parts) + parts) % parts; // what lies left of the middle of the door has numbers below zero
    const corner = (i: number, y: number, deep: number) => {
      const wave = rough * (Math.sin(round(i) * 1.9 + y * 18.4) + Math.sin(round(i) * 0.7 - y * 8.8));
      return this.at(i * each, y, off + wave - deep).at.toArray();
    };
    const face = (tone: Color, ...[a, b, d, e]: [number, number, number][]) => {
      p.push(...a, ...b, ...d, ...a, ...d, ...e);
      tones.push(tone, tone);
    };
    /** A piece of it. Where it ends, one sees how thick it is: always above, and beside, above and below an opening. */
    const piece = (from: number, to: number, y0: number, y1: number, tone: Color, ends: { left?: boolean; right?: boolean; below?: boolean } = {}) => {
      const [a, b, d, e] = [[from, y0], [to, y0], [to, y1], [from, y1]].map(([i, y]) => corner(i, y, 0));
      face(tone, a, b, d, e);
      if (!thick) return;
      const [k, l, m, n] = [[from, y0], [to, y0], [to, y1], [from, y1]].map(([i, y]) => corner(i, y, thick));
      face(tone, l, k, n, m);
      face(tone, e, d, m, n);
      if (ends.below) face(tone, b, a, k, l);
      if (ends.left) face(tone, a, e, n, k);
      if (ends.right) face(tone, d, b, l, m);
    };
    const steps = Math.max(1, Math.round((high - low) / 0.13));
    for (let j = 0; j < steps; j++) {
      const [y0, y1] = [low + ((high - low) * j) / steps, low + ((high - low) * (j + 1)) / steps];
      const tone = Array.from({ length: parts }, () => colors(r()));
      const [first] = free(this, y0, y1);
      if (!this.holes || first.to - first.from > this.rim.long - 0.01) {
        for (let i = 0; i < parts; i++) piece(i, i + 1, y0 - sunk, y1 - sunk, tone[i]);
        continue;
      }
      // The same pieces, but cut off where door and window will be, in fine steps along the arch.
      const fine = y1 > DOOR.high && y0 < DOOR.high + DOOR.half + DOOR.rim ? Math.max(1, Math.round((y1 - y0) / 0.045)) : 1;
      for (let k = 0; k < fine; k++) {
        const under = y0 + ((y1 - y0) * k) / fine;
        for (const rest of free(this, under, y0 + ((y1 - y0) * (k + 1)) / fine)) {
          const [from, to] = [rest.from / each, rest.to / each];
          const below = rest.low > under + 1e-6; // an opening
          for (let i = Math.floor(from); i < to; i++) piece(Math.max(i, from), Math.min(i + 1, to), rest.low - (below ? 0 : sunk), rest.high - sunk, tone[round(i)], { left: i <= from, right: i + 1 >= to, below });
        }
      }
    }
    return colored(p, tones);
  }
}

/** Triangles with a colour for each. */
export function colored(p: number[], tones: Color[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
  const all = tint(g, tones[0]);
  const color = all.getAttribute("color");
  tones.forEach((tone, i) => [0, 1, 2].forEach((k) => color.setXYZ(i * 3 + k, tone.r, tone.g, tone.b)));
  return all;
}

/** A roof: where it is at so much of the way from its eaves to its top, `t`, and which way is up along it. */
interface Slope {
  /** `s`: around the middle, or along the ridge with the side in `side`. */
  at(s: number, t: number, off?: number, side?: number): { at: Vector3; up: Vector3; out: Vector3 };
  /** From the eaves to the top, along it. */
  long: number;
  /** Where its pieces lie in a row, each so wide. */
  row(t: number, wide: number, shift: number): { s: number; side: number; wide: number }[];
  top: number;
  /** Half as long as the ridge is; round roofs have none. */
  along: number;
}

function slopeOf(body: Body, kind: Roof, form: Form): Slope {
  const [rise, dome, over] = [RISE[kind], DOME[kind], EAVES[kind]];
  const angle = (t: number) => LEANS + t * (Math.PI / 2 - LEANS);
  const out = (t: number) => (1 - dome) * (1 - t) + (dome * Math.cos(angle(t))) / Math.cos(LEANS);
  const high = (t: number) => (1 - dome) * t + (dome * (Math.sin(angle(t)) - Math.sin(LEANS))) / (1 - Math.sin(LEANS));
  const wall = (form === "round" ? body.rim.a : body.rim.b) * body.swell(HIGH);
  const eaves = wall + over;
  // Its eaves hang lower than the walls are high: it rests on them.
  let rest = 0;
  while (rest < 1 && out(rest) * eaves > wall) rest += 0.01;
  const base = Math.max(HIGH - 0.02 - high(rest) * rise, HIGH - 0.13); // but not so low that they hide door and window
  const along = body.rim.a * body.swell(HIGH) + 0.1;
  const spot = (s: number, t: number, side: number) => {
    const [r, y] = [eaves * out(t), base + rise * high(t)];
    return form === "round" ? new Vector3(Math.sin(s) * r, y, Math.cos(s) * r) : new Vector3(s, y, side * r);
  };
  let long = 0;
  for (let i = 0; i < 20; i++) long += spot(0, i / 20, 1).distanceTo(spot(0, (i + 1) / 20, 1));
  return {
    long, top: base + rise, along: form === "rect" ? along : 0,
    at: (s, t, off = 0, side = 1) => {
      const at = spot(s, t, side);
      const up = spot(s, Math.min(1, t + 0.02), side).sub(spot(s, Math.max(-0.1, t - 0.02), side)).normalize();
      const across = form === "round" ? new Vector3(Math.cos(s), 0, -Math.sin(s)) : new Vector3(side, 0, 0);
      const away = new Vector3().crossVectors(across, up).normalize();
      return { at: at.addScaledVector(away, off), up, out: away };
    },
    row: (t, wide, shift) => {
      if (form === "round") {
        const n = Math.max(5, Math.round((2 * Math.PI * eaves * out(t)) / wide));
        return Array.from({ length: n }, (_, k) => ({ s: ((k + shift) / n) * Math.PI * 2, side: 1, wide: (2 * Math.PI * eaves * out(t)) / n }));
      }
      const n = Math.round((2 * along) / wide);
      const each = (2 * along) / n;
      return [-1, 1].flatMap((side) => Array.from({ length: n }, (_, k) => ({ s: -along + each * (k + 0.5) + (shift - 0.5) * each * 0.5, side, wide: each })));
    },
  };
}

// ---------- pieces ----------

/** A stone or a slab, its face a little smaller than its back, and nothing about it quite straight. */
export function block(wide: number, high: number, deep: number, color: Color, seed: number, inset = 0.84): BufferGeometry {
  const g = new BoxGeometry(wide, high, deep);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) p.setXY(i, p.getX(i) * inset, p.getY(i) * inset);
  return tint(crumple(g, Math.min(wide, high) * 0.13, seed), color, shade(color, 0.86));
}
/** From one to the next, as with tiles: the lower end over what is below it. */
export const tilt = (long: number, thick: number) => -Math.atan2(thick, long * 0.6);

/** The solid body below the straw, for one row of it: thick at its lower end, where it is rounded, and thin at the top, where the next
 *  one lies over it. So a roof looks thick, although only a single layer of straw lies on it. */
function padding(slope: Slope, form: Form, from: number, to: number, thick: number): BufferGeometry {
  const over = (to - from) * 0.1;
  // How far up the roof, and how far out: from below around the edge and up.
  const cut = [[from, -0.02], [from - over * 0.4, thick * 0.45], [from + over, thick * 0.92], [from + over * 4, thick], [Math.min(1, to + over), thick * 0.22]];
  const dark = [0.42, 0.6, 0.86, 0.8];
  const [p, tones]: [number[], Color[]] = [[], []];
  const face = (a: Vector3, b: Vector3, d: Vector3, e: Vector3, by: number) => (p.push(...a.toArray(), ...b.toArray(), ...d.toArray(), ...a.toArray(), ...d.toArray(), ...e.toArray()), tones.push(shade(c.thatch[1], by), shade(c.thatch[1], by)));
  const parts = form === "round" ? 18 : 4;
  for (const side of form === "round" ? [1] : [-1, 1]) {
    const line = (k: number) => cut.map(([t, off]) => slope.at(form === "round" ? (k / parts) * Math.PI * 2 : ((k / parts) * 2 - 1) * slope.along * side, t, off, side).at);
    for (let k = 0; k < parts; k++) {
      const [a, b] = [line(k), line(k + 1)];
      for (let n = 0; n < 4; n++) face(a[n], b[n], b[n + 1], a[n + 1], dark[n]);
    }
    // Both ends, above the gables.
    if (form === "rect") for (const [end, way] of [[line(0), 1], [line(parts), -1]] as const) for (let n = 1; n < 4; n++) {
      const [x, y] = way > 0 ? [n + 1, n] : [n, n + 1];
      p.push(...end[0].toArray(), ...end[x].toArray(), ...end[y].toArray());
      tones.push(shade(c.thatch[1], 0.72));
    }
  }
  return colored(p, tones);
}

/** A stout board with its edges taken off; `top`: how wide it is at its upper end, compared with the lower one. */
export function board(wide: number, long: number, thick: number, color: Color, seed: number, top = 1): BufferGeometry {
  const g = new BoxGeometry(wide, long, thick);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const edge = p.getZ(i) > 0 ? 0.013 : 0;
    p.setXY(i, (p.getX(i) - Math.sign(p.getX(i)) * edge) * (p.getY(i) > 0 ? top : 1), p.getY(i) - Math.sign(p.getY(i)) * edge);
  }
  // Two triangles a side: the long edges, the ends where it was sawn, which are lighter, its face and its back.
  const end = color.clone().lerp(c.cut, 0.4);
  const tones = [shade(color, 0.72), shade(color, 0.72), end, end, color, shade(color, 0.6)].flatMap((tone) => [tone, tone]);
  return colored(Array.from(crumple(g, 0.012, seed).toNonIndexed().getAttribute("position").array), tones);
}

// ---------- the parts of a house ----------

/** What door and window leave free of a row of stones between two heights: stretches along the wall, each with its own height. Below and
 *  above an opening the stones are lower. They end under the frame, so that there is no gap beside it. */
function free(body: Body, low: number, high: number): { from: number; to: number; low: number; high: number }[] {
  const { long } = body.rim;
  const middle = (low + high) / 2;
  const arch = DOOR.half + DOOR.rim * 0.7;
  const openings = body.openings
    .map(({ at, kind }) => kind === "door"
      ? { at, half: middle < DOOR.high ? arch : Math.sqrt(Math.max(0, arch ** 2 - (middle - DOOR.high) ** 2)), from: 0, to: DOOR.high + arch }
      : { at, half: WINDOW.half + 0.015, from: WINDOW.from - 0.025, to: WINDOW.to + 0.025 })
    .filter((o) => o.half > 0.03 && o.from < high && o.to > low);
  if (!openings.length) return [{ from: 0, to: long, low, high }];
  if (body.open) {
    const cuts = openings.map((o) => ({ ...o, left: o.at - o.half, right: o.at + o.half }));
    return [
      ...[0, ...cuts.map((o) => o.right)].map((from, k) => ({ from, to: cuts[k]?.left ?? long, low, high })),
      ...cuts.flatMap((o) => [{ from: o.left, to: o.right, low, high: o.from }, { from: o.left, to: o.right, low: o.to, high }]),
    ].filter((rest) => rest.to - rest.from > 0.03 && rest.high - rest.low > 0.035);
  }
  return openings.flatMap((o, k) => {
    const next = openings[(k + 1) % openings.length];
    const [from, to] = [o.at - o.half, o.at + o.half];
    return [
      { from: to, to: next.at - next.half + (k + 1 < openings.length ? 0 : long), low, high },
      ...[{ from, to, low, high: o.from }, { from, to, low: o.to, high }].filter((rest) => rest.high - rest.low > 0.035),
    ];
  });
}

/** So far walls go down into the ground, and so much lower than its stones the mortar lies. */
const DEEP = 0.03;

export function stoneWalls(put: Put, body: Body, r: () => number): void {
  const rows = Math.round(HIGH / 0.166);
  const tall = HIGH / rows;
  for (let i = 0; i < rows; i++) {
    const from = 0.05 + (0.5 * i) / rows;
    const rough = Math.floor(r() * 1000);
    // The mortar only once the row is full, and a little lower than its stones, or it would stand above them as a dark strip.
    put(from + 0.5 / rows, () => body.band(i * tall, (i + 1) * tall, -0.035, () => c.mortar, rolls(rough), 0, undefined, 0, DEEP));
    const slip = r() * 0.27; // or the joints of all rows would lie above each other
    for (const { from: start, to: end, low, high } of free(body, i * tall, (i + 1) * tall)) {
      // One more in every second row, so that between door and window a wide one lies over two narrow ones.
      // Above an opening a single one lies from side to side, or some would hang in the air.
      const n = low > i * tall + 1e-6 ? 1 : Math.max(1, Math.round((end - start) / 0.27 + (i % 2 ? 0.55 : 0)));
      const widths = Array.from({ length: n }, () => 0.75 + r() * 0.6);
      const all = widths.reduce((a, b) => a + b, 0);
      let s = start + (!body.open && end - start > body.rim.long - 0.01 ? slip : 0);
      for (const w of widths) {
        const wide = (w / all) * (end - start);
        const [mid, y, seed, tone, late, off] = [s + wide / 2, (low + high) / 2, r() * 999, r(), r(), r()];
        s += wide;
        put(from + (0.5 / rows) * late, () => {
          // A stone is flat and the wall is not: the more it bends behind it, the deeper it lies, or its ends would stick out.
          const bend = body.at(mid - wide / 2, y).at.lerp(body.at(mid + wide / 2, y).at, 0.5).distanceTo(body.at(mid, y).at);
          const { at, out } = body.at(mid, y, -0.01 + off * 0.02 - bend * 0.45);
          return place(block(wide * body.swell(y) - 0.016, high - low - 0.014, 0.11, shade(pick(c.stones, tone), 0.94 + off * 0.1), seed), at, new Vector3(0, 1, 0), out);
        });
      }
    }
  }
}

/** What it stands on. In flat land that is hidden, on a slope one sees it on the lower side. It ends a little below the ground, or it would
 *  show as a line in the doorway; the walls reach down to it. */
export const footing = (body: Body) => body.band(-0.7, -DEEP, 0.015, (roll) => shade(pick(c.stones, roll), 0.8), rolls(7), 0.004, body.open ? undefined : 24);

/** How thick walls of clay are. Once door, window and roof are in, one sees only their face. */
const CLAY = 0.14;

/** Laid on in rolls of clay, one above the other. Painted down to a hand above the ground, with a lighter band below the eaves. */
export function clayWalls(put: Put, body: Body, r: () => number, paint?: Color): void {
  const rows = Math.round(HIGH / 0.145);
  const high = HIGH / rows;
  const natural = (roll: number) => c.clays[0].clone().lerp(pick(c.clays, roll * 7), 0.4);
  const light = paint?.clone().lerp(palette.snow.white, 0.55);
  for (let i = 0; i < rows; i++) {
    const seed = Math.floor(r() * 1000);
    const tone = (painted: boolean) => (roll: number) => (!painted || !paint || i === 0 ? natural(roll) : shade(i === rows - 2 ? light! : paint, 0.98 + roll * 0.04));
    put(0.05 + (0.5 * i) / rows, () => body.band(i ? i * high : -DEEP, (i + 1) * high + 0.004, 0.03, tone(false), rolls(seed), 0.006, undefined, body.holes ? CLAY : 0));
    // The paint comes last, over the clay.
    if (paint && i) put(0.93 + 0.005 * i, () => body.band(i * high, (i + 1) * high + 0.004, 0.034, tone(true), rolls(seed), 0.006));
  }
}

/** By how much door and window stand out, or the clay, which is laid on, would cover them. */
const CLEAR = { stone: 0, clay: 0.045 };
/** How deep the frame of the door goes in, back to a wall that curves away from it. */
const FRAME = 0.24;

/** The door with its arch, and the slab in front of it. */
export function door(put: Put, body: Body, r: () => number, walls: Walls): void {
  const z = body.reach(body.rim.b, 0, DOOR.high + DOOR.half) + CLEAR[walls];
  const { half, high, rim } = DOOR;
  const up = new Vector3(0, 1, 0);
  const color = (roll: number) => (walls === "stone" ? shade(pick(c.stones, roll), 1.04) : shade(c.rim, 0.94 + roll * 0.1));
  const front = (g: BufferGeometry, x: number, y: number, off: number) => g.translate(x, y, z + off);
  // The stones of the arch and those below them on both sides. Each comes when the wall is as high as it is.
  const [pieces, posts] = [7, 3];
  const when = (y: number) => 0.05 + (0.5 * y) / HIGH;
  for (let i = 0; i < pieces; i++) {
    const [a, seed, tone] = [((i + 0.5) / pieces) * Math.PI, r() * 999, r()];
    put(when(high + Math.sin(a) * half), () => {
      const out = new Vector3(Math.cos(a), Math.sin(a), 0);
      return place(block((Math.PI * (half + rim / 2)) / pieces, rim, FRAME, color(tone), seed, 0.9), new Vector3(out.x * (half + rim / 2), high + out.y * (half + rim / 2), z + 0.075 - FRAME / 2), out, new Vector3(0, 0, 1));
    });
  }
  for (const s of [-1, 1]) for (let i = 0; i < posts; i++) {
    const [seed, tone] = [r() * 999, r()];
    put(when((i * high) / posts), () => front(block(rim, high / posts - 0.008, FRAME, color(tone), seed, 0.9), s * (half + rim / 2), ((i + 0.5) * high) / posts, 0.075 - FRAME / 2));
  }
  // The dark between its boards comes with them: until then one looks inside.
  put(0.9, () => front(tint(new BoxGeometry(half * 2, high + half * 0.7, 0.02), c.char), 0, (high + half * 0.7) / 2, 0.005));
  for (let i = 0; i < 4; i++) {
    const [x, tone] = [((i - 1.5) / 4) * half * 2, r()];
    const tall = high + Math.sqrt(Math.max(0, half ** 2 - (Math.abs(x) + half * 0.12) ** 2));
    put(0.9 + 0.006 * i, () => front(tint(new BoxGeometry((half * 2) / 4 - 0.006, tall, 0.045), shade(pick(c.sawn, tone), 0.74), shade(pick(c.sawn, tone), 0.62)), x, tall / 2, 0.025));
  }
  for (const y of [0.15, 0.48]) put(0.93, () => front(tint(new BoxGeometry(half * 1.9, 0.035, 0.02), shade(c.log, 0.8)), 0, y, 0.055));
  put(0.93, () => front(tint(stick(0.02, 0.02, 0.03, 6).rotateX(Math.PI / 2), c.heart), half * 0.55, 0.3, 0.075));
  // Only one, or it would lie in the middle of the next cell.
  const [x, turn, seed, tone] = [(r() - 0.5) * 0.06, (r() - 0.5) * 0.2, r() * 999, r()];
  put(0.96, () => place(block(0.34, 0.17, 0.05, walls === "stone" ? pick(c.stones, tone) : shade(pick(c.sawn, tone), 1.05), seed, 0.94).rotateZ(turn), new Vector3(x, 0.012, z + 0.17), new Vector3(0, 0, -1), up));
}

/** The window: its frame, and the light behind it on its own, as it shines at night. */
export function window(put: Put, light: Put, body: Body, walls: Walls): void {
  const { half, from, to } = WINDOW;
  const [x, mid, tall] = [body.reach(body.rim.a, from, to) + CLEAR[walls], (from + to) / 2, to - from];
  const side = (g: BufferGeometry, along: number, y: number, off: number) => g.translate(along, y, off).rotateY(Math.PI / 2).translate(x, mid, 0);
  const wood = shade(c.log, 0.86);
  for (const s of [-1, 1]) {
    put(0.86, () => side(tint(new BoxGeometry(0.05, tall + 0.08, 0.16), wood), s * (half + 0.01), 0, -0.028));
    put(0.86, () => side(tint(new BoxGeometry(half * 2 + 0.1, 0.05, s < 0 ? 0.19 : 0.16), wood), 0, s * (tall / 2 + 0.01), s < 0 ? -0.016 : -0.028));
  }
  put(0.88, () => side(tint(new BoxGeometry(0.026, tall, 0.03), wood), 0, 0, 0.03));
  put(0.88, () => side(tint(new BoxGeometry(half * 2, 0.026, 0.03), wood), 0, 0, 0.03));
  put(0.94, () => side(tint(new BoxGeometry(half * 2, tall, 0.02), c.char), 0, 0, 0.004));
  light(0.94, () => side(tint(new BoxGeometry(half * 2 - 0.02, tall - 0.02, 0.01), c.window), 0, 0, 0.02));
}

/** Where a gable is closed: from the top of the wall up to the roof. */
function gables(put: Put, body: Body, roof: Slope, r: () => number, wall: (roll: number) => Color, boards: boolean): void {
  const deep = body.rim.b * body.swell(HIGH);
  const x = body.rim.a * body.swell(HIGH) - 0.03;
  const low = HIGH - 0.05;
  const under = (z: number) => {
    let t = 0;
    while (t < 1 && roof.at(0, t).at.z > Math.abs(z)) t += 0.01;
    return roof.at(0, t).at.y - 0.03;
  };
  const n = 8;
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const [a, b, tone] = [-deep + (2 * deep * i) / n, -deep + (2 * deep * (i + 1)) / n, r()];
    put(0.6 + 0.004 * i, () => {
      const [ya, yb] = [under(a), under(b)];
      const gap = boards ? 0.005 : 0;
      const [p, q, v, w] = [[s * x, low, a + gap], [s * x, low, b - gap], [s * x, yb, b - gap], [s * x, ya, a + gap]];
      const outer = s > 0 ? [p, w, v, p, v, q] : [p, v, w, p, q, v];
      if (boards || !body.holes) return colored(outer.flat(), [wall(tone), wall(tone)]);
      // Of clay it is as thick as the wall below it.
      const [k, l, m, o] = [p, q, v, w].map(([, y, z]) => [s * (x - CLAY), y, z]);
      return colored([...outer, k, m, o, k, l, m, w, v, m, w, m, o].flat(), Array.from({ length: 6 }, () => wall(tone)));
    });
  }
}

/** Bent wood below a rectangular roof, from the eaves over the ridge down to those on the other side: a beam, or the boards the tiles lie on.
 *  `x`: where its middle is along the ridge; `low` and `high`: how far from the roof its lower and its upper side are. */
function bent(slope: Slope, x: number, wide: number, low: number, high: number, color: Color): BufferGeometry {
  const ups = [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85];
  const spots: [number, number][] = [...ups.map((t): [number, number] => [t, -1]), [1, 0], ...ups.map((t): [number, number] => [t, 1]).reverse()];
  const ring = ([t, side]: [number, number]) =>
    [[-1, low], [1, low], [1, high], [-1, high]].map(([e, off]) => (side ? slope.at(0, t, off, side).at : new Vector3(0, slope.top + off, 0)).setX(x + (e * wide) / 2).toArray());
  const rings = spots.map(ring);
  const [p, tones]: [number[], Color[]] = [[], []];
  const face = (a: number[], b: number[], d: number[], e: number[], by: number) => (p.push(...a, ...b, ...d, ...a, ...d, ...e), tones.push(shade(color, by), shade(color, by)));
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < 4; k++) face(rings[i - 1][k], rings[i][k], rings[i][(k + 1) % 4], rings[i - 1][(k + 1) % 4], [0.74, 1, 0.9, 1][k]);
  for (const end of [rings[0], rings.at(-1)!]) face(end[0], end[1], end[2], end[3], 0.9);
  return colored(p, tones);
}

/** Where the tiles or boards of a row lie on a rectangular roof, so that all rows reach the edge and no joint lies over another: every second
 *  row of tiles begins and ends with half a one, and every second row of boards has one less, which are wider. */
function courses({ along }: Slope, row: number, kind: "stone" | "wood"): { s: number; side: number; wide: number }[] {
  const reach = along + 0.02; // a little over the wood below them
  const n = Math.round((2 * reach) / (kind === "stone" ? 0.29 : 0.22)) - (kind === "wood" ? row % 2 : 0);
  const each = (2 * reach) / n;
  const ends = Array.from({ length: n + 1 }, (_, k) => -reach + each * k);
  const cuts = kind === "stone" && row % 2 ? [-reach, ...ends.slice(0, -1).map((s) => s + each / 2), reach] : ends;
  return [-1, 1].flatMap((side) => cuts.slice(1).map((to, k) => ({ s: (cuts[k] + to) / 2, side, wide: to - cuts[k] })));
}

function roofing(put: Put, slope: Slope, form: Form, kind: Roof, r: () => number): void {
  const [from, till] = [0.64, 0.9];
  const turn = (row: number, rows: number, roll: number) => from + (till - from) * Math.min(0.999, (row + roll * 1.3) / (rows + 0.3));
  // The poles it lies on.
  if (form === "round") for (let i = 0; i < 9; i++) put(0.55 + 0.006 * i, () => pole(slope.at((i / 9) * Math.PI * 2, 0.08, -0.05).at.toArray(), [0, slope.top - 0.04, 0], 0.035, c.pole));
  else if (kind !== "straw") {
    // Its rafters are bent as the roof is; the outer ones are stouter, as one sees them at both ends. They reach up to what lies on them.
    const end = slope.along - 0.035;
    for (const [i, x] of [-end, -end / 3, end / 3, end].entries()) put(0.55 + 0.008 * i, () => bent(slope, x, i % 3 ? 0.05 : 0.07, i % 3 ? -0.085 : -0.1, i % 3 ? -0.03 : 0.035, i % 3 ? c.boards[1] : c.boards[2].clone().lerp(c.cut, 0.45)));
    // Only once the lowest tiles or boards lie: until then the top of the wall would be seen through it.
    put(0.72, () => bent(slope, 0, 2 * slope.along - 0.08, -0.045, -0.025, c.boards[1]));
  } else {
    const end = slope.row(0, 1, 0.5).at(-1)!;
    const along = end.s + end.wide / 2 - 0.08;
    for (const x of [-along, -along / 3, along / 3, along]) for (const side of [-1, 1]) put(0.55 + 0.01 * (x / along + 1), () => pole(slope.at(x, 0.05, -0.05, side).at.toArray(), slope.at(x, 1, -0.05, side).at.toArray(), 0.035, c.pole));
    put(0.58, () => pole([-along - 0.06, slope.top - 0.06, 0], [along + 0.06, slope.top - 0.06, 0], 0.04, c.pole));
  }
  const rows = kind === "wood" ? 2 : Math.max(3, Math.round(slope.long / (kind === "straw" ? 0.27 : 0.25)));
  const step = slope.long / rows;
  const under = shade(kind === "straw" ? c.thatch[1] : kind === "stone" ? c.slate[2] : c.boards[3], 0.62);
  for (let i = 0; i < rows; i++) {
    const shift = kind === "stone" ? (i % 2 ? 0.5 : 0) : r();
    // What one sees between the pieces.
    put(turn(i, rows, 0.2), () => {
      if (kind === "straw") return padding(slope, form, i / rows, (i + 1) / rows, THICK);
      const p: number[] = [];
      const [a, b] = [i / rows, (i + 1) / rows];
      // Under boards it rises with their lower ends, or one could see the top of the wall between them.
      const [low, high] = kind === "wood" ? [0.055, 0.015] : [-0.02, -0.02];
      for (const { s, side, wide } of slope.row(0, 0.3, 0.5)) {
        const w = form === "round" ? Math.PI / slope.row(0, 0.3, 0.5).length : wide / 2;
        // Not as far as the edge, or it would be seen there.
        const x = (e: number) => (form === "round" ? s + e * w : (s + e * w) * (1 - 0.07 / slope.along));
        const [k, l, m, n] = [slope.at(x(-side), a, low, side), slope.at(x(side), a, low, side), slope.at(x(side), b, high, side), slope.at(x(-side), b, high, side)].map((q) => q.at.toArray());
        p.push(...k, ...l, ...m, ...k, ...m, ...n);
      }
      return colored(p, Array.from({ length: p.length / 9 }, () => under));
    });
    const middle = (i + 0.5) / rows;
    for (const { s, side, wide } of kind !== "straw" && form === "rect" ? courses(slope, i, kind) : slope.row(kind === "wood" ? middle - 0.3 : Math.max(0, middle - 0.1), kind === "straw" ? 0.25 : kind === "stone" ? 0.29 : 0.235, form === "rect" ? 0.5 + (shift - 0.5) * 0.9 : shift)) {
      const [tone, lean, late, more, seed] = [r(), r() - 0.5, r(), r(), r() * 999];
      if (kind === "straw") {
        const long = step * (1.16 + more * 0.3);
        const make = bundle(wide * 1.25, long, 1, r);
        put(turn(i, rows, late), () => {
          const { at, up, out } = slope.at(s, middle, THICK * 0.72 + 0.02, side);
          return place(make().rotateZ(lean * 0.14).rotateX(tilt(long, THICK * 0.5)), at, up, out);
        });
      } else if (kind === "stone") {
        const long = step * (1.3 + more * 0.12);
        put(turn(i, rows, late), () => {
          const { at, up, out } = slope.at(s, middle - 0.02, 0.04, side);
          return place(block(wide * 0.97, long, 0.06, shade(pick(c.slate, tone), 0.94 + more * 0.12), seed, 0.9).rotateZ(lean * 0.06).rotateX(tilt(long, 0.05)), at, up, out);
        });
      } else {
        // In two rows, the upper one over the lower one. On a round roof they get narrower towards the top, those above almost to a point.
        const long = step * (1.2 + more * 0.08);
        const top = form === "rect" ? 1 : i ? 0.14 : 0.53;
        put(turn(i, rows, late), () => {
          const { at, up, out } = slope.at(s, middle - more * 0.02, 0.055 + 0.022 * (tone > 0.5 ? 1 : 0), side);
          const color = shade(pick(c.boards, tone), 0.94 + more * 0.12);
          return place(board(wide * 0.95, long, 0.115, color, seed, top).rotateZ(lean * 0.03).rotateX(tilt(long, 0.07)), at, up, out);
        });
      }
    }
  }
  // Its top.
  if (form === "round") {
    if (kind === "straw") {
      for (let i = 0; i < 7; i++) {
        const make = bundle(0.22, 0.3, 1.05, r);
        put(0.91, () => {
          const { at, up, out } = slope.at((i / 7) * Math.PI * 2, 0.84, THICK * 0.7);
          return place(make().rotateX(tilt(0.27, 0.05)), at, up, out);
        });
      }
      put(0.92, () => tint(stick(0.085, 0.11, 0.05, 8).translate(0, slope.top + 0.17, 0), c.cord));
      put(0.92, () => tint(stick(0.045, 0.1, 0.1, 7).translate(0, slope.top + 0.24, 0), c.thatch[0], c.thatch[1]));
    } else {
      const color = kind === "stone" ? c.slate : c.boards;
      const wide = kind === "stone" ? 1 : 1.25;
      put(0.91, () => tint(stick(0.11 * wide, 0.14 * wide, 0.08, 9).translate(0, slope.top + 0.02, 0), shade(color[1], 0.86)));
      put(0.92, () => tint(stick(0.085 * wide, 0.1 * wide, 0.08, 9).translate(0, slope.top + 0.1, 0), color[kind === "stone" ? 3 : 2], color[1]));
    }
    return;
  }
  if (kind === "wood") {
    // One long beam closes it, where the boards of both sides meet.
    const [tone, seed] = [r(), r() * 999];
    put(0.91, () => board(0.133, 2 * slope.along + 0.06, 0.084, shade(pick(c.boards, tone), 1.04), seed).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).translate(0, slope.top + 0.085, 0));
    return;
  }
  const n = kind === "straw" ? 5 : 6;
  const ends = slope.row(0, 1, 0.5);
  const along = Math.max(...ends.map((e) => e.s + e.wide / 2));
  // Straw is bent over the ridge, which makes it round.
  if (kind === "straw") put(0.905, () => pole([-along - 0.02, slope.top + 0.05, 0], [along + 0.02, slope.top + 0.05, 0], 0.14, shade(c.thatch[1], 0.86), 8));
  for (let i = 0; i < n; i++) {
    const [x, tone, seed] = [-along + ((i + 0.5) * 2 * along) / n, r(), r() * 999];
    for (const side of [-1, 1]) {
      const make = bundle(((2 * along) / n) * 1.25, 0.4, 1.05, r);
      put(0.905 + 0.002 * i, () => {
        const { at, up, out } = slope.at(x, kind === "straw" ? 0.84 : 0.955, kind === "straw" ? THICK * 0.85 : 0.085, side);
        if (kind === "straw") return place(make().rotateX(tilt(0.4, 0.05)), at, up, out);
        const color = pick(c.slate, tone);
        return place(block((2 * along) / n + 0.01, 0.16, 0.05, color, seed + side, 0.92), at, up, out);
      });
    }
  }
}

/** Beside the top, behind it as one looks at the house. */
function chimney(put: Put, slope: Slope, form: Form, walls: Walls, roof: Roof, r: () => number): Vector3 {
  const [x, z] = form === "round" ? [0.2, -0.13] : [0.25, -0.13];
  const colors = walls === "stone" ? c.stones : c.clays;
  const away = form === "round" ? Math.hypot(x, z) : Math.abs(z);
  let t = 0;
  while (t < 1 && Math.hypot(...(form === "round" ? [slope.at(0, t).at.x, slope.at(0, t).at.z] : [slope.at(0, t).at.z])) > away) t += 0.01;
  const [low, high] = [slope.at(0, t).at.y - 0.14, slope.top + { straw: 0.3, wood: 0.23, stone: 0.17 }[roof]]; // straw lies thick around it, and a beam beside it
  return stack(put, x, z, low, high, colors, r);
}

/** From here on the chimney is complete, and can smoke. */
const TOPPED = 0.965;
/** A chimney from one height to another. Returns where smoke comes out of it. */
export function stack(put: Put, x: number, z: number, low: number, high: number, colors: readonly Color[], r: () => number): Vector3 {
  const rows = Math.max(3, Math.round((high - low) / 0.12));
  for (let i = 0; i < rows; i++) {
    const [tone, seed, turn] = [r(), r() * 999, (r() - 0.5) * 0.14];
    put(0.93 + 0.004 * i, () => tint(crumple(new BoxGeometry(0.17, (high - low) / rows - 0.006, 0.17), 0.016, seed), shade(pick(colors, tone), 0.9 + tone * 0.12)).rotateY(turn).translate(x, low + ((i + 0.5) * (high - low)) / rows, z));
  }
  for (const s of [-1, 1]) {
    put(0.965, () => tint(new BoxGeometry(0.23, 0.07, 0.06), shade(colors[2], 1.02), colors[1]).translate(x, high + 0.03, z + s * 0.085));
    put(0.965, () => tint(new BoxGeometry(0.06, 0.07, 0.11), shade(colors[2], 0.96), colors[1]).translate(x + s * 0.085, high + 0.03, z));
  }
  put(TOPPED, () => tint(new BoxGeometry(0.11, 0.02, 0.11), c.char).translate(x, high + 0.01, z));
  return new Vector3(x, high + 0.04, z);
}

/** All that makes it look as it does, in one word. */
export const nameOf = ({ form, walls, roof, paint, seed = 1, round = 1 }: House) => [form, walls, roof, walls === "clay" && paint ? paint.getHexString() : "", seed, round.toFixed(2)].join(" ");

/** Keeps where the smoke of a house comes out, if it has a chimney, together with its shape. */
export const vented = (g: BufferGeometry, vent: Vector3 | null): BufferGeometry => Object.assign(g, { userData: { vent } });
export const ventOf = (g: BufferGeometry): Vector3 | null => (g.userData.vent as Vector3 | null | undefined) ?? null;

/** A house so far as it is built: what is solid, and the light in its window, or null until there is any. */
export function buildHouse(house: House, state = 1): { solid: BufferGeometry; light: BufferGeometry | null } {
  const { form, walls, roof, paint, seed = 1, round = 1 } = house;
  const [solid, light]: [BufferGeometry[], BufferGeometry[]] = [[], []];
  const into = (parts: BufferGeometry[]): Put => (from, make) => void (state > from && parts.push(make()));
  const [put, shine] = [into(solid), into(light)];
  const body = Body.alone(form, round, state < 0.95);
  const slope = slopeOf(body, roof, form);
  // Each part has dice of its own, so that none changes with what another is made of.
  const dice = (part: number) => rolls(seed * 31 + part);
  // First its outline on the ground, open where the doors will be.
  const marks = dice(9);
  for (let i = 0; i < 12; i++) {
    const [s, k] = [((i + marks() * 0.4) / 12) * body.rim.long, marks() * 999];
    if (body.openings.some((o) => o.kind === "door" && Math.min(Math.abs(s - o.at), body.rim.long - s + o.at) < DOOR.half)) continue;
    put(0, () => place(block(0.13, 0.09, 0.1, walls === "stone" ? c.stones[1] : c.clays[1], k), body.at(s, 0.03).at, new Vector3(0, 1, 0), body.at(s, 0).out));
  }
  put(0.02, () => footing(body));
  if (walls === "stone") stoneWalls(put, body, dice(1));
  else clayWalls(put, body, dice(1), paint);
  // Two doors and two windows, each opposite the other: from every corner one sees one of both.
  const turned = (to: Put, k: number): Put => (from, make) => to(from, () => (k ? make().rotateY((k * Math.PI) / 2) : make()));
  for (const k of [0, 2]) door(turned(put, k), body, dice(k ? 6 : 2), walls);
  for (const k of [0, 2]) window(turned(put, k), turned(shine, k), body, walls);
  const plain = paint ?? null;
  if (form === "rect") gables(put, body, slope, dice(3), walls === "stone" ? (t) => shade(pick(c.sawn, t), 0.78) : (t) => shade(plain && state > 0.95 ? plain : pick(c.clays, t), 0.93 + t * 0.06), walls === "stone");
  roofing(put, slope, form, roof, dice(4));
  const vent = chimney(put, slope, form, walls, roof, dice(5));
  return { solid: vented(merge(solid), state > TOPPED ? vent : null), light: light.length ? merge(light) : null };
}

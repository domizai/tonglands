/** The outline of a body as a formula. All bodies are one curve turned around an axis; five numbers, each from -1
 *  to 1, bend that curve. With all of them at 0 it is the bean. Whatever the shape, the body keeps its volume: a
 *  shape must not look like strength. */

export interface Shape {
  /** 1: wide at the top, an upside-down pear; -1: wide at the bottom, a pear. */
  top: number;
  /** 1: a waist below the face, as a butternut or a peanut has; -1: a belly instead. */
  waist: number;
  /** 1: nearly a box; -1: pointed. */
  corner: number;
  /** Bent and lumpy as a potato, to one side or the other. There is no gene for it: they all are straight. */
  crooked: number;
  /** 1: tall and slender; -1: short and wide. */
  slender: number;
}
export const GENES = ["top", "waist", "corner", "crooked", "slender"] as const;
export const BEAN: Shape = { top: 0, waist: 0, corner: 0, crooked: 0, slender: 0 };

/** The bean, from its base to its top: how wide, at what height. And how deep, for its width. */
export const OUTLINE: [r: number, y: number][] = [[0, 0], [0.43, 0], [0.55, 0.18], [0.555, 0.56], [0.49, 0.92], [0.35, 1.2], [0.16, 1.34], [0, 1.37]];
export const DEEP = 0.92;
export const TOP = 1.37;
const WIDEST = 0.6;
/** Where the other shapes have their rings. */
const RINGS = [0, 0.09, 0.18, 0.3, 0.42, 0.54, 0.66, 0.78, 0.9, 1.01, 1.11, 1.2, 1.28, 1.34];
/** Bodies have eight sides, one of them in front: in the middle of a side they are narrower than at its edges. */
const SIDE = Math.cos(Math.PI / 8);

/** A smooth curve through the points of the bean, without swinging past them. */
const bean = (() => {
  const p = OUTLINE.slice(1);
  const slope = p.slice(1).map(([r, y], i) => (r - p[i][0]) / (y - p[i][1]));
  const at = p.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined) return b;
    if (b === undefined) return a;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (y: number): number => {
    if (y >= TOP) return 0;
    const i = Math.max(0, p.findIndex(([, h]) => h > y) - 1);
    const h = p[i + 1][1] - p[i][1];
    const t = Math.max(0, (y - p[i][1]) / h);
    const [t2, t3] = [t * t, t * t * t];
    return p[i][0] * (2 * t3 - 3 * t2 + 1) + at[i] * h * (t3 - 2 * t2 + t) + p[i + 1][0] * (3 * t2 - 2 * t3) + at[i + 1] * h * (t3 - t2);
  };
})();
const bump = (v: number) => Math.exp(-v * v);

export class Outline {
  readonly plain: boolean;
  private readonly fill: number = 1;

  constructor(readonly shape: Shape) {
    this.plain = GENES.every((g) => g === "slender" || Math.abs(shape[g]) < 1e-3);
    if (this.plain) return;
    let [volume, usual, most] = [0, 0, 0];
    for (let y = 0.01; y < TOP; y += 0.02) {
      const r = this.radius(y);
      volume += r * r;
      usual += bean(y) ** 2;
      most = Math.max(most, r);
    }
    this.fill = Math.min(Math.sqrt(usual / volume), WIDEST / most);
  }

  /** How far the edges are from the axis at a height, without lumps. */
  radius(y: number): number {
    if (this.plain) return bean(y);
    const { top, waist, corner } = this.shape;
    const u = y / TOP;
    const r = 0.555 * (bean(y) / 0.555) ** (2 ** (-corner * 0.9)) * Math.exp(top * 0.95 * (u - 0.42));
    return this.fill * r * (1 - Math.max(0, waist) * 0.42 * bump((u - 0.5) / 0.15)) * (1 + Math.max(0, -waist) * 0.3 * bump((u - 0.38) / 0.2));
  }

  /** How far the axis is from the middle at a height: the crooked ones lean over and back again. */
  bend(y: number): number {
    return this.shape.crooked * 0.15 * Math.sin((y / TOP) * Math.PI * 1.15);
  }

  /** Lumps and hollows in a direction; 0 is in front, a quarter turn is on its left. Hardly any in the face. */
  lump(way: number, y: number): number {
    const much = Math.abs(this.shape.crooked);
    if (much < 1e-3) return 1;
    const a = Math.sign(this.shape.crooked) * way;
    const wave = 0.6 * Math.sin(2 * a + 1.3 + y * 3.8) + 0.6 * Math.sin(a + 4.1 - y * 5.2);
    return 1 + much * 0.17 * wave * (1 - 0.6 * Math.max(0, Math.cos(way)));
  }

  /** How far it is from the axis to the middle of the side in one of the eight directions. */
  reach(way: number, y: number): number {
    return this.radius(y) * this.lump(way, y) * SIDE;
  }

  /** How far back the body reaches at a height, so far to the side of the middle; less than 0 where one is beside it. */
  behind(x: number, y: number): number {
    if (y <= 0 || y >= TOP) return -1;
    const aside = x - this.bend(y);
    const r = this.reach(Math.PI - Math.asin(Math.max(-1, Math.min(1, aside / (this.radius(y) * SIDE)))), y);
    return Math.abs(aside) < r ? DEEP * Math.sqrt(r * r - aside * aside) : -1;
  }

  /** The least of all sides: whatever is closer to the axis is inside. */
  inside(y: number): number {
    return Math.min(...Array.from({ length: 16 }, (_, i) => this.radius(y) * this.lump((i * Math.PI) / 8, y))) * SIDE;
  }

  /** How high the body still is at some distance from the axis. */
  height(r: number): number {
    for (let y = TOP; y > 0; y -= 0.01) if (this.radius(y) >= r) return y;
    return 0;
  }

  /** The widest place between two heights. */
  widest(from: number, to: number): number {
    let most = 0;
    for (let y = from; y <= to; y += 0.02) most = Math.max(most, this.radius(y));
    return most;
  }

  /** The curve to turn, from the base to the top. */
  get rings(): [r: number, y: number][] {
    if (this.plain) return OUTLINE;
    return [[0, 0], ...RINGS.map((y): [number, number] => [this.radius(y), y]), [0, TOP]];
  }
}

/** How the monster strikes: each way of it is a few poses at certain moments, and it glides from one to the next. A fist swings around its
 *  shoulder on the way, never straight through it, or its elbow would turn over.
 *
 *  Places are measured in the monster's own cells, on the ground between its feet: out to the side of the arm, up, and ahead. */

import { MathUtils, Vector3 } from "three";

type Place = [out: number, up: number, ahead: number];
/** What an arm swings around: "over" in front of it from the ground to above its head, "out" the same at its side, "across" level. */
export type Swing = "over" | "out" | "across";
type Ease = "soft" | "hit" | "off";

/** Where a fist is at a moment, and how it got there. */
interface Fist {
  at: Place;
  swing?: Swing;
  /** Where its elbow points, if not where that of a swinging arm does. */
  elbow?: Place;
  /** In the air its claws reach on from its arm; on the ground it lies flat. */
  air?: boolean;
  /** How high it is lifted on the way, so that it doesn't drag along the ground. */
  lift?: number;
  ease?: Ease;
}
/** What its body does, next to how it stands. */
export interface Stance {
  /** How far it leans ahead, and its head beyond that: nodding is above 0. */
  lean: number;
  nod: number;
  /** To which side it turns and tilts, above 0 the shoulder of its second arm going back and up. */
  turn: number;
  tilt: number;
  /** How far its body is ahead of its place and above it. */
  ahead: number;
  rise: number;
  gape: number;
}
interface Pose extends Partial<Stance> {
  t: number;
  /** Its two fists; null: on the ground, where it stands on it. */
  fists: [Fist | null, Fist | null];
  ease?: Ease;
  /** Here the blow lands. */
  lands?: boolean;
}
export interface Strike {
  name: string;
  /** The last pose is the first again, or with `turns` its mirror image: then the other arm is next. */
  poses: Pose[];
  turns?: boolean;
  /** What comes before the first time. */
  before?: Pose[];
}

/** How fast it strikes: so many times as fast as the poses say. */
export const PACE = 1.35;

const REST: [null, null] = [null, null];
const both = (f: Fist): [Fist, Fist] => [f, f];

// One fist after the other: while one is on the ground, the other is in the air.
const [DOWN, UP]: Fist[] = [{ at: [0.75, 0.22, 1.5] }, { at: [1.6, 2.8, 1.05], air: true }];
const RAISED: Pose = { t: 0, fists: [DOWN, UP], lean: 0.05, turn: 0.2, tilt: 0.1, gape: 0.4 };

export const STRIKES = {
  slam: {
    name: "Both fists",
    poses: [
      { t: 0, fists: REST },
      { t: 0.75, fists: both({ at: [1.1, 4, 0.55], elbow: [1, -0.2, 0.35], air: true }), lean: -0.62, nod: -0.6, rise: 0.07, gape: 0.5 },
      { t: 0.95, fists: both({ at: [1.05, 4.1, 0.35], elbow: [1, -0.2, 0.35], air: true }), lean: -0.68, nod: -0.65, rise: 0.08, gape: 0.55 },
      { t: 1.12, fists: both({ at: [0.48, 0.24, 1.75], elbow: [1, 0.2, -0.3] }), lean: 0.26, nod: 0.1, rise: -0.1, ahead: 0.14, gape: 0.35, ease: "hit", lands: true },
      { t: 1.45, fists: both({ at: [0.48, 0.24, 1.75] }), lean: 0.2, nod: 0.05, rise: -0.08, ahead: 0.12, gape: 0.2 },
      { t: 2.05, fists: REST },
      { t: 2.4, fists: REST },
    ],
  },
  fists: {
    name: "Fist after fist",
    turns: true,
    before: [{ t: 0, fists: REST }, { ...RAISED, t: 0.5, fists: [{ ...DOWN, lift: 0.3 }, UP] }],
    poses: [
      RAISED,
      { t: 0.14, fists: [DOWN, { ...UP, at: [1.6, 2.95, 0.9] }], lean: 0, turn: 0.24, tilt: 0.12, gape: 0.45 },
      { ...RAISED, t: 0.5, fists: [UP, { ...DOWN, ease: "hit" }], turn: -0.2, tilt: -0.1, lands: true },
    ],
  },
  claws: {
    name: "Claws across",
    turns: true,
    poses: [
      { t: 0, fists: REST },
      { t: 0.6, fists: [null, { at: [2.3, 2.7, -0.1], swing: "out", elbow: [-0.1, 0.5, -1], air: true }], lean: -0.12, nod: 0, turn: 0.42, tilt: 0.08, gape: 0.45 },
      { t: 0.78, fists: [null, { at: [2.25, 2.8, -0.25], swing: "out", elbow: [-0.1, 0.5, -1], air: true }], lean: -0.14, nod: 0, turn: 0.48, tilt: 0.1, gape: 0.5 },
      { t: 1, fists: [null, { at: [-0.45, 1.05, 1.9], swing: "across", elbow: [0.5, 1, 0.5], air: true }], lean: 0.2, turn: -0.38, tilt: -0.06, ahead: 0.12, rise: -0.14, gape: 0.65, ease: "hit", lands: true },
      { t: 1.2, fists: [null, { at: [-0.75, 0.95, 1.55], swing: "across", elbow: [0.5, 1, 0.5], air: true }], lean: 0.2, turn: -0.44, tilt: -0.06, ahead: 0.14, rise: -0.16, gape: 0.4, ease: "off" },
      { t: 1.75, fists: REST },
      { t: 1.9, fists: REST },
    ],
  },
} satisfies Record<string, Strike>;
export type Way = keyof typeof STRIKES;

const eased = (t: number, how: Ease = "soft") => (how === "hit" ? t ** 2.2 : how === "off" ? 1 - (1 - t) ** 2.2 : t * t * (3 - 2 * t));
const ABOUT = { over: ["y", "z", "x"], out: ["y", "x", "z"], across: ["z", "x", "y"] } as const;

/** From one place to another around a shoulder, at `t` from 0 to 1. `s`: on which side the arm is. `follows`: it goes after a place that
 *  moves, which may be a little further back than it may swing by itself. */
export function around(shoulder: Vector3, from: Vector3, to: Vector3, t: number, swing: Swing, s: 1 | -1, follows = false): Vector3 {
  const [first, second, along] = ABOUT[swing];
  const mirror = second === "x" ? s : 1;
  const start = first === "y" ? -1 : 1; // from hanging down, or from straight ahead
  const polar = (p: Vector3) => {
    const [a, b] = [(p[first] - shoulder[first]) * start, (p[second] - shoulder[second]) * mirror];
    const angle = Math.atan2(b, a);
    // It never goes around the back.
    return [angle < -Math.PI / 2 ? angle + 2 * Math.PI : angle, Math.hypot(a, b)];
  };
  const [a, b] = [polar(from), polar(to)];
  const back = 2 * Math.PI - Math.abs(b[0] - a[0]);
  if (follows && back < Math.PI / 2) b[0] = a[0] - Math.sign(b[0] - a[0]) * back;
  const [angle, far] = [MathUtils.lerp(a[0], b[0], t), MathUtils.lerp(a[1], b[1], t)];
  const p = new Vector3();
  p[first] = shoulder[first] + start * Math.cos(angle) * far;
  p[second] = shoulder[second] + mirror * Math.sin(angle) * far;
  p[along] = MathUtils.lerp(from[along], to[along], t);
  return p;
}

export interface Moment {
  stance: Stance;
  /** How often a blow has landed so far. */
  landed: number;
  /** Where a fist is, how much it is in the air, and where its elbow points, as far as (`held`) it is told. */
  fist(i: 0 | 1, shoulder: Vector3, rest: Vector3): { at: Vector3; air: number; elbow: Vector3; held: number; swing: Swing };
}

const STANCE: Stance = { lean: 0, nod: 0, turn: 0, tilt: 0, ahead: 0, rise: 0, gape: 0 };
const SIDES = [-1, 1] as const;

/** What it does `since` seconds after it has begun to strike. */
export function striking({ poses, turns, before }: Strike, since: number): Moment {
  const lead = before?.at(-1)!.t ?? 0;
  const long = poses.at(-1)!.t;
  const first = since < lead;
  const round = first ? 0 : Math.floor((since - lead) / long);
  const t = first ? since : (since - lead) % long;
  const mirrored = !!turns && round % 2 === 1;
  const all = first ? before! : poses;
  const i = Math.max(1, all.findIndex((p) => p.t >= t));
  const [a, b] = [all[i - 1], all[i]] as [Pose, Pose];
  const share = MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
  const stance = { ...STANCE };
  for (const key of Object.keys(STANCE) as (keyof Stance)[]) stance[key] = MathUtils.lerp(a[key] ?? 0, b[key] ?? 0, eased(share, b.ease));
  if (mirrored) (stance.turn *= -1), (stance.tilt *= -1);
  return {
    stance,
    landed: (first ? 0 : round * poses.filter((p) => p.lands).length) + (first ? 0 : poses.filter((p) => p.lands && p.t <= t).length),
    fist(k, shoulder, rest) {
      const s = SIDES[k];
      const [from, to] = [a, b].map((p) => p.fists[mirrored ? 1 - k : k]);
      const place = (p?: Place) => new Vector3(...(p ?? [0, 0, 0])).multiply(new Vector3(s, 1, 1));
      const q = eased(share, to?.ease ?? b.ease);
      const [x, y] = [from, to].map((f) => (f ? place(f.at) : rest));
      const at = around(shoulder, x, y, q, to?.swing ?? "over", s);
      at.y += Math.sin(q * Math.PI) * (to?.lift ?? 0);
      return {
        at,
        swing: to?.swing ?? "over",
        air: MathUtils.lerp(Number(from?.air ?? false), Number(to?.air ?? false), q),
        elbow: place(from?.elbow ?? to?.elbow).lerp(place(to?.elbow ?? from?.elbow), q),
        held: MathUtils.lerp(Number(!!from?.elbow), Number(!!to?.elbow), q),
      };
    },
  };
}

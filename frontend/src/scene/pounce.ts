/** How a Snarl attacks. It has no legs and no arms: it crouches, throws its whole body at its prey and bites. What it does is
 *  told as where it is and how it holds itself at each moment, and Beast (beasts.ts) puts it into that pose. */

export interface Pose {
  /** Towards its prey, in shares of the way to it, and up and to the side, in cells. */
  ahead: number;
  up: number;
  aside: number;
  /** Bent forward, turned to the side and tipped over, in radians. */
  bent: number;
  turned: number;
  tipped: number;
  /** How high it is compared with sitting still: less than 1 is crouched. */
  tall: number;
  gapes: boolean;
}

export type Pounce = "leap" | "shake" | "snaps";
export const POUNCES: Record<Pounce, { name: string; lasts: number; bites: number }> = {
  leap: { name: "Leaps", lasts: 1.3, bites: 0.56 },
  shake: { name: "Grabs and shakes", lasts: 1.75, bites: 0.4 },
  snaps: { name: "Snaps three times", lasts: 1.35, bites: 0.34 },
};

const REST: Pose = { ahead: 0, up: 0, aside: 0, bent: 0, turned: 0, tipped: 0, tall: 1, gapes: true };

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
/** From 0 to 1 while t goes from a to b. */
const over = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
/** Up and down again between a and b. */
const arc = (t: number, a: number, b: number) => Math.sin(Math.PI * over(t, a, b));

/** Beside its prey, between two bites: low, its mouth open, swaying and trembling. `own`: a clock of its own. */
export function menace(own: number): Pose {
  return {
    ...REST, tall: 0.9 + Math.sin(own * 3.1) * 0.03, bent: 0.3 + Math.sin(own * 1.7) * 0.06, aside: Math.sin(own * 1.3) * 0.05, turned: Math.sin(own * 1.3 + 0.7) * 0.14,
    ahead: 0.06 + Math.sin(own * 2.1) * 0.05, tipped: Math.sin(own * 38) * 0.012, gapes: Math.sin(own * 1.9) + Math.sin(own * 4.3) * 0.6 > -0.7,
  };
}

/** Its prey has got away while it shook it: at which moment of the attack it goes on, so that it lets go without a jerk. */
export function letsGo(s: number): number {
  const { lasts, bites } = POUNCES.shake;
  const swing = (2 * Math.PI) / SWINGS;
  return s < bites ? s : s + Math.max(0, Math.floor((lasts - 0.55 - s) / swing)) * swing;
}
const SWINGS = 21; // radians a second

/** `s`: seconds since it began. */
export function pose(kind: Pounce, s: number): Pose {
  const { lasts, bites } = POUNCES[kind];
  const back = smooth(over(s, lasts - 0.42, lasts - 0.06)); // where it sat before
  const lands = Math.exp(-Math.max(0, s - (lasts - 0.08)) * 14);
  if (kind === "leap") {
    const low = smooth(over(s, 0, 0.26)) * (1 - over(s, 0.3, 0.38));
    const flies = over(s, 0.32, bites);
    const hangs = flies > 0 && back < 1;
    return {
      ahead: -0.22 * low + (flies ** 1.3) * (1 - back), up: 0.42 * arc(s, 0.32, bites + 0.02) + 0.05 * smooth(flies) * (1 - back) + 0.16 * arc(s, lasts - 0.42, lasts - 0.06), aside: 0,
      bent: -0.34 * low + 0.62 * smooth(flies) * (1 - back), turned: 0, tipped: 0,
      tall: 1 - 0.3 * low + 0.16 * arc(s, 0.32, bites) - (hangs ? 0 : 0.14 * arc(s, lasts - 0.1, lasts)) * lands,
      gapes: s < bites || s > lasts - 0.2,
    };
  }
  if (kind === "shake") {
    const low = smooth(over(s, 0, 0.18)) * (1 - over(s, 0.2, 0.3));
    const there = over(s, 0.22, bites) ** 1.4 * (1 - back);
    // It has got hold of it: from side to side, as hard as it can.
    const hard = over(s, bites, bites + 0.12) * (1 - over(s, lasts - 0.55, lasts - 0.42));
    const swing = Math.sin((s - bites) * SWINGS);
    return {
      ahead: -0.16 * low + there, up: 0.1 * arc(s, 0.22, bites) + 0.05 * hard * Math.abs(swing) + 0.1 * arc(s, lasts - 0.42, lasts - 0.06), aside: 0.07 * hard * swing,
      bent: -0.2 * low + 0.48 * there, turned: 0.5 * hard * swing, tipped: -0.3 * hard * swing, tall: 1 - 0.18 * low - 0.06 * hard, gapes: s < bites || s > lasts - 0.44,
    };
  }
  // Three short ones, the last the furthest.
  const one = 0.36;
  const n = Math.min(2, Math.floor(s / one));
  const at = s - n * one;
  const reach = [0.62, 0.74, 1][n];
  const goes = over(at, 0.14, 0.24) * (1 - smooth(over(at, 0.27, n < 2 ? one : one + 0.2)));
  const low = arc(at, 0, 0.17);
  return {
    ahead: -0.1 * low + reach * goes, up: 0.05 * goes, aside: [0.05, -0.05, 0][n] * goes, bent: -0.16 * low + 0.5 * goes, turned: [0.2, -0.2, 0][n] * goes, tipped: 0,
    tall: 1 - 0.12 * low, gapes: at < 0.24 || at > (n < 2 ? 0.33 : 0.5),
  };
}

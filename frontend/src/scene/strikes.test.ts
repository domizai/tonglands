import { type Object3D, Vector3 } from "three";
import { expect, test } from "vitest";
import { type Act, Monster, round, STAG } from "./monster";
import { around, PACE, type Strike, striking, STRIKES } from "./strikes";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const all: [string, Strike][] = Object.entries(STRIKES);
const long = ({ poses }: Strike) => poses.at(-1)!.t;

test("a fist swings around its shoulder, in front of it or at its side, never through it", () => {
  const [shoulder, low, high] = [v(0.9, 2.2, 0.4), v(1.3, 0.2, 0.9), v(1, 4, 0.2)];
  for (const [swing, there] of [["over", (p: Vector3) => p.z > shoulder.z + 1], ["out", (p: Vector3) => p.x > shoulder.x + 1]] as const) {
    const way = Array.from({ length: 21 }, (_, i) => around(shoulder, low, high, i / 20, swing, 1));
    expect(way[0].distanceTo(low) + way[20].distanceTo(high)).toBeLessThan(1e-6);
    expect(Math.min(...way.map((p) => p.distanceTo(shoulder)))).toBeGreaterThan(1.7);
    expect(there(way[10])).toBe(true);
    // The other arm does the same on its side.
    const flip = (p: Vector3) => p.clone().multiply(v(-1, 1, 1));
    expect(around(flip(shoulder), flip(low), flip(high), 0.5, swing, -1).distanceTo(flip(way[10]))).toBeLessThan(1e-6);
  }
});

test("every strike goes on where it began, and arms take turns where they should", () => {
  const [shoulder, rest] = [v(0.9, 2.2, 0.4), v(1.3, 0.2, 0.9)];
  const on = (i: number, p: Vector3) => p.clone().multiply(v(i ? 1 : -1, 1, 1));
  for (const [name, strike] of all) {
    const start = strike.before?.at(-1)!.t ?? 0;
    if (start) { // what comes before the first time leads right into it
      const [a, b] = [striking(strike, start - 1e-6), striking(strike, start + 1e-6)];
      for (const i of [0, 1] as const) expect(a.fist(i, on(i, shoulder), on(i, rest)).at.distanceTo(b.fist(i, on(i, shoulder), on(i, rest)).at), name).toBeLessThan(1e-3);
      for (const key of Object.keys(a.stance) as (keyof typeof a.stance)[]) expect(a.stance[key], `${name} ${key}`).toBeCloseTo(b.stance[key], 3);
    }
    const at = (t: number) => {
      const m = striking(strike, start + t);
      return { ...m, fists: ([0, 1] as const).map((i) => on(i, m.fist(i, on(i, shoulder), on(i, rest)).at)) };
    };
    const [a, b] = [at(long(strike) - 1e-6), at(long(strike) + 1e-6)];
    a.fists.forEach((p, i) => expect(p.distanceTo(b.fists[i]), name).toBeLessThan(1e-3));
    for (const key of Object.keys(a.stance) as (keyof typeof a.stance)[]) expect(a.stance[key], `${name} ${key}`).toBeCloseTo(b.stance[key], 3);
    const [once, again] = [at(long(strike) * 0.4), at(long(strike) * 1.4)];
    expect(once.fists[0].distanceTo(again.fists[strike.turns ? 1 : 0]), name).toBeLessThan(1e-6);
    expect(b.landed - at(1e-6).landed, name).toBe(1);
  }
});

const DT = 1 / 120;
const live = (m: Monster, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds / DT; i++) m.update(i * DT, DT), each?.();
};
type Limbs = { arms: Record<"upper" | "lower" | "hand", Object3D>[] };
/** How fast its arms turn at most from now on, in radians a second. */
const turning = (m: Monster, seconds: number) => {
  const parts = (m as unknown as Limbs).arms.flatMap((a) => [a.upper, a.lower, a.hand]);
  let [before, most] = [parts.map((p) => p.quaternion.clone()), 0];
  live(m, seconds, () => {
    most = Math.max(most, ...parts.map((p, i) => p.quaternion.angleTo(before[i]) / DT));
    before = parts.map((p) => p.quaternion.clone());
  });
  return most;
};
const FLIP = 80; // it was 250 when an elbow turned over

test("no arm turns over while it strikes, nor when it stops halfway", () => {
  const worst: Record<string, number> = {};
  for (const [name, strike] of all) {
    const m = new Monster(STAG);
    live(m, 1);
    Object.assign(m, { act: "striking", strike });
    worst[name] = turning(m, long(strike) * 2.5);
    for (let stop = 0.15; stop < long(strike); stop += 0.15) for (const next of ["standing", "roaring", "walking"] as Act[]) {
      const other = new Monster(STAG);
      Object.assign(other, { act: "striking", strike });
      live(other, stop);
      Object.assign(other, { act: next, speed: next === "walking" ? 0.9 : 0 });
      const w = turning(other, 1.2);
      if (w > FLIP) worst[`${name}, then ${next} at ${stop.toFixed(2)}`] = w;
    }
  }
  expect(Object.entries(worst).filter(([, w]) => w > FLIP)).toEqual([]);
});

test("no arm jerks but where a blow lands, and a fist on the ground stays there", () => {
  const jerks: string[] = [];
  for (const [name, strike] of all) {
    const m = new Monster(STAG);
    live(m, 1);
    let [t, landed] = [0, -1];
    Object.assign(m, { act: "striking", strike, onSlam: () => void (landed = t) });
    const { arms, hands, told } = m as unknown as Limbs & { hands: Vector3[]; told: { air: number }[] };
    const parts = arms.flatMap((a) => [a.lower, a.hand]);
    let [before, was] = [parts.map((p) => p.position.clone()), parts.map(() => v(0, 0, 0))];
    // A swinging fist gets faster and faster just before it lands.
    const lands = (at: number) => [0, 0.01, 0.02, 0.05, 0.08, 0.1].some((d) => striking(strike, at + d).landed > striking(strike, Math.max(0, at - 0.05)).landed);
    live(m, long(strike) * 4, () => {
      t += DT * PACE;
      const speed = parts.map((p, i) => p.position.clone().sub(before[i]).divideScalar(DT));
      const most = Math.max(...speed.map((q, i) => q.distanceTo(was[i])));
      if (most > 10 && !lands(t)) jerks.push(`${name} at ${t.toFixed(2)}: ${most.toFixed(0)} cells a second`);
      arms.forEach(({ hand }, i) => told[i].air < 0.01 && expect(hand.position.distanceTo(hands[i]), `${name} at ${t.toFixed(2)}`).toBeLessThan(0.06));
      [before, was] = [parts.map((p) => p.position.clone()), speed];
    });
    expect(landed, name).toBeGreaterThan(0);
  }
  expect(jerks).toEqual([]);
});

test("an elbow turns around its arm, the shorter way and only so far", () => {
  const way = v(0, -1, 0);
  const [back, side] = [v(0, 0, -1), v(1, 0, 0)];
  expect(round(back, side, way, 9).distanceTo(side)).toBeLessThan(1e-6);
  expect(round(back, side, way, 0.2).angleTo(back)).toBeCloseTo(0.2);
  expect(round(back, side, way, 0.2).angleTo(side)).toBeCloseTo(Math.PI / 2 - 0.2);
  expect(round(v(0, 0, 0), side, way, 0.2)).toEqual(side);
});

test("a slower strike is the same, only later", () => {
  const m = new Monster(STAG);
  let blows = 0;
  Object.assign(m, { act: "striking", pace: 0.5, onSlam: () => void blows++ });
  live(m, 2);
  expect(blows).toBe(0);
  live(m, 0.5);
  expect(blows).toBe(1);
  expect(new Monster(STAG).pace).toBe(PACE);
});

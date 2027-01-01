import { expect, test } from "vitest";
import { letsGo, menace, pose, type Pounce, POUNCES } from "./pounce";

const kinds = Object.keys(POUNCES) as Pounce[];

test("it begins and ends where it sat, and gets to its prey as it bites", () => {
  for (const kind of kinds) {
    const { lasts } = POUNCES[kind];
    for (const s of [0, lasts]) {
      const p = pose(kind, s);
      for (const v of [p.ahead, p.up, p.aside, p.turned, p.tipped]) expect(v).toBeCloseTo(0, 1);
      expect(p.tall).toBeCloseTo(1, 1);
    }
    const all = Array.from({ length: 200 }, (_, i) => pose(kind, (i / 199) * lasts));
    expect(Math.max(...all.map((p) => p.ahead))).toBeCloseTo(1, 1);
    expect(Math.max(...all.map((p) => p.ahead))).toBeLessThan(1.02); // not through it
    expect(Math.min(...all.map((p) => p.up))).toBeGreaterThan(-0.001); // nor into the ground
    expect(all.some((p) => p.gapes) && all.some((p) => !p.gapes)).toBe(true); // it opens its mouth and bites
  }
});

test("nothing jumps from one picture to the next", () => {
  for (const kind of kinds) {
    let last = pose(kind, 0);
    for (let s = 1 / 60; s < POUNCES[kind].lasts; s += 1 / 60) {
      const now = pose(kind, s);
      expect(Math.abs(now.ahead - last.ahead)).toBeLessThan(0.32);
      expect(Math.abs(now.up - last.up)).toBeLessThan(0.11);
      expect(Math.abs(now.turned - last.turned) + Math.abs(now.bent - last.bent)).toBeLessThan(0.45);
      last = now;
    }
  }
});

test("between two bites it crouches in front of its prey and doesn't stand still", () => {
  const all = Array.from({ length: 50 }, (_, i) => menace(i / 5));
  expect(all.every((p) => p.tall < 0.95 && p.bent > 0.2 && Math.abs(p.ahead) < 0.15)).toBe(true);
  expect(new Set(all.map((p) => p.turned.toFixed(2))).size).toBeGreaterThan(8);
});

test("it lets go without a jerk", () => {
  for (let s = 0.42; s < 1.6; s += 0.05) {
    const [a, b] = [pose("shake", s), pose("shake", letsGo(s))];
    if (s > 0.55 && s < 1.15) expect(Math.abs(a.turned - b.turned)).toBeLessThan(0.02);
    expect(POUNCES.shake.lasts - letsGo(s)).toBeLessThan(0.87);
  }
  expect(letsGo(0.2)).toBe(0.2);
});

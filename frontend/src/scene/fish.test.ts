import { expect, test } from "vitest";
import { free, roomy, Shoals } from "./fish";

/** A lake in the west and one in the east, joined by a brook one cell wide; the rest is land, and a puddle. */
const sea = (dry = false) => {
  const lake = (x: number, y: number) => y > 3 && y < 16 && ((x > 2 && x < 12) || (x > 20 && x < 28 && !dry));
  const brook = (x: number, y: number) => y === 10 && x >= 12 && x <= 20;
  const puddle = (x: number, y: number) => x === 15 && y === 3;
  return { w: 30, h: 20, wet: (x: number, y: number) => lake(x, y) || brook(x, y) || puddle(x, y), depth: (x: number, y: number) => (puddle(x, y) ? 0.1 : 1) };
};
const level = { waterAt: () => 0 };
const shoals = (many = 15) => {
  const s = new Shoals();
  s.over(sea(), level);
  s.set(many);
  return s;
};
const live = (s: Shoals, seconds: number, each = () => {}) => {
  for (let t = 0; t < seconds; t += 0.04) {
    s.update(t, 0.04, 0.02, 0);
    each();
  }
};

test("they need depth and keep off the shore, but find their way through a brook", () => {
  const b = sea();
  expect(roomy(b, 6, 8)).toBe(true);
  expect(roomy(b, 3.1, 8)).toBe(false); // at the shore
  expect(roomy(b, 15.5, 3.5)).toBe(false); // a puddle
  expect(roomy(b, 0.1, 8)).toBe(false);
  expect(free(b, 10, 10.5, 23, 10.5)).toBe(true);
  expect(free(b, 10, 6, 23, 6)).toBe(false); // overland
});

test("they swim about, never on land and without jumps", () => {
  const s = shoals();
  expect(s.all.length).toBeGreaterThan(20);
  const start = s.all.map(({ x, y }) => [x, y]);
  let before = start;
  let furthest = 0;
  live(s, 40, () => {
    for (const f of s.all) expect(roomy(sea(), f.x, f.y)).toBe(true);
    s.all.forEach((f, i) => (furthest = Math.max(furthest, Math.hypot(f.x - before[i][0], f.y - before[i][1]))));
    before = s.all.map(({ x, y }) => [x, y]);
  });
  expect(furthest).toBeLessThan(0.08);
  expect(s.all.filter((f, i) => Math.hypot(f.x - start[i][0], f.y - start[i][1]) > 1).length).toBeGreaterThan(s.all.length * 0.6);
  expect(s.mesh.count).toBe(s.all.length);
});

test("shoals keep together: they wait for the last, and nobody gets lost", () => {
  const s = shoals();
  live(s, 5);
  let [close, all, lost] = [0, 0, 0];
  const alone = new Map<object, number>();
  live(s, 90, () => {
    for (const f of s.all) {
      const apart = Math.hypot(f.x - f.shoal.x, f.y - f.shoal.y);
      close += Number(apart < 2);
      all++;
      alone.set(f, apart < 2 ? 0 : (alone.get(f) ?? 0) + 0.04);
      lost = Math.max(lost, alone.get(f)!);
    }
  });
  expect(close / all).toBeGreaterThan(0.6);
  expect(lost).toBeLessThan(35); // seconds
});

test("when their lake dries out they are gone from there, and without water there are none", () => {
  const s = shoals();
  live(s, 3);
  s.over(sea(true), level);
  live(s, 4);
  expect(s.all.length).toBeGreaterThan(0);
  expect(s.all.every((f) => f.x < 21)).toBe(true);
  s.over({ w: 30, h: 20, wet: () => false, depth: () => 0 }, level);
  live(s, 1);
  expect(s.all.length).toBe(0);
  expect(s.mesh.count).toBe(0);
  s.over(sea(), level);
  expect(s.all.length).toBeGreaterThan(0);
  s.set(0);
  expect(s.all.length).toBe(0);
});

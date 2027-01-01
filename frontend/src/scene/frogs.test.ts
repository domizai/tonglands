import { expect, test } from "vitest";
import { type Day, Frogs, shores, SHY } from "./frogs";

/** A lake in the middle of a meadow; its water begins a little before the border of the cells. */
const ground = { w: 24, h: 24, inside: (x: number, y: number) => x >= 0 && y >= 0 && x < 24 && y < 24, wet: (x: number, y: number) => x >= 8 && x < 16 && y >= 8 && y < 16, built: new Set<string>() };
const lake = (x: number, y: number, more = 0.2) => x > 8 - more && x < 16 + more && y > 8 - more && y < 16 + more;
const land = { heightAt: (x: number, y: number) => (lake(x, y) ? -0.4 : 0), waterAt: (x: number, y: number) => (lake(x, y) ? 0 : null) };
const dice = () => {
  let s = 7;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const day = (change: Partial<Day> = {}): Day => ({ year: 0.5, pixel: 0.02, beings: [], ...change });
const pond = (many = 0.5) => {
  const f = new Frogs(dice());
  f.over(ground, land);
  f.many = many;
  return f;
};
const live = (f: Frogs, seconds: number, n: Day, each?: () => void) => {
  for (let t = 0; t < seconds; t += 0.05) f.update(t, 0.05, n), each?.();
};
const seen = (f: Frogs) => f.sitting + f.leaping;

test("the bank is where the water begins, three places for every side of a cell", () => {
  const edge = shores(ground, land);
  expect(edge.length).toBe(4 * 8 * 3);
  for (const s of edge) {
    expect(lake(s.x, s.y)).toBe(true);
    expect(lake(s.x - s.dx * 0.12, s.y - s.dy * 0.12)).toBe(false);
  }
});

test("so many for every cell of bank, and none where there is no water", () => {
  expect(pond(0.5).wanted).toBe(16);
  expect(pond(0).wanted).toBe(0);
  const dry = new Frogs(dice());
  dry.over({ ...ground, wet: () => false }, { heightAt: () => 0, waterAt: () => null });
  dry.many = 1;
  live(dry, 5, day());
  expect(seen(dry)).toBe(0);
});

test("they stay by the water, hop now and then, and some are under water", () => {
  const f = pond();
  let [hops, under, count] = [0, 0, 0];
  live(f, 120, day(), () => {
    hops += Number(f.leaping > 0);
    under += f.all.filter((q) => q.under).length;
    count++;
    for (const q of f.all) expect(lake(q.x, q.y, 0.9) && !(q.x > 9 && q.x < 15 && q.y > 9 && q.y < 15)).toBe(true);
  });
  expect(hops / count).toBeGreaterThan(0.1);
  expect(under / count).toBeGreaterThan(0.3);
  expect(under / count).toBeLessThan(9);
});

test("only in spring and summer: in autumn they all take to the water", () => {
  const f = pond();
  live(f, 10, day({ year: 0.3 }));
  expect(seen(f)).toBeGreaterThan(8);
  live(f, 3, day({ year: 0.7 }));
  expect(seen(f)).toBe(0);
  live(f, 40, day({ year: 0.9 }));
  expect(seen(f)).toBe(0);
});

test("when somebody comes, those close by are gone, and come back later", () => {
  const f = pond(1);
  live(f, 10, day());
  const at = { x: 7.5, y: 12 };
  const close = () => f.all.filter((q) => !q.under && !q.hop && Math.hypot(q.x - at.x, q.y - at.y) < SHY).length;
  expect(close()).toBeGreaterThan(0);
  live(f, 1, day({ beings: [at] }));
  expect(close()).toBe(0);
  expect(seen(f)).toBeGreaterThan(0); // the others don't mind
  live(f, 60, day());
  expect(close()).toBeGreaterThan(0);
});

test("none beside frozen water, whatever the season: only where it is open", () => {
  const f = pond();
  f.iced = () => true;
  live(f, 30, day());
  expect(seen(f)).toBe(0);
  f.iced = (x) => x < 12; // the ice has gone from one half
  let most = 0;
  live(f, 60, day(), () => {
    most = Math.max(most, seen(f));
    for (const q of f.all) if (!q.under) expect(q.x).toBeGreaterThan(11);
  });
  expect(most).toBeGreaterThan(4);
  f.iced = () => true; // it freezes over again: they are gone before long
  live(f, 12, day());
  expect(seen(f)).toBe(0);
  f.iced = () => false;
  most = 0;
  live(f, 40, day(), () => void (most = Math.max(most, seen(f))));
  expect(most).toBeGreaterThan(8);
});

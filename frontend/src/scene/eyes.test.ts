import { Quaternion, Vector3 } from "three";
import { expect, test } from "vitest";
import { Veg } from "./block";
import { awake, Eyes, hiding, type Night, SHY } from "./eyes";

/** A wood in the north, meadow in the south; the viewer looks from the south. */
const ground = { w: 30, h: 20, veg: (_x: number, y: number) => (y < 6 ? Veg.TREE : Veg.GRASS), burning: () => false, growth: () => 1, random: () => 0.5, ground: () => 0 };
const front = { x: 0, y: 1 };
const night = (change: Partial<Night> = {}): Night => ({ dark: 1, year: 0.5, pixel: 0.02, front, steep: 0.7, turn: new Quaternion(), right: new Vector3(1, 0, 0), lights: [], beings: [], ...change });
const dice = () => {
  let s = 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const wood = (many = 1) => {
  const e = new Eyes(dice());
  e.over(ground, { heightAt: () => 0 });
  e.many = many;
  return e;
};
/** The most that were there at a time, and how often one could see any. */
const live = (e: Eyes, seconds: number, n: Night) => {
  let [most, seen, blinks, count] = [0, 0, 0, 0];
  for (let t = 0; t < seconds; t += 0.05) {
    e.update(0.05, n);
    most = Math.max(most, e.mesh.count / 2);
    seen += Number(e.mesh.count > 0);
    blinks += Number(e.all.some((p) => p.here && p.blinks < 0));
    count++;
  }
  return { most, seen: seen / count, blinks: blinks / count };
};

test("only on spring and summer nights", () => {
  expect([0, 0.1, 0.13, 0.3, 0.5, 0.62, 0.7, 0.9].map(awake)).toEqual([false, false, true, true, true, true, false, false]);
  expect(live(wood(), 60, night()).most).toBeGreaterThan(1);
  expect(live(wood(), 60, night({ dark: 0 })).most).toBe(0);
  expect(live(wood(), 60, night({ year: 0 })).most).toBe(0);
});

test("a few at a time, never all of them, and they blink", () => {
  const e = wood();
  expect(e.wanted).toBe(6);
  const { most, seen, blinks } = live(e, 300, night());
  expect(most).toBeLessThanOrEqual(6);
  expect(seen).toBeGreaterThan(0.5);
  expect(blinks).toBeGreaterThan(0.02);
  expect(blinks).toBeLessThan(0.5);
  expect(wood(0).wanted).toBe(0);
});

test("they look out of the edge of the wood that one sees", () => {
  expect(hiding(ground, 10, 5, front)).toBeGreaterThan(0);
  expect(hiding(ground, 10, 3, front)).toBe(0); // trees in front
  expect(hiding(ground, 10, 10, front)).toBe(0); // no tree
  expect(hiding({ ...ground, ground: (_x: number, y: number) => (y === 7 ? 4 : 0) }, 10, 5, front)).toBe(0); // a hill in front
  expect(hiding({ ...ground, ground: (_x: number, y: number) => (y === 7 ? 1 : 0) }, 10, 5, front)).toBeGreaterThan(0); // one looks over it
  const alone = { ...ground, veg: (x: number, y: number) => (x === 10 && y === 5 ? Veg.TREE : Veg.GRASS) };
  expect(hiding(alone, 10, 5, front)).toBe(0); // nothing to hide in
  const e = wood();
  live(e, 60, night());
  for (const p of e.all.filter((q) => q.here)) {
    expect(ground.veg(...p.tree)).toBe(Veg.TREE);
    expect(Math.hypot(p.x - p.tree[0] - 0.5, p.y - p.tree[1] - 0.5)).toBeLessThan(0.7); // among its branches
  }
});

test("without a tree there are none, nor in a small one, and when it is felled they are gone", () => {
  expect(hiding({ ...ground, growth: () => 0.2 }, 10, 5, front)).toBe(0);
  const e = wood();
  live(e, 60, night());
  expect(e.all.some((p) => p.here)).toBe(true);
  e.over({ ...ground, veg: () => Veg.GRASS }, { heightAt: () => 0 });
  expect(live(e, 60, night()).most).toBe(0);
});

test("they keep away from fires, and are gone when somebody comes or one looks from another side", () => {
  const lit = wood();
  live(lit, 60, night({ lights: [{ x: 15, y: 7 }] }));
  for (const p of lit.all.filter((q) => q.here)) expect(Math.hypot(p.x - 15, p.y - 7)).toBeGreaterThan(SHY.light);
  for (const change of [{ beings: Array.from({ length: 16 }, (_, k) => ({ x: k * 2, y: 7 })) }, { beings: Array.from({ length: 31 }, (_, k) => ({ x: k, y: 11 })) }, // the second in front of them, not close
     { front: { x: 0, y: -1 } }]) {
    const e = wood();
    live(e, 60, night());
    expect(e.all.some((p) => p.here)).toBe(true);
    e.update(0.05, night(change));
    expect(e.all.some((p) => p.here)).toBe(false);
  }
});

import { Vector2 } from "three";
import { expect, test } from "vitest";
import { Veg } from "./block";
import { Insects, liking } from "./insects";

/** Meadow with a wood in the west and a lake in the east. */
const ground = { w: 30, h: 20, wet: (x: number) => x >= 24, veg: (x: number) => (x < 6 ? Veg.TREE : Veg.GRASS), tended: new Set<string>() };
const swarm = () => {
  const s = new Insects();
  s.over(ground, { heightAt: () => 0 });
  s.set(5);
  return s;
};
const live = (s: Insects, seconds: number, night: number, rain = 0) => {
  for (let t = 0; t < seconds; t += 0.05) s.update(t, 0.05, 0.02, night, new Vector2(1, 0.3), () => rain);
};

test("they fly about, but never out of the world", () => {
  const s = swarm();
  expect(s.all.length).toBe(60); // 5 for every hundred cells, by day and by night
  const before = s.all.map(({ x, y }) => [x, y]);
  live(s, 60, 0);
  const far = s.all.map(({ x, y }, i) => Math.hypot(x - before[i][0], y - before[i][1]));
  expect(far.filter((d) => d > 0.5).length).toBeGreaterThan(50);
  for (const { x, y, up } of s.all) {
    expect(x > 0 && y > 0 && x < 30 && y < 20 && Number.isFinite(up)).toBe(true);
  }
});

test("butterflies by day, fireflies by night, nobody in the rain", () => {
  const s = swarm();
  const seen = (kind: string) => s.all.filter((i) => (kind === "firefly") === (i.kind === "firefly") && i.shown > 0.5).length;
  live(s, 6, 0);
  expect([seen("day"), seen("firefly")]).toEqual([30, 0]);
  live(s, 6, 1);
  expect([seen("day"), seen("firefly")]).toEqual([0, 30]);
  live(s, 6, 0, 1);
  expect([seen("day"), seen("firefly")]).toEqual([0, 0]);
});

test("butterflies keep off water and dense wood", () => {
  expect(liking(ground, "butterfly", 26, 5)).toBe(0);
  expect(liking(ground, "butterfly", 2, 5)).toBe(0);
  expect(liking(ground, "butterfly", 12, 5)).toBeGreaterThan(0);
  expect(liking(ground, "bug", 26, 5)).toBeGreaterThan(0);
});

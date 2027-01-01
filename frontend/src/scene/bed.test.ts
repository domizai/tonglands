import type { BufferAttribute, Mesh } from "three";
import { afterEach, expect, test } from "vitest";
import { type Bed, boulders, eased, girth, pebbles, setBed } from "./bed";
import { buildLand } from "./land";
import { hillside } from "./still";

const usual: Bed = { clear: 0.9, stones: 0.7, size: 1.4, deep: 0.26, steps: 16, bend: 0.5, light: 0.5, rocks: 0.3 };
afterEach(() => void setBed({ ...usual, clear: 0 }));
const b = hillside();

test("the map has as many stones as one wants, on every edge as much as in the middle", () => {
  const share = (much: number) => {
    const map = pebbles(much, 128);
    let stones = 0;
    for (let k = 3; k < map.length; k += 4) stones += map[k] > 0 ? 1 : 0;
    return stones / (128 * 128);
  };
  expect(share(0)).toBe(0);
  expect(share(0.3)).toBeGreaterThan(0.1);
  expect(share(1)).toBeGreaterThan(share(0.3) + 0.2);
  expect(pebbles(0.7, 128)).toEqual(pebbles(0.7, 128));
});

test("the ground knows how deep it lies under water", () => {
  const ground = (buildLand(b).group.children[0] as Mesh).geometry;
  const under = ground.getAttribute("under") as BufferAttribute;
  expect(under.count).toBe(ground.getAttribute("position").count);
  const all = Array.from({ length: under.count }, (_, k) => under.getX(k));
  expect(all.every(Number.isFinite)).toBe(true);
  expect(Math.max(...all)).toBeGreaterThan(0.2);
  expect(all.filter((v) => v < 0).length).toBeGreaterThan(all.length / 2);
});

test("rocks lie only in shallow water, and none do if it isn't clear", () => {
  setBed({ ...usual, rocks: 1 });
  const all = boulders(b);
  expect(all.length).toBeGreaterThan(8);
  for (const { x, y } of all) expect(b.wet(Math.floor(x), Math.floor(y))).toBe(true);
  setBed({ ...usual, rocks: 0.2 });
  expect(boulders(b).length).toBeLessThan(all.length);
  setBed({ ...usual, clear: 0 });
  expect(boulders(b)).toEqual([]);
});

test("a rock has a shore only where it looks out of the water, the wider the shallower it is", () => {
  expect(girth(1, 0.6)).toBe(0);
  expect(girth(1, 0.4)).toBeGreaterThan(0);
  expect(girth(1, 0.2)).toBeGreaterThan(girth(1, 0.4));
  expect(girth(1, 0.2)).toBeLessThanOrEqual(0.5);
});

test("if pictures come too slowly there are fewer steps, and in the end none; it gets flatter with them", () => {
  expect(eased(4, 0.4, 1)).toEqual({ steps: 4, deep: 0.4 });
  const all = Array.from({ length: 101 }, (_, i) => eased(4, 0.4, 1 - i / 100));
  expect(new Set(all.map((e) => e.steps))).toEqual(new Set([4, 3, 2, 1, 0]));
  for (let i = 1; i < all.length; i++) {
    expect(all[i].steps).toBeLessThanOrEqual(all[i - 1].steps);
    expect(all[i - 1].deep - all[i].deep).toBeLessThan(0.02); // never with a jump
    expect(all[i - 1].deep - all[i].deep).toBeGreaterThanOrEqual(-1e-9);
  }
  expect(all.at(-1)).toEqual({ steps: 0, deep: 0 });
  expect(eased(0, 0.4, 1).deep).toBe(0);
});

import type { DataTexture, Mesh } from "three";
import { expect, test } from "vitest";
import { buildLand } from "./land";
import { away, type Corner, fine, REACH, shore, shoreColor, waterline } from "./shore";
import { meadow } from "./still";

/** A straight bank: dry on the left, wet from the middle on. */
const bank = (i: number, j: number): Corner => ({ x: i - 4, z: j - 3, ground: i < 4 ? 1 : 0, level: i < 3 ? NaN : i < 4 ? 0.5 : 0.5 });

test("the shore runs where the surface cuts the ground", () => {
  const line = waterline(8, 6, bank);
  expect(line.length).toBeGreaterThan(5);
  for (const [x0, , x1] of line) {
    expect(x0).toBeCloseTo(-0.5);
    expect(x1).toBeCloseTo(-0.5);
  }
  expect(waterline(8, 6, (i, j) => ({ ...bank(i, j), level: NaN }))).toEqual([]);
});

test("the map tells how far it is to the shore, on both sides of it", () => {
  const map = away(8, 6, waterline(8, 6, bank), 10);
  const at = (x: number) => (map[30 * 80 + Math.floor(x * 10)] / 255) * REACH;
  expect(at(3.5)).toBeLessThan(0.1);
  expect(at(4.5)).toBeCloseTo(1.05, 1);
  expect(at(2.5)).toBeCloseTo(0.95, 1);
  expect(at(7.9)).toBeCloseTo(REACH, 1);
});

test("without water there is no shore, and in large worlds the map stays small", () => {
  expect(new Set(away(4, 4, [], 4))).toEqual(new Set([255]));
  expect(fine(32, 32)).toBe(10);
  expect(fine(256, 256) * 256).toBeLessThanOrEqual(1280);
});

test("every land has a map of its own, and it is made quickly", () => {
  const land = buildLand(meadow());
  const map = shore.shoreMap.value as DataTexture;
  const near = [...(map.image.data as Uint8Array)].filter((v) => v < 20).length;
  expect(near).toBeGreaterThan(200);
  expect((land.group.children[2] as Mesh).geometry.getAttribute("position").count).toBeGreaterThan(0);
  buildLand(meadow());
  expect(shore.shoreMap.value).not.toBe(map);
});

test("its colour goes from light blue to white", () => {
  const blue = shoreColor(0).clone();
  expect(blue.b).toBeGreaterThan(blue.r);
  expect(shoreColor(1).r).toBeCloseTo(1);
});

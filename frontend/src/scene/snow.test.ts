import { expect, test } from "vitest";
import { buildLand } from "./land";
import type { Cold } from "./snow";
import { flakes, evened, relief, snow as shown, Snow, type Snowing, Tracks } from "./snow";
import { meadow } from "./still";

const deep: Snowing = { much: 1, deep: 0.4, cling: 0.7, prints: 0.75, lasts: 0, glitter: 0, ice: 0 };
const winter = (how: Partial<Snowing> = {}) => {
  const snow = new Snow();
  const block = meadow();
  snow.over(block, buildLand(block));
  snow.set({ ...deep, ...how });
  snow.cells(block, () => ({ snow: 1, ice: 0, leaf: 0, falls: true }));
  snow.falling = 1;
  return { snow, block };
};

test("the relief is as high as the highest facet over every point", () => {
  const slope = [-1, 0, -1, -1, 0, 1, 1, 2, 1, -1, 0, -1, 1, 2, 1, 1, 2, -1];
  const flat = slope.map((v, k) => (k % 3 === 1 ? 0.5 : v));
  const heights = relief([...slope, ...flat], 2, 2, 2);
  expect(heights.length).toBe(25);
  expect([...heights.slice(10, 15)].map((v) => +v.toFixed(3))).toEqual([0.5, 0.5, 1, 1.5, 2]);
});

test("evened out, a spike is spread and the sum of a level field stays", () => {
  const field = new Float32Array(81).fill(1);
  expect(evened(field, 9, 9, 2).every((v) => Math.abs(v - 1) < 1e-6)).toBe(true);
  field[40] = 10;
  const after = evened(field, 9, 9, 2);
  expect(after[40]).toBeLessThan(3);
  expect(after[41]).toBeGreaterThan(1);
});

test("a print is deep in the middle with snow pushed up around it, turns with whoever leaves it, and fills in again", () => {
  const t = new Tracks(10, 10, 16);
  t.stamp(0, 0, 0.1, 0.3, 0);
  expect(t.at(0, 0)).toBe(1);
  expect(t.at(0, 0.15)).toBe(1); // long to the front
  expect(t.at(0.2, 0)).toBe(0);
  const pushed = () => t.data.some((v, k) => k % 4 === 1 && v > 60);
  expect(pushed()).toBe(true);
  t.stamp(3, 3, 0.1, 0.3, Math.PI / 2);
  expect(t.at(3.15, 3)).toBe(1);
  expect(t.at(3, 3.2)).toBe(0);
  t.fill(0.5);
  expect(t.at(0, 0)).toBeCloseTo(0.5);
  t.fill(0.6);
  expect(t.at(0, 0)).toBe(0);
  expect(pushed()).toBe(false);
  t.stamp(-5, 5, 0.2, 0.2, 0); // at the very corner
  expect(t.at(-4.97, 4.97)).toBe(1);
});

test("it lies on land and not in the water, and one stands on what one has trodden down", () => {
  const { snow, block } = winter();
  expect(snow.depthAt(12, 8)).toBe(0); // the stream
  expect(snow.depthAt(6, 14)).toBeCloseTo(0.4, 1);
  expect(snow.underfoot(6, 14)).toBeCloseTo(0.1, 1);
  expect(snow.depthAt(-3, 4)).toBe(0);
  snow.step(6, 14, 0);
  const at = (dx: number) => snow.tracks.at(6 + dx - block.w / 2, 14 - block.h / 2);
  expect(at(0.135)).toBe(1); // two feet
  expect(at(-0.135)).toBe(1);
  expect(at(0)).toBeGreaterThan(0.5); // and the belly between them
  expect(at(0)).toBeLessThan(1);
  snow.step(12, 8, 0);
  expect(snow.tracks.at(12 + 0.135 - block.w / 2, 8 - block.h / 2)).toBe(0); // none in the water
});

test("without snow there is no blanket, and nobody stands higher than before", () => {
  const { snow } = winter({ much: 0 });
  expect(snow.mesh.visible).toBe(false);
  expect(snow.underfoot(6, 14)).toBe(0);
  expect(snow.mesh.geometry.getAttribute("position")).toBeUndefined();
});

test("new snow fills the tracks in the time it is given", () => {
  const { snow, block } = winter({ lasts: 10 });
  snow.step(6, 14, 0);
  const at = () => snow.tracks.at(6.135 - block.w / 2, 14 - block.h / 2);
  for (let s = 0; s < 5; s += 0.05) snow.update(0.05);
  expect(at()).toBeGreaterThan(0.35);
  expect(at()).toBeLessThan(0.6);
  for (let s = 0; s < 6; s += 0.05) snow.update(0.05);
  expect(at()).toBe(0);
});

test("each cell has its own snow and ice; ice reaches onto the bank, and one stands on it", () => {
  const { snow, block } = winter({ ice: 1 });
  const cell = (_x: number, y: number): Cold => ({ snow: y < 9 ? 1 : 0, ice: y < 9 ? 1 : 0, leaf: y < 9 ? 0 : 1, falls: y < 9 });
  snow.cells(block, cell);
  for (let s = 0; s < 12; s += 0.1) snow.update(0.1); // it comes slowly
  expect(snow.depthAt(6, 5)).toBeGreaterThan(0.3);
  expect(snow.depthAt(6, 14)).toBe(0);
  expect([snow.frozen(12, 5), snow.frozen(12, 14), snow.frozen(6, 5)]).toEqual([true, false, false]);
  expect([snow.snows(6, 5), snow.snows(6, 14)]).toEqual([true, false]);
  expect([snow.iced(12, 5), snow.iced(6, 5)]).toEqual([true, false]); // on land there is none
  expect(snow.icy).toBeGreaterThan(0.3);
  expect(snow.icy).toBeLessThan(0.7);
});

test("where snow has melted its tracks are gone, and the blanket goes with the last of it", () => {
  const { snow, block } = winter({ lasts: 0 });
  snow.step(6, 14, 0);
  const at = () => snow.tracks.at(6.135 - block.w / 2, 14 - block.h / 2);
  const changes: boolean[] = [];
  snow.onChange = () => changes.push(snow.mesh.visible);
  for (let s = 0; s < 3; s += 0.1) snow.update(0.1);
  expect(at()).toBe(1); // without new snow they stay
  const none = () => ({ snow: 0, ice: 0, leaf: 1, falls: false });
  snow.cells(block, none);
  for (let s = 0; s < 12; s += 0.1) snow.update(0.1);
  snow.cells(block, none);
  expect(at()).toBe(0);
  expect(changes).toEqual([false]);
});

test("the better a shelter is kept, the less snow lies in it, and by a fire there is none", () => {
  const { snow } = winter();
  const open = snow.depthAt(6.5, 14.5);
  const inside = (state: number) => (snow.free([], [[6, 14, state]]), snow.depthAt(6.5, 14.5));
  expect(inside(1)).toBeCloseTo(0, 5);
  expect(inside(0.5)).toBeCloseTo(open / 2, 1);
  expect(inside(0.2)).toBeGreaterThan(inside(0.5));
  expect(snow.depthAt(9, 14.5)).toBeCloseTo(open, 1); // beside it, as before
  snow.free([{ x: 6.5, y: 14.5, strong: 1 }], []);
  expect(snow.depthAt(6.5, 14.5)).toBeCloseTo(0, 5);
  snow.free([], []);
  expect(snow.depthAt(6.5, 14.5)).toBeCloseTo(open, 5);
});

test("whoever fishes has a hole in the ice, which freezes over when the line is gone; there is none in open water", () => {
  const { snow, block } = winter({ ice: 1 });
  snow.cells(block, (_x, y) => ({ snow: 1, ice: y < 9 ? 1 : 0, leaf: 0, falls: false }));
  for (let s = 0; s < 12; s += 0.1) snow.update(0.1);
  const at = (x: number, y: number) => ({ x: x - block.w / 2, z: y - block.h / 2 });
  const holes = () => shown.iceHoles.value.filter((h) => h.z > 0);
  for (let s = 0; s < 1; s += 0.1) snow.lines([at(12, 5 + s * 0.02), at(12, 14)]), snow.update(0.1); // a line sways
  expect(holes().length).toBe(1);
  expect(holes()[0].x).toBeCloseTo(12 - block.w / 2);
  expect(holes()[0].z).toBeGreaterThan(0.2);
  for (let s = 0; s < 3; s += 0.1) snow.lines([]), snow.update(0.1);
  expect(holes()).toEqual([]);
});

test("it goes on snowing for longer where snow lies already", () => {
  expect([flakes(0.5, 0), flakes(2, 0), flakes(2, 0.5), flakes(5, 1)]).toEqual([true, false, true, false]);
  expect(flakes(2, 0.5, [1, 1.5])).toBe(false); // as Tonglands says
});

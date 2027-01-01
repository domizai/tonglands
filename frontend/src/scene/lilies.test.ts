import { expect, test } from "vitest";
import { leaves, Lilies, wide } from "./lilies";
import { lilies } from "./palette";

const dice = (x: number, y: number, salt = 0) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
/** A lake of ten by ten cells, and a brook two cells wide. */
const lake = (x: number, y: number) => x >= 4 && x < 14 && y >= 4 && y < 14;
const ground = { w: 24, h: 20, wet: (x: number, y: number) => lake(x, y) || x === 18 || x === 19, random: dice, patches: (x: number, y: number) => dice(Math.floor(x / 3), Math.floor(y / 3), 5), leaf: () => 1, autumn: false };

test("only where all eight cells around are water, and not at the edge of the block", () => {
  expect(wide(ground, 9, 9)).toBe(true);
  expect(wide(ground, 5, 5)).toBe(true);
  expect(wide(ground, 4, 9)).toBe(false); // the bank is next to it
  expect(wide(ground, 18, 9)).toBe(false); // too narrow
  expect(wide({ ...ground, wet: () => true }, 0, 9)).toBe(false);
  const all = leaves(ground, 1);
  expect(all.length).toBeGreaterThan(100);
  for (const p of all) expect(p.x > 5 && p.x < 13 && p.y > 5 && p.y < 13).toBe(true);
});

test("the more one wants, the more there are; those that are there stay where they are", () => {
  const key = (many: number) => leaves(ground, many).map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`);
  expect(key(0)).toEqual([]);
  const [some, more, most] = [key(0.4), key(0.7), key(1)];
  expect(some.length).toBeGreaterThan(0);
  expect(more.length).toBeGreaterThan(some.length);
  expect(most.length).toBeGreaterThan(more.length);
  for (const k of some) expect(more).toContain(k);
});

test("none lies on another, on a rock or where the water runs", () => {
  const rock = { x: 9, y: 9, size: 1.2 };
  const all = leaves(ground, 1, (x) => (x > 10 ? 0.6 : 0), [rock]);
  for (const [i, p] of all.entries()) {
    expect(p.x).toBeLessThan(11);
    expect(Math.hypot(p.x - rock.x, p.y - rock.y)).toBeGreaterThan(rock.size * 0.6);
    for (const q of all.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan((p.size + q.size) * 0.75);
  }
});

test("gone in winter, yellow in autumn, small in spring", () => {
  const year = (leaf: number, autumn = false) => leaves({ ...ground, leaf: () => leaf, autumn }, 0.8);
  expect(year(0)).toEqual([]);
  const mean = (all: { size: number }[]) => all.reduce((s, p) => s + p.size, 0) / all.length;
  expect(mean(year(0.5))).toBeLessThan(mean(year(1)) * 0.75);
  expect(year(0.7, true).every((p) => lilies.turned.includes(p.color))).toBe(true);
});

test("there is room for as many as there are, also when the lake grows", () => {
  const l = new Lilies();
  const land = { waterAt: () => 0 };
  l.set(ground, land, leaves(ground, 0.4));
  const few = l.count;
  l.set(ground, land, leaves(ground, 1));
  expect(l.count).toBeGreaterThan(few);
  expect(l.mesh.instanceColor!.count).toBeGreaterThanOrEqual(l.count);
  l.set(ground, land, []);
  expect(l.count).toBe(0);
});

import { expect, test } from "vitest";
import { border, dashed, lowest } from "./earshot";

const world = { width: 48, height: 40 };
const whole = { x: 0, y: 0, w: 48, h: 40 };

test("the border runs around all cells one is heard from, and between those and all others", () => {
  const from = { x: 20, y: 20 };
  const all = border(from, 8, whole, world);
  expect(all).toHaveLength(4 * 17);
  const xs = all.flat().map(([x]) => x);
  const ys = all.flat().map(([, y]) => y);
  expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([12, 29, 12, 29]);
  // Closed: every corner belongs to two pieces.
  const corners = new Map<string, number>();
  for (const p of all.flat()) corners.set(p.join(), (corners.get(p.join()) ?? 0) + 1);
  expect([...corners.values()].every((n) => n === 2)).toBe(true);
});

test("beyond the edge it goes on at the other side, and outside of a smaller piece nothing is drawn", () => {
  const near = border({ x: 2, y: 20 }, 8, whole, world);
  expect(near).toHaveLength(4 * 17);
  expect(near.some(([a, b]) => a[0] === 42 && b[0] === 42)).toBe(true); // the western side, coming from the east
  const part = border({ x: 20, y: 20 }, 8, { x: 15, y: 15, w: 10, h: 10 }, world);
  expect(part).toHaveLength(0); // one is heard in all of it
  expect(border({ x: 20, y: 20 }, 8, { x: 10, y: 10, w: 10, h: 10 }, world).length).toBe(16);
});

test("in a tiny world everybody hears one", () => {
  expect(border({ x: 3, y: 3 }, 8, { x: 0, y: 0, w: 16, h: 16 }, { width: 16, height: 16 })).toEqual([]);
});

test("of two lines in the same place both are seen: one has gaps, evenly all around", () => {
  const all = border({ x: 20, y: 20 }, 8, whole, world);
  const some = dashed(all);
  expect(some.length).toBeGreaterThan(all.length * 0.4);
  expect(some.length).toBeLessThan(all.length * 0.6);
  expect(some.every((p) => all.includes(p))).toBe(true);
});

test("a label hangs at the lowest point of its line that no panel covers", () => {
  const free = { left: 100, right: 900, top: 20, bottom: 700 };
  expect(lowest([[500, 300], [300, 650], [600, 800], [50, 690]], free)).toEqual([300, 650]);
  expect(lowest([[50, 300]], free)).toBeNull();
  expect(lowest([[500, 300], [300, 650], [600, 10]], free, true)).toEqual([500, 300]); // while one writes
});

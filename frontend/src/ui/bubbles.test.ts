import { expect, test } from "vitest";
import { arrange, type Box, reading } from "./bubbles";

test("bubbles never cover each other as long as there is room, and stay in the window", () => {
  const boxes: Box[] = Array.from({ length: 9 }, (_, i) => ({ x: (i * 47) % 160, y: 700 + ((i * 31) % 90), w: 120 + ((i * 13) % 60), h: 40 + ((i * 17) % 30) }));
  const at = arrange(boxes, 800);
  at.forEach((a, i) => {
    expect(a.left).toBeGreaterThanOrEqual(8);
    expect(a.top).toBeLessThanOrEqual(boxes[i].y - boxes[i].h); // only ever moved up
    at.slice(i + 1).forEach((b, k) => {
      const j = i + 1 + k;
      const apart = a.left + boxes[i].w <= b.left || b.left + boxes[j].w <= a.left || a.top + boxes[i].h <= b.top || b.top + boxes[j].h <= a.top;
      expect(apart, `${i} and ${j}`).toBe(true);
    });
  });
});

test("one alone hangs right above its creature, and long lines stay longer", () => {
  expect(arrange([{ x: 400, y: 300, w: 100, h: 50 }], 800)).toEqual([{ left: 350, top: 250, shift: 0 }]);
  expect(reading("Hi")).toBe(3);
  expect(reading("x".repeat(100))).toBe(8);
  expect(reading("x".repeat(999))).toBe(14);
});

test("two side by side move apart instead of piling up, and then stay where they are", () => {
  const two: Box[] = [{ x: 400, y: 300, w: 120, h: 50 }, { x: 470, y: 296, w: 120, h: 50 }];
  const at = arrange(two, 800);
  expect(at.map((p, i) => two[i].y - two[i].h - p.top)).toEqual([0, 0]);
  const later = two.map((b, i) => ({ ...b, x: b.x + (i ? 30 : -30), shift: at[i].shift }));
  expect(arrange(later, 800).map((p) => p.shift)).toEqual(at.map((p) => p.shift));
});

import { Color } from "three";
import { expect, test } from "vitest";
import { sets, skies, wintry } from "./palette";
import { even, MOST, oklab } from "./pixels";

test("the sets hold as many different colours as they say, with room for the background and the haze", () => {
  for (const [n, set] of Object.entries(sets)) {
    expect(set.length).toBe(Number(n));
    expect(new Set(set).size).toBe(Number(n));
    expect(set.length + wintry.length + 2).toBeLessThanOrEqual(MOST);
    for (const hex of [...set, ...Object.values(skies).flat()]) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
  }
});

test("oklab runs from black to white, and greys have no hue", () => {
  expect(oklab(new Color("#000000")).length()).toBeCloseTo(0, 5);
  const [white, grey] = [oklab(new Color("#ffffff")), oklab(new Color("#808080"))];
  expect(white.x).toBeCloseTo(1, 3);
  expect(Math.hypot(grey.y, grey.z)).toBeLessThan(0.001);
});

test("256 colours are the 128 and more, so that nothing looks different, only finer", () => {
  expect(sets[256].slice(0, 128)).toEqual([...sets[128]]);
});

test("512 colours are the 256 and more, but at night there are no more than before", () => {
  expect(sets[512].slice(0, 256)).toEqual([...sets[256]]);
  for (const hex of sets[512].slice(256)) expect(oklab(new Color(hex)).x).toBeGreaterThan(0.34);
});

test("a pixel always covers whole pixels of the screen", () => {
  expect([0, 0.5, 1, 1.5, 2].map((s) => even(s, 2) * 2)).toEqual([0, 1, 2, 3, 4]);
  expect([0.5, 1, 1.5, 2].map((s) => even(s, 1))).toEqual([1, 1, 2, 2]); // a coarser screen has no halves
  expect(even(2, 1.25) * 1.25).toBeCloseTo(3);
});

test("1024 colours are the 512 and more, but at night there are no more than before", () => {
  expect(sets[1024].slice(0, 512)).toEqual([...sets[512]]);
  for (const hex of sets[1024].slice(512)) expect(oklab(new Color(hex)).x).toBeGreaterThan(0.33);
});

test("2048 colours are the 1024 and more, all different, and with these nights are fine too", () => {
  expect(sets[2048].slice(0, 1024)).toEqual([...sets[1024]]);
  expect(new Set(sets[2048]).size).toBe(2048);
  const dark = (set: readonly string[]) => set.filter((hex) => oklab(new Color(hex)).x < 0.33).length;
  expect(dark(sets[1024])).toBe(dark(sets[256]));
  expect(dark(sets[2048])).toBeGreaterThan(3 * dark(sets[1024]));
});

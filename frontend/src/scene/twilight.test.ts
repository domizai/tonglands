import { Color } from "three";
import { expect, test } from "vitest";
import { colour, glowing, height, LOWEST, SUNRISE, SUNSET } from "./twilight";

const noon = () => ({ sun: new Color("#fff8ea"), air: new Color("#dcedff"), ground: new Color("#aabf98") });

test("there is one in the morning and one in the evening, and none by day or at night", () => {
  expect([glowing(SUNRISE, 2), glowing(SUNSET, 2)]).toEqual([1, 1]);
  expect([0, 3, 12, 23, 24].map((h) => glowing(h, 3))).toEqual([0, 0, 0, 0, 0]);
  expect(glowing(SUNSET + 1, 2)).toBeCloseTo(0.5); // two hours at half strength or more
});

test("nothing jumps", () => {
  const t = { strength: 1, hours: 1, low: 1 };
  for (let h = 0; h < 24; h += 0.05) expect(Math.abs(height(h + 0.05, 42, t) - height(h, 42, t))).toBeLessThan(3);
});

test("without strength the light stays as it was", () => {
  const light = noon();
  const none = { strength: 0, hours: 3, low: 1 };
  expect(colour(light, SUNSET, none).getHex()).toBe(0xffffff);
  expect(light).toEqual(noon());
  expect(height(SUNSET, 42, none)).toBe(42);
});

test("in the evening the sun is low and red, and the sky violet", () => {
  const light = noon();
  const full = { strength: 1, hours: 3, low: 1 };
  const tint = colour(light, SUNSET, full);
  expect(light.sun.r).toBeGreaterThan(light.sun.b * 4);
  expect(light.air.b).toBeGreaterThan(light.air.g);
  expect(tint.r).toBeGreaterThan(tint.b);
  expect(height(SUNSET, 42, full)).toBeCloseTo(LOWEST);
});

import { expect, test } from "vitest";
import { LOOK } from "../look";
import { howling, USUAL, windOf } from "./wind";

test("only strong wind is heard, and the stronger, the louder", () => {
  expect(howling(0.8, USUAL)).toBe(0); // as it usually blows
  expect(howling(USUAL.above, USUAL)).toBe(0);
  expect(howling(0.9, USUAL)).toBeGreaterThan(0);
  expect(howling(0.98, USUAL)).toBeGreaterThan(howling(0.9, USUAL));
  expect(howling(5, USUAL)).toBe(USUAL.volume);
});

test("the usual values are the ones of the settings", () => {
  expect(windOf(LOOK)).toEqual(USUAL);
});

test("on winter nights it is heard however weak it is, but never louder than either of the two", () => {
  expect(howling(0.5, USUAL, 0)).toBe(0);
  expect(howling(0.5, USUAL, 0.2)).toBe(0); // still light
  expect(howling(0.5, USUAL, 0.5)).toBeCloseTo(USUAL.winter / 2);
  expect(howling(0.5, USUAL, 1)).toBe(USUAL.winter);
  expect(howling(5, USUAL, 1)).toBe(Math.max(USUAL.volume, USUAL.winter));
  expect(howling(0.5, { ...USUAL, winter: 0 }, 1)).toBe(0);
});

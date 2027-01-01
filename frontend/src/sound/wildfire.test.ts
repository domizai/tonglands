import { expect, test } from "vitest";
import { LOOK } from "../look";
import { roar, USUAL, wildfireOf } from "./wildfire";

test("the larger a wildfire and the closer one looks, the louder; without one there is silence", () => {
  expect(roar({ size: 0, near: 1 }, USUAL)).toBe(0);
  let last = 0;
  for (const size of [0.5, 1, 4, 12, 25]) {
    expect(roar({ size, near: 0.5 }, USUAL)).toBeGreaterThan(last);
    last = roar({ size, near: 0.5 }, USUAL);
  }
  expect(roar({ size: 4, near: 1 }, USUAL)).toBeGreaterThan(roar({ size: 4, near: 0 }, USUAL) * 2);
  expect(roar({ size: 9999, near: 1 }, USUAL)).toBeLessThanOrEqual(USUAL);
});

test("the usual volume is the one of the settings", () => {
  expect(wildfireOf(LOOK)).toBe(USUAL);
});

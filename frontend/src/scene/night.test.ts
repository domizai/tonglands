import { expect, test } from "vitest";
import { colourLeft, LEAST, lightLeft, nightly } from "./night";

test("only the night gets darker, and gradually", () => {
  expect(lightLeft(1, 1)).toBe(1); // day
  expect(lightLeft(0.3, 0)).toBe(1); // as first painted
  expect(lightLeft(0.3, 1)).toBeCloseTo(LEAST);
  for (let b = 1; b > 0.31; b -= 0.01) expect(lightLeft(b - 0.01, 0.5)).toBeLessThanOrEqual(lightLeft(b, 0.5));
  for (let s = 0; s < 1; s += 0.1) expect(lightLeft(0.3, s + 0.1)).toBeLessThan(lightLeft(0.3, s));
});

test("colours fade in the dark, and come back towards a light", () => {
  expect(nightly(1)).toBe(0); // by day never
  expect(nightly(0.3)).toBeCloseTo(1);
  expect(colourLeft(0, 0)).toBe(1); // switched off
  expect(colourLeft(0, 0.6)).toBeCloseTo(0.4); // far from any light
  expect(colourLeft(10, 1)).toBe(1); // beside a fire
  for (let l = 0; l < 4; l += 0.1) expect(colourLeft(l + 0.1, 0.8)).toBeGreaterThanOrEqual(colourLeft(l, 0.8));
});

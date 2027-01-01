import { expect, test } from "vitest";
import { hazy, Shafts } from "./shafts";
import { SUNRISE, SUNSET } from "./twilight";

test("the haze is there while the sun is low, by day only as much as is wanted, and never at night", () => {
  for (const low of [SUNRISE, SUNSET]) expect(hazy(low, 2, 0)).toBeCloseTo(1);
  expect(hazy(12, 2, 0)).toBe(0);
  expect(hazy(12, 2, 0.3)).toBe(0.3);
  expect(hazy(0, 2, 1)).toBe(0);
  expect(hazy(SUNSET - 1, 2, 0)).toBeCloseTo(0.5); // comes and goes gently
});

test("without strength, land or a low sun nothing of it is drawn", () => {
  const shafts = new Shafts();
  expect(shafts.shown).toBe(false);
  [shafts.strength, shafts.now] = [1, 1];
  expect(shafts.shown).toBe(false); // there is no land yet
});

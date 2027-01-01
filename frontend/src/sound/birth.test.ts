import { expect, test } from "vitest";
import { LOOK } from "../look";
import { backwards, birthOf, USUAL } from "./birth";

test("the usual volumes are the ones of the settings", () => {
  expect(birthOf(LOOK)).toEqual(USUAL);
});

test("backwards, a pop swells and ends with its bang", () => {
  const pop = Float32Array.from({ length: 100 }, (_, i) => (i < 10 ? 0 : 1 - (i - 10) / 90));
  const back = backwards(pop, 10, 90);
  expect(back).toHaveLength(80);
  expect(back[0]).toBe(0);
  expect(back[79]).toBeCloseTo(1);
  expect(back[40]).toBeLessThan(back[79]);
});

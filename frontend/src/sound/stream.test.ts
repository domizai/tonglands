import { expect, test } from "vitest";
import { LOOK } from "../look";
import { loudness, streamOf, USUAL } from "./stream";

test("running water is heard only from close by, and the quicker, the louder", () => {
  const at = (near: number, speed = 0.5, share = 0.1) => loudness({ share, speed, near }, USUAL);
  expect(at(0.15)).toBe(0);
  expect(at(1, 1, 0)).toBe(0); // only a lake, or none
  expect(at(0.5)).toBeGreaterThan(0);
  expect(at(1)).toBeGreaterThan(at(0.5));
  expect(at(1, 1)).toBeGreaterThan(at(1, 0.1));
  expect(at(1, 1, 1)).toBeLessThanOrEqual(USUAL);
});

test("the usual volume is the one of the settings", () => {
  expect(streamOf(LOOK)).toBe(USUAL);
});

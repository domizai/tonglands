import { expect, test } from "vitest";
import { rate } from "./rate";

test("how often something happened in the last second", () => {
  const fps = rate(100, 0);
  expect(fps(130, 500)).toBe(60);
  expect(fps(160, 1000)).toBe(60);
  expect(fps(165, 1500)).toBe(35); // half of it fast, half of it slow
  expect(fps(170, 2000)).toBe(10); // what is longer ago doesn't count
  expect(fps(170, 3000)).toBe(0);
});

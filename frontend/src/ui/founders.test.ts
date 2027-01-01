import { expect, test } from "vitest";
import { founders, mostFounders } from "./founders";

test("as many as one wants, but at most half the cells along a side, and never more than the sky puts up with", () => {
  expect([16, 32, 48, 49, 60, 64, 256].map((side) => mostFounders(side, 30))).toEqual([8, 16, 24, 24, 30, 30, 30]);
  expect(founders(18, 48, 30)).toBe(18);
  expect(founders(18, 32, 30)).toBe(16);
  expect(founders(99, 64, 30)).toBe(30);
  expect([0, -3, NaN].map((n) => founders(n, 48, 30))).toEqual([1, 1, 1]);
});

import { expect, test } from "vitest";
import { LOOK } from "../look";
import { buttonsOf, change, USUAL } from "./buttons";

test("something goes on or off, and if one thing makes way for another, it goes on", () => {
  expect(change([false, true], [true, true])).toBe(true);
  expect(change([false, true], [false, false])).toBe(false);
  expect(change([false, true], [true, false])).toBe(true);
  expect(change([false, true], [false, true])).toBeNull();
});

test("the usual volumes are the ones of the settings", () => {
  expect(buttonsOf(LOOK)).toEqual(USUAL);
});

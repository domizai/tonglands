import { existsSync, statSync } from "node:fs";
import { expect, test } from "vitest";
import { LOOK } from "../look";
import { faster, roarOf, USUAL } from "./roar";

test("the usual volume and pitch are those of the settings", () => {
  expect(roarOf(LOOK)).toEqual(USUAL);
});

test("an octave higher is twice as fast, and as recorded is as fast as it was", () => {
  expect([faster(12), faster(0), faster(-12)]).toEqual([2, 1, 0.5]);
});

test("the shortened recording is there, and smaller than the whole one", () => {
  expect(existsSync("public/sounds/roar.mp3")).toBe(true);
  expect(statSync("public/sounds/roar.mp3").size).toBeLessThan(130_000);
});

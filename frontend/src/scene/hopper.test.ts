import { expect, test } from "vitest";
import { underWay } from "../ui/Waiting";
import { HOP } from "./creature";
import { beat } from "./hopper";

test("it hops twice and rests, again and again", () => {
  expect([0, 0.5, 1.5].map((n) => beat(n * HOP)?.toFixed(2))).toEqual(["0.00", "0.50", "0.50"]);
  expect([beat(2 * HOP + 0.01), beat(2 * HOP + 0.79)]).toEqual([null, null]);
  expect(beat(2 * HOP + 0.8 + HOP / 2)).toBeCloseTo(0.5);
});

test("it hops while something is under way, not when something is wrong", () => {
  for (const text of ["Connecting…", "Making a world…", "Building…", "Loading…", "Getting the world ready. The first time takes a little longer…"]) expect(underWay(text), text).toBe(true);
  for (const text of [null, "Tonglands isn't running. Start it with: uv run tonglands", "The world can't be started in this browser: no memory. Load the page again to try once more."]) expect(underWay(text)).toBe(false);
});

import { expect, test } from "vitest";
import { underWay } from "./Waiting";

test("somebody hops while something is under way, not when something is wrong", () => {
  for (const text of ["Connecting…", "Making a world…", "Building…", "Loading…", "Getting the world ready. The first time takes a little longer…"]) expect(underWay(text), text).toBe(true);
  for (const text of [null, "Tonglands isn't running. Start it with: uv run tonglands", "The world can't be started in this browser: no memory. Load the page again to try once more."]) expect(underWay(text)).toBe(false);
});

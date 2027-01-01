import { expect, test } from "vitest";
import { grain } from "./turf";

test("close up they are as large as one wants, from afar about as large as a pixel, never so large that one sees squares", () => {
  expect(grain(0.06, 0.02)).toBe(0.06);
  for (const pixel of [0.05, 0.1, 0.3]) {
    const g = grain(0.06, pixel);
    expect(g).toBeGreaterThanOrEqual(Math.max(0.06, pixel * 0.749));
    if (g > 0.06) expect(g).toBeLessThan(pixel * 1.07);
    expect((2 * Math.log2(g / 0.06)) % 1).toBeCloseTo(0); // in steps, or they would swim as one zooms
  }
});

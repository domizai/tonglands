import { expect, test } from "vitest";
import { haze, setHaze } from "./haze";
import * as palette from "./palette";

test("the haze is the paint it is named after, and darker at night", () => {
  setHaze(200, 40, 1);
  expect(haze.hazeColor.value.getHexString()).toBe("5d6f7f");
  expect(palette.distance.getHexString()).toBe("5d6f7f");
  const day = haze.hazeColor.value.g;
  setHaze(200, 0, 0.3);
  expect(haze.hazeColor.value.g).toBeCloseTo(day * 0.3, 5);
  expect(haze.hazeReach.value).toBeGreaterThan(0); // never divided by nothing
});

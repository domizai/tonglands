import { expect, test } from "vitest";
import { filled, width } from "./meters";

test("the bar shows how much energy there is, and warns in time", () => {
  expect(filled(5000)).toEqual({ share: 0.5, level: "half" });
  expect(filled(25000)).toEqual({ share: 1, level: "high" });
  expect(filled(236, true)).toEqual({ share: 0.12, level: "low" }); // a last bit is still to be seen
  expect([10000, 6000, 5999, 2000, 1999, 1].map((e) => filled(e).level)).toEqual(["high", "high", "half", "half", "low", "low"]);
  expect(filled(4000, true).level).toBe("low"); // told that it will starve
  expect(filled(0).share).toBe(0);
});

test("small from afar, larger close up, and always of whole pixels of the picture", () => {
  expect(width(10)).toBe(14);
  expect(width(200)).toBe(44);
  for (let cell = 5; cell < 120; cell += 7) expect(width(cell) % 2).toBe(0);
});

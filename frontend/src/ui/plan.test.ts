import { expect, test } from "vitest";
import { planOf } from "./plan";

test("what was entered for a new world is there again", () => {
  expect(planOf(JSON.stringify({ size: 64, people: 12, hour: 18.5 }))).toEqual({ size: 64, people: 12, hour: 18.5 });
  expect(planOf(JSON.stringify({ people: 3 }))).toEqual({ people: 3 }); // the rest is as usual
});

test("without anything, or with nonsense, everything is as usual", () => {
  for (const text of [null, "", "null", "[]", "{", '"x"', JSON.stringify({ size: 9999, people: 0, hour: 24 }), JSON.stringify({ size: "64", people: 2.5, hour: null })]) expect(planOf(text), String(text)).toEqual({});
});

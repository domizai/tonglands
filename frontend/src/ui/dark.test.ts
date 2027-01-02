import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { nightly } from "../scene/night";
import { dims } from "./dark";

test("it is dark by night, and doesn't waver in between", () => {
  expect([0, 0.3, 0.6, 1].map((n) => dims(false, n))).toEqual([false, false, true, true]);
  expect([dims(false, 0.45), dims(true, 0.45), dims(true, 0.35)]).toEqual([false, true, false]);
  expect([dims(false, nightly(1)), dims(false, nightly(0.72)), dims(false, nightly(0.4))]).toEqual([false, false, true]); // noon, sunset, half past eight
});

test("while the days fly by it stays as it is", () => {
  expect([dims(false, 1, 5), dims(true, 0, 5), dims(false, 1, 60)]).toEqual([false, true, true]);
});

test("every colour of the day has one for the night, and none is written where it is used", () => {
  const css = readFileSync("src/style.css", "utf8");
  const of = (head: string) => [...css.slice(css.indexOf(head)).split("\n}")[0].matchAll(/^ {2}--([a-z-]+): /gm)].map((m) => m[1]);
  const day = of("\n:root {");
  expect(day.length).toBeGreaterThan(20);
  expect(of("\n:root.dark {")).toEqual(day);
  for (const name of [...css.matchAll(/var\(--([a-z-]+)/g)].map((m) => m[1])) expect(["at", "aside", "level", "fill", "edge", "turn", ...day]).toContain(name);
  // But for the knob of a switch, which is white by night as well.
  expect(css.slice(css.indexOf("* { box-sizing")).match(/#(fff|fffcf5|5f7367)\b(?!; transition: transform)/g)).toBeNull();
});

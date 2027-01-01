import { expect, test } from "vitest";
import { LOOK } from "../look";
import { chirping, nightOf, NowAndThen, USUAL } from "./night";
import { dice } from "./voice";

test("crickets are heard at night, not by day and not in the rain", () => {
  const at = (dark: number, rain = 0) => chirping({ dark, rain, near: 0.5 });
  expect(at(0)).toBe(0);
  expect(at(0.2)).toBe(0);
  expect(at(0.5)).toBeGreaterThan(0);
  expect(at(1)).toBeGreaterThan(at(0.5));
  expect(at(1, 0.6)).toBe(0);
  expect(chirping({ dark: 1, rain: 0, near: 0 })).toBeGreaterThan(0.5); // it is night everywhere
});

test("an owl hoots now and then, never as regularly as a clock", () => {
  const owl = new NowAndThen(45, 130, 30, dice("owl"));
  const times: number[] = [];
  for (let t = 0; t < 7200; t += 0.25) if (owl.due(0.25)) times.push(t);
  expect(times[0]).toBeLessThanOrEqual(30);
  const pauses = times.slice(1).map((t, i) => t - times[i]);
  expect(Math.min(...pauses)).toBeGreaterThanOrEqual(45);
  expect(Math.max(...pauses)).toBeLessThanOrEqual(130.25);
  expect(Math.max(...pauses) - Math.min(...pauses)).toBeGreaterThan(40);
});

test("the usual volumes are the ones of the settings", () => {
  expect(nightOf(LOOK)).toEqual(USUAL);
});

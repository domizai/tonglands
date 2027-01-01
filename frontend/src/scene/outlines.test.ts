import { Color, Group, Vector3 } from "three";
import { expect, test } from "vitest";
import { type Body, BRIGHT, brightness, middles, NEARER, needs, shaded } from "./outlines";

const body = (x: number, more: Partial<Body> = {}): Body => ({ shape: new Group(), color: new Color("#ff8800"), at: new Vector3(x, 1, 0), middle: 0.45, ...more });

test("what stands in front of the living gives way at their middle, for the dead nothing does", () => {
  const all = [body(1), body(2, { dead: true }), body(3, { middle: 1 })];
  expect(middles(all).map((p) => p.toArray())).toEqual([[1, 1.45, 0, 1], [3, 2, 0, 1 / 0.45]]);
  expect(all[0].at.y).toBe(1); // it stays where it is
});

test("an outline is at least a tenth darker than the fur, and the darker the later it gets", () => {
  expect(brightness(0)).toBeLessThanOrEqual(0.9);
  const hours = [0, 0.25, 0.5, 0.75, 1].map(brightness);
  for (let i = 1; i < hours.length; i++) expect(hours[i]).toBeLessThan(hours[i - 1]);
  expect(hours[4]).toBeCloseTo(BRIGHT.night);
  expect([brightness(-1), brightness(2)]).toEqual([hours[0], hours[4]]);
});

test("darker, but the same colour", () => {
  const [fur, seen] = [new Color("#f0a060"), shaded(new Color("#f0a060"), 0)];
  const [a, b] = [fur.clone().convertLinearToSRGB(), seen.clone().convertLinearToSRGB()];
  for (const k of ["r", "g", "b"] as const) expect(b[k] / a[k]).toBeCloseTo(BRIGHT.day);
  expect(`#${fur.getHexString()}`).toBe("#f0a060"); // its own colour isn't changed
});

test("whatever is in front of the living hides them, also the roof they are under; the dead have no outline", () => {
  expect(needs({})).toBe(NEARER);
  expect(NEARER).toBeLessThan(0.1); // the slanted side of a shelter is right beside whoever is in it
  expect(needs({ dead: true })).toBe(0);
});

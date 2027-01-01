import { afterEach, expect, test } from "vitest";
import { LOOK } from "../look";
import { type Block, Mat, Veg } from "./block";
import { CARRIED, dustingOf, loose, Sanddust, USUAL } from "./sanddust";
import { wind } from "./wind";

const force = wind.windForce.value;
afterEach(() => void (wind.windForce.value = force));

/** Grass, and sand where `sandy` says so. */
const land = (sandy: (x: number, y: number) => boolean, more: Partial<Record<"moisture" | "wet" | "veg", (x: number, y: number) => unknown>> = {}, size = 16) =>
  ({
    w: size, h: size, tended: new Set(), built: new Set(), level: () => 1,
    surface: (x: number, y: number) => (sandy(x, y) ? Mat.SAND : Mat.SOIL), veg: (x: number, y: number) => (sandy(x, y) ? Veg.NONE : Veg.GRASS), wet: () => false, moisture: () => 0.1, ...more,
  }) as unknown as Block;
const flat = () => ({ heightAt: () => 0.5 });

test("it flies from dry, bare sand, little of it from wet sand, and none from anything else", () => {
  const all = () => true;
  expect(loose(land(all), 1, 1, 0.2)).toBe(1);
  expect(loose(land(all, { moisture: () => 1 }), 1, 1, 0.2)).toBeCloseTo(0.2);
  expect(loose(land(all, { moisture: () => 0.55 }), 1, 1, 0.2)).toBeCloseTo(0.6);
  expect(loose(land(all, { wet: all }), 1, 1, 0.2)).toBe(0);
  expect(loose(land(all, { veg: () => Veg.GRASS }), 1, 1, 0.2)).toBe(0);
  expect(loose(land(() => false), 1, 1, 0.2)).toBe(0);
});

const shown = (d: Sanddust) => (d.update(0.016), d.mesh.visible);

test("it is only there where there is sand and the wind blows", () => {
  wind.windForce.value = 1;
  const d = new Sanddust();
  d.over(land((x) => x < 4), flat());
  expect(shown(d)).toBe(false); // switched off until somebody wants it
  d.how = { ...USUAL };
  expect(shown(d)).toBe(true);
  wind.windForce.value = 0.1;
  expect(shown(d)).toBe(false);
  wind.windForce.value = 1;
  d.over(land(() => false), flat());
  expect(shown(d)).toBe(false);
});

test("its skin reaches only as far from the sand as it is carried, and is made anew when there is more sand or other land", () => {
  wind.windForce.value = 1;
  const d = new Sanddust();
  d.how = { ...USUAL };
  const ground = flat();
  d.over(land((x) => x < 4), ground);
  shown(d);
  const made = d.mesh.geometry;
  const at = made.getAttribute("position");
  const far = Math.max(...Array.from(made.index!.array, (k) => at.getX(k)));
  expect(far).toBe(4 + CARRIED + 1 - 8);
  d.over(land((x) => x < 4, { moisture: () => 0.2 }), ground); // only a little moister
  shown(d);
  expect(d.mesh.geometry).toBe(made);
  d.over(land((x) => x < 6), ground);
  shown(d);
  expect(d.mesh.geometry).not.toBe(made);
  const wider = d.mesh.geometry;
  d.over(land((x) => x < 6), flat());
  shown(d);
  expect(d.mesh.geometry).not.toBe(wider);
});

test("the usual values are the ones of the settings", () => {
  expect(dustingOf(LOOK)).toEqual(USUAL);
});

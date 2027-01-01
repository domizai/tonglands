import { expect, test } from "vitest";
import { type Block, Veg } from "./block";
import { EARS, sownGrain, stalk, wildGrain } from "./crops";
import { buildLand } from "./land";
import * as palette from "./palette";
import { buildPlants } from "./plants";
import { RIPE, ripeness } from "./ripe";
import { fields } from "./still";

const STAGES = [0, 1, 2, 3, 4];
const of = (growth: number, food: number) => ripeness({ growth: () => growth, food: () => food }, 0, 0);

test("grain is ripe by what it bears, not by how tall it is", () => {
  expect([of(0.1, 0), of(0.9, 0), of(1, 0), of(1, 0.1)]).toEqual([0, 0, 1, 1]);
  expect([0.2, 0.5, 0.9, 1, 2].map((food) => of(1, food))).toEqual([2, 3, RIPE, RIPE, RIPE]);
  expect(of(1, 0)).toBeLessThan(of(1, 0.2)); // after the harvest it goes back
});

test("from young to ripe it turns from green to gold, and the ears get larger", () => {
  const { straw, ears } = palette.plants.grain;
  for (const colours of [straw, ears, palette.ground.ripening]) {
    const red = colours.map((c) => c.r / c.g); // green has little of it, gold a lot
    expect(red).toEqual([...red].sort((a, b) => a - b));
    expect(red[0]).toBeLessThan(0.65), expect(red.at(-1)).toBeGreaterThan(1.2);
  }
  const wide = STAGES.slice(1).map((s) => {
    const g = stalk(0.5, 0.03, s);
    g.computeBoundingBox();
    return g.boundingBox!.max.z - g.boundingBox!.min.z;
  });
  expect(wide).toEqual([...wide].sort((a, b) => a - b));
  expect(wide.at(-1)).toBeCloseTo(2 * EARS.wild[0], 2); // no larger than that
  for (const make of [wildGrain, sownGrain]) for (const s of STAGES) expect(make(17, s).getAttribute("position").count).toBeLessThan(900); // there are many of them
});

test("each cell is drawn as ripe as it is, wild and sown", () => {
  const b = fields();
  const names = buildPlants(b, buildLand(b)).children.map((c) => c.name);
  for (const s of STAGES) for (const kind of ["grain", "sown"]) expect(names.some((n) => new RegExp(`^${kind}\\d-${s}$`).test(n))).toBe(true);
});

test("it is drawn anew when it gets riper or is harvested; under wild grain the ground turns, too", () => {
  const b = fields();
  const [wild, sown] = [false, true].map((tended) => Array.from({ length: b.w * b.h }, (_, i) => i).find((i) => b.frame.layers.veg[i] === Veg.GRAIN && b.frame.layers.food[i] === 128 && b.tended.has(`${i % b.w},${Math.floor(i / b.w)}`) === tended)!);
  const taken = (i: number, food: number): Block => {
    const l = b.frame.layers.food.slice() as Uint8Array;
    l[i] = food;
    return b.with({ food: l });
  };
  expect([taken(wild, 70).changes(b), taken(sown, 70).changes(b)]).toEqual([{ land: true, plants: true }, { land: false, plants: true }]);
  expect(taken(wild, 126).changes(b)).toEqual({ land: false, plants: false }); // hardly less
});

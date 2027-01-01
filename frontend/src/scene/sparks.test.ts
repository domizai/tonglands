import { type InstancedBufferGeometry, type Mesh } from "three";
import { expect, test } from "vitest";
import { Veg } from "./block";
import { FULL_FIRE, Made, nothing } from "./made";
import { Sparks } from "./sparks";
import { type Burning, Wildfire } from "./wildfire";

const ground = { heightAt: () => 1, waterIn: () => null };
const over = (m: Made) => (m.group.children.at(-1) as Mesh).geometry as InstancedBufferGeometry;

test("no more than there is room for", () => {
  const s = new Sparks(3);
  s.begin();
  for (let i = 0; i < 9; i++) s.put(i, 0, 0, 0.5, 1, 1, 0.1);
  s.end();
  expect([s.count, (s.mesh.geometry as InstancedBufferGeometry).instanceCount]).toEqual([3, 3]);
  s.begin();
  s.end();
  expect(s.mesh.visible).toBe(false);
});

test("a campfire sends up more sparks the better it burns, and none when it is out", () => {
  const with_ = (ticks: number) => {
    const m = new Made();
    m.set({ ...nothing(), campfires: [[2, 2, ticks, 0]] }, ground, 8, 8);
    return over(m).instanceCount;
  };
  expect(with_(FULL_FIRE)).toBeGreaterThan(with_(FULL_FIRE / 8));
  expect(with_(FULL_FIRE / 8)).toBeGreaterThan(3);
  expect(with_(0)).toBe(0);
});

test("a wildfire has many more, trees most of all, and a very large one doesn't run out of them", () => {
  const sparks = (veg: number, cells: number, sparking = 1) => {
    const b: Burning = { w: 80, h: 80, burning: (x, y) => y * 80 + x < cells, ash: () => 0, veg: () => veg, level: () => 1 };
    const f = new Wildfire((m) => m);
    f.sparking = sparking;
    f.set(b);
    for (let t = 0; t < 4; t += 0.05) f.update(t, 0.05, 1, 0);
    return ((f.group.children[1] as Mesh).geometry as InstancedBufferGeometry).instanceCount;
  };
  expect(sparks(Veg.GRASS, 10)).toBeGreaterThan(50);
  expect(sparks(Veg.TREE, 10)).toBeGreaterThan(sparks(Veg.GRASS, 10));
  expect(sparks(Veg.TREE, 10, 0)).toBe(0);
  expect(sparks(Veg.GRASS, 6000)).toBeGreaterThan(3000);
  expect(sparks(Veg.GRASS, 6000)).toBeLessThanOrEqual(14000);
});

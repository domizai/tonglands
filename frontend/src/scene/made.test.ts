import { type Mesh, Vector3 } from "three";
import { expect, test } from "vitest";
import { buildLand } from "./land";
import { FOODS, type Load, loadParts } from "./loads";
import { lyingShape } from "./lying";
import { BRIDGE, cleared, type Ground, lit, Made, nothing, strength } from "./made";
import * as palette from "./palette";
import { meadow, things } from "./still";
import { ROOF } from "./shelters";

/** Flat ground at 0 with a stream one deep in the columns 4 and 5. */
const ground: Ground = { heightAt: (x) => (x >= 4 && x < 6 ? -1 : 0), waterIn: (x) => (x === 4 || x === 5 ? -0.3 : null) };
const count = (m: Made) => m.group.children[0].children.length;

const loads = (load: Load) => loadParts(load).map((p) => p.shape);

test("a bridge is level from bank to bank and above the water, whichever way it runs", () => {
  const m = new Made();
  m.set({ ...nothing(), structures: [[4, 2, BRIDGE, 1], [5, 2, BRIDGE, 0.5]] }, ground, 10, 10);
  expect(m.deckAt(4.5, 2.5)).toBeCloseTo(0.06);
  expect(m.deckAt(5.5, 2.5)).toBe(m.deckAt(4.5, 2.5));
  expect(m.deckAt(6.5, 2.5)).toBeNull();
  const turned: Ground = { heightAt: (x, y) => ground.heightAt(y, x), waterIn: (x, y) => ground.waterIn(y, x) };
  m.set({ ...nothing(), structures: [[2, 4, BRIDGE, 1], [2, 5, BRIDGE, 1]] }, turned, 10, 10);
  expect(m.deckAt(2.5, 4.5)).toBeCloseTo(0.06);
});

test("everything can be drawn in every state, and what is gone is gone", () => {
  const m = new Made();
  for (const state of [0.05, 0.3, 0.55, 0.8, 1]) {
    m.set(things(state, state * 4), ground, 24, 18);
    m.update(3, 1, 0.5);
    expect(count(m)).toBeGreaterThan(40);
    m.group.traverse((o) => expect(Number.isFinite(o.position.length())).toBe(true));
  }
  m.set(nothing(), ground, 24, 18);
  expect(count(m)).toBe(0);
});

test("fires side by side share one light, and a dead one has none", () => {
  const fire = (x: number, left: number) => ({ at: new Vector3(x, 0, 0), left });
  expect(lit([fire(0, 0.5), fire(1, 1), fire(20, 0.2), fire(40, 0)])).toEqual([1, 2]);
  expect(lit(Array.from({ length: 20 }, (_, i) => fire(i * 9, 1)))).toHaveLength(6);
});

test("nothing that is only for show stands in the way of a fire", () => {
  const clear = cleared({ ...nothing(), campfires: [[3, 3, 100]] });
  expect(clear.size).toBe(9);
  expect(clear.has("2,4")).toBe(true);
});

test("what lies on the ground has a shape for everything the dead can leave, close to the ground", () => {
  for (const kind of ["axe", "pickaxe", "metal", "stone", "wood", "grain seeds", "berry seeds", ...FOODS]) {
    const g = lyingShape(kind)!;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect(min.y, kind).toBeGreaterThan(-0.2);
    expect(max.y, kind).toBeLessThan(0.75);
    expect(max.x - min.x, kind).toBeLessThan(1.1);
  }
  expect(lyingShape("stew")).toBeNull();
  const m = new Made();
  m.set({ ...nothing(), lying: [[1, 1, "axe"], [2, 1, "stew"], [3, 1, "fish"]] }, ground, 10, 10);
  expect(count(m)).toBe(2); // for the unknown there is nothing to draw
});

test("a load has one part for each kind, and more wood means more logs", () => {
  expect(loads({})).toHaveLength(0);
  expect(loads({ wood: 1, spears: 2, food: "fish" })).toHaveLength(4);
  expect(loads({ axe: true })).toHaveLength(1);
  expect(loads({ axe: true, pickaxe: true })).toHaveLength(2);
  expect(loadParts({ stone: 3, food: "fish" })).toHaveLength(1); // stone takes both arms
  expect(loadParts({ rod: true, food: "fish", wood: 1 }).map((p) => p.kind)).toEqual(["wood", "rod"]); // its hands are full
  const size = (wood: number) => loads({ wood })[0].getAttribute("position").count;
  expect([size(1), size(4), size(8)]).toEqual([1, 2, 3].map((n) => n * size(1)));
  for (const food of FOODS) {
    const g = loads({ food })[0];
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y, food).toBeLessThan(0.72); // the face stays free
    expect(g.boundingBox!.getSize(new Vector3()).x, food).toBeLessThan(0.95);
  }
});

test("the bed of a stream has its colour under water only", () => {
  const b = meadow();
  const { geometry } = buildLand(b).group.children[0] as Mesh;
  const [p, tint] = [geometry.getAttribute("position"), geometry.getAttribute("color")];
  const { r, b: blue } = palette.ground.bed;
  let above = 0;
  for (let i = 0; i < p.count; i += 3) {
    const [x, z] = [0, 1].map((n) => [0, 1, 2].reduce((sum, k) => sum + (n ? p.getZ(i + k) : p.getX(i + k)) / 3, 0));
    const isBed = Math.abs(tint.getX(i) / r - tint.getZ(i) / blue) < 0.001 && Math.abs(tint.getX(i) / r - 1) < 0.05;
    const high = Math.max(p.getY(i), p.getY(i + 1), p.getY(i + 2));
    if (isBed && !b.wet(Math.floor(x + b.w / 2), Math.floor(z + b.h / 2)) && high > 0.7) above++;
  }
  expect(above).toBe(0);
});

test("the wetter a fire, the smaller, and once it has gone out it neither burns nor shines", () => {
  expect(strength(1, 0.8)).toBeLessThan(strength(1, 0.3));
  expect(strength(1, 0.99)).toBeGreaterThan(0.3); // it is seen to the end
  const ground = { heightAt: () => 0, waterIn: () => null };
  const made = new Made();
  made.set({ ...nothing(), campfires: [[3, 3, 800, 0.9]], cold: [[6, 6, 400]] }, ground, 10, 10);
  expect(made.burning).toHaveLength(1);
  expect(made.burning[0].strong).toBeCloseTo(strength(1, 0.9));
  expect(cleared({ ...nothing(), cold: [[6, 6, 400]] }).has("7,7")).toBe(true);
});

test("nothing that was built gets a hole: that is for trees only", () => {
  const m = new Made();
  m.set({ ...nothing(), shelters: [[4, 2, 0.13], [6, 2, 1]], structures: [[2, 2, 1, 1]] }, { heightAt: () => 0, waterIn: () => null }, 10, 8);
  expect(m.large).toHaveLength(3);
  for (const o of m.large) expect(((o as unknown as { material: { customProgramCacheKey(): string } }).material).customProgramCacheKey()).not.toMatch(/ see\b/);
});

test("one only has to duck in a shelter once anything lies on its poles", () => {
  const m = new Made();
  m.set({ ...nothing(), shelters: [[4, 2, 0.2], [6, 2, 0.5]] }, { heightAt: () => 0, waterIn: () => null }, 10, 8);
  expect(m.roofOver(4.5, 2.5)).toBeNull();
  expect(m.roofOver(6.5, 2.5)).toEqual(ROOF);
  expect(m.roofOver(7.5, 2.5)).toBeNull();
});

test("one can stand behind walls and shelters, but not behind a campfire", () => {
  const m = new Made();
  m.set({ ...nothing(), shelters: [[4, 2, 1]], campfires: [[3, 3, 800, 0]] }, { heightAt: () => 0, waterIn: () => null }, 10, 8);
  expect(m.large).toHaveLength(1);
  m.set({ ...nothing(), campfires: [[3, 3, 800, 0]] }, { heightAt: () => 0, waterIn: () => null }, 10, 8);
  expect(m.large).toHaveLength(0);
});

test("wood and spears float on water, metal lies at the bottom", () => {
  const m = new Made();
  m.set({ ...nothing(), spears: [[4, 2]], lying: [[4, 3, "wood"], [5, 3, "metal"]] }, ground, 10, 8);
  const at = (x: number, y: number) => m.group.children[0].children.filter((o) => Math.abs(o.position.x - (x + 0.5 - 5)) < 0.01 && Math.abs(o.position.z - (y + 0.5 - 4)) < 0.01).map((o) => o.position.y);
  expect(at(4, 2)).toEqual([expect.closeTo(-0.28)]);
  expect(at(4, 3)).toEqual([expect.closeTo(-0.28)]);
  expect(at(5, 3)).toEqual([expect.closeTo(-0.93)]);
});

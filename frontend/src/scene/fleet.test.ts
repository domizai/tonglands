import { Vector3 } from "three";
import { beforeEach, expect, test } from "vitest";
import type { Being } from "../net/link";
import { Crowd } from "./crowd";
import { type Afloat, berth, Fleet } from "./fleet";
import type { Made } from "./made";
import type { Stage } from "./stage";

const [view, world] = [{ x: 0, y: 0, w: 40, h: 40 }, { width: 40, height: 40 }];
/** Land in the west up to x = 10, then a lake. */
const wet = (x: number) => x > 10;
const shown = new Set<unknown>();
const stage = {
  viewer: 0.8, grain: 1, dark: 0, add: (t: unknown) => shown.add(t), take: (t: unknown) => shown.delete(t), comes: () => null,
  place: (x: number, y: number, to: Vector3) => to.set(x - 20, wet(x) ? -1 : 0, y - 20), footing: (x: number, y: number, to: Vector3) => to.set(x - 20, 0, y - 20),
  heightAt: (x: number) => (wet(x) ? -1 : 0), waterAt: (x: number) => (wet(x) ? -0.1 : null),
  splashes: { hop: () => {} }, shallows: () => null, snow: { frozen: () => false, step: () => {}, rest: () => {}, lines: () => {} },
} as unknown as Stage;
const made = { wayOut: () => null, roofOver: () => null, deckAt: () => null } as unknown as Made;
const being = (x: number, more: Partial<Being> = {}): Being => ({ id: "Pip", x, y: 5, alive: true, energy: 5000, state: "moving", ...more });

let [crowd, fleet, now] = [new Crowd(stage, made), undefined as unknown as Fleet, 0];
beforeEach(() => {
  shown.clear();
  crowd = new Crowd(stage, made);
  fleet = new Fleet(stage, crowd);
});
const set = (b: Being, boats: Afloat[]) => (crowd.set([b], view, world), fleet.set(boats, view, world));
const pass = (seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) crowd.update((now += 1 / 60), 1 / 60), fleet.update(now, 1 / 60), each?.();
};

test("one hops in, rows evenly without hopping, and hops ashore; the boat stays", () => {
  set(being(9), [["boat1", 10, 5, 1, null]]);
  pass(2);
  const boat = fleet.boats.get("boat1")!;
  const pip = crowd.one("Pip")!;
  expect(boat.aboard).toBeNull();
  expect(pip.rows).toBeNull();
  set(being(10, { boat: "boat1" }), [["boat1", 10, 5, 1, "Pip"]]);
  let hops = 0;
  pass(1, () => void (hops += pip.hopping === null ? 0 : 1));
  expect(hops).toBeGreaterThan(5);
  expect(boat.aboard).toBe(crowd.walker("Pip"));
  let last = boat.at[0];
  for (let x = 11; x <= 14; x++) {
    set(being(x, { boat: "boat1" }), [["boat1", x, 5, 1, "Pip"]]);
    pass(1, () => {
      expect(pip.hopping).toBeNull();
      expect(boat.at[0] - last).toBeLessThan(0.08);
      expect(boat.at[0]).toBeGreaterThanOrEqual(last - 1e-9);
      last = boat.at[0];
    });
  }
  pass(3);
  expect(boat.at[0]).toBeCloseTo(14.5);
  expect(pip.group.position.distanceTo(boat.boat.group.position)).toBeLessThan(0.5);
  // With its back to where it goes.
  expect(Math.cos(pip.group.rotation.y - boat.facing)).toBeLessThan(-0.95);
  set(being(9), [["boat1", 10, 5, 1, null]]);
  pass(5);
  expect([boat.aboard, pip.rows, crowd.walker("Pip")!.afloat]).toEqual([null, null, false]);
  expect(crowd.walker("Pip")!.place[0]).toBeCloseTo(9.5);
  expect(Math.abs(boat.at[0] - 10.5)).toBeLessThan(0.3);
});

test("whoever is already in one when the world is loaded sits there at once, and looks ahead while it fishes", () => {
  set(being(20, { state: "fishing", boat: "boat1", fishes: [20, 5] }), [["boat1", 20, 5, 1, "Pip"]]);
  pass(2);
  const [boat, pip] = [fleet.boats.get("boat1")!, crowd.one("Pip")!];
  expect(boat.aboard).not.toBeNull();
  expect(pip.rows).toBe(0);
  expect(Math.cos(pip.group.rotation.y - boat.facing)).toBeGreaterThan(0.95);
});

test("one that has fallen apart sinks, and lets its rower go", () => {
  set(being(20, { boat: "boat1" }), [["boat1", 20, 5, 0.1, "Pip"]]);
  pass(1);
  const { group } = fleet.boats.get("boat1")!.boat;
  const high = group.position.y;
  set(being(20, { state: "swimming" }), []);
  pass(0.7);
  expect(group.position.y).toBeLessThan(high - 0.1);
  expect(crowd.walker("Pip")!.afloat).toBe(false);
  pass(1.5);
  expect(fleet.boats.size).toBe(0);
  expect(shown.has(group)).toBe(false);
});

test("an empty one lies clear of the bank", () => {
  const clear = (x: number) => x > 10;
  const { at, facing } = berth([10.5, 5.5], Math.PI / 2, clear);
  expect(at[0]).toBeGreaterThan(10.7);
  expect(at[0] - Math.abs(Math.sin(facing)) * 0.65).toBeGreaterThan(10);
  expect(berth([20.5, 5.5], 0.4, clear)).toEqual({ at: [20.5, 5.5], facing: 0.4 });
});

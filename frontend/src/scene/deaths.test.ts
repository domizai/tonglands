import { Vector3 } from "three";
import { expect, test, vi } from "vitest";
import { Crowd } from "./crowd";
import type { Made } from "./made";
import type { Stage } from "./stage";
import { FLIES, Trip } from "./trip";

const [view, world] = [{ x: 0, y: 0, w: 16, h: 16 }, { width: 16, height: 16 }];
const momo = (over = {}) => ({ id: "Momo", x: 3, y: 4, alive: true, energy: 10000, state: "standing" as const, ...over });
const died = { id: 1, tick: 5, kind: "died", agent: "Momo", x: 3, y: 4, cause: "old age" };
const stage = { add: () => {}, take: () => {}, comes: () => null, grassy: () => true, viewer: 0, grain: 0.02, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), splashes: { hop: () => {} }, shallows: () => null, snow: { lines: () => {}, step: () => {}, rest: () => {}, roll: () => {} } };
const made = { wayOut: () => null, roofOver: () => null, deckAt: () => null };
const crowded = () => new Crowd(stage as unknown as Stage, made as unknown as Made);

test("whoever dies falls only once somebody can see it, also if many ticks pass until then", () => {
  const crowd = crowded();
  crowd.set([momo()], view, world);
  crowd.set([momo({ alive: false })], view, world);
  const falls = crowd.dies(died);
  const creature = crowd.one("Momo")!;
  expect(creature.doing).toBe("standing");
  crowd.set([momo({ alive: false })], view, world);
  expect(creature.doing).toBe("standing");
  falls();
  expect(creature.doing).toBe("dead");
  crowd.passages.update(0.05, 0.02);
  expect(crowd.passages.busy).toBe(true);
  crowd.set([momo({ alive: false })], view, world);
  expect(creature.doing).toBe("dead");
});

test("whoever dies asleep doesn't get up for it, and the dead of a loaded world lie there at once", () => {
  const crowd = crowded();
  crowd.set([momo({ state: "sleeping" }), momo({ id: "Pip", alive: false })], view, world);
  expect(crowd.one("Pip")!.doing).toBe("dead");
  crowd.set([momo({ state: "sleeping", alive: false })], view, world);
  crowd.dies(died);
  expect(crowd.one("Momo")!.doing).toBe("sleeping");
});

test("trees give way in front of whoever has just died, but not for as long as the body lies there", () => {
  const crowd = crowded();
  crowd.set([momo(), momo({ id: "Pip", alive: false })], view, world);
  crowd.set([momo({ alive: false }), momo({ id: "Pip", alive: false })], view, world);
  crowd.dies(died)();
  expect(crowd.bodies.map((b) => b.dead)).toEqual([false, true]);
  for (let s = 0; s < crowd.mourns + 0.2; s += 0.1) crowd.update(s, 0.1);
  expect(crowd.bodies.map((b) => b.dead)).toEqual([true, true]);
});

test("a death that was still awaited doesn't reach into the next world", () => {
  const crowd = crowded();
  crowd.set([momo()], view, world);
  const falls = crowd.dies(died);
  crowd.clear();
  crowd.set([momo()], view, world);
  falls();
  expect(crowd.one("Momo")!.doing).toBe("standing");
});

test("lightning and whom it kills are seen in one go", () => {
  const [strikes, falls, other] = [vi.fn(), vi.fn(), vi.fn()];
  const sight = (x: number, stay: number, then: () => void) => ({ at: new Vector3(x, 0, 0), span: 10, stay, then });
  const go = (trip: Trip, seconds: number) => { for (let i = 0; i < seconds * 60; i++) trip.pass(1 / 60), trip.near && trip.begin(); };
  const trip = new Trip({ zoom: 40, target: new Vector3() }, sight(20, 3, strikes));
  expect(trip.also(sight(20.5, 4, falls))).toBe(true);
  expect(trip.also(sight(-20, 3, other))).toBe(true); // still time for something else
  go(trip, FLIES);
  expect([strikes, falls, other].map((f) => f.mock.calls.length)).toEqual([1, 1, 0]);
  // Something more happens there while one looks: at once, and one stays for it.
  const late = vi.fn();
  go(trip, 2);
  expect(trip.also(sight(20, 4, late))).toBe(true);
  expect(late).toHaveBeenCalledTimes(1);
  go(trip, 3.5);
  expect(trip.view.target.x).toBeCloseTo(20);
  go(trip, 0.6 + FLIES);
  expect(other).toHaveBeenCalledTimes(1);
});

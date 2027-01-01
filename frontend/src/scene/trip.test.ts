import { Vector3 } from "three";
import { expect, test, vi } from "vitest";
import { type Eye, FLIES, type Sight, Trip } from "./trip";

const home = (): Eye => ({ zoom: 40, target: new Vector3(0, 0, 0) });
const sight = (x: number, over: Partial<Sight> = {}): Sight => ({ at: new Vector3(x, 1, 5), span: 10, stay: 3, ...over });
const go = (trip: Trip, seconds: number, each?: (view: Eye) => void) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) trip.pass(1 / 60), trip.near && trip.begin(), each?.(trip.view);
};

test("it goes there, stays for a while and is back exactly where it was", () => {
  const then = vi.fn();
  const trip = new Trip(home(), sight(20, { then }));
  expect(trip.view).toEqual(home());
  go(trip, FLIES * 0.5);
  expect(then).not.toHaveBeenCalled(); // nobody would see it yet
  go(trip, FLIES * 0.52);
  expect(then).toHaveBeenCalledTimes(1);
  expect(trip.view.target.distanceTo(new Vector3(20, 1, 5))).toBeLessThan(0.01);
  expect(trip.view.zoom).toBeCloseTo(10);
  go(trip, 2.8);
  expect(trip.view.zoom).toBeCloseTo(10);
  expect(trip.done).toBe(false);
  go(trip, FLIES + 0.3);
  expect(trip.done).toBe(true);
  expect(trip.view.target.length()).toBeLessThan(1e-6);
  expect(trip.view.zoom).toBeCloseTo(40, 6);
  expect(then).toHaveBeenCalledTimes(1);
});

test("nothing jerks, and whoever one was with may have walked on meanwhile", () => {
  const trip = new Trip(home(), sight(30));
  trip.also(sight(-12));
  let last = home();
  let fastest = 0;
  for (let i = 0; i < 60 * 12; i++) {
    trip.home = { zoom: 40, target: new Vector3(i / 100, 0, 0) }; // walks 0.6 cells a second
    trip.pass(1 / 60);
    const now = trip.view;
    fastest = Math.max(fastest, now.target.distanceTo(last.target));
    last = now;
  }
  expect(fastest).toBeLessThan(42 / (FLIES * 60) * 2.1); // twice as fast as on average in the middle of the way
  expect(trip.done).toBe(true);
  expect(last.target.x).toBeCloseTo(7.19);
});

test("there is time for one more on the way, and what came too late is left", () => {
  const [first, second, third] = [vi.fn(), vi.fn(), vi.fn()];
  const trip = new Trip(home(), sight(20, { then: first }));
  go(trip, 1.5);
  expect(trip.also(sight(-20, { then: second }))).toBe(true);
  expect(trip.also(sight(0, { then: third }))).toBe(false);
  go(trip, 3);
  expect(second).not.toHaveBeenCalled();
  go(trip, FLIES);
  expect([first, second].map((f) => f.mock.calls.length)).toEqual([1, 1]);
  expect(trip.view.target.x).toBeCloseTo(-20, 1);
  go(trip, 3); // on its way home already
  expect(trip.also(sight(5))).toBe(true);
  go(trip, FLIES);
  expect(trip.done).toBe(true);
  expect(trip.left?.at.x).toBe(5);
});

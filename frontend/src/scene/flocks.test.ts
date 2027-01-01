import { Vector3 } from "three";
import { expect, test } from "vitest";
import { crossing, Flocks, placeOf } from "./flocks";

const world = { w: 32, h: 20, high: 2 };
const beyond = (x: number, y: number) => Math.max(-x, x - world.w, -y, y - world.h);
const run = (f: Flocks, seconds: number, may = true, from = 0) => {
  let most = 0;
  for (let t = from; t < from + seconds; t += 0.05) f.update(t, 0.05, 0.05, () => may), (most = Math.max(most, f.all.length));
  return most;
};

test("they come from beyond the edge, pass where they are sent and leave on the other side", () => {
  for (let angle = 0; angle < 6.3; angle += 0.37) {
    const { from, way, long } = crossing(world.w, world.h, [10, 15], angle);
    const to = [from[0] + way[0] * long, from[1] + way[1] * long];
    expect(beyond(from[0], from[1])).toBeCloseTo(4);
    expect(beyond(to[0], to[1])).toBeCloseTo(4);
    const s = (10 - from[0]) * way[0] + (15 - from[1]) * way[1];
    expect(Math.hypot(from[0] + way[0] * s - 10, from[1] + way[1] * s - 15)).toBeCloseTo(0);
  }
});

test("a flock flies above the trees, comes and goes little by little, and then is gone", () => {
  const f = new Flocks();
  f.over(world);
  f.set(0);
  f.send();
  const [flock] = f.all;
  expect(flock.birds.length).toBeGreaterThanOrEqual(2);
  let [seen, before] = [0, placeOf(flock, flock.birds[0], 0)];
  for (let t = 0; f.all.length && t < 60; t += 0.05) {
    f.update(t, 0.05, 0.05, () => true);
    for (const b of flock.birds) expect(placeOf(flock, b, t).up).toBeGreaterThan(world.high + 3);
    const at = placeOf(flock, flock.birds[0], t);
    expect(Math.hypot(at.x - before.x, at.y - before.y)).toBeLessThan(0.4); // never a jump
    expect(Math.abs(at.shown - before.shown)).toBeLessThan(0.12);
    [seen, before] = [Math.max(seen, at.shown), at];
  }
  expect(seen).toBe(1);
  expect(f.all).toHaveLength(0);
  expect(f.mesh.count).toBe(0);
});

test("now and then some come, but not at night or in the rain, and none if one wants none", () => {
  const f = new Flocks();
  f.over(world);
  f.set(4);
  expect(run(f, 120)).toBeGreaterThan(0);
  const none = new Flocks();
  none.over(world);
  none.set(4);
  expect(run(none, 120, false)).toBe(0);
  none.set(0);
  expect(run(none, 120)).toBe(0);
});

test("one can ask where they are, for as long as they are there", () => {
  const f = new Flocks();
  f.over(world);
  f.set(0);
  const count = (t: number) => {
    let n = 0;
    f.each(() => void n++, t, new Vector3());
    return n;
  };
  expect(count(0)).toBe(0);
  f.send();
  run(f, 4);
  expect(count(4)).toBeGreaterThan(0);
  run(f, 40, true, 4);
  expect(count(44)).toBe(0);
});

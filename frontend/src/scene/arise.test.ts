import { expect, test } from "vitest";
import { Arise, rising } from "./arise";

const at = (seconds: number, takes = 2.5, wiggle = 1) => {
  const a = new Arise();
  a.begin(takes, wiggle, 20);
  a.pass(0.01), a.pass(0.01); // it makes sure that the pictures come in time
  for (let t = 0; t < seconds - 1e-6; t += 0.01) a.pass(0.01);
  return a;
};
const course = (wiggle: number) => Array.from({ length: 300 }, (_, i) => at(i / 100, 2.5, wiggle).land);

test("the land springs open, goes a little too far, swings back and comes to rest", () => {
  const all = course(1);
  expect(all[0].wide).toBeLessThan(0.05);
  expect(all[0].tall).toBeLessThan(0.2); // flat at first
  const wide = all.map((l) => l.wide);
  const most = wide.indexOf(Math.max(...wide));
  expect(wide[most]).toBeGreaterThan(1.05);
  expect(wide[most]).toBeLessThan(1.2);
  expect(Math.min(...wide.slice(most))).toBeLessThan(0.97);
  expect(all[most].tall).toBeLessThan(1); // too wide, so it is flat
  expect(all.at(-1)!.wide).toBeCloseTo(1, 1);
  expect(all.at(-1)!.tall).toBeCloseTo(1, 1);
  expect(Math.max(...course(0).map((l) => l.wide))).toBeLessThanOrEqual(1); // without any wobble
});

test("first the land, then plants, then those who live there, then clouds and fog, and then it is over", () => {
  expect(at(0.3).popped(0).size).toBe(0);
  expect(rising.rising.value.x).toBeLessThan(0);
  expect(at(0.8).air).toBe(0);
  expect(rising.rising.value.x).toBeGreaterThan(0);
  expect(at(1.3).shadows).toBe(0);
  expect(at(1.9).popped(0).size).toBeGreaterThan(0.9);
  expect(at(1.9).popped(5).size).toBeLessThan(0.1);
  expect(at(2.5).air).toBeGreaterThan(0.3);
  const done = at(3.1);
  expect([done.on, done.air, done.shadows, done.popped(5).size]).toEqual([false, 1, 1, 1]);
  expect(done.land).toEqual({ wide: 1, tall: 1, twist: 0 });
  expect(rising.rising.value.x).toBeGreaterThan(100);
});

test("a longer one takes its time, and a late picture doesn't cut it short", () => {
  expect(at(3.1, 5).on).toBe(true);
  const a = at(0.02);
  a.pass(2);
  expect(a.land.wide).toBeLessThan(0.4);
  expect(new Arise().land.wide).toBe(1); // whoever just looks sees the world as it is
});

test("it waits until the pictures come in time again, and the music for the first who pops up", () => {
  for (const takes of [1, 2.5]) {
    const a = new Arise();
    let [heard, time] = [-1, 0];
    let opened = -1;
    a.begin(takes, 1, 20, { opens: () => (opened = time), lives: () => (heard = time) });
    for (const dt of [0.02, 0.1, 0.03, 0.01]) expect(a.pass(dt)).toBe(0);
    expect(a.land.wide).toBe(0.001);
    let first = 0;
    while (a.on) {
      time += a.pass(0.01);
      if (!first && a.popped(0).size > 0) first = time;
    }
    expect(opened).toBe(0); // as soon as one sees the land
    expect(heard).toBeGreaterThan(0.4);
    expect(first - heard).toBeCloseTo(0.1, 1); // the recording is silent for so long
    expect(a.popped(5)).toEqual({ size: 1, up: 0 });
  }
  const slow = new Arise(); // where they never do, it starts all the same
  slow.begin(2.5, 1, 20);
  for (let i = 0; i < 30; i++) slow.pass(0.1);
  expect(slow.land.wide).toBeGreaterThan(0.1);
});

test("in one second, too, everybody has popped up before it is over", () => {
  const a = new Arise();
  a.begin(1, 1, 20);
  let last = 0;
  while (a.on) a.pass(0.01), a.on && (last = a.popped(5).size);
  expect(last).toBeCloseTo(1, 1);
});

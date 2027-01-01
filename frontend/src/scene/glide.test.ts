import { expect, test } from "vitest";
import { Clouds } from "./clouds";
import { Glide } from "./glide";

/** A state is just the place of one cloud; the wind carries it 0.25 cells per tick. */
const run = (every: () => number, speed: number, seconds: number) => {
  const g = new Glide<number>();
  const seen: { at: number; from: number; to: number; share: number }[] = [];
  let [t, due, tick] = [0, 0, 0];
  for (; t < seconds; t += 1 / 60) {
    if (t >= due) {
      tick = Math.round(t * speed);
      g.add(tick * 0.25, tick, [0.25, 0]);
      due = t + every();
    }
    g.pass(1 / 60);
    const { from, to } = g.shifts;
    seen.push({ at: 0, from: g.from!.what + from[0], to: g.to!.what + to[0], share: g.share });
  }
  return seen;
};

test("both states show a cloud at the same place, and it never jumps, even if they come irregularly", () => {
  let seed = 3;
  const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seen = run(() => 0.9 + roll() * 0.35, 4, 30).slice(180);
  let last = seen[0].to;
  let still = 0;
  for (const s of seen) {
    expect(s.from).toBeCloseTo(s.to, 5);
    expect(s.to - last).toBeGreaterThanOrEqual(-1e-6);
    expect(s.to - last).toBeLessThan(0.05); // 1 cell per second would be 0.017 per picture
    if (s.to - last < 1e-6) still++;
    last = s.to;
  }
  expect(still / seen.length).toBeLessThan(0.05); // hardly ever has to wait for the next state
  expect(last).toBeGreaterThan(24); // it keeps up
});

test("when the simulation races or stands still, clouds fade instead of flying about", () => {
  const g = new Glide<string>();
  g.add("a", 0, [0.24, 0]);
  g.add("b", 1000, [0.24, 0]);
  for (let i = 0; i < 90; i++) g.pass(1 / 60);
  expect(g.move).toEqual([0, 0]);
  g.add("c", 1000, [0.24, 0]);
  for (let i = 0; i < 90; i++) g.pass(1 / 60);
  expect(g.speed).toEqual([0, 0]);
  expect(g.to!.what).toBe("c");
});

test("over the whole world a shower goes on across the edge", () => {
  const c = new Clouds();
  c.fit(20, 20, 3, true);
  c.edge = 0;
  const rain = new Float32Array(400);
  for (let y = 5; y < 15; y++) for (const x of [16, 17, 18, 19, 0, 1, 2, 3]) rain[y * 20 + x] = 1;
  c.follow(rain, rain, 10, [0, 0]);
  expect(c.rainAt(0.5, 10)).toBeGreaterThan(0.9);
  expect(c.rainAt(19.5, 10)).toBeGreaterThan(0.9);
  expect(c.rainAt(10, 10)).toBe(0);
  c.shown = false; // hidden, it rains on
  expect(c.rainAt(0.5, 10)).toBeGreaterThan(0.9);
});

import { expect, test } from "vitest";
import { Pace } from "./pace";

/** Draws for so many seconds on a screen with 60 pictures a second. `cost`: milliseconds for a picture. */
function draw(p: Pace, seconds: number, cost: (share: number) => number, cell = 50, screen = 1000 / 60): number[] {
  const shares: number[] = [];
  for (let t = 0; t < seconds; ) {
    const dt = (Math.ceil(cost(p.share) / screen - 1e-9) * screen) / 1000;
    shares.push(p.frame(dt, cell));
    t += dt;
  }
  return shares;
}
const pace = (wanted = 50) => {
  const p = new Pace();
  p.aim(wanted);
  return p;
};
/** How often it turned round. */
const turns = (shares: number[]) => {
  const ways = shares.slice(1).map((s, i) => Math.sign(s - shares[i])).filter(Boolean);
  return ways.slice(1).filter((w, i) => w !== ways[i]).length;
};

test("a fast computer shows everything, always", () => {
  expect(Math.min(...draw(pace(), 60, () => 12))).toBe(1);
});

test("a slow one shows as much as it can, and soon comes to rest", () => {
  const p = pace();
  const cost = (share: number) => 10 + 12 * share; // enough time for a bit more than half
  const first = draw(p, 6, cost);
  expect(first.at(-1)).toBeLessThan(0.56);
  expect(first.at(-1)).toBeGreaterThan(0.1);
  draw(p, 60, cost);
  const later = draw(p, 120, cost);
  expect(Math.min(...later)).toBeGreaterThan(0.3);
  expect(turns(later)).toBeLessThanOrEqual(5); // a try every minute, no more
  // No step is large enough to be seen as one.
  expect(Math.max(...first.slice(1).map((s, i) => Math.abs(s - first[i])))).toBeLessThan(0.05);
});

test("everything comes back when there is time for it again", () => {
  const p = pace();
  expect(draw(p, 10, (s) => 14 + 30 * s).at(-1)).toBeLessThan(0.2);
  expect(draw(p, 60, () => 9).at(-1)).toBe(1);
});

test("where it is of no use, nothing is thinned out", () => {
  const p = pace();
  draw(p, 12, () => 33); // a screen with 30 pictures a second, say
  expect(Math.min(...draw(p, 40, () => 33))).toBe(1);
});

test("a hitch now and then, a page out of sight and a view from afar change nothing", () => {
  const p = pace();
  for (let i = 0; i < 3000; i++) p.frame(i % 40 === 0 ? 0.3 : 1 / 60, 50);
  expect(p.share).toBe(1);
  for (let i = 0; i < 100; i++) p.frame(1, 50);
  for (let i = 0; i < 300; i++) p.frame(0.05, 0);
  expect(p.share).toBe(1);
  const never = pace(0);
  expect(Math.min(...draw(never, 20, () => 60))).toBe(1);
});

/** The same with steps: `cost` of a picture with so many leaves, after so many steps down. Tells the share and the step of each. */
function steps(p: Pace, seconds: number, cost: (share: number, step: number) => number, screen = 1000 / 60): { share: number; step: number }[] {
  const all: { share: number; step: number }[] = [];
  for (let t = 0; t < seconds; ) {
    const dt = (Math.ceil(cost(p.share, p.step) / screen - 1e-9) * screen) / 1000;
    p.frame(dt, 50);
    all.push({ share: p.share, step: p.step });
    t += dt;
  }
  return all;
}
const stepped = (n = 4) => Object.assign(pace(), { steps: n });

test("steps only come when there are hardly any leaves left, and no more of them than it takes", () => {
  const p = stepped();
  const all = steps(p, 15, (share, step) => 30 + 6 * share - 5 * step); // fast enough from the third on
  const first = all.findIndex((s) => s.step > 0);
  expect(all[first].share).toBe(0);
  expect(all.every((s, i) => !i || s.step - all[i - 1].step <= 1)).toBe(true); // one after the other
  expect(all.at(-1)!.step).toBe(3);
  // If leaves are enough, there are none.
  expect(steps(stepped(), 60, (share) => 10 + 12 * share).every((s) => s.step === 0)).toBe(true);
});

test("the steps go back first, then the leaves, when there is time again", () => {
  const p = stepped();
  steps(p, 15, (share, step) => 34 + 6 * share - 5 * step);
  expect(p.step).toBe(4);
  const all = steps(p, 200, () => 9);
  expect(all.at(-1)).toEqual({ share: 1, step: 0 });
  expect(all.filter((s) => s.step > 0).every((s) => s.share === 0)).toBe(true);
});

test("a picture that can't get better doesn't keep switching to and fro; leaves use the time that is left", () => {
  const p = stepped();
  const cost = (share: number, step: number) => 30 - 8 * step + 3 * share; // 14 to 17 ms after the second step, too slow before it
  steps(p, 60, cost);
  const later = steps(p, 600, cost);
  const changes = later.filter((s, i) => i && s.step !== later[i - 1].step).length;
  expect(changes).toBeLessThanOrEqual(10); // five tries in ten minutes, down again each time
  expect(later.filter((s) => s.step === 2).length / later.length).toBeGreaterThan(0.95);
  expect(Math.max(...later.map((s) => s.share))).toBeGreaterThan(0.4);
});

test("where steps are of no use either, they are tried once and then left alone for long", () => {
  const p = stepped();
  const all = steps(p, 600, () => 33); // a screen with 30 pictures a second
  const last = all.findLastIndex((s) => s.step > 0);
  expect(last).toBeGreaterThan(0);
  expect(last * 0.0333).toBeLessThan(30);
  expect(all.at(-1)!.step).toBe(0);
});

test("if the graphics card has little to do with it, nothing is taken away, and what was comes back", () => {
  const p = stepped();
  p.work = 6; // milliseconds, while pictures come only every 50
  expect(steps(p, 60, () => 45).every((s) => s.step === 0 && s.share === 1)).toBe(true);
  p.work = 30;
  steps(p, 6, () => 45);
  expect(p.share).toBeLessThan(0.5);
  p.work = 6;
  expect(steps(p, 200, () => 45).at(-1)).toEqual({ share: 1, step: 0 });
});

test("coming closer while there is less in the picture doesn't leave it like that for ever", () => {
  const p = stepped();
  let cell = 50;
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.0333) p.frame(0.0333, cell); };
  run(6);
  expect(p.step).toBeGreaterThan(0);
  cell = 100;
  run(30);
  expect([p.step, p.share]).toEqual([0, 1]);
});

test("it says when something else is slow: at once if the card has little to do, or after it was tried in vain", () => {
  const pass = (p: Pace, seconds: number, ms: number) => {
    for (let t = 0; t < seconds; t += ms / 1000) p.frame(ms / 1000, 60);
  };
  const p = new Pace();
  p.aim(50);
  p.work = 2.4;
  pass(p, 1.5, 33); // as it was seen beside a large model: 30 pictures a second, 2.4 ms of work for each
  expect([p.elsewhere, p.share]).toEqual([true, 1]);
  pass(p, 1.5, 16);
  expect(p.elsewhere).toBe(false);
  p.work = 18; // now it is the picture
  pass(p, 1.2, 33);
  expect(p.elsewhere).toBe(false);
  pass(p, 20, 33); // but less in it doesn't make it faster
  expect([p.elsewhere, p.share]).toEqual([true, 1]);
  p.aim(50);
  expect(p.elsewhere).toBe(false);
});

import { expect, test } from "vitest";
import { InTurn } from "./inturn";

/** Adds them all at the given times and lets time pass; when each was heard. */
function heard(gap: number, at: number[], until = 20, pictures = 60) {
  const q = new InTurn();
  q.gap = gap;
  const out: [number, number][] = [];
  let [now, n] = [0, 0];
  for (let i = 0; i <= until * pictures; i++) {
    now = i / pictures;
    while (n < at.length && at[n] <= now) {
      const k = n++;
      q.add(`T${k}`, now, () => out.push([k, now]));
    }
    q.pass(now);
  }
  return out;
}

test("those who speak at once are heard one after another, in their order, and a single one at once", () => {
  const all = heard(0.4, [1, 1, 1, 1]);
  expect(all.map(([k]) => k)).toEqual([0, 1, 2, 3]);
  all.forEach(([, t], i) => expect(t).toBeCloseTo(1 + i * 0.4, 1));
  heard(0.4, [1, 2, 3.5]).forEach(([k, t]) => expect(t).toBeCloseTo([1, 2, 3.5][k], 1)); // apart anyway: nobody waits
  expect(heard(0, [1, 1, 1]).every(([, t]) => t === 1)).toBe(true);
});

test("many keep up all the same: the gaps get shorter, and nobody waits for long or is left out", () => {
  const crowd = heard(0.4, Array.from({ length: 24 }, () => 1));
  expect(crowd).toHaveLength(24);
  expect(crowd[23][1] - crowd[0][1]).toBeLessThan(3.6);
  expect(crowd[23][1] - crowd[12][1]).toBeGreaterThan(1); // evenly, not all at the end
  // At high speed they go on and on, ten a second.
  const times = Array.from({ length: 100 }, (_, i) => 1 + i / 10);
  const fast = heard(0.4, times, 30);
  expect(fast).toHaveLength(100);
  expect(Math.max(...fast.map(([k, t]) => t - times[k]))).toBeLessThan(4);
});

test("a call for help doesn't wait, and what the same one still had to say isn't said after it", () => {
  const q = new InTurn();
  q.gap = 0.4;
  const out: string[] = [];
  for (const who of ["Momo", "Pip", "Zuzu"]) q.add(who, 1, () => out.push(who));
  q.add("Pip", 1, () => out.push("Help! Pip"), true);
  expect(out).toEqual(["Momo", "Help! Pip"]);
  for (let t = 1; t < 5; t += 0.02) q.pass(t);
  expect(out).toEqual(["Momo", "Help! Pip", "Zuzu"]);
});

test("what was said while nobody looked isn't made up for, nor what was said in another world", () => {
  const q = new InTurn();
  q.gap = 0.4;
  const out: string[] = [];
  for (const who of ["A", "B", "C"]) q.add(who, 1, () => out.push(who));
  q.pass(60);
  expect(out).toEqual(["A"]);
  q.add("D", 60, () => out.push("D"));
  q.add("E", 60, () => out.push("E"));
  q.clear();
  q.pass(70);
  expect(out).toEqual(["A", "D"]);
});

test("the gaps are as long with few pictures a second", () => {
  const slow = heard(0.4, Array.from({ length: 6 }, () => 1), 20, 4);
  expect(slow[5][1] - slow[0][1]).toBeLessThan(2.3); // five gaps, and at most one picture more
  expect(new Set(slow.map(([, t]) => t)).size).toBe(6); // and never two at once
});

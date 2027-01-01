import { expect, test } from "vitest";
import { stretched } from "./stretch";

const RATE = 24000;
const tone = (hz: number, seconds: number) => Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE));
/** How often it goes up through 0 in a second, away from its ends. */
const pitch = (s: Float32Array) => {
  let n = 0;
  for (let i = RATE / 4; i < s.length - RATE / 4; i++) n += Number(s[i - 1] < 0 && s[i] >= 0);
  return n / (s.length / RATE - 0.5);
};

test("it gets longer or shorter, but its pitch stays", () => {
  for (const factor of [0.75, 1.25, 1.6, 2]) {
    const [out] = stretched([tone(110, 2)], RATE, factor);
    expect(out.length).toBe(Math.round(2 * RATE * factor));
    expect(pitch(out)).toBeGreaterThan(107);
    expect(pitch(out)).toBeLessThan(113);
  }
});

test("without cracks, and about as loud as before", () => {
  const [out] = stretched([tone(110, 2)], RATE, 1.5);
  const steepest = (2 * Math.PI * 110) / RATE;
  let [jump, loud] = [0, 0];
  for (let i = 1; i < out.length - RATE / 10; i++) (jump = Math.max(jump, Math.abs(out[i] - out[i - 1]))), (loud = Math.max(loud, Math.abs(out[i])));
  expect(jump).toBeLessThan(steepest * 1.6);
  expect(loud).toBeGreaterThan(0.95);
  expect(loud).toBeLessThan(1.05);
});

test("both ears stay together, and what needn't change doesn't", () => {
  const s = tone(90, 1);
  const [left, right] = stretched([s, s], RATE, 1.4);
  expect(left).toEqual(right);
  expect(stretched([s], RATE, 1)[0]).toEqual(s);
  expect(stretched([], RATE, 1.5)).toEqual([]);
});

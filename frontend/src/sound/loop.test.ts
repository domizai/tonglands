import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { LEVEL, loopOf } from "./loop";
import { dice } from "./voice";

const RATE = 4000;
/** Noise, so loud at every second. */
const recording = (seconds: number, loud: (t: number) => number) => {
  const roll = dice("river");
  return Float32Array.from({ length: seconds * RATE }, (_, i) => (roll() * 2 - 1) * loud(i / RATE));
};
const level = (d: Float32Array, from = 0, long = d.length) => Math.sqrt(d.slice(from, from + long).reduce((s, v) => s + v * v, 0) / long);

test("a recording becomes a loop without its fades, evenly loud, also where it begins again", () => {
  const { channels: [loop], gain } = loopOf([recording(20, (t) => 0.4 * Math.min(1, t / 3, (20 - t) / 3))], RATE);
  expect(loop.length / RATE).toBeGreaterThan(11);
  expect(loop.length / RATE).toBeLessThan(17);
  for (let i = 0; i + RATE / 2 <= loop.length; i += RATE / 2) expect(level(loop, i, RATE / 2) / level(loop)).toBeGreaterThan(0.75);
  expect(gain * level(loop)).toBeCloseTo(LEVEL, 1);
});

test("a thunderclap in the recording is left out: the longest calm stretch is taken", () => {
  const { channels: [loop], from } = loopOf([recording(40, (t) => (t >= 10 && t < 12 ? 0.6 : 0.2))], RATE);
  expect(from).toBe(12);
  expect(loop.length / RATE).toBeCloseTo(28 - 1.5, 1);
  expect(Math.max(...loop)).toBeLessThan(0.3);
});

test("the end of the loop runs on into its beginning", () => {
  // A slow wave: a jump would be seen at once.
  const [loop] = loopOf([Float32Array.from({ length: 10 * RATE }, (_, i) => Math.sin(i / 40) * 0.5)], RATE).channels;
  expect(Math.abs(loop[0] - loop.at(-1)!)).toBeLessThan(0.03);
});

test("quiet and loud recordings are brought to the same level", () => {
  const [quiet, loud] = [0.05, 0.6].map((l) => {
    const { channels, gain } = loopOf([recording(8, () => l)], RATE);
    return level(channels[0]) * gain;
  });
  expect(quiet / loud).toBeCloseTo(1, 1);
});

test("the recordings are where the page looks for them", () => {
  for (const name of ["stream", "rain", "campfire", "wildfire", "crickets", "owl", "birds", "wind", "birth", "on", "off", "hover2", "pop"]) expect(existsSync(`public/sounds/${name}.mp3`)).toBe(true);
});

import { existsSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { LOOK } from "../look";
import { daylight, Music, musicOf, TRACK, trackOf, USUAL, WINTER_TRACK } from "./music";

afterEach(() => vi.unstubAllGlobals());

test("the tracks are where the page looks for them, and their usual volume is the one of the settings", () => {
  for (const track of [TRACK, WINTER_TRACK]) expect(existsSync(`public/sounds/${track}`)).toBe(true);
  expect(musicOf(LOOK)).toBe(USUAL);
});

test("it is only for the day: it fades through the dusk and is gone at night", () => {
  expect(daylight(0)).toBe(1);
  expect(daylight(0.3)).toBeCloseTo(0.5);
  expect(daylight(0.5)).toBe(0);
  expect(daylight(1)).toBe(0);
});

test("winter has a track of its own: of a year of eight days, the eighth and the first", () => {
  const days = Array.from({ length: 8 }, (_, d) => [0, 0.5, 0.99].map((part) => trackOf((d + part) / 8) === WINTER_TRACK));
  expect(days.map((d) => d.every(Boolean))).toEqual([true, false, false, false, false, false, false, true]);
  expect(days.slice(1, 7).flat()).not.toContain(true);
});

test("one track fades before the other begins, and at night they change unheard", () => {
  const ctx = { currentTime: 0, createMediaElementSource: () => ({ connect: (n: unknown) => n }) };
  const tracks: { src: string; paused: boolean }[] = [];
  const gains: number[] = [];
  vi.stubGlobal("Audio", class { paused = true; loop = false; error = null; constructor(public src: string) { tracks.push(this); } addEventListener() {} removeAttribute() {} play() { this.paused = false; return Promise.resolve(); } pause() { this.paused = true; } });
  vi.stubGlobal("GainNode", class { gain = { setTargetAtTime: (v: number) => gains.push(v) }; connect(n: unknown) { return n; } });
  let now = 0;
  vi.stubGlobal("performance", { now: () => now * 1000 });
  const music = new Music({ open: () => ctx, channel: () => ({}) } as never);
  const pass = (seconds: number, dark: number, year: number) => {
    for (let t = 0; t < seconds; t += 0.25) {
      ctx.currentTime = now += 0.25;
      music.plays(true, dark, year);
      expect(tracks.filter((x) => !x.paused).length).toBeLessThan(2);
    }
  };
  const playing = () => tracks.filter((x) => !x.paused).map((x) => x.src.split("/").pop());
  pass(2, 0, 0.8);
  expect(playing()).toEqual([TRACK]);
  pass(1, 0, 0.9); // somebody has picked another day of the year at noon
  expect(gains.at(-1)).toBe(0);
  pass(6, 0, 0.9);
  expect(playing()).toEqual([WINTER_TRACK]);
  expect(gains.at(-1)).toBeGreaterThan(0);
  pass(60, 1, 0.12);
  expect(playing()).toEqual([]);
  pass(20, 1, 0.13);
  pass(30, 0, 0.14);
  expect(playing()).toEqual([TRACK]);
});

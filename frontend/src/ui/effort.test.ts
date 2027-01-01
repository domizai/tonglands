import { expect, test } from "vitest";
import { LOOK, lookFrom, SPARED } from "../look";
import type { Drawn } from "../scene/stage";
import type { Mind } from "../net/link";
import { KNOBS, longest, present, spared } from "./effort";

const all: Drawn = { aim: 50, elsewhere: false, work: 6.24, pixel_size: 1.5, colours: 2048, dithering: 8, grass: 120, leaves: 100, bed_steps: 4, light_haze: null, fog: true, night_bloom: false, less: new Set() };
const said = (d: Partial<Drawn>, look = LOOK, pixels = true) => Object.fromEntries(present({ ...all, ...d }, look, pixels).map((r) => [r.name, r.less ? `! ${r.value}` : r.value]));

test("what is in the picture is said as it is", () => {
  expect(said({})).toEqual({
    Optimisation: "Not needed", "Graphics card": "6.2 ms", "Pixel size": "1.5 px", Colours: "2,048", Dithering: "8", Grass: "120", Leaves: "100", "Parallax mapping": "4 steps", "Haze at twilight": "Not now", Fog: "On", "Glow at night": "Not now",
  });
  expect(said({ light_haze: 0.5 })["Haze at twilight"]).toBe("0.5");
  expect(said({ light_haze: 0.5 }, { ...LOOK, light_haze: 0 })["Haze at twilight"]).toBe("Off");
  expect(said({ grass: null, leaves: null, work: undefined, aim: 0 })).toMatchObject({ Grass: "Too far away", Leaves: "Too far away", Optimisation: "Off" });
  expect("Graphics card" in said({ work: undefined })).toBe(false);
  expect(said({ pixel_size: 0, colours: 0, dithering: 0, fog: false }, LOOK, false)).toMatchObject({ "Pixel size": "Off (P)", Colours: "All", Dithering: "Off", Fog: "Off", "Glow at night": "Off" });
  expect(said({ grass: null, leaves: null, bed_steps: 0 }, { ...LOOK, grass: 0, leaves: 0, bed_steps: 0 })).toMatchObject({ Grass: "None", Leaves: "None", "Parallax mapping": "Off" });
  // A screen without half pixels shows whole ones: that isn't less than wanted.
  expect(said({ pixel_size: 2 })["Pixel size"]).toBe("2 px");
});

test("what is left out is marked, with what was wanted", () => {
  const less = new Set(SPARED);
  expect(said({ less, pixel_size: 2.5, colours: 256, grass: 71.6, leaves: 15, bed_steps: 1, light_haze: 0.2 })).toMatchObject({
    Optimisation: "! At work", "Pixel size": "! 1.5 → 2.5 px", Colours: "! 2,048 → 256", Grass: "! 120 → 72", Leaves: "! 100 → 15", "Parallax mapping": "! 4 → 1 step", "Haze at twilight": "! 0.5 → 0.2",
  });
});

test("if pictures come slowly but not because of what is in them, that is said", () => {
  expect(said({ elsewhere: true })).toMatchObject({ Optimisation: "Something else is slow", Grass: "120" });
  expect(said({ elsewhere: true, aim: 0 }).Optimisation).toBe("Off");
  expect(said({ elsewhere: true, less: new Set(SPARED) }).Optimisation).toBe("! At work");
});

test("everything that is thinned out can be set and forced, and nothing beyond what the config allows", () => {
  expect(KNOBS.filter((k) => spared(k.key)).map((k) => k.key)).toEqual([...SPARED]);
  for (const k of KNOBS) {
    for (const v of k.choices ?? [0, k.step, k.most]) expect(lookFrom({ [k.key]: v })[k.key], `${k.key} ${v}`).toBe(v);
    expect(k.choices ? k.choices.includes(LOOK[k.key]) : LOOK[k.key] <= k.most && Math.abs(LOOK[k.key] / k.step - Math.round(LOOK[k.key] / k.step)) < 1e-9, k.key).toBe(true);
  }
});

test("the longest thought of each model, and whether it fitted", () => {
  const mind = (more: Partial<Mind>) => ({ name: "Qwen", state: "online", said: "", living: 1, calls: 1, ...more });
  expect(longest([mind({ most: 7420, holds: 8192 }), mind({ name: "Haiku 5.5", most: 10321, holds: null }), mind({ name: "New", most: 0 }), mind({ name: "Old" })])).toEqual([
    { name: "Longest, Qwen", value: "7,420 / 8,192 (91%)", less: false },
    { name: "Longest, Haiku 5.5", value: "10,321 tokens", less: false },
  ]);
  expect(longest([mind({ most: 8650, holds: 8192 })])[0]).toMatchObject({ value: "8,650 / 8,192 (106%)", less: true });
  expect(longest()).toEqual([]);
});

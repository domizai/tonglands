import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { LOOK, lookFrom, slower } from "./look";

test("what is usual here is the same as in the config", () => {
  const view = readFileSync("../config/default.toml", "utf8").split("[view]")[1];
  const sent = Object.fromEntries([...view.matchAll(/^(\w+) = ([\d.]+|true|false|\[[^\]]*\])/gm)].map(([, key, value]) => [key, JSON.parse(value)]));
  expect(sent).toEqual(LOOK);
  expect(lookFrom(sent)).toEqual(LOOK);
});

test("nonsense is put right, and what is missing is as usual", () => {
  expect(lookFrom()).toEqual(LOOK);
  const look = lookFrom({ grass: 9999, colours: 100, dithering: 3, pixel_size: "big", closest_zoom: 60, water_shine: -1 });
  expect(look).toEqual({ ...LOOK, grass: 120, closest_zoom: 60, water_shine: 0 });
  expect(lookFrom({ debug_button: false }).debug_button).toBe(false);
  expect(lookFrom({ debug_button: 0 }).debug_button).toBe(true);
  expect(lookFrom({ see_through: true }).see_through).toBe(true);
  expect(lookFrom({ see_through: "yes" }).see_through).toBe(LOOK.see_through);
  for (const colours of [256, 512, 2048]) expect(lookFrom({ colours }).colours).toBe(colours);
  expect(lookFrom({ colours: 0, pixel_size: 0, dithering: 0 })).toMatchObject({ colours: 0, pixel_size: 0, dithering: 0 });
});

test("what comes next when it is too slow: all colours, then larger pixels, and nothing that wouldn't help", () => {
  const best = { ...LOOK, pixel_size: 1.5, colours: 2048 as const, slower_all_colours: true, slower_pixel_sizes: [2, 2.5] };
  expect(slower(best)).toEqual([{ size: 1.5, colours: 0 }, { size: 2, colours: 0 }, { size: 2.5, colours: 0 }]);
  expect(slower({ ...best, pixel_size: 2 })).toEqual([{ size: 2, colours: 0 }, { size: 2.5, colours: 0 }]);
  expect(slower({ ...best, slower_all_colours: false })).toEqual([{ size: 2, colours: 2048 }, { size: 2.5, colours: 2048 }]);
  expect(slower({ ...best, slower_all_colours: false, slower_pixel_sizes: [] })).toEqual([]);
  expect(slower({ ...best, pixel_size: 0 })).toEqual([]);
  expect(slower({ ...best, colours: 0 })).toEqual([]);
  // What is forced stays as it is.
  expect(slower(best, new Set(["pixel_size"]))).toEqual([{ size: 1.5, colours: 0 }]);
  expect(slower(best, new Set(["colours", "grass"]))).toEqual([{ size: 2, colours: 2048 }, { size: 2.5, colours: 2048 }]);
  expect(slower(best, new Set(["colours", "pixel_size"]))).toEqual([]);
  expect(lookFrom({ slower_all_colours: "x", slower_pixel_sizes: [2.2, 99] })).toMatchObject({ slower_all_colours: true, slower_pixel_sizes: [2] });
  expect(lookFrom({ slower_all_colours: false }).slower_all_colours).toBe(false);
});

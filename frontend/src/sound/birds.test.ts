import { expect, test } from "vitest";
import { LOOK } from "../look";
import { birdsOf, singing, songs, USUAL } from "./birds";

test("birds sing by day and less in the dusk, not at night", () => {
  expect(singing({ dark: 0, rain: 0 }, 0.1)).toBe(1);
  expect(singing({ dark: 0.2, rain: 0 }, 0.1)).toBeLessThan(0.6);
  expect(singing({ dark: 0.5, rain: 0 }, 0.1)).toBe(0);
});

test("a little rain somewhere doesn't bother them, above the limit none of them sings", () => {
  expect(singing({ dark: 0, rain: 0.09 }, 0.1)).toBe(1);
  expect(singing({ dark: 0, rain: 0.11 }, 0.1)).toBe(0);
  expect(singing({ dark: 0, rain: 0.01 }, 0)).toBe(0); // 0: only when it is dry
});

test("a recording is taken apart where it is silent for a while", () => {
  const rate = 1000;
  const sings = (t: number) => (t > 1 && t < 2) || (t > 2.2 && t < 3) || (t > 5 && t < 6.5); // a short breath doesn't count
  const { each, gain } = songs(Float32Array.from({ length: 8 * rate }, (_, i) => (sings(i / rate) ? Math.sin(i) * 0.02 : 0)), rate);
  expect(each).toHaveLength(2);
  expect(each[0].from).toBeCloseTo(0.9, 0);
  expect(each[0].from + each[0].long).toBeGreaterThan(3);
  expect(each[1].from).toBeGreaterThan(4.7);
  expect(gain).toBeGreaterThan(5);
  expect(songs(new Float32Array(rate), rate).each).toEqual([]);
});

test("the usual values are the ones of the settings", () => {
  expect(birdsOf(LOOK)).toEqual(USUAL);
});

import { expect, test } from "vitest";
import { rainOf, thunderOf, USUAL } from "./weather";
import { dice } from "./voice";

test("the more it rains, the more is heard, and without rain nothing", () => {
  expect(rainOf(0, 1, USUAL.rain)).toBe(0);
  let last = 0;
  for (let share = 0.05; share <= 1; share += 0.05) {
    expect(rainOf(share, 1, USUAL.rain)).toBeGreaterThan(last);
    last = rainOf(share, 1, USUAL.rain);
  }
  // A little rain is faint, but it is heard.
  const little = rainOf(0.02, 1, USUAL.rain);
  expect(little).toBeGreaterThan(last * 0.05);
  expect(little).toBeLessThan(last * 0.2);
});

test("from far above it is fainter", () => {
  expect(rainOf(0.5, 0, USUAL.rain)).toBeLessThan(rainOf(0.5, 1, USUAL.rain) * 0.5);
  expect(rainOf(1, 1, 0)).toBe(0);
});

test("thunder only rumbles, and from afar later and fainter", () => {
  const roll = dice("storm");
  for (let i = 0; i < 50; i++) {
    const [here, there] = [thunderOf(0, USUAL, roll), thunderOf(1, USUAL, roll)];
    expect(Math.min(...here.map((r) => r.at))).toBeLessThan(0.1);
    expect(Math.min(...there.map((r) => r.at))).toBeGreaterThan(2);
    const most = (rolls: typeof here) => Math.max(...rolls.map((r) => r.loud));
    expect(most(there)).toBeLessThan(most(here) * 0.6);
    // Nothing sharp: no high tones, and none that is there at once.
    for (const r of [...here, ...there]) expect(r.from > r.to && r.from < 2000 && r.comes >= 0.04 && r.loud >= 0 && r.loud <= 1).toBe(true);
  }
});

test("no two thunders are alike, and deep ones are deep", () => {
  expect(thunderOf(0.3, USUAL)).not.toEqual(thunderOf(0.3, USUAL));
  const top = (deep: number) => Math.max(...thunderOf(0.5, { thunder: 1, deep }, dice("x")).map((r) => r.from));
  expect(top(1)).toBeLessThan(top(0) * 0.5);
});

test("a thunder is over soon", () => {
  const roll = dice("short");
  for (let i = 0; i < 200; i++) {
    const heard = Math.max(...thunderOf(0, USUAL, roll).map((r) => r.at + r.comes + r.goes * 3)); // then 5 % are left
    expect(heard).toBeLessThan(2.3);
    expect(heard).toBeGreaterThan(0.8);
  }
});

test("no thunder is so faint that a flash would seem silent", () => {
  const roll = dice("faint");
  for (let i = 0; i < 200; i++) expect(thunderOf(0, USUAL, roll)[0].loud).toBeGreaterThan(USUAL.thunder * 0.65);
});

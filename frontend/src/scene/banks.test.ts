import { expect, test } from "vitest";
import { along, clump, open } from "./banks";
import { Mat, Veg } from "./block";
import { reeds } from "./palette";

const dice = (x: number, y: number, salt = 0) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
/** A river two cells wide from north to south, a wood at one end, rock at the other, and a field on its bank. */
const ground = {
  w: 20, h: 24,
  inside: (x: number, y: number) => x >= 0 && y >= 0 && x < 20 && y < 24,
  wet: (x: number) => x === 9 || x === 10,
  veg: (_x: number, y: number) => (y < 5 ? Veg.TREE : Veg.GRASS),
  surface: (_x: number, y: number) => (y > 19 ? Mat.STONE : Mat.SOIL),
  random: dice, patches: () => 0.5,
  tended: new Set(["8,12"]), built: new Set(["11,12"]),
};
/** The banks slope into the water, which begins a little before the border of the cells. */
const land = { heightAt: (x: number) => (Math.abs(x - 10) < 1.2 ? -0.3 : 0), waterAt: (x: number) => (Math.abs(x - 10) < 1.2 ? 0 : null) };
const count = (grass: number, bushes: number) => {
  const all = along(ground, land, { grass, bushes });
  return { reed: all.filter((g) => g.kind === "reed").length, bush: all.filter((g) => g.kind === "bush").length };
};

test("the higher the density, the more there is, and none at 0", () => {
  expect(count(0, 0)).toEqual({ reed: 0, bush: 0 });
  expect(count(1, 0).bush).toBe(0);
  expect(count(0, 1).reed).toBe(0);
  const reed = [0.2, 0.5, 0.8, 1].map((v) => count(v, 0).reed);
  const bush = [0.2, 0.5, 0.8, 1].map((v) => count(0, v).bush);
  for (const n of [reed, bush]) for (let i = 1; i < n.length; i++) expect(n[i]).toBeGreaterThan(n[i - 1]);
  expect(reed[3]).toBeGreaterThan(80); // 28 cells of bank
});

test("more is added to what is there: nothing jumps about while one moves the slider", () => {
  const key = (v: number) => along(ground, land, { grass: v, bushes: v }).map((g) => `${g.kind} ${g.x.toFixed(4)},${g.y.toFixed(4)}`);
  const more = new Set(key(0.7));
  for (const k of key(0.4)) expect(more.has(k)).toBe(true);
});

test("everything stands at the water's edge, bushes on the dry side", () => {
  for (const g of along(ground, land, { grass: 1, bushes: 1 })) {
    const away = Math.abs(g.x - 10) - 1.2; // from where the water begins
    expect(away).toBeLessThan(0.6);
    expect(away).toBeGreaterThan(g.kind === "bush" ? 0 : -0.25);
  }
});

test("not where something else stands, on fields, under shelters or on rock", () => {
  expect(open(ground, 8, 8)).toBe(true);
  for (const [x, y] of [[9, 8], [8, 2], [8, 12], [11, 12], [8, 21]]) expect(open(ground, x, y)).toBe(false);
  for (const g of along(ground, land, { grass: 1, bushes: 1 })) expect(g.y > 4.4 && g.y < 20.6).toBe(true);
});

test("a clump is about a cell high, and stands on the ground", () => {
  for (const flat of [0, 0.35, 0.7]) {
    const g = clump(5, reeds.green, flat);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeGreaterThan(-0.05);
    expect(g.boundingBox!.max.y).toBeGreaterThan(0.5);
    expect(g.boundingBox!.max.y).toBeLessThan(1.4);
  }
});

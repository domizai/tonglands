import type { BufferAttribute, Mesh } from "three";
import { afterEach, expect, test } from "vitest";
import { buildLand } from "./land";
import { heightOn, relief, type Rock, setRock, slabAt } from "./rock";
import { hillside } from "./still";

const flat: Rock = { rugged: 0, facets: 4, slabs: 1.2, cracks: 0, greys: 0 };
const rough: Rock = { rugged: 1, facets: 4, slabs: 1.2, cracks: 0.6, greys: 0.5 };
afterEach(() => void setRock(flat));

const b = hillside();
const ground = (r: Rock) => {
  setRock(r);
  const land = buildLand(b);
  const at = (land.group.children[0] as Mesh).geometry.getAttribute("position") as BufferAttribute;
  return { land, at, tris: Array.from({ length: at.count / 3 }, (_, t) => [0, 1, 2].map((k) => [at.getX(t * 3 + k), at.getY(t * 3 + k), at.getZ(t * 3 + k)])) };
};
const key = (p: number[]) => p.map((v) => v.toFixed(4)).join();

test("only rock is split, and as finely as one wants", () => {
  const plain = ground(flat).tris.length;
  expect(plain).toBe(b.w * b.h * 2);
  const four = ground(rough).tris.length;
  const rocks = (four - plain) / 15; // one facet becomes sixteen
  expect(Number.isInteger(rocks)).toBe(true);
  expect(rocks).toBeGreaterThan(100);
  expect(ground({ ...rough, facets: 2 }).tris.length).toBe(plain + rocks * 3);
});

test("no gaps: every edge in the rock belongs to two facets, or lies on a straight line where the rock ends", () => {
  const { tris } = ground(rough);
  const old = ground(flat).tris;
  const edges = new Map<string, number[][]>();
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const [p, q] = [t[k], t[(k + 1) % 3]];
    const name = [key(p), key(q)].sort().join("|");
    edges.has(name) ? edges.delete(name) : edges.set(name, [p, q]);
  }
  // What is left are the rim of the block and the border of the rock, split on one side only: there both ends lie on an old edge.
  const lines = old.flatMap((t) => [0, 1, 2].map((k) => [t[k], t[(k + 1) % 3]]));
  const onLine = (p: number[], [u, v]: number[][]) => {
    const long = Math.hypot(v[0] - u[0], v[1] - u[1], v[2] - u[2]);
    return Math.abs(Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) + Math.hypot(p[0] - v[0], p[1] - v[1], p[2] - v[2]) - long) < 1e-4;
  };
  expect(edges.size).toBeGreaterThan(50);
  for (const [p, q] of edges.values()) expect(lines.some((l) => onLine(p, l) && onLine(q, l))).toBe(true);
});

test("it goes up and down, but not far, and whoever stands on it stands on what one sees", () => {
  const { land, tris } = ground(rough);
  const even = ground(flat).land;
  setRock(rough);
  let most = 0;
  for (let y = 5; y < 12; y += 0.37) for (let x = 6; x < 14; x += 0.41) {
    const high = land.heightAt(x, y);
    const under = tris.map((t) => heightOn(t as [number[], number[], number[]], x - b.w / 2, y - b.h / 2)).filter((h) => h !== null);
    expect(under.some((h) => Math.abs(h! - high) < 1e-5)).toBe(true);
    most = Math.max(most, Math.abs(high - even.heightAt(x, y)));
  }
  expect(most).toBeGreaterThan(0.05);
  expect(most).toBeLessThan(0.4);
});

test("slabs have the same place whenever one asks, and rock never goes far", () => {
  setRock(rough);
  expect(slabAt(3.3, 1.2)).toEqual(slabAt(3.3, 1.2));
  for (let i = 0; i < 500; i++) expect(Math.abs(relief(i * 0.13 - 20, i * 0.31 - 50))).toBeLessThan(2.6);
});

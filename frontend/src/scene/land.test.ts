import type { BufferAttribute, Mesh } from "three";
import { expect, test } from "vitest";
import { Block, Mat, Veg } from "./block";
import { buildLand } from "./land";
import { meadow } from "./still";

test("smooth water has one direction and one colour at every corner, whichever facet it belongs to", () => {
  const { geometry } = buildLand(meadow()).group.children[2] as Mesh;
  const [at, up, tint] = ["position", "up", "tint"].map((n) => geometry.getAttribute(n) as BufferAttribute);
  expect(up.count).toBe(at.count);
  expect(tint.count).toBe(at.count);
  const seen = new Map<string, number[]>();
  let shared = 0;
  for (let i = 0; i < at.count; i++) {
    const key = [at.getX(i), at.getZ(i)].map((v) => v.toFixed(4)).join();
    const now = [up.getX(i), up.getY(i), up.getZ(i), tint.getX(i), tint.getY(i), tint.getZ(i)];
    expect(now.every(Number.isFinite)).toBe(true);
    expect(Math.hypot(now[0], now[2])).toBeLessThan(2); // a stream, not a wall: banks don't count as slopes
    const before = seen.get(key);
    if (before) {
      expect(now).toEqual(before);
      shared++;
    }
    seen.set(key, now);
  }
  expect(shared).toBeGreaterThan(seen.size * 2);
});

test("the cut sides end at the bed of a river: nothing closes them up to the water", () => {
  const b = meadow();
  const parts = buildLand(b).group.children as Mesh[];
  expect(parts.length).toBe(3); // ground, sides, surface
  const [ground, sides] = parts.map((m) => m.geometry.getAttribute("position") as BufferAttribute);
  const place = (a: BufferAttribute, i: number) => `${a.getX(i).toFixed(3)},${a.getZ(i).toFixed(3)}`;
  const floor = new Map<string, number>();
  for (let i = 0; i < ground.count; i++) floor.set(place(ground, i), ground.getY(i));
  for (let i = 0; i < sides.count; i++) expect(sides.getY(i)).toBeLessThanOrEqual(floor.get(place(sides, i))! + 1e-5);
});

/** A small world that goes on at the other side, with a brook just inside its northern edge and high ground just inside the southern one. */
function around(round: boolean): Block {
  const [w, h] = [14, 12];
  const n = w * h;
  const each = (f: (x: number, y: number) => number) => Array.from({ length: n }, (_, k) => f(k % w, Math.floor(k / w)));
  const turn = (v: number, size: number) => (v / size) * Math.PI * 2;
  const wet = (y: number) => y === 0;
  const side = (count: number) => ({ layers: Array.from({ length: count }, () => [Mat.SOIL, Mat.STONE]), groundwater: Array(count).fill(0) });
  const layers = {
    surface: Uint8Array.from(each((x) => (x % 5 ? Mat.SOIL : Mat.STONE))), veg: Uint8Array.from(each((x, y) => (wet(y) || x % 5 === 0 ? Veg.NONE : Veg.GRASS))),
    growth: new Uint8Array(n).fill(200), food: new Uint8Array(n), moisture: new Uint8Array(n).fill(120),
    elev16: Float32Array.from(each((x, y) => (wet(y) ? 28 : 30) + 0.8 * Math.sin(turn(x, w)) + 0.6 * Math.cos(turn(y, h)))), water16: Float32Array.from(each((_, y) => (wet(y) ? 0.7 : 0))),
  };
  const b = new Block({ header: { x: 34, y: 19, w, h, cols: w, rows: h, layers: [] }, layers }, { north: side(w), south: side(w), west: side(h), east: side(h) });
  b.round = round;
  return b;
}

test("a whole world fits together: opposite edges run along the same line, at the same height, and so does the water", () => {
  /** All that lies on an edge, as where along it and how high. */
  const rim = (mesh: Mesh, axis: "X" | "Z", at: number) => {
    const p = mesh.geometry.getAttribute("position") as BufferAttribute;
    const out = new Set<string>();
    for (let i = 0; i < p.count; i++) if (Math.abs(p[`get${axis}`](i) - at) < 1e-4) out.add([axis === "X" ? p.getZ(i) : p.getX(i), p.getY(i)].map((v) => v.toFixed(3)).join());
    return [...out].sort();
  };
  for (const round of [true, false]) {
    const b = around(round);
    const parts = buildLand(b).group.children as Mesh[];
    for (const mesh of [parts[0], parts[2]]) {
      const [north, south] = [rim(mesh, "Z", -b.h / 2), rim(mesh, "Z", b.h / 2)];
      expect(north.length).toBeGreaterThan(mesh === parts[0] ? 10 : 5);
      if (round) expect(south).toEqual(north);
      else expect(south).not.toEqual(north); // a piece of a larger world ends as it is
    }
    if (round) expect(rim(parts[0], "X", b.w / 2)).toEqual(rim(parts[0], "X", -b.w / 2));
  }
});

import type { BufferAttribute, Mesh } from "three";
import { expect, test } from "vitest";
import { Block, Mat, Veg } from "./block";
import { buildLand } from "./land";
import { between } from "./ridges";

const [W, H] = [9, 9];
/** Land five layers high, and water (~) in beds two layers deeper. Stone where there is a #, a hollow where there is a _. */
function world(...rows: string[]): Block {
  const cells = Array.from({ length: W * H }, (_, k) => rows[Math.floor(k / W)]?.[k % W] ?? ".");
  const of = (f: (c: string) => number) => cells.map(f);
  const side = (count: number) => ({ layers: Array.from({ length: count }, () => [Mat.SOIL, Mat.STONE]), groundwater: Array(count).fill(0) });
  const layers = {
    surface: Uint8Array.from(of((c) => (c === "#" ? Mat.STONE : Mat.SOIL))), veg: Uint8Array.from(of((c) => (c === "." ? Veg.GRASS : Veg.NONE))),
    growth: new Uint8Array(W * H).fill(200), food: new Uint8Array(W * H), moisture: new Uint8Array(W * H).fill(120),
    elev16: Float32Array.from(of((c) => (c === "~" ? 3 : c === "_" ? 2.5 : 5))), water16: Float32Array.from(of((c) => (c === "~" ? 1 : 0))),
  };
  return new Block({ header: { x: 0, y: 0, w: W, h: H, cols: W, rows: H, layers: [] }, layers }, { north: side(W), south: side(W), west: side(H), east: side(H) });
}
const strip = (c = ".") => world("", "", "", ".~~~~~~~.", c.repeat(W), ".~~~~~~~.");

test("a dry cell with water on both sides is a ridge, one beside a single brook is not, even if that runs across corners", () => {
  expect(between(strip(), 4, 4)).toBe(true);
  expect(between(strip(), 4, 2)).toBe(false);
  expect(between(strip(), 4, 3)).toBe(false); // that is water
  const brook = world("", "..~", "...~", "....~", ".....~");
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) expect(between(brook, x, y), `${x},${y}`).toBe(false);
  expect(between(world("", "", "...~~~", "...~.~", "...~~~"), 4, 3)).toBe(true); // an island
});

test("such a strip lies as high as it is, above the water on both sides, and has no gaps along it", () => {
  for (const kind of [".", "#"]) {
    const b = strip(kind);
    const land = buildLand(b);
    for (let x = 2; x < 7; x += 0.25) {
      expect(land.heightAt(x, 4.5), `${kind} ${x}`).toBeCloseTo(b.ground(4, 4), 1);
      expect(land.heightAt(x, 4.5)).toBeGreaterThan(land.waterAt(x, 4.5, null)! + 0.4);
    }
    expect(land.heightAt(4.5, 3.5)).toBeLessThan(b.level(4, 3)); // the brook keeps its bed
  }
});

test("the ground has no cracks: wherever two of its corners meet, they are equally high", () => {
  for (const kind of [".", "#"]) {
    const p = (buildLand(strip(kind)).group.children[0] as Mesh).geometry.getAttribute("position") as BufferAttribute;
    const seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (seen.has(key)) expect(p.getY(i), key).toBeCloseTo(seen.get(key)!, 3);
      seen.set(key, p.getY(i));
    }
    expect(seen.size).toBeGreaterThan(100 + W * H);
  }
});

test("land that is lower than the beds beside it isn't drawn any lower than they are", () => {
  const b = strip("_");
  expect(buildLand(b).heightAt(4.5, 4.5)).toBeGreaterThan(b.ground(4, 4) + 0.2);
});

import { type Mesh, Vector3 } from "three";
import { expect, test } from "vitest";
import { clings, Grass, growing, growingOn } from "./grass";
import { buildLand } from "./land";
import { LAYER, Mat, Veg } from "./block";
import { setRock } from "./rock";
import { meadow } from "./still";

const b = meadow();
const land = buildLand(b);
const look = (g: Grass, cell = 100, reach = 99) => {
  for (let i = 0; i < 40; i++) g.update(cell, 0, new Vector3(), reach);
};
const planted = (many: number) => {
  const g = new Grass();
  g.set(many, 0.2);
  g.over(b, land);
  look(g);
  return g;
};
const meshes = (g: Grass) => g.group.children as Mesh[];
const spots = (g: Grass) =>
  meshes(g).flatMap((m) => {
    const s = m.geometry.getAttribute("spot");
    return Array.from({ length: s.count }, (_, i) => [s.getX(i) + b.w / 2, s.getZ(i) + b.h / 2]);
  });
const shown = (g: Grass) => (g.group.visible ? meshes(g).reduce((n, m) => n + (m.geometry as unknown as { instanceCount: number }).instanceCount, 0) : 0);

test("grass grows on the meadow, not in fields, water or grain, and little around a fire", () => {
  expect(growing(b, 11, 9).many).toBe(0); // the stream
  expect(growing(b, 16, 6).many).toBe(0); // the field
  expect(growing(b, 22, 14).many).toBe(0); // wild grain
  const mean = (cells: number[][]) => cells.reduce((s, [x, y]) => s + growing(b, x, y).many, 0) / cells.length;
  const camp = mean([[5, 8], [7, 8], [6, 7], [6, 9]]);
  expect(camp).toBeLessThan(mean([[4, 13], [7, 14], [15, 15], [3, 12]]) * 0.6);
  expect(camp).toBeGreaterThan(0);
  expect(spots(planted(12)).filter(([x, y]) => x > 15.4 && x < 19.6 && y > 5.4 && y < 8.6)).toHaveLength(0);
});

test("the number follows the wish, and from afar there is none", () => {
  const [few, many] = [planted(4), planted(12)];
  expect(many.tufts / few.tufts).toBeGreaterThan(2.6);
  expect(many.tufts / few.tufts).toBeLessThan(3.4);
  expect(shown(many)).toBe(many.tufts);
  look(many, 28);
  expect(shown(many)).toBeGreaterThan(0);
  expect(shown(many)).toBeLessThan(many.tufts);
  look(many, 9);
  expect(shown(many)).toBe(0);
  many.set(0, 0.2);
  look(many);
  expect(shown(many)).toBe(0);
});

test("only what has changed is planted anew, and everything else stays where it is", () => {
  const g = planted(12);
  const before = meshes(g).slice();
  g.over(b, land); // the same land once more
  look(g);
  expect(meshes(g)).toEqual(before);
  const changed = meadow();
  changed.tended.add("4,14"); // a new field in one corner
  g.over(changed, buildLand(changed));
  look(g);
  const kept = meshes(g).filter((m) => before.includes(m)).length;
  expect(kept).toBeGreaterThanOrEqual(before.length - 4);
  expect(kept).toBeLessThan(before.length);
  expect(spots(g).some(([x, y]) => x > 4.3 && x < 4.7 && y > 14.3 && y < 14.7)).toBe(false);
});

test("out of view nothing is planted until one looks there", () => {
  const g = new Grass();
  g.set(12, 0.2);
  g.over(b, land);
  look(g, 100, 1);
  const near = g.tufts;
  look(g, 100, 99);
  expect(near).toBeLessThan(g.tufts * 0.7);
  expect(near).toBeGreaterThan(0);
});

test("it grows just the same where there is rock elsewhere, which is drawn in many more facets", () => {
  // The first rows are bare rock: whatever comes after them must not be mixed up.
  const rocky = () => {
    const m = meadow();
    const { surface, veg } = m.frame.layers as Record<string, Uint8Array>;
    surface.fill(Mat.STONE, 0, m.w * 3);
    veg.fill(Veg.NONE, 0, m.w * 3);
    return m;
  };
  const below = (facets: number) => {
    setRock({ rugged: 2, facets, slabs: 1.5, cracks: 0, greys: 0.5 });
    const [block, g] = [rocky(), new Grass()];
    g.set(12, 0.2);
    g.over(block, buildLand(block));
    look(g);
    return spots(g).map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).sort();
  };
  const [plain, split] = [below(1), below(4)];
  setRock({ rugged: 0, facets: 4, slabs: 1.2, cracks: 0, greys: 0 });
  expect(plain.length).toBeGreaterThan(500);
  expect(split).toEqual(plain);
});

test("grass clings to slopes, sparser the steeper they are, but not to walls", () => {
  expect([1, 0.9, 0.78].map(clings)).toEqual([1, 1, 1]);
  // As steep as new worlds get: 2.5 layers from cell to cell.
  const steepest = 1 / Math.hypot(1, 2.5 * LAYER);
  expect(clings(steepest)).toBeGreaterThan(0.6);
  expect(clings(0.6)).toBeGreaterThan(clings(0.5));
  expect([0.15, 0.1, 0].map(clings)).toEqual([0, 0, 0]);
});

test("ground at the edge of water or rock that is green has grass on it, but fields and grain stay as they are", () => {
  const at = (x: number, y: number) => y * b.w + x;
  const lush = at(4, 13);
  expect(growingOn(b, 11, 9, lush)).toEqual(growing(b, 4, 13)); // the stream
  expect(growingOn(b, 11, 9, at(11, 9)).many).toBe(0);
  expect(growingOn(b, 16, 6, lush).many).toBe(0); // the field
  expect(growingOn(b, 22, 14, lush).many).toBe(0); // wild grain
  // And every facet has its colour from its own cell or one beside it.
  land.whole.like.forEach((k, f) => {
    const [x, y] = [Math.floor(f / 2) % b.w, Math.floor(f / 2 / b.w)];
    expect(Math.max(Math.abs((k % b.w) - x), Math.abs(Math.floor(k / b.w) - y))).toBeLessThan(2);
  });
});

test("none grows under water", () => {
  const g = planted(60);
  let near = 0;
  for (const m of meshes(g)) {
    const s = m.geometry.getAttribute("spot");
    for (let i = 0; i < s.count; i++) {
      const water = land.waterAt(s.getX(i) + b.w / 2, s.getZ(i) + b.h / 2, null);
      if (water === null) continue;
      near++;
      expect(s.getY(i)).toBeGreaterThan(water);
    }
  }
  expect(near).toBeGreaterThan(20);
});

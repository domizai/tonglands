import type { BufferGeometry, Mesh } from "three";
import { expect, test } from "vitest";
import { Block } from "./block";
import { buildLand } from "./land";
import { meadow } from "./still";

test("every facet of the ground knows the colours beyond its three edges, and both sides agree on whose turn it is", () => {
  const b: Block = meadow();
  const g = (buildLand(b).group.children[0] as Mesh).geometry as BufferGeometry;
  const [at, own, rim, ...across] = ["position", "color", "rim", "across0", "across1", "across2"].map((n) => g.getAttribute(n));
  const point = (k: number) => [at.getX(k), at.getY(k), at.getZ(k)].map((v) => Math.round(v * 1e4)).join();
  const edges = new Map<string, { t: number; k: number }[]>();
  const key = (t: number, k: number) => [0, 1, 2].filter((v) => v !== k).map((v) => point(t * 3 + v)).sort().join("|");
  for (let t = 0; t < at.count / 3; t++) for (let k = 0; k < 3; k++) edges.set(key(t, k), [...(edges.get(key(t, k)) ?? []), { t, k }]);
  let [inner, kept, borders] = [0, 0, 0];
  for (const both of edges.values()) {
    if (both.length === 1) continue; // the edge of the block
    inner++;
    const [p, q] = both;
    const [seen, back] = [[p, q], [q, p]].map(([from, to]) => {
      const a = across[from.k];
      const c = [a.getX(from.t * 3), a.getY(from.t * 3), a.getZ(from.t * 3)];
      const [mine, other] = [from, to].map(({ t }) => [own.getX(t * 3), own.getY(t * 3), own.getZ(t * 3)]);
      const same = (u: number[], v: number[]) => u.every((n, i) => Math.abs(n - v[i]) < 2e-4);
      expect(same(c, other) || same(c, mine)).toBe(true); // its own only where a river bed ends
      return { other: same(c, other), first: a.getW(from.t * 3) > 0.5, differ: !same(mine, other) };
    });
    if (!seen.differ) continue;
    borders++;
    expect(seen.other || back.other).toBe(true);
    if (seen.other && back.other) {
      kept++;
      expect(seen.first).not.toBe(back.first);
    }
  }
  expect(inner).toBeGreaterThan(b.w * b.h * 2.5);
  expect(kept / borders).toBeGreaterThan(0.8);
  // From a corner to the edge opposite, and nothing at the two others.
  expect(rim.getX(0)).toBeGreaterThan(0.3);
  expect([rim.getY(0), rim.getZ(0)]).toEqual([0, 0]);
});

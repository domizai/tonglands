import { expect, test } from "vitest";
import { ConeGeometry } from "three";
import { Figure } from "./creature";
import { alongside, comb, FUR, hairs } from "./fur";
import { OUTLINE, type Shape } from "./shape";

const corners = (f: Figure) => {
  const [p, z] = [f.body.getAttribute("position"), f.body.getAttribute("fuzz")];
  return Array.from({ length: p.count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), z: p.getZ(i), around: z.getX(i), up: z.getY(i), wide: z.getZ(i) }));
};

test("every place on a body has its own in the coat, and no facet is torn at the seam", () => {
  for (const shape of [undefined, { top: 0.8, waist: 0.6, corner: 0.5, crooked: 0.7, slender: -0.5 } as Shape]) {
    const all = corners(new Figure(shape));
    expect(all.every((c) => Number.isFinite(c.around) && Number.isFinite(c.up) && Math.abs(c.wide - 1) < 1e-6)).toBe(true);
    for (let f = 0; f < all.length; f += 3) {
      const u = all.slice(f, f + 3).map((c) => c.around);
      expect(Math.max(...u) - Math.min(...u)).toBeLessThan(0.3);
    }
    // Where two facets meet, the coat goes on: the same place, or once around.
    const seen = new Map<string, number>();
    for (const c of all) {
      if (Math.hypot(c.x, c.z) < 0.01 || Math.abs(shape?.crooked ?? 0) > 0) continue;
      const key = [c.x, c.y, c.z].map((v) => v.toFixed(3)).join();
      const before = seen.get(key) ?? c.around;
      expect(Math.abs(((c.around - before + 1.5) % 1) - 0.5)).toBeLessThan(1e-3);
      seen.set(key, before);
    }
  }
});

test("hairs keep their length on the top of the head, where the skin is nearly level", () => {
  const up = alongside(OUTLINE);
  const ways = OUTLINE.slice(1).map(([r, y]) => up(r, y));
  ways.slice(1).forEach((w, i) => expect(w - ways[i]).toBeCloseTo(Math.hypot(OUTLINE[i + 2][0] - OUTLINE[i + 1][0], OUTLINE[i + 2][1] - OUTLINE[i + 1][1]), 5));
});

test("small parts get hairs as thick as those of the body", () => {
  const foot = comb(new ConeGeometry(1, 1, 8).toNonIndexed(), 1, undefined, 0.2).getAttribute("fuzz");
  expect(foot.getZ(0)).toBeCloseTo(0.2 / 0.55);
});

test("the map of hairs can be laid side by side, and is hairy all over", () => {
  const map = hairs(64);
  const h = (x: number, y: number) => map.image.data![(((y + 64) % 64) * 64 + ((x + 64) % 64)) * 4];
  const jump = (at: (i: number) => [number, number], next: (i: number) => [number, number]) => Array.from({ length: 64 }, (_, i) => Math.abs(h(...at(i)) - h(...next(i)))).reduce((a, b) => a + b) / 64;
  const [edge, inside] = [jump((i) => [63, i], (i) => [0, i]), jump((i) => [30, i], (i) => [31, i])];
  expect(edge).toBeLessThan(inside * 2 + 10);
  let bare = 0;
  for (let k = 0; k < 64 * 64; k++) bare += Number(map.image.data![k * 4] === 0);
  expect(bare / 64 ** 2).toBeLessThan(0.05);
});

test("nobody has fur unless one asks for it", () => expect(FUR.coat).toBe("none"));

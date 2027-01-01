import { expect, test } from "vitest";
import { Veg } from "./block";
import { buildLand } from "./land";
import { bedding, buildPlants, dress, SUNK } from "./plants";
import { meadow } from "./still";

test("leaves turn, get fewer and are gone; in spring they come back green", () => {
  const year = (autumn: boolean, leaves: number[], own = 0.5) => leaves.map((l) => dress(l, autumn, own));
  expect(year(true, [1, 0.97, 0.7, 0.3, 0.1, 0])).toEqual(["full", "full", "turned", "thin", "bare", "bare"]);
  expect(year(false, [0, 0.1, 0.4, 0.9, 1])).toEqual(["bare", "bare", "bud", "full", "full"]);
  // Not all on the same day, but in summer all are green and in winter all are bare.
  expect(new Set([0, 0.5, 1].map((own) => dress(0.5, true, own))).size).toBeGreaterThan(1);
  for (const own of [0, 1]) for (const autumn of [true, false]) expect([dress(1, autumn, own), dress(0, autumn, own)]).toEqual(["full", "bare"]);
});

test("in winter only broadleaves and bushes are bare, and nothing hangs on them", () => {
  const block = meadow();
  const kinds = (leaf: number, autumn = false) => {
    const b = block.with({ leaves: new Uint8Array(block.w * block.h).fill(leaf * 255) });
    b.autumn = autumn;
    return buildPlants(b, buildLand(b)).children.map((c) => c.name);
  };
  const [summer, fall, winter] = [kinds(1), kinds(0.6, true), kinds(0)];
  expect(summer.some((k) => k.startsWith("crown")) && summer.includes("fruits") && summer.includes("berries")).toBe(true);
  expect(fall.some((k) => /^(fall|thin)/.test(k)) && fall.some((k) => k.startsWith("bushFall"))).toBe(true);
  expect(winter.some((k) => k.startsWith("bare")) && winter.some((k) => k.startsWith("twigs"))).toBe(true);
  expect(winter.filter((k) => /^(crown|fall|thin|bud|bush|berry|fruits|berries)/.test(k))).toEqual([]);
  expect(winter.filter((k) => /^(pine|spire)/.test(k)).length).toBe(summer.filter((k) => /^(pine|spire)/.test(k)).length);
});

test("a felled tree leaves a stump, until another one has grown there; at the foot of a young one it can still be seen", () => {
  const b = meadow();
  const cut = (of: typeof b) => buildPlants(of, buildLand(of)).children.filter((o) => o.name.startsWith("cut")).reduce((n, o) => n + (o as unknown as { count: number }).count, 0);
  expect(cut(b)).toBe(3); // one of them has sprouted
  const veg = b.frame.layers.veg.slice() as Uint8Array;
  veg[(b.frame.layers.felled as Uint8Array).indexOf(255)] = Veg.TREE;
  expect(cut(b.with({ veg }))).toBe(2);
  expect(cut(b.with({ growth: new Uint8Array(veg.length).fill(255) }))).toBe(2);
});

test("the steeper the slope, the more a rock tilts and the deeper it sits, but it never disappears", () => {
  const on = (slope: number, size = 1) => bedding((x) => slope * x, 5, 5, size);
  expect(on(0).up.toArray()).toEqual([0, 1, 0].map((v) => expect.closeTo(v)));
  expect(on(0).sunk).toBe(0);
  let before = 0;
  for (const slope of [0.2, 0.5, 1]) {
    const { up, sunk } = on(slope);
    expect(up.x).toBeCloseTo(-slope / Math.hypot(1, slope)); // at right angles to the slope
    expect(sunk).toBeGreaterThan(before);
    before = sunk;
  }
  expect(on(1).sunk).toBeCloseTo(SUNK);
  expect(on(1, 1.8).sunk).toBeCloseTo(1.8 * SUNK);
  expect(on(20).sunk).toBeLessThan(0.45); // it is 0.52 high
});

test("on a slope no rock hangs over the ground below it", () => {
  // A ball around its middle, as rock() makes it: where it touches the slope, measured along its up. Level, its lower edge would be in the air.
  for (const slope of [0.5, 1, 1.5]) {
    const { sunk } = bedding((x) => slope * x, 5, 5, 1);
    const middle = 0.16 - 0.04 - sunk;
    expect(middle).toBeLessThan(slope < 1 ? 0.05 : 0); // half of it or more is in the ground
  }
});

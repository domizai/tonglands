import { expect, test } from "vitest";
import { Splashes } from "./splashes";

const water = { level: 1, deep: 0.15 };
/** One whole hop, and the landing after it. */
const hops = (s: Splashes, where: typeof water | null, who = {}, big = 1) => {
  const at = [];
  for (const p of [0.1, 0.3, 0.5, 0.9, 0.05]) s.hop(who, p, where, 0, 0, 0, big), at.push(s.count.drops);
  return at;
};

test("drops fly as somebody pushes off, and more as they land, with a ring on the water", () => {
  const s = new Splashes(() => 0.5);
  const [, still, off, air, landed] = hops(s, water);
  expect(still).toBe(0);
  expect(off).toBeGreaterThan(0);
  expect(air).toBe(off); // none while it is in the air
  expect(landed - air).toBeGreaterThan(off);
  expect(s.count.rings).toBe(1);
});

test("whoever comes to rest has landed as well, and whoever stands splashes nothing", () => {
  const s = new Splashes();
  const who = {};
  s.hop(who, 0.9, water, 0, 0, 0);
  s.hop(who, null, water, 0, 0, 0);
  const { drops } = s.count;
  expect(drops).toBeGreaterThan(0);
  for (let i = 0; i < 5; i++) s.hop(who, null, water, 0, 0, 0);
  expect(s.count.drops).toBe(drops);
});

test("nothing on dry land, little in a puddle, and less from somebody small", () => {
  const many = (...[where, big]: [typeof water | null, number?]) => { const s = new Splashes(); hops(s, where, {}, big); return s.count.drops; };
  expect(many(null)).toBe(0);
  expect(many({ level: 1, deep: 0.03 })).toBeLessThan(many(water) / 2);
  expect(many(water, 0.5)).toBeLessThan(many(water));
});

test("the drops fall back into the water, and the rings fade", () => {
  const s = new Splashes();
  hops(s, water);
  for (let i = 0; i < 60; i++) s.update(1 / 60, 0.01, 1);
  expect(s.count).toEqual({ drops: 0, rings: 0 });
});

test("as many as one wants, none at all, and never more than there is room for", () => {
  const s = new Splashes();
  s.tuning.many = s.tuning.rings = 0;
  hops(s, water);
  expect(s.count).toEqual({ drops: 0, rings: 0 });
  s.tuning.many = 3;
  s.tuning.rings = 1;
  for (let i = 0; i < 100; i++) hops(s, water);
  expect(s.count.drops).toBeLessThanOrEqual(360);
  expect(s.count.rings).toBeLessThanOrEqual(48);
  expect(() => s.update(0.01, 0.01, 1)).not.toThrow();
  s.clear();
  expect(s.count).toEqual({ drops: 0, rings: 0 });
});

test("from far away, where a drop would be larger than it is, there are none", () => {
  const s = new Splashes();
  s.update(0.01, 0.1, 1);
  hops(s, water);
  expect(s.count).toEqual({ drops: 0, rings: 0 });
  s.update(0.01, 0.02, 1);
  hops(s, water);
  expect(s.count.rings).toBe(1);
});

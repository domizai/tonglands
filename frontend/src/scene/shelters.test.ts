import type { BufferGeometry } from "three";
import { expect, test } from "vitest";
import { endOf } from "./crowd";
import { Made, nothing } from "./made";
import { ducks, fits, legs, SIZE, stature } from "./creature";
import { BEAN, Outline } from "./shape";
import { KINDS, kindIn, leftIn, ROOF, roofOf, SHELTERS } from "./shelters";

const facets = (g: BufferGeometry) => {
  const p = g.getAttribute("position");
  return Array.from({ length: p.count / 3 }, (_, f) => [0, 1, 2].map((k) => [p.getX(f * 3 + k), p.getY(f * 3 + k), p.getZ(f * 3 + k)]));
};

test("each kind grows piece by piece: what is there stays where it is", () => {
  for (const kind of KINDS) {
    let before = new Set<string>();
    for (let n = 1; n <= 16; n++) {
      const all = facets(SHELTERS[kind].build(n / 16));
      const now = new Set(all.map((f) => f.flat().map((v) => v.toFixed(3)).join()));
      expect(all.flat(2).every(Number.isFinite), kind).toBe(true);
      expect([...before].every((f) => now.has(f)), `${kind} ${n}`).toBe(true);
      before = now;
    }
    expect(before.size, kind).toBeLessThan(11000);
  }
});

test("they fit into their cell, and whoever is in them can be seen from the front", () => {
  for (const kind of KINDS) {
    const all = facets(SHELTERS[kind].build(1));
    for (const [x, y, z] of all.flat()) {
      expect(Math.abs(x), kind).toBeLessThan(0.88);
      expect(Math.abs(z), kind).toBeLessThan(0.88);
      expect(y, kind).toBeGreaterThan(-0.3);
      expect(y, kind).toBeLessThan(1.6); // lower than a house
    }
    const inside = all.filter((f) => f.every(([x, y, z]) => Math.abs(x) < ROOF.half * (1 - y / ROOF.high) - 0.1 && y > 0.05 && z > -0.5)); // well under the roof
    expect(inside, kind).toHaveLength(0);
    expect(Math.max(...all.flat().map(([, y]) => y)), kind).toBeGreaterThan(1.2); // higher than a Tongling
  }
});

test("chance decides which kind it is, all about as often, and always the same in a cell", () => {
  const seen = new Map<string, number>();
  let alike = 0;
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
    const kind = kindIn(x, y);
    expect(kindIn(x, y)).toBe(kind);
    seen.set(kind, (seen.get(kind) ?? 0) + 1);
    alike += Number(kindIn(x + 1, y) === kind) + Number(kindIn(x, y + 1) === kind);
  }
  for (const kind of KINDS) expect(seen.get(kind)! / 48 ** 2, kind).toBeCloseTo(1 / 3, 1);
  expect(alike / (2 * 48 ** 2)).toBeLessThan(0.4); // neighbours don't go together
});

test("in a village all kinds are to be seen, and none changes while it is being built", () => {
  const m = new Made();
  const shapes = (state: number) => {
    m.set({ ...nothing(), shelters: Array.from({ length: 12 }, (_, i) => [i, 3, state]) }, { heightAt: () => 0, waterIn: () => null }, 16, 8);
    return m.group.children[0].children.map((c) => (c as unknown as { geometry: BufferGeometry }).geometry.uuid);
  };
  const [half, whole] = [shapes(0.5), shapes(1)];
  expect(new Set(whole).size).toBe(KINDS.length);
  for (let i = 0; i < 12; i++) for (let k = 0; k < 12; k++) expect(whole[i] === whole[k]).toBe(half[i] === half[k]);
});

test("what is higher up lies on top of what is below it, as with tiles", () => {
  const { half, high } = ROOF;
  const long = Math.hypot(half, high);
  // On the right side: along the ridge, up the slope, and away from it.
  const laid = (f: number[][]) => f.map(([x, y, z]) => [z, ((half - x) * half + y * high) / long, ((x - half) * high + y * half) / long]);
  const furthest = (all: number[][][], u: number, v: number) => {
    let out = -Infinity;
    for (const [a, b, c] of all) {
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-7) continue;
      const p = ((u - a[0]) * (c[1] - a[1]) - (v - a[1]) * (c[0] - a[0])) / area;
      const q = ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0])) / area;
      if (p >= 0 && q >= 0 && p + q <= 1) out = Math.max(out, a[2] + (b[2] - a[2]) * p + (c[2] - a[2]) * q);
    }
    return out;
  };
  for (const kind of ["leaves", "straw", "boards"] as const) {
    const key = (f: number[][]) => f.flat().map((v) => v.toFixed(3)).join();
    const side = (state: number) => facets(SHELTERS[kind].build(state)).filter((f) => f.every(([x]) => x > 0.02));
    const below = side(0.55);
    const known = new Set(below.map(key));
    const [low, up] = [below.map(laid), side(1).filter((f) => !known.has(key(f))).map(laid)];
    let [over, both] = [0, 0];
    for (let v = 0.2; v < 1.05; v += 0.03) for (let u = -0.43; u < 0.43; u += 0.045) {
      const [a, b] = [furthest(low, u, v), furthest(up, u, v)];
      if (a > 0.02 && b > 0.02) both++, (over += Number(b > a));
    }
    expect(both, kind).toBeGreaterThan(15);
    expect(over / both, kind).toBeGreaterThan(0.8);
  }
});

test("only the two slanted sides are covered: one can look through from the front to the back", () => {
  for (const kind of KINDS) {
    // What faces along the ridge and lies well under the roof would close it.
    const closing = facets(SHELTERS[kind].build(1)).filter((f) => f.every(([x, y]) => Math.abs(x) < ROOF.half * (1 - y / ROOF.high) - 0.1 && y > 0.05));
    expect(closing, kind).toHaveLength(0);
  }
});

test("a smaller one is smaller all over, but its leaves, straw and boards are not: there are fewer of them", () => {
  for (const kind of KINDS) {
    const [small, usual] = [0.75, 1].map((size) => facets(SHELTERS[kind].build(1, size)));
    const top = (all: number[][][]) => Math.max(...all.flat().map(([, y]) => y));
    expect(top(small), kind).toBeLessThan(top(usual) * 0.85);
    expect(small.length, kind).toBeLessThan(usual.length);
    expect(facets(SHELTERS[kind].build(1)).length).toBe(usual.length);
  }
});

test("whoever is under a roof ducks no more than it has to, and then fits", () => {
  const of = (life: Parameters<typeof stature>[0]) => {
    const { wide, high } = stature(life);
    return { outline: new Outline(life.shape ?? BEAN), wide: SIZE * wide, high: SIZE * high };
  };
  const [tallest, usual, child] = [of({ build: [3, 1, 1], shape: { ...BEAN, slender: 1 } }), of({}), of({ grown: 0.25 })];
  const by = ({ outline, wide, high }: ReturnType<typeof of>, size: number) => ducks(outline, wide, high, roofOf(size));
  const at = ({ outline, wide, high }: ReturnType<typeof of>, size: number, k: number, lift = 0) => fits(outline, wide * Math.sqrt(k), high * k, roofOf(size), lift);
  // A child can stand upright on its legs, the tallest cannot.
  expect(at(child, 1, 1, legs.long * child.high)).toBe(true);
  expect(at(tallest, 1, 1, legs.long * tallest.high)).toBe(false);
  expect([by(child, 1), by(usual, 1.4)]).toEqual([1, 1]);
  expect(by(tallest, 1)).toBeLessThan(by(usual, 1));
  expect(by(tallest, 0.85)).toBeLessThan(by(tallest, 1));
  for (const size of [0.85, 1]) for (const one of [tallest, usual]) {
    const k = by(one, size);
    expect([at(one, size, k), at(one, size, k * 1.02)]).toEqual([true, false]);
  }
});

test("they stand in line with the cells, open to the south or the east, rather not onto a house, and don't turn with the world", () => {
  const ground = { heightAt: () => 0, waterIn: () => null };
  const house = { form: "rect", walls: "stone", roof: "wood" } as const;
  const [south, east] = [0, Math.PI / 2];
  const m = new Made();
  m.set({ ...nothing(), shelters: Array.from({ length: 40 }, (_, i) => [2 * (i % 8), 2 * Math.floor(i / 8), 1]) }, ground, 16, 10);
  const turned = () => m.group.children[0].children.map((o) => o.rotation.y);
  const before = turned();
  const count = (way: number) => before.filter((y) => Math.abs(y - way) < 1e-6).length;
  expect(count(south) + count(east)).toBe(40);
  expect(Math.min(count(south), count(east))).toBeGreaterThan(8); // both are to be seen
  for (const q of [1, 3, 5, 7]) m.update(q, (q * Math.PI) / 4, 0), expect(turned()).toEqual(before);
  expect(m.wayOut(2.5, 4.5)).toBeCloseTo(leftIn(2, 4) ? south : east); // and whoever is inside looks out
  expect(m.wayOut(1.5, 1.5)).toBeNull();
  for (const [x, y, free] of [[4, 5, east], [5, 4, south]] as const) {
    m.set({ ...nothing(), shelters: [[4, 4, 1]], houses: [[x, y, 1, house]] }, ground, 16, 10);
    expect(m.wayOut(4.5, 4.5)).toBeCloseTo(free);
  }
});

test("whoever is in one looks at the viewer through the end that is nearer", () => {
  for (const out of [0, Math.PI / 2]) for (const q of [1, 3, 5, 7]) expect(Math.cos(endOf(out, (q * Math.PI) / 4) - (q * Math.PI) / 4)).toBeGreaterThan(0.7);
  expect(endOf(0, Math.PI / 4)).toBe(0);
});

import { expect, test } from "vitest";
import { Box3, type BufferGeometry, MathUtils, type Mesh, SRGBColorSpace, Vector3 } from "three";
import { skeleton } from "./bones";
import { MOODS, Creature, Figure, furOf, HOP, hop as one, legs, lives, SIZE, stature } from "./creature";
import { BEAN, DEEP, Outline, OUTLINE, type Shape } from "./shape";
import * as palette from "./palette";

/** Hop after hop. */
const hop = (t: number) => {
  const n = Math.floor(t / HOP);
  const h = one(t / HOP - n);
  return { ...h, along: n + h.along };
};

test("a hop has no jerks: neither shape nor place jump from one picture to the next", () => {
  const step = 1 / 120;
  let [shape, place, height] = [0, 0, 0];
  let before = hop(0);
  for (let t = step; t < 5; t += step) {
    const now = hop(t);
    shape = Math.max(shape, Math.abs(now.tall - before.tall));
    place = Math.max(place, now.along - before.along);
    height = Math.max(height, Math.abs(now.up - before.up));
    expect(now.along).toBeGreaterThanOrEqual(before.along);
    before = now;
  }
  expect(shape).toBeLessThan(0.008);
  expect(place).toBeLessThan(0.03);
  expect(height).toBeLessThan(0.03);
});

test("neighbours have a gap between them, from every side", () => {
  const c = new Creature();
  c.update(1);
  const size = new Box3().setFromObject(c.group, true).getSize(new Vector3());
  expect(size.x).toBeLessThan(0.92);
  expect(size.z).toBeLessThan(0.92);
  expect(size.x).toBeGreaterThan(0.8); // but not smaller than needed
});

test("everybody has its own fur: hue and lightness differ a little, saturation doesn't", () => {
  const hsl = (c: { getHSL: typeof palette.creature.fur.getHSL }) => c.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
  const base = hsl(palette.creature.fur);
  const furs = Array.from({ length: 40 }, (_, i) => hsl(furOf(`A${i + 1}`)));
  for (const f of furs) {
    expect(f.s).toBeCloseTo(base.s, 3);
    expect(Math.abs(f.h - base.h) * 360).toBeLessThan(17.1);
    expect(Math.abs(f.l - base.l)).toBeLessThan(0.101);
  }
  for (let i = 1; i < 10; i++) expect(Math.abs(furs[i].h - furs[i - 1].h) * 360).toBeGreaterThan(5); // neighbours in number
  expect(furOf("A7").getHex()).toBe(furOf("A7").getHex());
  expect(furOf("Mara").getHex()).not.toBe(furOf("Theo").getHex());
});

test("the dead have crosses for eyes and no mouth; the living have both", () => {
  const c = new Creature();
  const face = c as unknown as { eyes: Mesh; mouth: Mesh; glint: Mesh };
  c.update(1);
  const open = face.eyes.geometry;
  expect(face.mouth.visible).toBe(true);
  expect(face.glint.visible).toBe(true);
  c.doing = "dead";
  c.update(2);
  expect(face.eyes.geometry).not.toBe(open);
  expect(face.mouth.visible).toBe(false);
  expect(face.glint.visible).toBe(false);
  // Two separate crosses, as wide as they are high.
  const p = face.eyes.geometry.getAttribute("position");
  const right = Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i)]).filter(([x]) => x > 0);
  const size = (k: 0 | 1) => Math.max(...right.map((q) => q[k])) - Math.min(...right.map((q) => q[k]));
  expect(Math.min(...right.map((q) => q[0]))).toBeGreaterThan(0.03);
  expect(size(0) / size(1)).toBeGreaterThan(0.7);
});

test("every mood has a face of its own, and only the sad weep, now and then", () => {
  const c = new Creature();
  const { eyes, mouth, tear } = c as unknown as { eyes: Mesh; mouth: Mesh; tear: Mesh };
  const looks = new Set<string>();
  for (const mood of MOODS.filter((m) => m !== "talking")) {
    c.mood = mood;
    c.update(1); // no blinking yet
    looks.add(`${eyes.geometry.uuid} ${mouth.geometry.uuid}`);
    const wet = Array.from({ length: 100 }, (_, i) => (c.update(1 + i / 10), tear.visible)).filter(Boolean).length;
    if (mood === "sad") expect([wet > 20, wet < 70]).toEqual([true, true]);
    else expect(wet).toBe(0);
    (c as unknown as { nextBlink: number }).nextBlink = 2;
  }
  expect(looks.size).toBe(MOODS.length - 1);
  c.mood = "sad";
  for (const doing of ["sleeping", "dead"] as const) {
    c.doing = doing;
    for (let t = 20; t < 26; t += 0.1) expect((c.update(t), tear.visible)).toBe(false);
  }
});

test("on tiny legs it stands higher, with both feet on the ground", () => {
  const box = () => {
    const c = new Creature();
    c.update(1);
    c.group.updateMatrixWorld(true);
    return new Box3().setFromObject(c.group, true);
  };
  const usual = { ...legs };
  Object.assign(legs, { long: 0, thick: 0.18 });
  const without = box();
  Object.assign(legs, { long: 0.2, thick: 0.18 });
  const on = box();
  Object.assign(legs, usual);
  expect(on.max.y - without.max.y).toBeCloseTo(0.2 * SIZE, 1);
  expect(Math.abs(on.min.y)).toBeLessThan(0.02);
  expect(Math.max(on.max.x - on.min.x, on.max.z - on.min.z)).toBeLessThan(0.93); // neighbours still don't touch
});

test("it waddles in step with the hop: upright on the ground, furthest over at the top, left and right in turn", () => {
  const c = new Creature();
  const body = c.group.children[0].children[0];
  const hops: { up: number; lean: number }[][] = [];
  for (let n = 0; n < 4; n++) {
    hops.push([]);
    for (let i = 0; i < 40; i++) {
      c.hopping = i / 40;
      c.update(1 + (n * 40 + i) * 0.0175);
      hops[n].push({ up: one(i / 40).up, lean: body.rotation.z });
    }
  }
  const top = (hop: { up: number; lean: number }[], of: (v: { up: number; lean: number }) => number) => hop.reduce((best, v, i) => (of(v) > of(hop[best]) ? i : best), 0);
  for (const h of hops) {
    expect(top(h, (v) => Math.abs(v.lean))).toBe(top(h, (v) => v.up));
    for (const { up, lean } of h) if (up === 0) expect(lean).toBeCloseTo(0);
  }
  const sides = hops.map((h) => Math.sign(h[top(h, (v) => v.up)].lean));
  expect(sides[0]).toBe(-sides[1]);
  expect(sides.slice(2)).toEqual(sides.slice(0, 2));
});

test("its legs step in turn: in every hop the one behind overtakes the other, and at rest they stand side by side", () => {
  const c = new Creature();
  const feet = (c as unknown as { legs: Mesh[] }).legs;
  const ahead = () => feet[0].position.z - feet[1].position.z;
  const landed: number[] = [];
  let before = 0;
  let most = 0;
  let t = 1;
  for (let n = 0; n < 5; n++) {
    for (let i = 0; i < 40; i++) {
      c.hopping = i / 40;
      c.update((t += 0.0175));
      if (n > 0) most = Math.max(most, Math.abs(ahead() - before));
      before = ahead();
    }
    landed.push(ahead());
  }
  for (let n = 1; n < 5; n++) expect(Math.sign(landed[n])).toBe(-Math.sign(landed[n - 1]));
  expect(Math.min(...landed.map(Math.abs))).toBeGreaterThan(0.08);
  expect(Math.max(...landed.map(Math.abs))).toBeLessThan(0.15); // subtle
  expect(most).toBeLessThan(0.05); // no jumps, not from one hop to the next either
  c.hopping = null;
  for (let i = 0; i < 60; i++) c.update((t += 0.0175));
  expect(Math.abs(ahead())).toBeLessThan(0.01);
});

test("the bones lie on the ground, within the cell, and are gone if it lives", () => {
  const c = new Creature();
  c.doing = "dead";
  c.bared = 1;
  c.update(1);
  c.group.updateMatrixWorld(true);
  const all = c.group.children[0].children[0];
  expect(all.children.filter((o) => o.visible)).toHaveLength(1);
  const { min, max } = new Box3().setFromObject(all.children.find((o) => o.visible)!, true);
  expect(min.y).toBeGreaterThan(-0.16); // sunk in, but not buried
  expect(min.y).toBeLessThan(-0.05);
  expect(max.y).toBeGreaterThan(0.3);
  expect(max.y).toBeLessThan(0.6);
  expect(max.x - min.x).toBeLessThan(1.05);
  c.doing = "standing";
  c.update(2);
  expect(all.children).toHaveLength(1);
  expect(all.children[0].visible).toBe(true);
});

test("no bone sticks out of the body while it crumbles", () => {
  const p = skeleton().getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = OUTLINE.findIndex(([, h], n) => n > 1 && h >= y);
    expect(k, `height ${y}`).toBeGreaterThan(1);
    expect(y).toBeGreaterThan(0);
    const [[r, from], [q, to]] = [OUTLINE[k - 1], OUTLINE[k]];
    // It has eight sides, one of them in front: how far out towards the nearest of them?
    const out = Math.max(...Array.from({ length: 8 }, (_, n) => x * Math.sin((n * Math.PI) / 4) + (z / DEEP) * Math.cos((n * Math.PI) / 4)));
    expect(out, `at ${[x, y, z].map((v) => v.toFixed(2))}`).toBeLessThan((r + ((q - r) * (y - from)) / (to - from)) * Math.cos(Math.PI / 8));
  }
});

test("children grow up without a jump, and the strong, the slow and the fast differ", () => {
  let last = 0;
  for (let grown = 0; grown <= 1.0001; grown += 0.05) {
    const { high } = stature({ grown });
    expect(high).toBeGreaterThan(last);
    if (last) expect(high - last).toBeLessThan(0.05);
    last = high;
  }
  expect(stature({})).toEqual({ wide: 1, high: 1 }); // also what an older version says nothing about
  expect(stature({ grown: 0 }).high).toBeCloseTo(lives.newborn, 1);
  expect(stature({ build: [1.6, 1, 1] }).high).toBeGreaterThan(1.05);
  const [slow, fast] = [stature({ build: [1, 1, 0.7] }), stature({ build: [1, 1, 1.4] })];
  expect(slow.wide / slow.high).toBeGreaterThan(fast.wide / fast.high + 0.15);
});

test("however strong they are, neighbours don't touch, and nobody gets lost in the grass", () => {
  for (const build of [[3, 10, 0.3], [3, 0.2, 3], [0.3, 0.2, 3], [0.3, 3, 0.3]] as [number, number, number][]) {
    const c = new Creature();
    c.life = { build };
    c.update(1);
    c.group.updateMatrixWorld(true);
    const { min, max } = new Box3().setFromObject(c.group, true);
    expect(max.x - min.x).toBeLessThan(1);
    expect(max.y - min.y).toBeGreaterThan(0.7);
  }
});

test("age turns fur and leaves pale, on this one only, and it doesn't hop as high", () => {
  const [old, other] = [new Creature("A1"), new Creature("A1")];
  const looks = (c: Creature) => (c as unknown as { fur: { getHexString(): string } }).fur.getHexString();
  const top = (c: Creature) => {
    c.hopping = 0.69;
    c.update(1);
    return c.group.children[0].children[0].position.y;
  };
  const before = looks(old);
  old.life = { old: 1 };
  expect(top(old)).toBeLessThan(top(other));
  expect(looks(old)).not.toBe(before);
  expect(looks(other)).toBe(before);
  old.life = {};
  old.update(2);
  expect(looks(old)).toBe(before);
  expect(palette.creature.leaf.getHexString()).toBe("3fb8a4");
});

const some: Shape[] = [
  { ...BEAN, top: 1 }, { ...BEAN, top: -1 }, { ...BEAN, waist: 1 }, { ...BEAN, waist: -1 }, { ...BEAN, corner: 1 }, { ...BEAN, corner: -1 },
  { ...BEAN, crooked: 1 }, { ...BEAN, crooked: -1 }, { top: -1, waist: 1, corner: -1, crooked: 1, slender: 1 }, { top: 1, waist: 1, corner: 1, crooked: -1, slender: -1 },
  { top: 1, waist: 1, corner: -1, crooked: -1, slender: 1 }, { top: -1, waist: -1, corner: 1, crooked: 0.5, slender: -1 },
];

test("whatever the shape, a body keeps its volume, unless it would be too wide, and its curve closes", () => {
  const volume = (o: Outline) => Array.from({ length: 130 }, (_, i) => o.radius(i * 0.0105) ** 2).reduce((a, b) => a + b);
  const bean = volume(new Outline(BEAN));
  for (const shape of some) {
    const o = new Outline(shape);
    const share = volume(o) / bean;
    expect(share, JSON.stringify(shape)).toBeLessThan(1.03);
    expect(share, JSON.stringify(shape)).toBeGreaterThan(0.5);
    expect(o.widest(0, 1.37)).toBeLessThan(0.605);
    expect(o.rings.every(([r]) => Number.isFinite(r) && r >= 0)).toBe(true);
  }
});

test("every shape has its whole face, its limbs at its body, its bones inside, and room beside its neighbours", () => {
  for (const shape of some) {
    const name = JSON.stringify(shape);
    const c = new Creature();
    c.life = { shape };
    c.update(1);
    c.group.updateMatrixWorld(true);
    const { min, max } = new Box3().setFromObject(c.group, true);
    expect(max.x - min.x, name).toBeLessThan(1.05);
    const f = new Figure(shape);
    const area = (g: BufferGeometry) => {
      const p = g.getAttribute("position");
      let sum = 0;
      for (let i = 0; i < p.count; i += 3) sum += Math.abs((p.getX(i + 1) - p.getX(i)) * (p.getY(i + 2) - p.getY(i)) - (p.getY(i + 1) - p.getY(i)) * (p.getX(i + 2) - p.getX(i))) / 2;
      return sum;
    };
    const k = MathUtils.clamp(Math.sqrt(area(f.eye("open")) / area(new Figure().eye("open"))), 0, 2);
    expect(k, name).toBeGreaterThan(0.68); // nothing of the eyes is cut off
    expect(k, name).toBeLessThan(1.15);
    const p = f.bones.getAttribute("position");
    let out = 0;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      out = Math.max(out, Math.hypot(x - f.outline.bend(y), z / DEEP) * Math.cos(Math.PI / 8) - f.outline.inside(y));
    }
    expect(out, name).toBeLessThan(0.035);
    expect(f.ear.y, name).toBeGreaterThan(0.85);
    f.dispose();
    c.dispose();
  }
});

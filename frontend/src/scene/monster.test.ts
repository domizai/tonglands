import { Color, Vector3 } from "three";
import { expect, test } from "vitest";
import type { BufferGeometry } from "three";
import { bend, cranium, forget, horn, type Look, Monster, monsterOf, STAG, step, strands, TOOTH } from "./monster";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

test("a limb keeps its length, whatever it reaches for", () => {
  for (const to of [v(0.3, -1.2, 0.8), v(0, 0.1, 0), v(5, -4, 2)]) {
    const { joint, end } = bend(v(0, 0, 0), to, 1.02, 1, v(0, 0, -1));
    expect(joint.length()).toBeCloseTo(1.02, 3);
    expect(end.distanceTo(joint)).toBeCloseTo(1, 3);
  }
  const { joint, end } = bend(v(0, 0, 0), v(0.3, -1.2, 0.8), 1.02, 1, v(0, 0, -1));
  expect(end.distanceTo(v(0.3, -1.2, 0.8))).toBeLessThan(1e-6);
  expect(joint.z).toBeLessThan(0.4); // the elbow points back
});

test("a foot is on the ground and goes back evenly, then up and ahead again", () => {
  expect([step(0), step(0.32), step(0.64)].map((s) => [s.ahead, s.up].map((n) => Math.round(n * 100) / 100 + 0))).toEqual([[1, 0], [0, 0], [-1, 0]]);
  expect(step(0.82).up).toBeCloseTo(1);
  expect(step(0.999).ahead).toBeCloseTo(1, 1);
});

const spans = (g: BufferGeometry) => (g.computeBoundingBox(), g.boundingBox!.getSize(v(0, 0, 0)));
const as = (change: Partial<Look>): Look => ({ ...STAG, ...change });

test("nothing of it is broken, and hair grows on its body, not on its bones", () => {
  for (const look of [STAG, as({ upper: 1, legs: 1 }), as({ upper: 0, legs: 0, nose: 1 })]) {
    const b = monsterOf(look);
    const skins = [b.trunk, b.head, b.upper, b.lower, b.thigh, b.shin].map((p) => p.skin);
    const all = [...skins, b.trunk.tufts!, b.head.tufts!, b.upper.tufts!, b.lower.tufts!, b.thigh.tufts!, b.shin.tufts!, b.jaw, b.hand, b.foot];
    for (const g of all) {
      expect(Object.keys(g.attributes).sort()).toEqual(["color", "fuzz", "normal", "position", "soft"]);
      for (const a of Object.values(g.attributes)) expect((a.array as Float32Array).every(Number.isFinite)).toBe(true);
    }
    const hairy = (g: BufferGeometry) => Array.from({ length: g.getAttribute("fuzz").count }, (_, i) => g.getAttribute("fuzz").getZ(i)).some((z) => z > 0);
    expect([hairy(b.upper.skin), hairy(b.trunk.skin), hairy(b.head.skin), hairy(b.jaw), hairy(b.hand)]).toEqual([true, true, false, false, false]);
    expect(all.reduce((n, g) => n + g.getAttribute("position").count / 3, 0)).toBeLessThan(120000);
  }
});

test("its trunk and arms get thinner by themselves, and its legs too", () => {
  const [strong, chosen, starved] = [as({ upper: 0, legs: 0 }), as({}), as({ upper: 1, legs: 1 })].map(monsterOf);
  const wide = (part: "upper" | "lower" | "thigh" | "shin") => [strong, chosen, starved].map((b) => spans(b[part].skin).x);
  for (const part of ["upper", "lower", "thigh", "shin"] as const) {
    const [a, b, d] = wide(part);
    expect(a > b && b > d, part).toBe(true);
    // Its arms are closer to the strong, its legs to the starved.
    expect((a - b) / (a - d) < 0.5, part).toBe(part === "upper" || part === "lower");
  }
});

test("a shorter nose leaves the rest of the skull as it is", () => {
  const [a, b] = [0.5, 1].map((nose) => spans(monsterOf(as({ nose })).jaw));
  expect(a.z).toBeLessThan(b.z * 0.8);
  expect([a.x, a.y]).toEqual([b.x, b.y].map((n) => expect.closeTo(n, 1)));
});

test("the upper skull is one closed piece, the same on both sides, with hollows for its eyes and its nose", () => {
  for (const nose of [0.5, 1]) {
    const at = cranium(nose).getAttribute("position");
    const [points, names] = [[] as Vector3[], new Map<string, number>()];
    const name = (i: number) => {
      const p = new Vector3().fromBufferAttribute(at, i);
      const key = p.toArray().map((n) => Math.round(n * 1e5)).join();
      if (!names.has(key)) names.set(key, points.push(p) - 1);
      return names.get(key)!;
    };
    const edges = new Map<string, number>();
    const next = new Map<number, number[]>();
    for (let f = 0; f < at.count; f += 3) {
      const t = [0, 1, 2].map((k) => name(f + k));
      t.forEach((a, k) => {
        const b = t[(k + 1) % 3];
        edges.set(`${a} ${b}`, (edges.get(`${a} ${b}`) ?? 0) + 1);
        next.set(a, [...(next.get(a) ?? []), b]);
      });
    }
    // Every edge has a facet on either side.
    expect([...edges.keys()].filter((e) => edges.get(e) !== edges.get(e.split(" ").reverse().join(" ")))).toEqual([]);
    const seen = new Set([0]);
    for (const a of seen) for (const b of next.get(a)!) seen.add(b);
    expect(seen.size).toBe(points.length);
    expect(Math.max(...points.map((p) => p.x)) + Math.min(...points.map((p) => p.x))).toBeCloseTo(0, 3);
    // The side of its head where the eye is lies deeper than the bone around it.
    const side = (y: number, z: number) => Math.max(...points.filter((p) => p.x > 0 && Math.hypot(p.y - y, p.z - z) < 0.03).map((p) => p.x));
    expect(side(0.08, 0.2)).toBeLessThan(side(0.08, 0.02) - 0.08);
  }
});

test("its teeth stand behind the tip of its snout, and its tongue stays in its mouth", () => {
  const { head, jaw } = monsterOf(STAG);
  const where = (g: BufferGeometry) => {
    const [at, color] = [g.getAttribute("position"), g.getAttribute("color")];
    return Array.from({ length: at.count }, (_, i) => i).filter((i) => Math.abs(color.getX(i) - TOOTH.r) + Math.abs(color.getZ(i) - TOOTH.b) < 1e-4).map((i) => new Vector3().fromBufferAttribute(at, i));
  };
  const ahead = (g: BufferGeometry) => (g.computeBoundingBox(), g.boundingBox!.max.z);
  const [above, below] = [where(head.skin), where(jaw)];
  expect([above.length, below.length].every((n) => n > 100)).toBe(true);
  expect(Math.max(...above.map((p) => p.z))).toBeLessThan(ahead(cranium(STAG.nose)) - 0.08);
  expect(Math.max(...below.map((p) => p.z))).toBeLessThan(ahead(jaw));
  // Nothing hangs out of it: the lower jaw is no deeper than its bone.
  expect(jaw.boundingBox!.min.y).toBeGreaterThan(-0.1);
});

test("tufts are thin, bent and lie the way they are combed", () => {
  const skin = monsterOf(STAG).upper.skin;
  const how = { many: 60, long: 0.2, thick: 0.01, lift: 0.4, wild: 1 };
  const at = strands(skin, how, 1.2, 0.3).getAttribute("position");
  const corner = (i: number) => new Vector3().fromBufferAttribute(at, i);
  let [down, all] = [0, 0];
  for (let k = 0; k < at.count; k += 9) { // three facets to a strand
    const [l, r, tip] = [corner(k), corner(k + 1), corner(k + 8)];
    expect(l.distanceTo(r)).toBeLessThan(0.03);
    expect(tip.distanceTo(l)).toBeLessThan(0.2 * 2);
    (all += 1), (down += Number(tip.y < l.y));
  }
  expect(down / all).toBeGreaterThan(0.8);
  // Twice as many if one asks for twice as many, and none where none are to grow.
  expect(strands(skin, { ...how, many: 120 }, 1.2, 0.3).getAttribute("position").count / at.count).toBeCloseTo(2, 0);
  expect(strands(skin, how, 1.2, 0.3, 1, () => true).getAttribute("position").count).toBe(0);
});

test("what is forgotten is built anew", () => {
  const look = as({});
  const before = monsterOf(look);
  expect(monsterOf(look)).toBe(before);
  forget(look);
  expect(monsterOf(look)).not.toBe(before);
});

test("a horn gets thinner towards its tip", () => {
  const p = horn([v(0, 0, 0), v(0, 1, 0), v(0, 2, 0)], 0.2, new Color("#33352c")).getAttribute("position");
  const wide = (from: number, to: number) => Math.max(...Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) >= from && p.getY(i) <= to).map((i) => Math.hypot(p.getX(i), p.getZ(i))));
  expect(wide(-0.1, 0.1)).toBeCloseTo(0.2, 1);
  expect(wide(1.9, 2.1)).toBeLessThan(0.05);
});

const live = (m: Monster, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 50; i++) m.update(i / 50, 1 / 50), each?.();
};
const hands = (m: Monster) => (m as unknown as { arms: { hand: { position: Vector3 } }[] }).arms.map((a) => a.hand.position.clone());

test("as it walks, a fist on the ground stays where it is", () => {
  const m = new Monster(STAG);
  Object.assign(m, { act: "walking", speed: 1, size: 1 });
  live(m, 4);
  let [before, slid, held] = [hands(m)[0], 0, 0];
  live(m, 3, () => {
    const now = hands(m)[0];
    if (now.y < 0.22 && before.y < 0.22) (held += 1), (slid += Math.abs(now.z - before.z + 1 / 50));
    before = now;
  });
  expect(held).toBeGreaterThan(50);
  expect(slid / held).toBeLessThan(0.004); // cells in a picture
});

test("it rears up to roar, and each blow comes down once", () => {
  const m = new Monster(STAG);
  live(m, 1);
  const low = Math.max(...hands(m).map((h) => h.y));
  m.act = "roaring";
  live(m, 1.6);
  expect(low).toBeLessThan(0.4);
  expect(Math.min(...hands(m).map((h) => h.y))).toBeGreaterThan(1.6);
  let slams = 0;
  m.onSlam = () => void slams++;
  m.act = "striking";
  m.pace = 1;
  live(m, 4.7);
  expect(slams).toBe(2);
});

test("one hears it as it rears up, once for every roar, until it does something else", () => {
  const m = new Monster(STAG);
  const heard: string[] = [];
  let t = 0;
  Object.assign(m, { onRoar: () => heard.push(`roar ${t.toFixed(1)}`), onHush: () => heard.push(`hush ${t.toFixed(1)}`) });
  const go = (seconds: number) => live(m, seconds, () => (t += 1 / 50));
  go(2);
  expect(heard).toEqual([]);
  m.act = "roaring";
  go(6);
  expect(heard).toEqual(["roar 2.4", "roar 7.0"]);
  m.act = "standing";
  go(6);
  expect(heard).toEqual(["roar 2.4", "roar 7.0", "hush 8.0"]);
});

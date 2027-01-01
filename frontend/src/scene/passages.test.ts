import { Color, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { expect, test } from "vitest";
import { Creature } from "./creature";
import { MEET, Passages, pop, whirl } from "./passages";

const at = new Vector3(1, 0, 2);
const parents = [{ at: new Vector3(0, 0, 2), color: new Color("#ff0000") }, { at: new Vector3(2, 0, 2), color: new Color("#0000ff") }];
const run = (p: Passages, seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += 0.02) p.update(0.02, 0.02), each?.();
};

test("a child isn't there before, pops up a little too large and then has its size", () => {
  expect(pop(-1).size).toBe(0);
  expect(Math.max(...Array.from({ length: 50 }, (_, i) => pop(i / 80).size))).toBeGreaterThan(1.05);
  expect(pop(0.6)).toMatchObject({ size: 1, done: true });
  expect(pop(0.6).up).toBeCloseTo(0);
  let last = 0;
  for (let s = 0; s < 0.6; s += 1 / 60) expect(Math.abs(pop(s).size - last)).toBeLessThan(0.45), (last = pop(s).size);
});

test("the sparks of a birth meet, then the child is there, and then it is over", () => {
  const p = new Passages();
  let [popped, most] = [-1, 0];
  let t = 0;
  const after = p.birth({ at, parents, color: () => new Color("#ff00ff"), onPop: () => (popped = t) });
  expect(after).toBe(MEET);
  run(p, 5, () => ((t += 0.02), (most = Math.max(most, p.sparks))));
  expect(popped).toBeCloseTo(MEET, 1);
  expect(most).toBeGreaterThan(20);
  expect(p.busy).toBe(false);
  expect(p.sparks).toBe(0);
});

test("the leaves wait until the body lies there, then rise and are gone", () => {
  const p = new Passages();
  let lies = false;
  let gone = 0;
  const leaf = new Mesh(undefined, new MeshBasicMaterial());
  leaf.position.copy(at);
  p.death({ at, color: new Color("#ffaa00"), leaves: () => (lies ? leaf : null), onLetGo: () => gone++ });
  run(p, 1);
  expect(gone).toBe(0);
  lies = true;
  run(p, 2);
  expect(gone).toBe(1);
  expect(leaf.parent).toBe(p.group);
  expect(leaf.position.y).toBeGreaterThan(0.4);
  expect(leaf.position.distanceTo(at)).toBeLessThan(4);
  run(p, 4);
  expect(leaf.parent).toBeNull();
  expect(p.busy).toBe(false);
});

test("none of it if one doesn't want it, and never too many at once", () => {
  const p = new Passages();
  p.strength = 0;
  expect(p.birth({ at, parents, color: () => new Color() })).toBeNull();
  expect(p.death({ at, color: new Color(), leaves: () => null })).toBe(false);
  p.strength = 1;
  const shown = Array.from({ length: 20 }, () => p.birth({ at, parents, color: () => new Color() })).filter((v) => v !== null);
  expect(shown.length).toBeLessThan(20);
});

test("whoever lets go of its leaves has none, until it lives again", () => {
  const c = new Creature("Momo");
  c.update(0);
  const flown = c.letGo();
  expect(flown.position.y).toBeGreaterThan(0.3);
  expect(c.bald).toBe(true);
});

test("in a whirl one winds up, turns faster and faster, and is gone into one spot", () => {
  expect(whirl(0)).toEqual({ turn: 0, wide: 1, tall: 1 });
  expect(whirl(0.1).turn).toBeLessThan(0);
  expect(whirl(0.9).turn - whirl(0.8).turn).toBeGreaterThan(2 * (whirl(0.5).turn - whirl(0.4).turn));
  expect(whirl(0.6).tall).toBeGreaterThan(1.2);
  expect(whirl(0.6).wide).toBeLessThan(0.7);
  let last = whirl(0);
  for (let u = 0; u <= 1; u += 0.01) {
    const now = whirl(u);
    expect(Math.abs(now.wide - last.wide)).toBeLessThan(0.08); // no jump
    expect(Math.abs(now.tall - last.tall)).toBeLessThan(0.12);
    last = now;
  }
  expect(whirl(1)).toMatchObject({ wide: 0, tall: 0 });
});

test("the whirl sweeps up more than sparks where there is grass, and then it is over", () => {
  const p = new Passages();
  expect(p.leaving({ at, color: new Color("#ff88cc"), seconds: 1.3 })).toBe(true);
  let most = 0;
  run(p, 1.2, () => (most = Math.max(most, p.sparks)));
  expect(most).toBeGreaterThan(60);
  run(p, 1);
  expect([p.busy, p.sparks]).toEqual([false, 0]);
  p.strength = 0;
  expect(p.leaving({ at, color: new Color(), seconds: 1 })).toBe(false);
});

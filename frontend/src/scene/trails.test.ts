import { Color, Group, Vector3 } from "three";
import { afterEach, expect, test } from "vitest";
import { type Glimpse, lingering, Trails, trailing } from "./trails";

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const meant = { ...trailing };
afterEach(() => void Object.assign(trailing, meant));

/** An eye that has flown along x for two seconds, one cell a second. */
const flown: Glimpse[] = Array.from({ length: 101 }, (_, i) => ({ at: i / 50, spot: v(i / 50, 1, 0), way: v(0, 1, 0) }));

test("the light lies where the eye was, and drifts off from there", () => {
  const still = { ...trailing, drift: 0, waver: 0 };
  expect(lingering(flown, 2, 0, still).x).toBeCloseTo(2);
  expect(lingering(flown, 2, 0.505, still).toArray()).toEqual([1.495, 1, 0].map((n) => expect.closeTo(n, 5)));
  expect(lingering(flown, 2, 0.5, { ...still, drift: 0.8 }).y).toBeCloseTo(1.4);
  const wavers = lingering(flown, 2, 0.5, { ...still, waver: 0.2 });
  expect(wavers.distanceTo(v(1.5, 1, 0))).toBeGreaterThan(0);
  expect(wavers.distanceTo(v(1.5, 1, 0))).toBeLessThan(0.2 * 0.5 * 1.5);
});

/** How far a trail reaches after an eye has moved for a while, `fast` cells a second. */
const reach = (fast: number, seconds: number, within = new Group()) => {
  const trails = new Trails(1, 0.05, new Color(), new Color());
  within.updateMatrixWorld(true);
  for (let i = 0; i <= seconds * 50; i++) trails.update(1 / 50, within, [{ spot: v((i / 50) * fast, 0, 0), way: v(0, 1, 0), out: v(1, 0, 0) }], 1);
  const at = trails.mesh.geometry.getAttribute("position");
  expect((at.array as Float32Array).every(Number.isFinite)).toBe(true);
  const [head, end] = [0, at.count - 1].map((i) => within.localToWorld(new Vector3().fromBufferAttribute(at, i)));
  return { trails, head, end, far: head.distanceTo(end) };
};

test("a trail is as long as the light lasts, and there is less of it at first", () => {
  Object.assign(trailing, { long: 0.5, drift: 0, waver: 0 });
  expect(reach(2, 3).far).toBeCloseTo(1, 2);
  expect(reach(2, 0.2).far).toBeCloseTo(0.4, 2);
  expect(reach(0, 3).far).toBe(0);
  trailing.long = 1;
  expect(reach(2, 3).far).toBeCloseTo(2, 2);
  trailing.drift = 0.7;
  expect(reach(0, 3).far).toBeCloseTo(0.7, 2);
  trailing.long = 0;
  expect(reach(2, 1).trails.mesh.visible).toBe(false);
});

test("it stays in the world, however what it hangs on stands and turns", () => {
  Object.assign(trailing, { long: 0.5, waver: 0 });
  const turned = new Group();
  turned.position.set(3, 1, -2);
  turned.rotation.y = 1.2;
  const [plain, other] = [reach(2, 1), reach(2, 1, turned)];
  expect(other.end.distanceTo(plain.end)).toBeLessThan(1e-4);
  expect(other.head.distanceTo(plain.head)).toBeLessThan(1e-4);
});

test("no trail is drawn across the world to where an eye suddenly is", () => {
  Object.assign(trailing, { long: 0.5, drift: 0, waver: 0 });
  const { trails } = reach(1, 1);
  const g = new Group();
  trails.update(1 / 50, g, [{ spot: v(40, 0, 0), way: v(0, 1, 0), out: v(1, 0, 0) }], 1);
  const at = trails.mesh.geometry.getAttribute("position");
  expect(Array.from({ length: at.count }, (_, i) => at.getX(i)).every((x) => x === 40)).toBe(true);
});

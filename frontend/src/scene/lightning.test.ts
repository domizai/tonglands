import { type Mesh, PointLight, Vector3 } from "three";
import { expect, test } from "vitest";
import { crooked, Lightning, nearest, often, storms, stroke } from "./lightning";

const W = 40;
const patch = (x0: number, y0: number, size: number, value: number, on = new Float32Array(W * W)) => {
  for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) on[((y + W) % W) * W + ((x + W) % W)] = value;
  return on;
};

test("only large and dense clouds have lightning", () => {
  const cover = patch(20, 20, 12, 1, patch(2, 2, 4, 1));
  const found = storms(patch(20, 20, 12, 0.9, patch(2, 2, 4, 1)), cover, W, W, false);
  expect(found).toHaveLength(1); // the small one has none
  expect(found[0].mass).toBeCloseTo(144 * 0.81, 3);
  expect(found[0].cells.every(([x, y]) => x >= 20 && y >= 20)).toBe(true);
  expect(storms(patch(20, 20, 12, 0.4), cover, W, W, false)).toHaveLength(0); // large, but nearly rained out
});

test("a storm across the edge of the world is one storm", () => {
  const cloud = patch(-5, 10, 10, 1);
  expect(storms(cloud, cloud, W, W, true)[0].mass).toBeCloseTo(100, 3);
  expect(storms(cloud, cloud, W, W, false).length).toBe(2);
  expect(often(100)).toBeLessThan(often(200));
  expect(often(1e6)).toBe(0.5);
});

test("a bolt begins in the cloud, ends where it strikes, and only there", () => {
  let seed = 5;
  const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const [from, to] = [new Vector3(1, 12, 2), new Vector3(0, 1, 0)];
  const [main, ...branches] = crooked(from, to, roll);
  expect(main[0]).toEqual(from);
  expect(main.at(-1)).toEqual(to);
  expect(main.length).toBeGreaterThan(10);
  for (const b of branches) expect(b.at(-1)!.y).toBeGreaterThan(to.y + 0.5);
});

test("a flash is over in less than a second and leaves nothing behind", () => {
  const l = new Lightning();
  l.strike(new Vector3(0, 0, 0), [1, 0], 10, new Vector3(1, 0, 0), 0.1);
  l.update(0.001, 10, 1);
  const bolts = () => l.group.children.filter((c) => (c as Mesh).isMesh).length;
  expect(bolts()).toBe(1);
  expect(l.flashes[0].w).toBeGreaterThan(1);
  expect((l.group.children.find((c) => c instanceof PointLight) as PointLight).intensity).toBeGreaterThan(20);
  for (let i = 0; i < 60; i++) l.update(1 / 60, 10, 1);
  expect(bolts()).toBe(0);
  expect(l.flashing).toBe(false);
  expect(l.flashes.every((f) => f.w === 0)).toBe(true);
  expect(stroke(0.5, [[0, 1]])).toBeLessThan(0.01);
});

test("a bolt comes out of the nearest cloud, or straight down if there is none", () => {
  const cloudy = (x: number, y: number) => Math.hypot(x - 14, y - 10) < 2;
  const [x, y] = nearest(10, 10, cloudy);
  expect(cloudy(x, y)).toBe(true);
  expect(Math.hypot(x - 10, y - 10)).toBeLessThan(3);
  expect(nearest(10, 10, () => false)).toEqual([10, 10]);
  expect(nearest(14, 10, cloudy)).toEqual([14, 10]);
});

test("whoever listens is told of every flash inside a cloud, and where it is", () => {
  const l = new Lightning();
  const at: [number, number][] = [];
  l.onFlicker = (x, z) => at.push([x, z]);
  l.update(5, 10, 0);
  expect(at).toHaveLength(0); // no storm
  l.storms = [{ mass: 225, cells: [[3, -2]] }];
  for (let i = 0; i < 600; i++) l.update(0.1, 10, 0);
  expect(at.length).toBeGreaterThan(10); // half a one every second, for a minute
  expect(at.length).toBeLessThan(60);
  expect(at.every(([x, z]) => x === 3 && z === -2)).toBe(true);
});

test("nobody is told of a flash that isn't drawn because there are too many already", () => {
  const l = new Lightning();
  let told = 0;
  l.onFlicker = () => told++;
  l.storms = Array.from({ length: 50 }, () => ({ mass: 1e6, cells: [[0, 0]] as [number, number][] }));
  l.update(0.5, 10, 0); // some twelve want to flash at once
  expect(told).toBeLessThanOrEqual(3);
  expect(told).toBe(l.flashes.filter((f) => f.w > 0).length);
});

test("a bolt has a glow around it, which goes with it", () => {
  const l = new Lightning();
  l.strike(new Vector3(0, 0, 0), [1, 1], 7, new Vector3(1, 0, 0), 0.02);
  const bolt = l.group.children.find((c) => (c as Mesh).isMesh)!;
  expect(bolt.children).toHaveLength(1);
  const at = (bolt.children[0] as Mesh).geometry.getAttribute("position");
  expect([...at.array].every(Number.isFinite)).toBe(true);
  l.clear();
  expect(l.group.children.some((c) => (c as Mesh).isMesh)).toBe(false);
});

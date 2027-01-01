import { expect, test } from "vitest";
import type { Frame } from "../net/frame";
import { Block, type Sides } from "./block";
import { Matrix4, Vector3 } from "three";
import { Current, Flow, lie, speedOf } from "./flow";
import type { Land } from "./land";

const N = 12;
/** A river one cell wide along row 5, falling to the east, and a still lake below it. */
function scene(fall: number, tilt = 0, beds = false): Block {
  const layers: Frame["layers"] = {};
  for (const k of ["surface", "veg", "growth", "food", "moisture"]) layers[k] = new Uint8Array(N * N).fill(1);
  const elev = (layers.elev16 = new Float32Array(N * N).fill(30));
  const water = (layers.water16 = new Float32Array(N * N));
  for (let x = 0; x < N; x++) {
    elev[5 * N + x] = 29 - x * fall;
    water[5 * N + x] = 0.4;
    for (let y = 8; y < N; y++) [elev[y * N + x], water[y * N + x]] = [25 - x * tilt, beds ? 0.2 : 2];
  }
  if (beds) layers.river = Uint8Array.from({ length: N * N }, (_, k) => Number(Math.floor(k / N) === 5));
  return new Block({ header: { x: 0, y: 0, w: N, h: N, cols: N, rows: N, layers: [] }, layers }, {} as Sides);
}

test("a river runs down its slope, a lake lies still, and on land there is no current", () => {
  const c = new Current(scene(0.1));
  const [vx, vy] = c.at(6.5, 5.5)!;
  expect(vx).toBeGreaterThan(0.3);
  expect(Math.abs(vy)).toBeLessThan(0.01);
  expect(c.at(6.5, 9.5)).toEqual([0, 0]);
  expect(c.at(6.5, 3.5)).toBeNull();
});

test("the steeper, the quicker, but never wild", () => {
  const speed = (fall: number) => new Current(scene(fall)).at(6.5, 5.5)![0];
  expect(speed(0.4)).toBeGreaterThan(speed(0.05));
  expect(speedOf(0.001, 0.5)).toBe(0);
  expect(speedOf(50, 0.01)).toBeLessThan(2);
});

test("on the same slope, shallow water hurries and deep water hardly stirs", () => {
  expect(speedOf(0.01, 0.4)).toBeGreaterThan(0.3);
  expect(speedOf(0.01, 2)).toBe(0);
});

test("what drifts stays on the water", () => {
  const c = new Current(scene(0.1));
  let [x, y] = [1.3, 5.7];
  for (let i = 0; i < 600 && x < N - 1; i++) {
    const [vx, vy] = c.at(x, y)!;
    [x, y] = [x + vx / 60, y + vy / 60];
  }
  expect(x).toBeGreaterThan(5);
  expect(Math.floor(y)).toBe(5);
});

test("the flecks face up, or nobody would see them", () => {
  const p = new Flow().mesh.geometry.getAttribute("position");
  for (let i = 0; i < p.count; i += 3) {
    const [ax, az] = [p.getX(i + 1) - p.getX(i), p.getZ(i + 1) - p.getZ(i)];
    const [bx, bz] = [p.getX(i + 2) - p.getX(i), p.getZ(i + 2) - p.getZ(i)];
    expect(az * bx - ax * bz).toBeGreaterThan(0);
  }
});

test("no fleck vanishes at full size, not even at a bank or where the block ends", () => {
  const flow = new Flow();
  flow.set(scene(0.1), { waterAt: () => 0 } as unknown as Land);
  const size = () => Array.from({ length: flow.mesh.count }, (_, i) => Math.hypot(...[0, 1, 2].map((k) => flow.mesh.instanceMatrix.array[i * 16 + k])));
  flow.update(0, 1 / 60, 20);
  let before = size();
  let most = 0;
  expect(before.length).toBeGreaterThan(5);
  for (let i = 1; i < 1200; i++) {
    flow.update(i / 60, 1 / 60, 20);
    const now = size();
    now.forEach((s, k) => (most = Math.max(most, before[k] - s)));
    before = now;
  }
  expect(most).toBeLessThan(0.15);
});

test("only rivers and streams count as running, not a lake that is still finding its level", () => {
  // The lake is shallow and falls by a thousandth of a layer from cell to cell, as it was seen in a real world.
  const settling = scene(0.004, 0.002, true);
  const c = new Current(settling);
  expect(c.speed(9 * N + 6)).toBeGreaterThan(0); // it does move
  expect(c.runs(6, 9)).toBe(false);
  expect(c.runs(6, 5)).toBe(true); // a calm river, for it lies in a bed
  expect(new Current(scene(0, 0, true)).runs(6, 5)).toBe(false); // a bed in which the water stands
});

test("where nothing is known of beds, water on a slope is a stream", () => {
  expect(new Current(scene(0.1)).runs(6, 5)).toBe(true);
  expect(new Current(scene(0.1)).runs(6, 9)).toBe(false);
});

test("a fleck lies as the water does: along it, across it, and at the shore as far as there is any", () => {
  const slope = (x: number, y: number) => -0.8 * x + 0.3 * y;
  const down = lie(slope, 3, 3, 0, 0.6)!;
  expect(down.rises).toBeCloseTo(-0.8);
  expect(down.leans).toBeCloseTo(0.3);
  expect(down.lift).toBeCloseTo(0);
  expect(lie(slope, 3, 3, Math.PI, 0.6)!.rises).toBeCloseTo(0.8); // the other way round
  expect(lie((x, y) => (x > 3 ? null : slope(x, y)), 3, 3, 0, 0.6)!.rises).toBeCloseTo(-0.8);
  expect(lie(() => null, 3, 3, 0, 0.6)).toBeNull();
  // Where a fall meets a pool its ends would go under: it lies on them instead.
  expect(lie((x) => Math.abs(x - 3), 3, 3, 0, 0.6)!.lift).toBeCloseTo(0.3);
});

test("on a slope the flecks point down with the water, on level water they lie flat", () => {
  for (const steep of [0, 0.9]) {
    const flow = new Flow();
    flow.set(scene(0.1), { waterAt: (x: number) => -steep * x } as unknown as Land);
    for (let i = 0; i < 60; i++) flow.update(i / 60, 1 / 60, 20);
    let seen = 0;
    for (let i = 0; i < flow.mesh.count; i++) {
      const m = new Matrix4().fromArray(flow.mesh.instanceMatrix.array, i * 16);
      const along = new Vector3().setFromMatrixColumn(m, 0);
      if (along.length() < 0.05) continue;
      seen++;
      expect(along.y / along.x).toBeCloseTo(-steep, 1);
      expect(new Vector3().setFromMatrixColumn(m, 1).y).toBeGreaterThan(0); // still face up
    }
    expect(seen).toBeGreaterThan(3);
  }
});

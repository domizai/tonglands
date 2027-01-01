import { Vector3 } from "three";
import { expect, test } from "vitest";
import { run } from "./creature";
import { Ablaze, flare, seat, type Torch } from "./ablaze";

const torch = (more: Partial<Torch> = {}): Torch => ({ at: new Vector3(), facing: 0, high: 1, strong: 1, own: 0.3, ...more });

test("only those on fire have flames, and none if they are turned off", () => {
  const a = new Ablaze();
  a.update(1, 0.05, [torch({ strong: 0 })], 0, 1);
  expect(a.count).toBe(0);
  a.update(1, 0.05, [torch()], 0, 1);
  const one = a.count;
  expect(one).toBeGreaterThan(10);
  a.update(1, 0.05, [torch(), torch({ at: new Vector3(3, 0, 0) })], 0, 1);
  expect(a.count).toBe(one * 2);
  a.strength = 0;
  a.update(1, 0.05, [torch()], 0, 1);
  expect(a.count).toBe(0);
});

test("a very large number of them has no more flames than there is room for", () => {
  const a = new Ablaze();
  a.update(1, 0.05, Array.from({ length: 200 }, () => torch()), 0, 1);
  expect(a.count).toBeLessThanOrEqual(600);
});

const all = Array.from({ length: 16 }, (_, i) => i);

test("they burn on the upper half, and never before the face", () => {
  for (const i of all) {
    const [, up, front] = seat(i);
    expect(up).toBeGreaterThan(0.4);
    expect(front).toBeLessThan(0.1);
  }
});

test("on the ground they go to and fro with the body, and none burns under it", () => {
  const middle = (rolled: number) => all.reduce((sum, i) => sum + seat(i, rolled)[2], 0) / all.length;
  expect(middle(2)).toBeGreaterThan(0.2);
  expect(middle(-2)).toBeLessThan(-0.2);
  for (const rolled of [-2, -0.7, 0, 1.3]) for (const i of all) {
    const [, up, , size] = seat(i, rolled);
    if (up < 0.1) expect(size).toBeLessThan(0.05);
  }
});

test("whoever runs on fire never stands still between two steps", () => {
  expect(run(0.1).along).toBeCloseTo(0.1);
  expect(run(0).up).toBeCloseTo(run(1).up);
  expect(run(0.02).up).toBeLessThan(0.01);
});

test("a fire starts at once and dies down more slowly", () => {
  expect(flare(0, true, 0.2)).toBeGreaterThan(0.7);
  expect(flare(1, false, 0.2)).toBeGreaterThan(0.4);
});

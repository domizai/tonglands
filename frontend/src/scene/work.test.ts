import type { Mesh } from "three";
import { expect, test } from "vitest";
import { buildLand, landing } from "./land";
import { buildPlants, planting } from "./plants";
import { shore } from "./shore";
import { meadow } from "./still";
import { finish, some, type Work } from "./work";

function* counts(n: number): Work<number> {
  for (let i = 1; i < n; i++) yield;
  return n;
}

test("all of it at once, or as much as fits, but at least one piece", () => {
  expect(finish(counts(5))).toBe(5);
  let t = 0;
  const clock = () => t++;
  const work = counts(8);
  expect(some(work, 3, clock)).toBeNull(); // three pieces
  expect(some(work, 0, clock)).toBeNull(); // one
  expect(some(work, 100, clock)).toEqual([8]);
  function* nothing(): Work<undefined> {
    yield;
    return undefined;
  }
  expect(some(nothing(), 100, clock)).toEqual([undefined]); // done, though nothing has come of it
});

test("land and plants made bit by bit are the same as those made at once", () => {
  const b = meadow();
  const [whole, parts] = [buildLand(b), finish(landing(b))];
  const at = (l: typeof whole) => l.group.children.map((m) => [...(m as Mesh).geometry.getAttribute("position").array].reduce((s, v, i) => s + v * ((i % 7) + 1), 0));
  expect(at(parts)).toEqual(at(whole));
  const pieces = landing(b);
  let n = 0;
  while (!pieces.next().done) n++;
  expect(n).toBeGreaterThan(40); // small enough to fit in between
  const names = (g: { children: { name: string }[] }) => g.children.map((c) => c.name);
  expect(names(finish(planting(b, whole)))).toEqual(names(buildPlants(b, whole)));
});

test("while it is made nothing of what is shown changes", () => {
  const b = meadow();
  buildLand(b);
  const before = shore.shoreMap.value;
  const next = finish(landing(b));
  expect(shore.shoreMap.value).toBe(before);
  next.enter();
  expect(shore.shoreMap.value).not.toBe(before);
});

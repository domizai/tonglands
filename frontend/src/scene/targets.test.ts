import { Vector3 } from "three";
import { expect, test } from "vitest";
import { Veg } from "./block";
import { nothing } from "./made";
import { meadow, things } from "./still";
import { hit, landing, type Ray, targets } from "./targets";

const block = meadow();
const ground = { heightAt: (x: number, y: number) => block.ground(Math.floor(x), Math.floor(y)) };
/** The line of sight of the camera through a point of the world: 35 degrees down, across the block. */
const through = (x: number, up: number, y: number): Ray => {
  const way = new Vector3(-1, -Math.SQRT2 * Math.tan((35.264 * Math.PI) / 180), -1).normalize();
  return { from: new Vector3(x - block.w / 2, up, y - block.h / 2).addScaledVector(way, -200), way };
};

test("what was made and what grows can be found, each in its cell", () => {
  const made = things(1, 4);
  const all = targets(block, made, ground);
  const at = (x: number, y: number) => all.filter((t) => t.cell[0] === x && t.cell[1] === y);
  for (const list of [made.shelters, made.campfires, made.structures]) for (const [x, y] of list) expect(at(x, y), `${x},${y}`).toHaveLength(1);
  for (const [x, y] of made.shelters) expect(hit(all, through(x + 0.5, ground.heightAt(x, y) + 0.8, y + 0.5))!.target.cell).toEqual([x, y]);
  expect(all.some((t) => block.veg(...t.cell) === Veg.TREE && t.tall > 1.5)).toBe(true);
});

test("a house can be clicked on, the more of it stands, the higher up", () => {
  const house = { form: "rect", walls: "stone", roof: "wood" } as const;
  const tall = (state: number) => targets(block, { ...nothing(), houses: [[4, 4, state, house]] }, ground).find((t) => t.cell[0] === 4 && t.cell[1] === 4)!.tall;
  expect(tall(1)).toBeGreaterThan(1.6);
  expect(tall(0.1)).toBeLessThan(0.8);
});

test("the one in front counts, and a tree is caught by its crown, not only where it stands", () => {
  const tree = { cell: [10, 10] as [number, number], x: 0, z: 0, foot: 0, tall: 3, wide: 0.6 };
  const bush = { cell: [9, 9] as [number, number], x: -1.4, z: -1.4, foot: 0, tall: 0.6, wide: 0.5 };
  const over = { from: new Vector3(0, 2.4, 0), way: new Vector3(-1, -Math.SQRT2 * Math.tan((35.264 * Math.PI) / 180), -1).normalize() };
  over.from.addScaledVector(over.way, -100);
  expect(hit([bush, tree], over)!.target).toBe(tree); // through its crown one would look at the bush
  expect(hit([bush], over)!.target).toBe(bush);
  expect(hit([tree], { ...over, from: over.from.clone().add(new Vector3(3, 0, -3)) })).toBeNull();
});

test("beside things the line of sight ends on the ground or on the water", () => {
  const spot = landing(block, ground, through(8.5, ground.heightAt(8.5, 9.5), 9.5))!;
  expect(Math.hypot(spot.x - 8.5, spot.y - 9.5)).toBeLessThan(0.3);
  expect(landing(block, ground, through(-9, 30, -9))).toBeNull();
  expect(targets(block, nothing(), ground).every((t) => !block.wet(...t.cell))).toBe(true);
});

import { BoxGeometry, MeshBasicMaterial, Vector3 } from "three";
import { expect, test } from "vitest";
import type { Being } from "../net/link";
import { coatOf } from "./creature";
import { load } from "./crowd";
import { seen } from "./seen";
import { meadow } from "./still";
import { Throws } from "./throws";

const header = { x: 0, y: 0, w: 0, h: 0, cols: 0, rows: 0, layers: [] };

test("what was made is found across the edge of the world, and nothing outside the piece", () => {
  const things = seen(
    { ...header, campfires: [[2, 5, 333], [40, 5, 100]], lying: [[63, 2, "axe", 9]], cold_fires: [[3, 6, 199, 0.7]], shelters: [[62, 1, 0.5]], crops: [[63, 0, 4, 0.5, 1, 0.33]] },
    { x: 60, y: 0, w: 10, h: 10 },
    { width: 64, height: 64 },
  );
  expect(things.campfires).toEqual([[6, 5, 340, 0]]);
  expect(things.cold).toEqual([[7, 6, 200]]);
  expect(things.lying).toEqual([[3, 2, "axe"]]);
  expect(things.shelters).toEqual([[2, 1, 0.5]]);
  expect(things.soil[0].slice(0, 2)).toEqual([3, 0]);
  expect(things.structures).toEqual([]);
});

test("a house looks the same every time one sees it, painted in the fur of whoever began it", () => {
  const look = (x: number) => seen({ ...header, houses: [[62, 1, 0.5, "round", "clay", "straw", [0.6, 0.4]], [3, 1, 1, "rect", "stone", "wood", null]] }, { x, y: 0, w: 12, h: 10 }, { width: 64, height: 64 }).houses!;
  const [painted, stone] = look(60);
  expect(painted.slice(0, 3)).toEqual([2, 1, 0.5]);
  expect(painted[3]).toMatchObject({ form: "round", walls: "clay", roof: "straw", paint: coatOf({ hue: 0.6, light: 0.4 }) });
  expect(stone[3].paint).toBeUndefined();
  expect(stone[3].seed).not.toBe(painted[3].seed);
  expect(look(58)[0][3]).toEqual(painted[3]); // wherever it lies in the view
});

test("a spear flies in an arc to where it should land, and then it is gone from the air", () => {
  const t = new Throws(new BoxGeometry(), new MeshBasicMaterial());
  t.throw(new Vector3(0, 1, 0), new Vector3(4, 0, 0));
  const spear = t.group.children[0];
  let highest = 0;
  const last = new Vector3();
  for (let i = 0; i < 200 && t.busy; i++) {
    t.update(1 / 60);
    if (!t.busy) break;
    highest = Math.max(highest, spear.position.y);
    last.copy(spear.position);
  }
  expect(highest).toBeGreaterThan(1.1);
  expect(last.distanceTo(new Vector3(4, 0, 0))).toBeLessThan(0.4);
  expect(t.busy).toBe(false);
  expect(t.group.children).toHaveLength(0);
});

test("a new field changes ground and plants, a new wall only the plants", () => {
  const [a, b, c] = [meadow(), meadow(), meadow()];
  expect(b.changes(a)).toEqual({ land: false, plants: false });
  b.built.add("0,9");
  expect(b.changes(a)).toEqual({ land: false, plants: true });
  c.tended.add("0,9");
  expect(c.changes(a)).toEqual({ land: true, plants: true });
});

test("only what there is a shape for is carried", () => {
  const b = { id: "A1", x: 0, y: 0, alive: true, energy: 1, state: "standing" } as Being;
  expect(load(b)).toEqual({ wood: undefined, spears: undefined, food: undefined });
  expect(load({ ...b, state: "fishing" }).rod).toBe(true);
  expect(load({ ...b, state: "fishing", alive: false }).rod).toBeUndefined();
  expect(load({ ...b, carries: { wood: 2, food: "stew" } })).toEqual({ wood: 2, spears: undefined, food: undefined });
});

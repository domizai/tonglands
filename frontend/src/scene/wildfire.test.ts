import { type InstancedBufferGeometry, type InstancedMesh, type Mesh } from "three";
import { expect, test, vi } from "vitest";
import { Veg } from "./block";
import { fire } from "./firelight";
import { rolls } from "./shapes";
import { meadow } from "./still";
import { Tinder } from "./tinder";
import { type Burning, Wildfire } from "./wildfire";

const land = (burning: (x: number, y: number) => boolean, ash = 0, veg: number = Veg.GRASS): Burning => ({ w: 20, h: 16, burning, ash: (x, y) => (burning(x, y) ? 0 : ash), veg: () => veg, level: () => 1 });
const run = (f: Wildfire, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) f.update(t, 0.05, 1, 0);
};
const shown = (f: Wildfire) => {
  const [tongues, sparks, puffs] = f.group.children as [Mesh, Mesh, InstancedMesh];
  return { tongues: (tongues.geometry as InstancedBufferGeometry).instanceCount, sparks: (sparks.geometry as InstancedBufferGeometry).instanceCount, puffs: puffs.count };
};
const map = (x: number, y: number) => Array.from((fire.fireMap.value!.image.data as Float32Array).slice((y * 20 + x) * 4, (y * 20 + x) * 4 + 4));

test("a burning cell has flames, light around it and scorched ground; when it is out, ash is left", () => {
  const f = new Wildfire((m) => m);
  f.set(land((x, y) => x === 10 && y === 8));
  run(f, 12);
  expect(f.group.visible).toBe(true);
  expect(shown(f).tongues).toBeGreaterThan(3);
  expect(shown(f).puffs).toBeGreaterThan(0);
  expect(map(10, 8)[0]).toBeGreaterThan(map(13, 8)[0]);
  expect(map(12, 8)[0]).toBeGreaterThan(0.02);
  expect(map(2, 2)[0]).toBe(0);
  expect(map(10, 8)[1]).toBeGreaterThan(0.6);
  expect(map(10, 8)[2]).toBe(1);

  f.set({ ...land(() => false), ash: (x, y) => (x === 10 && y === 8 ? 1 : 0) });
  run(f, 12);
  expect(f.group.visible).toBe(false);
  expect(fire.fireThere.value).toBe(1);
  expect(map(10, 8)[1]).toBeGreaterThan(0.9);

  f.set(land(() => false));
  run(f, 12);
  expect(fire.fireThere.value).toBe(0); // nothing to see any more, and nothing to pay for
});

test("trees burn higher than grass, and however much burns, there are only so many flames", () => {
  const height = (veg: number) => {
    const f = new Wildfire((m) => m);
    f.set(land((x) => x === 5, 0, veg));
    run(f, 4);
    const tongues = (f.group.children[0] as Mesh).geometry as InstancedBufferGeometry;
    return Math.max(...Array.from({ length: tongues.instanceCount }, (_, i) => tongues.getAttribute("spot").getY(i) + tongues.getAttribute("form").getX(i)));
  };
  expect(height(Veg.TREE)).toBeGreaterThan(height(Veg.GRASS) + 1);
  const f = new Wildfire((m) => m);
  f.set({ ...land(() => true, 0, Veg.TREE), w: 120, h: 100 });
  run(f, 3);
  const { tongues, sparks, puffs } = shown(f);
  expect(tongues).toBeLessThanOrEqual(5000);
  expect(tongues).toBeGreaterThan(3000);
  expect(sparks).toBeLessThanOrEqual(14000);
  expect(puffs).toBeLessThanOrEqual(420);
});

test("the little fire of the style test runs over the meadow, but not over water, and leaves stumps", () => {
  vi.spyOn(Math, "random").mockImplementation(rolls(5)); // the same fire every time
  let block = meadow();
  const t = new Tinder(block);
  for (let y = 0; y < block.h; y++) t.light(2, y);
  for (let i = 0; i < 1500 && t.burns; i++) t.step({ x: 0.9, y: 0.3 });
  expect(t.burns).toBe(false);
  block = t.after(block)!;
  expect(t.after(block)).toBe(null);
  expect(block.veg(6, 14)).toBe(Veg.NONE);
  expect(block.ash(6, 14)).toBeGreaterThan(0.3);
  expect(block.veg(20, 14)).not.toBe(Veg.NONE); // beyond the stream
  expect(block.charred.has("1,1")).toBe(true);
  expect(block.charred.has("6,14")).toBe(false); // only grass
  vi.restoreAllMocks();
});

import { MeshBasicMaterial, type Mesh, Vector3 } from "three";
import { expect, test } from "vitest";
import { BENCH, BOAT, Boat, DRAUGHT, hull, LOCK, oar, room, SIZE, stroke } from "./boats";
import { Creature } from "./creature";
import { BEAN } from "./shape";

const material = new MeshBasicMaterial();
/** Where the tips of the blades and the ends of the handles are. */
const ends = (boat: Boat) => boat.group.children.slice(1).map((m) => {
  m.updateMatrix();
  return { blade: new Vector3(0.72, 0, 0).applyMatrix4((m as Mesh).matrix), handle: new Vector3(-0.3, 0, 0).applyMatrix4((m as Mesh).matrix) };
});

test("a boat for one: its keel at zero, a little longer than a cell, and nothing about it undefined", () => {
  for (const g of [hull(), oar()]) for (const v of g.getAttribute("position").array) expect(Number.isFinite(v)).toBe(true);
  const g = hull();
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  expect(min.y).toBeGreaterThan(-0.05);
  expect(max.y).toBeLessThan(0.8);
  expect(max.x - min.x).toBeLessThan(BOAT.wide + 0.15);
  expect(max.z - min.z).toBeLessThan(1.75);
  expect(Math.abs(max.x + min.x)).toBeLessThan(0.02); // alike on both sides
});

test("it gets narrower towards the bow, and the bench is above the water", () => {
  expect(room(0.25, 0)).toBeGreaterThan(0.33);
  expect(room(0.25, 0.42)).toBeLessThan(room(0.25, 0.2));
  expect(BENCH.y).toBeGreaterThan(DRAUGHT + 0.1);
  expect(LOCK(1)[2]).toBeLessThan(BENCH.z - 0.1); // in front of whoever sits with its back to the bow
});

test("in the first half of a stroke the blades are in the water and go back, in the second they come forward above it", () => {
  const boat = new Boat(material);
  const at = (phase: number) => (boat.row(phase), ends(boat));
  for (const side of [0, 1]) {
    expect(at(Math.PI / 2)[side].blade.y).toBeLessThan(DRAUGHT + 0.03);
    expect(at(Math.PI * 1.5)[side].blade.y).toBeGreaterThan(DRAUGHT + 0.08);
    expect(at(0.3)[side].blade.z).toBeGreaterThan(at(Math.PI - 0.3)[side].blade.z + 0.3);
    expect(at(0.3)[side].handle.z).toBeLessThan(at(Math.PI - 0.3)[side].handle.z); // the hands go the other way
  }
  const [left, right] = at(1);
  expect(left.blade.x).toBeCloseTo(-right.blade.x, 5);
  expect(stroke(0).turn).toBeCloseTo(-stroke(Math.PI).turn, 5);
});

test("oars that aren't used lie in the boat", () => {
  const boat = new Boat(material);
  for (const { blade, handle } of ends(boat)) {
    expect(Math.abs(blade.x) + 0.06).toBeLessThan(room(blade.y, blade.z) + 0.02); // no blade sticks out through the planks
    expect(Math.abs(handle.x)).toBeLessThan(room(handle.y, handle.z));
  }
});

test("whoever rows sits, and moves its arms with the oars", () => {
  const c = new Creature();
  for (let t = 0; t < 2; t += 0.05) c.update(t);
  const stands = c.group.children[0].position.y;
  c.rows = 0.5;
  for (let t = 2; t < 4; t += 0.05) c.update(t);
  expect(c.group.children[0].position.y).toBeLessThanOrEqual(stands);
  c.rows = null;
  expect(() => c.update(5)).not.toThrow();
});

test("nobody is so wide that they show through the planks", () => {
  for (const life of [{}, { build: [3, 1, 1], shape: { ...BEAN, slender: 1 } }, { build: [3, 1, 1], shape: { ...BEAN, slender: -1 } }, { grown: 0.25 }] as Creature["life"][]) {
    const c = Object.assign(new Creature(), { life, rows: 0 });
    for (let t = 0; t < 3; t += 0.05) c.update(t);
    c.group.updateMatrixWorld(true);
    const arms = (c as unknown as { arms: Mesh[] }).arms;
    let most = -1;
    c.group.traverse((o) => {
      const [m, v] = [o as Mesh, new Vector3()];
      const p = m.geometry?.getAttribute?.("position");
      if (!p || !m.visible || arms.includes(m)) return;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).divideScalar(SIZE);
        const [up, along] = [v.y + BENCH.y - 0.02, BENCH.z + 0.04 - v.z];
        if (up > 0.05 && up < BOAT.high) most = Math.max(most, Math.abs(v.x) - room(up, along) - 0.05); // over the rail there is room
      }
    });
    expect(most).toBeLessThan(0);
  }
});

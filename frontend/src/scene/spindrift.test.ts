import { BufferAttribute, BufferGeometry } from "three";
import { afterEach, expect, test } from "vitest";
import { LOOK } from "../look";
import { driftingOf, gate, lifts, skin, Spindrift, USUAL } from "./spindrift";
import { wind } from "./wind";

const force = wind.windForce.value;
afterEach(() => void (wind.windForce.value = force));

test("a light breeze lifts no snow, a strong wind does", () => {
  expect(lifts(0)).toBe(0);
  expect(lifts(0.25)).toBe(0);
  expect(lifts(0.65)).toBeGreaterThan(0.5); // as weak as it mostly gets
  expect(lifts(2)).toBe(1);
});

test("it never dips into the ground, and goes on straight over a step", () => {
  // Three cells high in the west, flat in the east.
  const [w, h, per] = [8, 4, 2];
  const cols = w * per + 1;
  const ground = Float32Array.from({ length: cols * (h * per + 1) }, (_, k) => (k % cols < cols / 2 ? 3 : 0));
  const over = skin(ground, w, h, per);
  over.forEach((v, k) => expect(v).toBeGreaterThanOrEqual(ground[k]));
  const row = 4 * cols;
  expect(over[row + 9]).toBeGreaterThan(0.5); // right below the edge it is still in the air
  expect(over[row + cols - 1]).toBeCloseTo(0);
});

test("it is only there where snow lies and the wind blows, and is made anew for new land", () => {
  const block = { w: 2, h: 2, wet: () => false } as never;
  const blanket = () => new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(9 * 9 * 3), 3));
  const drift = new Spindrift();
  const [first, second] = [blanket(), blanket()];
  const shown = (geometry: BufferGeometry, visible = true) => (drift.update(0.016, block, { visible, geometry }, 4), drift.mesh.visible);
  wind.windForce.value = 1;
  expect(shown(first)).toBe(false); // switched off until somebody wants it
  drift.how = { ...USUAL };
  expect(shown(first, false)).toBe(false);
  expect(shown(first)).toBe(true);
  const made = drift.mesh.geometry;
  shown(first);
  expect(drift.mesh.geometry).toBe(made);
  shown(second);
  expect(drift.mesh.geometry).not.toBe(made);
  wind.windForce.value = 0.1;
  expect(shown(second)).toBe(false);
});

test("it blows only on the share of the land one wants", () => {
  const middle = (share: number) => (gate(share)[0] + gate(share)[1]) / 2;
  expect(gate(0)[0]).toBeGreaterThan(1); // out of reach for a noise between 0 and 1
  expect(gate(1)[1]).toBeLessThan(0);
  expect(middle(0.5)).toBeCloseTo(0.5, 1);
  expect(middle(0.1)).toBeGreaterThan(middle(0.2));
  expect(middle(0.2)).toBeGreaterThan(middle(0.6));
});

test("the usual values are the ones of the settings", () => {
  expect(driftingOf(LOOK)).toEqual(USUAL);
});

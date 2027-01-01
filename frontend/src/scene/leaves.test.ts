import { Color, ConeGeometry, Vector3 } from "three";
import { expect, test } from "vitest";
import { grow, MOST, setLeaves, showLeaves } from "./leaves";
import { merge, stick, tint } from "./shapes";

const cone = () => merge([tint(stick(0.1, 0.1, 0.5), new Color("#7a4a30")), tint(new ConeGeometry(1, 2, 8, 1), new Color("#2f9e4f"))]);

test("needles grow on the crown only, as many as asked for, and none from afar", () => {
  const g = grow({ shape: cone(), needles: true, inside: () => false, seed: 5 });
  const at = g.getAttribute("position");
  const slope = Math.PI * Math.sqrt(5); // the mantle of the cone
  expect(at.count / 9 / slope).toBeGreaterThan(MOST * 0.8);
  expect(at.count / 9 / slope).toBeLessThan(MOST * 1.05);
  for (let i = 0; i < at.count; i += 9) {
    const p = new Vector3().fromBufferAttribute(at, i);
    expect(Math.hypot(p.x, p.z)).toBeGreaterThan(((1 - p.y) / 2) * 0.9); // on the mantle, not on the trunk
  }
  setLeaves(MOST / 2, 0.1);
  showLeaves(100);
  expect(g.drawRange.count / at.count).toBeCloseTo(0.5, 1);
  expect(g.drawRange.count % 9).toBe(0); // whole ones
  showLeaves(100, 0.5);
  expect(g.drawRange.count / at.count).toBeCloseTo(0.25, 1);
  showLeaves(8);
  expect(g.drawRange.count).toBe(0);
});

test("nothing grows where one part of a crown is inside another", () => {
  const g = grow({ shape: cone(), needles: false, inside: (p) => p.y > 0, seed: 5 });
  const at = g.getAttribute("position");
  for (let i = 0; i < at.count; i++) expect(at.getY(i)).toBeLessThanOrEqual(0);
});

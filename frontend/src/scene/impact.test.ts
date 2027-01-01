import { Vector3 } from "three";
import { expect, test } from "vitest";
import { glitters, Impact } from "./impact";

test("sparks fly where lightning hits, for a moment", () => {
  const i = new Impact();
  i.update(10);
  expect(i.mesh.visible).toBe(false);
  expect(i.hit(new Vector3(1, 0, 2))).toBeGreaterThan(100);
  i.update(10.1);
  expect(i.mesh.visible).toBe(true);
  i.update(10 + glitters.value + 0.1);
  expect(i.mesh.visible).toBe(false);
});

test("as many as one wants, or none", () => {
  const i = new Impact();
  const usual = i.hit(new Vector3());
  i.strength = 2;
  expect(i.hit(new Vector3())).toBe(usual * 2);
  i.strength = 0;
  i.clear();
  expect(i.hit(new Vector3())).toBe(0);
  i.update(0.1);
  expect(i.mesh.visible).toBe(false);
});

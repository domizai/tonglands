import { MeshBasicMaterial, ShaderLib, Vector4, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from "three";
import { expect, test } from "vitest";
import { EACH, gap, givesWay, MOST, places, seeThrough, showBehind, wide } from "./see";

test("right in front of a creature nothing is left, and what is behind it stays", () => {
  expect(gap(0, 0, 1)).toBe(1);
  expect(gap(0.4, 0.4, 0.5)).toBe(1); // all of its body
  expect(gap(0, 0, -1)).toBe(0);
  expect(gap(0, 0, -0.15)).toBe(0);
  expect(gap(1.1, 0, 1)).toBe(0); // further to the side
  expect(gap(0.8, 0, 1)).toBeGreaterThan(0.2);
  expect(gap(0.8, 0, 1)).toBeLessThan(0.8);
});

test("a branch that touches a creature doesn't lie over it in dots, from its head to its feet", () => {
  // Its body as a ball around its middle, or as a pole for a tall one: whatever is in front of it on the screen has to be gone.
  const [cos, sin] = [Math.cos((35 * Math.PI) / 180), Math.sin((35 * Math.PI) / 180)];
  for (const [size, radius] of [[wide(0.21), 0.21], [wide(0.175), 0.175], [1, 0.45]]) {
    for (let up = -radius; up <= radius; up += radius / 6) {
      expect(gap(0, up, Math.sqrt(Math.max(0, radius ** 2 - up ** 2)), size)).toBe(1);
      expect(gap(0, up * cos, up * sin + 0.01, size)).toBe(1);
    }
  }
});

test("whether anything gives way or not, the frogs know where everybody is", () => {
  const before = givesWay.value;
  for (const way of [true, false]) {
    givesWay.value = way;
    showBehind([new Vector4(1, 0, 2, 1), new Vector4(3, 0, 4, 1)]);
    expect(places().map((p) => p.x)).toEqual([1, 3]);
  }
  showBehind([]);
  givesWay.value = before;
});

test("the hole is as large as whoever is behind it", () => {
  expect(wide(0.45)).toBe(1);
  expect(gap(1.1, 0, 1, wide(0.9))).toBe(1); // the monster
  expect(gap(0.65, 0, 1, wide(0.1))).toBe(0); // a child
});

test("a whole herd beside a village is looked out for, and every tree makes a hole for each of a pack", () => {
  showBehind(Array.from({ length: 80 }, (_, i) => new Vector4(i, 0, 0, 1)));
  expect(places()).toHaveLength(80);
  showBehind([]);
  expect(MOST).toBeGreaterThanOrEqual(80);
  const m = seeThrough(new MeshBasicMaterial(), 2.8, 0.85);
  const { vertexShader, fragmentShader } = ShaderLib.basic;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, null as unknown as WebGLRenderer);
  // Both halves of those a tree has found get to the pixels, and nothing was left out because three has changed.
  for (let n = 0; n < EACH; n++) expect(shader.vertexShader).toContain(`who[${n}]`);
  expect(shader.vertexShader).toContain("vSeen = mvPosition.xyz");
  expect(shader.fragmentShader).toMatch(/gap\(vWho\[n\]\), gap\(vWhoElse\[n\]\)[\s\S]*discard/);
});

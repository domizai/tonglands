import { Color, Vector2, Vector3, MeshStandardMaterial } from "three";
import { expect, test } from "vitest";
import { billows, Clouds, MARGIN, over, fair, clouded } from "./clouds";
import { showers } from "./skies";

test("the noise has no seams and uses its whole range", () => {
  const n = 24;
  const b = billows(n);
  const at = (x: number, y: number, z: number) => b[((z % n) * n + (y % n)) * n + (x % n)];
  const jump = (from: number) => {
    let sum = 0;
    for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) sum += Math.abs(at(from, y, z) - at(from + 1, y, z)) + Math.abs(at(y, from, z) - at(y, from + 1, z)) + Math.abs(at(y, z, from) - at(y, z, from + 1));
    return sum;
  };
  const inside = Array.from({ length: n - 1 }, (_, i) => jump(i));
  expect(jump(n - 1)).toBeLessThan(Math.max(...inside) * 1.1);
  expect([Math.min(...b), Math.max(...b)]).toEqual([0, 255]);
});

test("it rains over about as much of the land as it says", () => {
  const share = (v: number) => Array.from(showers(114, 114, v, 0, 0)).filter((r) => r > 0.05).length / 120 ** 2;
  expect(share(0)).toBe(0);
  for (const v of [0.3, 0.5, 0.7]) expect(Math.abs(share(v) - v)).toBeLessThan(0.15);
});

test("clouds are only where it rains", () => {
  const n = 40;
  const rain = new Float32Array(n * n);
  for (let y = 15; y < 25; y++) for (let x = 15; x < 25; x++) rain[y * n + x] = 0.6;
  const cloud = over(rain, n, n);
  expect(cloud[20 * n + 20]).toBeCloseTo(1, 5);
  expect(cloud[20 * n + 12]).toBe(0); // three cells beside it
  expect(Math.max(...over(new Float32Array(n * n), n, n))).toBe(0);
});

test("the wind carries the rain along unchanged, cell by cell", () => {
  const wide = 30 + MARGIN * 2;
  const [a, b] = [showers(30, 30, 0.6, 0, 0), showers(30, 30, 0.6, 1, 0)];
  for (let x = 1; x < wide; x++) expect(b[12 * wide + x]).toBe(a[12 * wide + x - 1]);
});

test("without weather there is nothing over the block", () => {
  const c = new Clouds();
  c.fit(8, 8, 3);
  c.set(showers(8, 8, 0.5, 0, 0));
  expect(c.mesh.visible).toBe(true);
  c.set(null);
  expect(c.mesh.visible).toBe(false);
  expect(c.top).toBe(0);
});

test("rain only falls where the cloud above has no gaps, and not at all outside the block", () => {
  const c = new Clouds();
  c.fit(30, 30, 3);
  const w = 30 + MARGIN * 2;
  const rain = new Float32Array(w * w);
  for (let y = 12; y < 22; y++) for (let x = 12; x < 22; x++) rain[y * w + x] = 0.7;
  rain[28 * w + 28] = 0.7; // a single cell: too little for a cloud
  c.set(rain);
  c.carry(0, 0);
  expect(c.rainAt(17 - MARGIN, 17 - MARGIN)).toBeCloseTo(0.7, 3);
  expect(c.rainAt(28.5 - MARGIN, 28.5 - MARGIN)).toBe(0);
  expect(c.rainAt(5, 25)).toBe(0);
  expect(c.rainAt(-1, 10)).toBe(0);
  c.carry(0.9, 0); // it moves along with the map
  expect(c.rainAt(9.4, 14)).toBeLessThan(c.rainAt(10.3, 14));
});

test("clouds without rain are loose, and thin ones aren't shown", () => {
  expect([0, 0.2, 0.28].map(fair)).toEqual([0, 0, 0]);
  expect(fair(0.48)).toBeCloseTo(0.3, 5);
  expect(fair(1)).toBe(0.6);
  expect(fair(5)).toBe(0.6); // never as closed as those of a shower
});

test("hidden clouds take only themselves away: their shadows stay, and it rains on", () => {
  const c = new Clouds();
  c.fit(8, 8, 2, true);
  c.set(new Float32Array(64).fill(0.8));
  const pass = () => c.update(0.1, new Vector3(0, -1, 0), new Vector3(1, 2, 1), new Color("#fff"), new Color("#fff"), 1, 1, new Vector2(0.5, 0));
  pass();
  const [rain, base] = [c.rainAt(4, 4), c.base];
  expect(rain).toBeGreaterThan(0.5);
  expect(c.mesh.visible).toBe(true);
  const shade = () => {
    const shader = { uniforms: {} as Record<string, { value: number }>, vertexShader: "", fragmentShader: "" };
    clouded(new MeshStandardMaterial()).onBeforeCompile(shader as never, null as never);
    return shader.uniforms.cloudShadow.value;
  };
  const dark = shade();
  expect(dark).toBeGreaterThan(0.2);
  c.shown = false;
  pass();
  expect(c.mesh.visible).toBe(false);
  expect(shade()).toBe(dark);
  expect([c.raining, c.rainAt(4, 4), c.base]).toEqual([true, rain, base]);
  c.shown = true;
  pass();
  expect(c.mesh.visible).toBe(true);
});

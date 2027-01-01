import { expect, test } from "vitest";
import { LOOK, lookFrom } from "../look";
import { FINE, RIPPLES, ripples, setRipples, type Wave, WAVES } from "./ripples";

/** The slope of some waves at a place, as the shader adds them up. */
const slope = (waves: Wave[], x: number, y: number) => {
  let [sx, sy] = [0, 0];
  waves.forEach(({ way, long, steep }, i) => {
    const [cx, cy] = [Math.cos((way * Math.PI) / 180), Math.sin((way * Math.PI) / 180)];
    const s = steep * Math.cos(((cx * x + cy * y) * 2 * Math.PI) / long + i * 2.4);
    (sx += cx * s), (sy += cy * s);
  });
  return [sx, sy];
};
const plain = (x: number, y: number) => {
  const c = Math.cos(y * 2.1 + x * 0.6);
  return [0.085 * Math.cos(x * 1.7) + 0.027 * c, 0.0945 * c];
};

/** How much a lake looks the same if one moves it by some cells, at most: 1 is a pattern that repeats. */
const repeats = (at: (x: number, y: number) => number[]) => {
  let most = -1;
  for (let dx = 0; dx <= 12; dx += 0.5) for (let dy = -12; dy <= 12; dy += 0.5) {
    if (Math.hypot(dx, dy) < 2.5) continue;
    let [both, one, other] = [0, 0, 0];
    for (let x = 0; x < 30; x += 1.3) for (let y = 0; y < 30; y += 1.3) {
      const [a, b] = [at(x, y), at(x + dx, y + dy)];
      both += a[0] * b[0] + a[1] * b[1];
      one += a[0] ** 2 + a[1] ** 2;
      other += b[0] ** 2 + b[1] ** 2;
    }
    most = Math.max(most, both / Math.sqrt(one * other));
  }
  return most;
};

test("the waves don't repeat within a lake, as two of them alone do", () => {
  expect(repeats(plain)).toBeGreaterThan(0.95);
  expect(repeats((x, y) => slope(WAVES, x, y))).toBeLessThan(0.8);
});

test("the water is as rough as it was, so that it mirrors as much of the sky", () => {
  const rough = (at: (x: number, y: number) => number[]) => {
    let sum = 0;
    for (let x = 0; x < 60; x += 0.7) for (let y = 0; y < 60; y += 0.7) sum += at(x, y).reduce((s, v) => s + v * v, 0);
    return Math.sqrt(sum);
  };
  const ratio = rough((x, y) => slope(WAVES, x, y)) / rough(plain);
  expect(ratio).toBeGreaterThan(0.8);
  expect(ratio).toBeLessThan(1.25);
});

test("the shader has all of them", () => {
  expect(RIPPLES.match(/wide \+=/g)).toHaveLength(WAVES.length);
  expect(RIPPLES.match(/fine \+=/g)).toHaveLength(FINE.length);
  expect(RIPPLES).not.toMatch(/NaN|undefined/);
});

test("roughness, size and gusts can be set, and the shader knows all of them", () => {
  setRipples({ variety: 0.5, rough: 2, size: 0, gusts: 1.5 });
  expect([ripples.waterVariety.value, ripples.waterRough.value, ripples.waterGusts.value]).toEqual([0.5, 2, 1.5]);
  expect(ripples.waterSize.value).toBeGreaterThan(0); // the shader divides by it
  for (const name of Object.keys(ripples)) expect(RIPPLES.split(name).length).toBeGreaterThan(2);
  setRipples({ variety: LOOK.water_variety, rough: LOOK.water_roughness, size: LOOK.water_wave_size, gusts: LOOK.water_gusts });
  expect(lookFrom({ water_roughness: 9, water_wave_size: 0, water_gusts: -1 })).toMatchObject({ water_roughness: 2.5, water_wave_size: 0.4, water_gusts: 0 });
});

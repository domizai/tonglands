import { expect, test } from "vitest";
import { billows } from "./clouds";
import { damp, Fog, gate, gather } from "./fog";

/** A plain with a river along x = 5 and a dry hollow around (24, 15). */
const land = {
  w: 32,
  h: 30,
  wet: (x: number) => x === 5,
  level: (x: number, y: number) => 3 - 2 * Math.exp(-((x - 24) ** 2 + (y - 15) ** 2) / 12),
};
const amount = (humidity: number) => {
  const map = gather(land);
  return (x: number, y: number) => map[(y * land.w + x) * 2] * damp(humidity);
};

test("fog gathers over water and in hollows, not on the plain between them", () => {
  const at = amount(1.1);
  expect(at(5, 15)).toBeGreaterThan(0.4);
  expect(at(24, 15)).toBeGreaterThan(0.4);
  expect(at(14, 15)).toBeLessThan(0.05);
  expect(at(6, 15)).toBeGreaterThan(at(8, 15)); // less and less away from the water
});

test("the damper the air, the more fog; none in dry air", () => {
  expect(amount(0.5)(5, 15)).toBe(0);
  expect(amount(0.8)(5, 15)).toBeLessThan(amount(1)(5, 15));
  expect(damp(0.78)).toBeLessThan(0.35); // noon in the simulation
  expect(damp(0.98)).toBeGreaterThan(0.75); // midnight
});

test("banks of fog cover about as much of the land as they should", () => {
  const noise = billows();
  const covered = (share: number) => {
    const [from, to] = gate(noise, share);
    let n = 0;
    for (let i = 0; i < 5000; i++) {
      const [a, b] = [noise[Math.floor(Math.random() * noise.length)], noise[Math.floor(Math.random() * noise.length)]];
      if ((a + b) / 510 > (from + to) / 2) n++;
    }
    return n / 5000;
  };
  for (const share of [0.2, 0.4, 0.7]) expect(Math.abs(covered(share) - share)).toBeLessThan(0.05);
  expect([covered(0), covered(1)]).toEqual([0, 1]);
});

test("air of which nothing is known makes no fog, and spoils nothing", () => {
  expect(damp(NaN)).toBe(0);
  const small = new Float32Array(16).fill(1);
  const fog = new Fog();
  fog.set({ ...land, w: 4, h: 4 }, (x, y) => small[y * 4 + x]);
  fog.set(land, (x, y) => small[y * 4 + x]); // a larger world, but still the air of the small one
  expect((fog as unknown as { data: Float32Array }).data.every(Number.isFinite)).toBe(true);
});

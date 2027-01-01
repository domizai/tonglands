import { expect, test } from "vitest";
import { press, pressed } from "./pressed";

const at = (x: number, z: number) => (pressed.pressMap.value!.image.data as Uint8Array)[Math.round((z + 5) * 2 - 0.5) * 20 + Math.round((x + 5) * 2 - 0.5)];

test("grass gives way around an animal, and comes up again when it has gone", () => {
  press(10, 10, [{ x: 0.25, z: 0.25, wide: 0.6 }]);
  expect(at(0.25, 0.25)).toBe(255);
  expect(at(3.25, 0.25)).toBe(0);
  press(10, 10, [{ x: 3.25, z: 0.25, wide: 0.6 }]);
  expect(at(0.25, 0.25)).toBe(0);
  expect(at(3.25, 0.25)).toBe(255);
  press(10, 10, []);
  expect(at(3.25, 0.25)).toBe(0);
  press(10, 10, [{ x: -5, z: -5, wide: 0.6 }]); // at the very corner
  expect(at(-4.75, -4.75)).toBeGreaterThan(100);
});

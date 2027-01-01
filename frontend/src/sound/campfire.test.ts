import { expect, test } from "vitest";
import { LOOK } from "../look";
import { campfireOf, crackle, USUAL } from "./campfire";

const fire = (strong = 1, pan = 0) => ({ strong, pan });

test("a campfire is louder from close by and with more wood; without one, or from far above, there is silence", () => {
  const at = (near: number, ...each: ReturnType<typeof fire>[]) => crackle({ each, near }, USUAL).loud;
  expect(at(1)).toBe(0);
  expect(at(0.05, fire())).toBe(0);
  expect(at(0.3, fire())).toBeGreaterThan(0); // a small world as a whole
  expect(at(1, fire())).toBeGreaterThan(at(0.3, fire()) * 2);
  expect(at(1, fire())).toBeGreaterThan(at(1, fire(0.5)));
  expect(at(1, fire(), fire())).toBeGreaterThan(at(1, fire()));
  expect(at(1, ...Array.from({ length: 20 }, () => fire()))).toBeLessThanOrEqual(USUAL * 1.5);
});

test("it comes from where the fires are, and more from the stronger one", () => {
  expect(crackle({ each: [fire(1, 0.6)], near: 1 }, 1).pan).toBeCloseTo(0.6);
  expect(crackle({ each: [fire(1, -0.5), fire(0.2, 0.5)], near: 1 }, 1).pan).toBeLessThan(-0.2);
});

test("the usual volume is the one of the settings", () => {
  expect(campfireOf(LOOK)).toBe(USUAL);
});

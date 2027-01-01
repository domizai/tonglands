import { Vector2 } from "three";
import { expect, test } from "vitest";
import { blow, wind } from "./wind";

test("the wind turns and freshens gradually, and its gusts always move on", () => {
  for (let i = 0; i < 200; i++) blow(i * 0.05, 0.05, new Vector2(1, 0));
  expect(wind.windForce.value).toBeCloseTo(1, 2);
  let before = wind.windTravel.value;
  blow(10, 0.05, new Vector2(0, 2)); // news: it has turned
  expect(wind.windWay.value.x).toBeGreaterThan(0.9);
  for (let i = 0; i < 40000; i++) {
    blow(i * 0.05, 0.05, new Vector2(0, 2));
    const step = (wind.windTravel.value - before + 256) % 256;
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(0.2);
    before = wind.windTravel.value;
  }
  expect(wind.windWay.value.y).toBeCloseTo(1, 3);
  expect(wind.windWay.value.length()).toBeCloseTo(1);
  expect(before).toBeLessThan(256);
});

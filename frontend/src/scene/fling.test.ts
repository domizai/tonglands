import { expect, test } from "vitest";
import { Fling, landing, REST } from "./fling";

const drag = (speed: number, until = 400) => {
  const f = new Fling();
  for (let at = 0; at < until; at += 10) f.moved(speed * 0.01, 0, at);
  return f;
};

test("it runs on as fast as the hand was", () => {
  const [x, z] = drag(20).rest(390);
  expect(x * REST).toBeCloseTo(20); // the speed it begins with
  expect(z).toBe(0);
});

test("whoever stops before letting go leaves it where it is", () => {
  expect(drag(20).rest(600)).toEqual([0, 0]);
  const again = drag(20);
  again.start();
  expect(again.rest(395)).toEqual([0, 0]);
});

test("it does not run out of the world", () => {
  expect(landing(10, 5, 32)).toBe(15);
  expect(landing(10, 90, 32)).toBe(32);
  expect(landing(10, -90, 32)).toBe(-32);
  expect(landing(40, 5, 32)).toBe(40); // dragged out by hand: it stays, but goes no further
  expect(landing(40, -5, 32)).toBe(35);
});

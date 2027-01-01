import { Vector3 } from "three";
import { expect, test } from "vitest";
import type { Being, Happening } from "../net/link";
import { LESSON } from "./lessons";
import { School } from "./school";
import { Walker } from "./crowd";

const being = (id: string, teaches?: Being["teaches"]) => ({ id, x: 0, y: 0, alive: true, energy: 900, state: "standing", teaches }) as Being;
const fire = (done: number) => ({ who: "Luna", about: "fire", done });
const heads = (id: string, to: Vector3) => to.set(id === "Luna" ? 1 : 0, 0.9, 0);
const pass = (s: School, seconds: number, head: (id: string, to: Vector3) => Vector3 | null = heads) => {
  for (let i = 0; i < seconds * 30; i++) s.update(1 / 30, head, 0, 90, 0);
};
const learned = { id: 1, tick: 1, kind: "learned", agent: "Luna", of: "Momo", what: "fire", how: "taught" } as Happening;

test("a lesson is there for as long as the simulation says so, and both know of each other", () => {
  const s = new School();
  s.set([being("Momo"), being("Luna")]);
  expect(s.group.children.length).toBe(0);
  s.set([being("Momo", fire(0.2)), being("Luna")]);
  pass(s, 2);
  s.set([being("Momo", fire(0.4)), being("Luna")]);
  expect(s.group.children.length).toBe(1);
  expect(s.of("Momo")).toMatchObject({ other: "Luna", nods: 0, talks: LESSON.talk });
  expect(s.of("Luna")).toMatchObject({ other: "Momo", teaches: 0, talks: false });
  expect(s.of("Pip")).toBeNull();
  // Speech bubbles make room for the model, but only theirs.
  expect(s.room("Luna")).toBeGreaterThan(0.3);
  expect(s.room("Pip")).toBe(0);
});

test("it ends well if it was learned, though one hears of that only after it has stopped", () => {
  const s = new School();
  s.set([being("Momo", fire(0.9)), being("Luna")]);
  pass(s, 1);
  s.set([being("Momo"), being("Luna")]);
  s.happened(learned);
  expect(s.of("Luna")).toBeNull();
  pass(s, 1);
  expect(s.group.children.length).toBe(1); // longer than one that is broken off
  pass(s, 1);
  expect(s.group.children.length).toBe(0);
});

test("broken off, or about something else, it dissolves and the next one begins", () => {
  const s = new School();
  s.set([being("Momo", fire(0.3)), being("Luna")]);
  pass(s, 1);
  s.set([being("Momo", { who: "Luna", about: "fishing", done: 0 }), being("Luna")]);
  expect(s.group.children.length).toBe(2);
  pass(s, 1);
  expect(s.group.children.length).toBe(1);
  s.happened({ ...learned, how: "watched" } as Happening);
  expect(s.of("Momo")).not.toBeNull();
});

test("one doesn't see it while one of them is out of sight, and nothing stays behind", () => {
  const s = new School();
  s.set([being("Momo", fire(0.3)), being("Luna")]);
  pass(s, 1, (id, to) => (id === "Luna" ? null : heads(id, to)));
  expect(s.group.children[0].visible).toBe(false);
  pass(s, 0.1);
  expect(s.group.children[0].visible).toBe(true);
  s.clear();
  expect(s.group.children.length).toBe(0);
});

test("teacher and learner turn towards each other, but one still sees their faces", () => {
  const w = new Walker(5.5, 5.5);
  w.other = [7.5, 5.5]; // to the side, a quarter turn from the viewer
  for (let t = 0; t < 3; t += 1 / 60) w.update(t, 1 / 60, 0);
  const off = w.turned - (Math.PI / 2) * 0.6; // it may have come around from either side
  expect(Math.atan2(Math.sin(off), Math.cos(off))).toBeCloseTo(0, 1);
  w.explains = true;
  w.update(3, 1 / 60, 0);
  expect(w.creature.mood).toBe("talking");
});

import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Creature } from "./creature";
import { legible, Lesson, SIZES, WANDERS, wandering } from "./lessons";
import { modelOf, TOPICS } from "./topics";

const [teacher, learner] = [new Vector3(0, 0.9, 0), new Vector3(1.2, 0.9, 0)];
const run = (lesson: Lesson, seconds: number, done = 0.5) => {
  for (let i = 0; i < seconds * 30; i++) lesson.update(1 / 30, teacher, learner, done, 0);
};
const floats = (lesson: Lesson) => lesson.group.children.slice(0, 3);

describe("what a lesson is about", () => {
  it("has a model for every chapter the simulation knows", () => {
    const py = readFileSync("../src/tonglands/agents/knowledge.py", "utf8");
    // Some have a name of their own there: BOWS, BOATS = "bows", "rowboats"
    const named = Object.fromEntries([...py.matchAll(/^([A-Z_]+(?:, [A-Z_]+)*) = ("[^"]+"(?:, "[^"]+")*)$/gm)].flatMap((m) => {
      const texts = m[2].split(", ").map((t) => t.slice(1, -1));
      return m[1].split(", ").map((name, i) => [name, texts[i]]);
    }));
    const chapters = [...py.matchAll(/^ {4}(?:"([^"]+)"|([A-Z_]+)): \(_\w+, /gm)].map((m) => m[1] ?? named[m[2]]);
    expect(chapters.length).toBeGreaterThan(15);
    expect(chapters.filter((name) => !TOPICS.includes(name))).toEqual([]);
  });
  it.each(TOPICS)("%s: fits above a head and isn't too heavy", (topic) => {
    const g = modelOf(topic);
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new Vector3());
    expect(Math.max(size.x, size.y, size.z)).toBeGreaterThan(0.79);
    expect(Math.max(size.x, size.y, size.z)).toBeLessThan(1.3);
    expect(Array.from(g.getAttribute("position").array).every(Number.isFinite)).toBe(true);
    expect(g.getAttribute("color").count).toBe(g.getAttribute("position").count);
    expect(g.getAttribute("position").count / 3).toBeLessThan(20000);
  });
  it("shows something for a chapter without a model", () => expect(modelOf("poetry").getAttribute("position").count).toBeGreaterThan(0));
});

describe("a lesson", () => {
  it("lets a copy wander from the teacher to the learner, in an arc and ever smaller", () => {
    const at = (k: number) => wandering(k, teacher, learner, new Vector3());
    expect(at(0).at.distanceTo(teacher)).toBeLessThan(1e-6);
    expect(at(1).at.distanceTo(learner)).toBeLessThan(1e-6);
    expect(at(0.5).at.y).toBeGreaterThan(teacher.y + 0.25);
    expect(at(0.9).size).toBeLessThan(at(0.1).size);
  });
  it("floats above both heads and has only one copy on its way, now and then", () => {
    const lesson = new Lesson("fire");
    run(lesson, 1);
    const [a, copy, b] = floats(lesson);
    expect(a.position.y - SIZES.teacher / 2).toBeGreaterThan(teacher.y + 0.2);
    expect(b.position.x).toBeCloseTo(learner.x);
    expect(copy.visible).toBe(false);
    run(lesson, 1.2);
    expect(copy.visible).toBe(true);
    run(lesson, WANDERS.for);
    expect(copy.visible).toBe(false);
  });
  it("keeps the teacher's model solid, and the learner's only as far as it has got", () => {
    const lesson = new Lesson("fire");
    run(lesson, 5, 0.4);
    const [a, , b] = floats(lesson).map((m) => (m as unknown as { material: { there: { value: number }; filled: { value: number } } }).material);
    expect([a.there.value, a.filled.value]).toEqual([1, 1]);
    expect(b.there.value).toBe(1);
    expect(b.filled.value).toBeCloseTo(0.4, 2);
  });
  it("has the teacher raise an arm as the copy sets off, and the learner nod once it is there", () => {
    const lesson = new Lesson("fire");
    run(lesson, 1.9);
    expect(lesson.gestures.teaches).toBeGreaterThan(0.5);
    expect(lesson.gestures.nods).toBe(0);
    run(lesson, WANDERS.for - 0.5);
    expect(lesson.gestures.nods).toBeGreaterThan(0.3);
  });
  it.each(["learned", "broken"] as const)("is over a little after it is %s", (how) => {
    const lesson = new Lesson("fishing");
    run(lesson, 3);
    lesson.end(how);
    run(lesson, 0.4);
    expect(lesson.over).toBe(false);
    expect(lesson.group.children.slice(3).some((m) => m.visible)).toBe(how === "learned");
    run(lesson, 1.5);
    expect(lesson.over).toBe(true);
    expect(floats(lesson)[0].visible).toBe(false);
  });
  it("is larger from far away, but never huge", () => {
    expect(legible(100)).toBe(1);
    expect(legible(30)).toBeGreaterThan(1.3);
    expect(legible(3)).toBe(2.2);
  });
  it("moves the bodies: an arm goes up, and it bows as it nods", () => {
    const c = new Creature();
    const pose = () => {
      c.update(1);
      const all: number[] = [];
      c.group.traverse((o) => all.push(...o.position.toArray(), o.rotation.x, o.rotation.y, o.rotation.z));
      return all.map((v) => v.toFixed(3)).join();
    };
    const calm = pose();
    c.teaches = 1;
    expect(pose()).not.toBe(calm);
    [c.teaches, c.nods] = [0, 1];
    expect(pose()).not.toBe(calm);
  });
});

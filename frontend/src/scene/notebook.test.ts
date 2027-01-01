import { Color } from "three";
import { expect, test } from "vitest";
import { Crowd } from "./crowd";
import type { Being } from "../net/link";
import type { Made } from "./made";
import { coverOf, NOTES, noting, pagesOf } from "./notebook";
import type { Stage } from "./stage";
import { Vector3 } from "three";

test("one takes it out, moves the pen line after line over the page to the right, and puts it away", () => {
  let [lines, last] = [1, Infinity];
  for (let t = 0; t < NOTES.over; t += 0.01) {
    const n = noting("write", t)!;
    const [x, y, z] = n.pen!;
    if (x > last + 0.1) (last = Infinity), lines++; // back to the left, for the next one
    expect(x).toBeLessThan(0); // to the reader's right
    expect(y).toBeGreaterThan(0.06); // never through the paper
    expect(Math.abs(z)).toBeLessThan(0.25);
    if (t > NOTES.writes[0] && t < NOTES.writes[1]) expect(x).toBeLessThanOrEqual(last + 1e-9), (last = x);
  }
  expect(lines).toBe(5);
  expect([noting("write", 0)!.out, noting("write", 1)!.out, noting("write", NOTES.over)]).toEqual([0, 1, null]);
});

test("whoever reads turns a leaf once and has no pen", () => {
  const all = Array.from({ length: 260 }, (_, i) => noting("read", i / 100)!);
  expect(all.every((n) => n.pen === null)).toBe(true);
  const turns = all.flatMap((n) => n.turned ?? []);
  expect(turns.length).toBeGreaterThan(40);
  expect(turns).toEqual([...turns].sort((a, b) => a - b));
});

test("shapes are made once, and the cover is darker than the fur", () => {
  expect(pagesOf(noting("write", 1.2)!)).toBe(pagesOf(noting("write", 1.21)!));
  const fur = new Color("#e59a92");
  expect(coverOf(fur)).toBe(coverOf(fur.clone()));
  expect(coverOf(fur).getAttribute("color").getX(0)).toBeLessThan(fur.r * 0.6);
});

const stage = {
  viewer: 0, grain: 1, dark: 0, add: () => {}, take: () => {}, comes: () => null, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y),
  splashes: { hop: () => {} }, shallows: () => null, snow: { frozen: () => false, step: () => {}, rest: () => {}, lines: () => {} },
} as unknown as Stage;
const being = (more: Partial<Being> = {}): Being => ({ id: "Pip", x: 5, y: 5, alive: true, energy: 5000, state: "standing", ...more });

test("in the world it shows for its own time, and ends as soon as somebody walks on; not while fishing or asleep", () => {
  const crowd = new Crowd(stage, { wayOut: () => null, roofOver: () => null, deckAt: () => null } as unknown as Made);
  const [view, world] = [{ x: 0, y: 0, w: 20, h: 20 }, { width: 20, height: 20 }];
  let now = 0;
  const pass = (s: number) => { for (let t = 0; t < s; t += 1 / 60) crowd.update((now += 1 / 60), 1 / 60); };
  const notes = () => crowd.one("Pip")!.notes;
  const set = (more: Partial<Being> = {}) => crowd.set([being(more)], view, world);
  const happens = (kind: string, more = {}) => crowd.happened({ id: 1, tick: 1, kind, agent: "Pip", ...more } as never);
  set(), pass(1);
  happens("wrote"), pass(0.5);
  expect(notes()?.how).toBe("write");
  pass(3);
  expect(notes()).toBeNull();
  happens("read"), pass(0.5);
  expect(notes()?.how).toBe("read");
  set({ x: 6 }), pass(0.1);
  expect(notes()).toBeNull();
  pass(2);
  happens("wrote", { asleep: true }), pass(0.3);
  expect(notes()).toBeNull();
  set({ x: 6, state: "fishing", fishes: [7, 5] }), happens("wrote"), pass(0.3);
  expect(notes()).toBeNull();
});

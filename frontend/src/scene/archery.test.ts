import { Vector3 } from "three";
import { expect, test } from "vitest";
import { arrow, bow, drawnBow, held, quiver, SHOT } from "./archery";
import { ARROW, Crowd, load, Walker } from "./crowd";
import type { Being } from "../net/link";
import { loadParts } from "./loads";
import { lyingShape } from "./lying";
import type { Made } from "./made";
import type { Stage } from "./stage";

const box = (g: ReturnType<typeof bow>) => (g.computeBoundingBox(), g.boundingBox!);

test("a bow bends as it is drawn, with its string behind it", () => {
  const [rest, drawn] = [box(bow()), box(bow(1))];
  expect(rest.max.y - rest.min.y).toBeGreaterThan(1.1);
  expect(drawn.max.y - drawn.min.y).toBeLessThan(rest.max.y - rest.min.y);
  expect(drawn.min.z).toBeLessThan(rest.min.z - 0.3);
  expect(box(bow(1, true)).max.z).toBeGreaterThan(drawn.max.z); // the point of the arrow shows in front
  expect(drawnBow(0.5, true)).toBe(drawnBow(0.51, true));
});

test("one draws, lets go and puts it away", () => {
  expect(held(0)).toEqual({ drawn: 0, loaded: true });
  expect(held(SHOT.drawn)).toEqual({ drawn: 1, loaded: true });
  expect(held(SHOT.loose)).toEqual({ drawn: 0, loaded: false });
  expect(held(SHOT.over)).toBeNull();
});

test("bow and arrows are to be seen on whoever carries them, on the side that is free, and lying about", () => {
  const being = (carries: Being["carries"]) => ({ id: "Momo", x: 1, y: 1, alive: true, energy: 1, state: "standing", carries }) as Being;
  expect(load(being({ bow: true, arrows: 4 }))).toMatchObject({ bow: true, arrows: 4 });
  const of = (more: object) => loadParts({ bow: true, ...more }).find((p) => p.bow)!.kind;
  expect([of({}), of({ spears: 2 }), of({ axe: true })]).toEqual(["axe", "axe", "spear"]);
  expect(loadParts({ arrows: 3 })).toHaveLength(1);
  expect(quiver(2).getAttribute("position").count).toBeLessThan(quiver(5).getAttribute("position").count);
  for (const kind of ["bow", "arrows"]) expect(box(lyingShape(kind)!).max.y).toBeLessThan(0.45);
  expect(box(arrow()).max.y).toBeCloseTo(0.8, 1);
});

test("an archer turns to its target, and the arrow flies only once it has let go", () => {
  const w = new Walker(5.5, 5.5);
  let t = 0;
  const pass = (seconds: number, each = () => {}) => { for (const end = t + seconds; t < end; t += 1 / 60) w.update(t, 1 / 60, 0), each(); };
  pass(3);
  let flown = 0;
  w.shoot([9.5, 5.5], () => flown++);
  pass(SHOT.loose - 0.05);
  expect([flown, w.creature.aims?.loaded]).toEqual([0, true]);
  expect(Math.sin(w.creature.group.rotation.y)).toBeGreaterThan(0.95); // to the east
  pass(0.1);
  expect([flown, w.creature.aims?.loaded]).toEqual([1, false]);
  pass(1);
  expect([flown, w.creature.aims]).toEqual([1, null]);
});

test("an arrow that was shot flies through the live world, a spear as before", () => {
  const flying: number[] = [];
  const stage = { add: (g: { children: unknown[] }) => groups.push(g), take: () => {}, comes: () => null, grassy: () => true, viewer: 0, grain: 0.02, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), splashes: { hop: () => {} }, shallows: () => null, snow: { lines: () => {}, step: () => {}, rest: () => {}, roll: () => {} } };
  const groups: { children: unknown[] }[] = [];
  const crowd = new Crowd(stage as unknown as Stage, { wayOut: () => null, roofOver: () => null, deckAt: () => null } as unknown as Made);
  crowd.set([{ id: "Momo", x: 3, y: 4, alive: true, energy: 100, state: "standing" } as Being], { x: 0, y: 0, w: 16, h: 16 }, { width: 16, height: 16 });
  for (let s = 0; s < 1; s += 0.02) crowd.update(s, 0.02);
  crowd.happened({ id: 1, tick: 5, kind: "hunted", agent: "Momo", x: 11, y: 4, shot: 8, landed: true });
  for (let s = 1; s < 2.5; s += 0.02) crowd.update(s, 0.02), flying.push(groups[1].children.length);
  expect(flying[5]).toBe(0);
  expect(Math.max(...flying)).toBe(1);
  expect(flying.at(-1)).toBe(0);
  expect(crowd.throwing).toBe(false);
  expect(ARROW.seconds[1]).toBeLessThan(0.075); // faster than a spear
});

test("no two surfaces of a quiver lie in the same place, or they would flicker", () => {
  const g = quiver(0);
  const [p, color] = [g.getAttribute("position"), g.getAttribute("color")];
  const flat = new Map<string, Set<string>>();
  for (let i = 0; i < p.count; i += 3) {
    const ys = [0, 1, 2].map((k) => p.getY(i + k));
    if (Math.max(...ys) - Math.min(...ys) > 1e-4) continue;
    const middle = Math.hypot((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3);
    const key = ys[0].toFixed(3);
    if (!flat.has(key)) flat.set(key, new Set());
    flat.get(key)!.add([color.getX(i), color.getY(i), color.getZ(i)].map((v) => v.toFixed(2)).join());
    expect(middle).toBeLessThan(0.141);
  }
  expect(flat.size).toBeGreaterThan(3);
  // The lid of the rim ends exactly where its band does, at every corner.
  const outer = (up: number) => new Set(Array.from({ length: p.count }, (_, i) => i).filter((i) => Math.abs(p.getY(i) - up) < 1e-4 && Math.hypot(p.getX(i), p.getZ(i)) > 0.139).map((i) => `${(p.getX(i) + 0).toFixed(2)},${(p.getZ(i) + 0).toFixed(2)}`.replace(/-0\.00/g, "0.00")));
  expect(outer(0.28).size).toBe(7);
  expect(outer(0.22).size).toBe(7);
  for (const [height, colors] of flat) expect([height, colors.size]).toEqual([height, 1]);
  const heights = [...flat.keys()].map(Number).sort((a, b) => a - b);
  for (let i = 1; i < heights.length; i++) expect(heights[i] - heights[i - 1]).toBeGreaterThan(0.009);
});

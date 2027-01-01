import { expect, test } from "vitest";
import { bared, remains } from "./bones";
import { Vector3 } from "three";
import { Crowd, keepUp, lifeOf, pace, stride, Walker } from "./crowd";
import type { Made } from "./made";
import { Splashes } from "./splashes";
import type { Stage } from "./stage";

const run = (w: Walker, seconds: number, each?: (at: [number, number]) => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    w.update(t, 1 / 60, 0);
    each?.(w.place);
  }
};

test("one step is one calm hop to exactly that cell", () => {
  const w = new Walker(5.5, 5.5);
  run(w, 1);
  w.step(6.5, 5.5);
  let last = 5.5;
  run(w, 0.4, ([x]) => {
    expect(x).toBeGreaterThanOrEqual(last);
    expect(x - last).toBeLessThan(0.08); // no jump
    last = x;
  });
  expect(w.creature.hopping).not.toBeNull();
  run(w, 0.5);
  expect(w.place).toEqual([6.5, 5.5]);
  expect(w.creature.hopping).toBeNull();
});

test("the further behind, the longer and quicker the hops, and it arrives", () => {
  expect(pace(1)).toEqual({ cells: 1, seconds: 0.7 });
  expect(pace(9).cells).toBeGreaterThan(3);
  expect(pace(9).seconds).toBeLessThan(0.2);
  const w = new Walker(0.5, 0.5);
  for (let i = 1; i <= 20; i++) w.step(0.5 + i, 0.5 + (i % 3));
  run(w, 3);
  expect(w.place).toEqual([20.5, 2.5]);
});

test("over the edge of the world it doesn't fly across the map", () => {
  const w = new Walker(63.5, 10.5);
  run(w, 1);
  w.step(0.5, 10.5);
  run(w, 0.02, ([x]) => expect(x).toBe(0.5));
  expect(w.creature.group.scale.x).toBeLessThan(0.3); // it appears there anew
  run(w, 2);
  expect(w.creature.group.scale.x).toBeGreaterThan(0.95);
});

test("whoever is gone shrinks away", () => {
  const w = new Walker(1.5, 1.5);
  run(w, 1);
  expect(w.gone).toBe(false);
  w.leave();
  run(w, 2);
  expect(w.gone).toBe(true);
});

test("a body first keeps its flesh, then turns to bones, and stays bones until it is gone", () => {
  expect([0, 0.3, 0.5, 0.8, 1].map(bared)).toEqual([0, 0, 1, 1, 1]);
  expect(bared(0.44)).toBeGreaterThan(0.3);
  expect(bared(0.44)).toBeLessThan(0.7);
  const { after } = remains;
  remains.after = 1;
  expect(bared(1)).toBe(0); // never
  remains.after = after;
});

test("at high speeds too one sees a body crumble, but whoever comes later finds the bones", () => {
  const w = new Walker(1.5, 1.5);
  run(w, 1);
  w.creature.doing = "dead";
  run(w, 1);
  expect(w.creature.bared).toBe(0);
  w.lain = 0.9; // from one picture to the next
  run(w, 0.5);
  expect(w.creature.bared).toBeGreaterThan(0.1);
  expect(w.creature.bared).toBeLessThan(0.6);
  run(w, 2);
  expect(w.creature.bared).toBe(1);

  const late = new Walker(1.5, 1.5);
  late.creature.doing = "dead";
  late.lain = 0.9;
  run(late, 0.02);
  expect(late.creature.bared).toBe(1);
});

test("genes make shape and colour; without them it is the bean in the fur that goes with its name", () => {
  const being = { id: "A7", x: 0, y: 0, alive: true, energy: 1, state: "standing" as const };
  expect(lifeOf(being).shape).toBeUndefined();
  expect(lifeOf(being).coat).toBeUndefined();
  const { shape, coat } = lifeOf({ ...being, look: [-0.5, 0.2, 1, -1, 0.7, 0.1] });
  expect(shape).toEqual({ top: -0.5, waist: 0.2, corner: 1, slender: -1, crooked: 0 });
  expect(coat).toEqual({ hue: 0.7, light: 0.1 });
});

test("whoever steps into the world is awaited with sparks and music, and then there", () => {
  const stage = { add: () => {}, comes: () => null, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), splashes: { hop: () => {} }, shallows: () => null, snow: { lines: () => {}, step: () => {}, rest: () => {}, roll: () => {} } };
  const crowd = new Crowd(stage as unknown as Stage, {} as Made);
  const told: string[] = [];
  crowd.onPassage = (kind, id) => void told.push(`${kind} ${id}`);
  crowd.set([{ id: "Nurel", x: 3, y: 4, alive: true, energy: 10000, state: "standing", human: true }], { x: 0, y: 0, w: 16, h: 16 }, { width: 16, height: 16 });
  crowd.happened({ id: 1, tick: 5, kind: "entered", agent: "Nurel", x: 3, y: 4 });
  expect(told).toEqual(["begins Nurel"]);
  expect(crowd.above("Nurel", new Vector3())).toBeNull(); // not there yet
  let most = 0;
  for (let s = 0; s < 1.8; s += 0.05) crowd.passages.update(0.05, 0.02), (most = Math.max(most, crowd.passages.sparks));
  expect(most).toBeGreaterThan(40);
  expect(told).toEqual(["begins Nurel", "born Nurel"]);
});

test("whoever leaves goes in a whirl if there is to be one, and otherwise shrinks", () => {
  const taken: unknown[] = [];
  const stage = { add: () => {}, take: (g: unknown) => taken.push(g), comes: () => null, grassy: () => true, viewer: 0, grain: 0.02, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), splashes: { hop: () => {} }, shallows: () => null, snow: { lines: () => {}, step: () => {}, rest: () => {}, roll: () => {} } };
  const made = { wayOut: () => null, roofOver: () => null, deckAt: () => null };
  for (const vortex of [1.3, 0]) {
    const crowd = new Crowd(stage as unknown as Stage, made as unknown as Made);
    const told: string[] = [];
    crowd.onPassage = (kind, id) => void told.push(`${kind} ${id}`);
    crowd.vortex = vortex;
    const [view, world] = [{ x: 0, y: 0, w: 16, h: 16 }, { width: 16, height: 16 }];
    const pass = (seconds: number) => { for (let s = 0; s < seconds; s += 0.02) crowd.update(s, 0.02); };
    crowd.set([{ id: "Nurel", x: 3, y: 4, alive: true, energy: 10000, state: "standing", human: true }], view, world);
    pass(1);
    crowd.set([], view, world);
    crowd.happened({ id: 1, tick: 5, kind: "left", agent: "Nurel", x: 3, y: 4 });
    pass(0.9);
    crowd.set([], view, world); // the next frames come without them, too
    expect([told, !!crowd.one("Nurel")]).toEqual(vortex ? [["leaves Nurel"], true] : [[], false]);
    pass(0.6);
    expect(crowd.one("Nurel")).toBeUndefined();
  }
  expect(taken).toHaveLength(2);
});

test("whoever is on fire runs as evenly as the simulation sends it on, and catches up without a rush", () => {
  expect(stride(0.3, 1)).toBeCloseTo(0.31, 1);
  expect(stride(0.3, 3)).toBeGreaterThan(0.15);
  expect(stride(0.3, 3)).toBeLessThan(0.3);
  expect(stride(9, 1)).toBeLessThanOrEqual(0.7);
});

test("the being of the person who watches is there on screen when it sets to work", () => {
  expect(keepUp(1).cells).toBe(1);
  for (const cells of [2, 5, 12]) {
    const w = new Walker(0.5, 0.5);
    w.mine = true;
    let [sent, came] = [0, 0];
    for (let t = 0; t < 10 && !came; t += 1 / 60) {
      for (; sent < cells && t >= sent / 6; ) w.step(++sent + 0.5, 0.5);
      w.update(t, 1 / 60, 0);
      if (Math.abs(w.place[0] - cells - 0.5) < 0.01) came = t;
    }
    expect(came - (cells - 1) / 6).toBeLessThan(0.42); // SEEN_THERE in actions.py: 8 steps, 20 a second
  }
});

test("whoever is at rest turns with the view in the same frame, whoever has something to do or is dead doesn't", () => {
  const turned = (prepare: (w: Walker) => void) => {
    const w = new Walker(5.5, 5.5);
    run(w, 3);
    prepare(w);
    run(w, 3);
    const side = (viewer: number) => Math.atan2(Math.sin(w.creature.group.rotation.y - viewer), Math.cos(w.creature.group.rotation.y - viewer));
    const before = side(0);
    let off = 0;
    for (let i = 1; i <= 30; i++) {
      const viewer = (Math.PI / 2) * (1 - 0.86 ** i); // as the camera does it
      w.update(3 + i / 60, 1 / 60, viewer);
      off = Math.max(off, Math.abs(side(viewer) - before));
    }
    return off;
  };
  expect(turned(() => {})).toBeLessThan(1e-3); // it may still be settling a little
  expect(turned((w) => (w.creature.doing = "sleeping"))).toBeLessThan(1e-3); // it may still be settling a little
  expect(turned((w) => (w.water = [6.5, 5.5]))).toBeGreaterThan(1);
  expect(turned((w) => (w.creature.doing = "dead"))).toBeGreaterThan(1);
});

test("in a shelter it turns around evenly while the view does, and never looks at its side", () => {
  const w = new Walker(5.5, 5.5);
  w.out = 0;
  const corner = Math.PI / 4;
  for (let t = 0; t < 3; t += 1 / 60) w.update(t, 1 / 60, corner);
  expect(Math.cos(w.creature.group.rotation.y)).toBeCloseTo(1, 3);
  let [last, most] = [w.creature.group.rotation.y, 0];
  for (let i = 1; i <= 50; i++) {
    w.update(3 + i / 60, 1 / 60, corner + (i / 50) * (Math.PI / 2));
    most = Math.max(most, Math.abs(w.creature.group.rotation.y - last));
    last = w.creature.group.rotation.y;
  }
  expect(Math.cos(last)).toBeCloseTo(-1, 3); // through the other end
  expect(most).toBeLessThan((Math.PI / 50) * 1.05);
});

test("whoever walks through shallow water splashes, but not on a bridge over it", () => {
  for (const deck of [null, 0.3]) {
    const splashes = new Splashes();
    const stage = { add: () => {}, comes: () => null, grassy: () => true, viewer: 0, grain: 0.02, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), splashes, shallows: () => ({ level: 0.15, deep: 0.15 }), snow: { lines: () => {}, step: () => {}, rest: () => {}, roll: () => {} } };
    const crowd = new Crowd(stage as unknown as Stage, { wayOut: () => null, roofOver: () => null, deckAt: () => deck } as unknown as Made);
    const at = (x: number) => crowd.set([{ id: "Nurel", x, y: 4, alive: true, energy: 10000, state: "moving" }], { x: 0, y: 0, w: 16, h: 16 }, { width: 16, height: 16 });
    at(3);
    for (let s = 0; s < 1; s += 0.02) crowd.update(s, 0.02);
    expect(splashes.count.drops).toBe(0); // it only stands there
    at(6);
    for (let s = 1; s < 3; s += 0.02) crowd.update(s, 0.02);
    expect(splashes.count.drops > 20 && splashes.count.rings > 0).toBe(deck === null);
  }
});

import { expect, test } from "vitest";
import type { Made } from "./made";
import type { Vector3 } from "three";
import { BULK, Passage, Passer, type Seen } from "./passer";
import { STRIKES } from "./strikes";
import type { Stage } from "./stage";

const DT = 1 / 60;
const huge = (more: Partial<Seen> = {}): Seen => ({ id: "huge1", x: 0, y: 5, doing: "crossing the land to the east", health: 1, ...more });
const live = (p: Passer, seconds: number, each?: (t: number) => void) => {
  for (let t = 0; t < seconds; t += DT) each?.(t), p.update(t, DT, 0);
};

test("it walks after the simulation without a jump, at any speed", () => {
  for (const [every, long] of [[1.2, 14], [0.15, 6]]) {
    const p = new Passer(0.5, 5.5, Math.PI / 2);
    p.told(huge(), 0.5, 5.5, null, true);
    live(p, 1);
    let [x, before, most] = [0, p.place, 0];
    live(p, long, (t) => {
      if (t / every > x && x < 30) p.told(huge({ x: ++x }), x + 0.5, 5.5, null, false);
      most = Math.max(most, Math.hypot(p.place[0] - before[0], p.place[1] - before[1]));
      before = p.place;
    });
    expect(x + 0.5 - p.place[0]).toBeLessThan(12);
    expect(most / DT).toBeLessThan(8);
    expect(p.monster.act).toBe("walking");
    live(p, 12);
    expect(p.place[0]).toBeCloseTo(x + 0.5, 1);
    expect(p.monster.act).toBe("standing");
    expect(p.monster.size).toBeCloseTo(BULK, 2);
  }
});

test("it strikes once for every strike, towards whom it strikes, and stands still for it", () => {
  const p = new Passer(5.5, 5.5, 0);
  const strike = { how: "claws" as const, tick: 40, at: [7, 5] as [number, number] };
  p.told(huge({ x: 5 }), 5.5, 5.5, null, true);
  live(p, 1);
  let blows = 0;
  p.monster.onSlam = () => void blows++;
  for (let i = 0; i < 4; i++) p.told(huge({ x: 5, doing: "striking", strike }), 5.5, 5.5, [7.5, 5.5], false);
  p.told(huge({ x: 6, strike }), 6.5, 5.5, [7.5, 5.5], false);
  live(p, 0.7);
  expect(p.monster.act).toBe("striking");
  expect(p.monster.strike).toBe(STRIKES.claws);
  expect(p.place[0]).toBeLessThan(5.6);
  expect(p.monster.group.rotation.y).toBeCloseTo(Math.PI / 2, 1);
  live(p, 8);
  expect(blows).toBe(1);
  expect(p.place[0]).toBeCloseTo(6.5, 1);
});

test("one hears a new roar, but not one from long ago", () => {
  const heard: number[] = [];
  const make = (doing: string) => {
    const p = new Passer(5.5, 5.5, 0);
    p.monster.onRoar = () => heard.push(1);
    p.told(huge({ x: 5, doing, roared: 100 }), 5.5, 5.5, null, true);
    live(p, 2);
    return p;
  };
  const p = make("crossing the land to the east");
  expect(heard).toHaveLength(0);
  p.told(huge({ x: 5, doing: "roaring", roared: 160 }), 5.5, 5.5, null, false);
  live(p, 6);
  expect(heard).toHaveLength(1);
  make("roaring");
  expect(heard).toHaveLength(2);
});

test("dead it falls, stays where it is, and its eyes go out", () => {
  const p = new Passer(5.5, 5.5, 0);
  p.told(huge({ x: 5 }), 5.5, 5.5, null, true);
  live(p, 1);
  const light = () => (p.monster as unknown as { light: { color: { r: number } } }).light.color.r;
  const before = light();
  p.told(huge({ x: 5, doing: "dead", dead: true, strike: { how: "slam", tick: 9, at: [5, 5] } }), 5.5, 5.5, [5.5, 5.5], false);
  live(p, 5);
  expect(p.monster.act).toBe("dead");
  expect(light()).toBeLessThan(before * 0.3);
});

test("it comes into the picture and goes again with what the simulation tells", () => {
  const there = new Set<unknown>();
  const stage = { add: (o: unknown) => there.add(o), take: (o: unknown) => there.delete(o), viewer: 0, cell: 40, footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), onScreen: () => [100, 100] } as unknown as Stage;
  const passage = new Passage(stage, { deckAt: () => null } as unknown as Made);
  const view = { x: 0, y: 0, w: 20, h: 20 };
  const go = (seconds: number) => {
    for (let t = 0; t < seconds; t += DT) passage.update(t, DT);
  };
  passage.set({}, view, { width: 20, height: 20 });
  expect(there.size).toBe(0);
  passage.set({ monsters: [huge()] }, view, { width: 20, height: 20 });
  go(1);
  expect(there.size).toBe(1);
  expect(passage.under(104, 100)).toBe("huge1");
  expect(passage.by("huge1")).toBeDefined();
  expect([passage.beds.length, passage.bodies.filter((b) => !b.dead).length]).toEqual([1, 1]);
  passage.set({ monsters: [] }, view, { width: 20, height: 20 });
  go(3);
  expect(there.size).toBe(0);
  expect(passage.under(104, 100)).toBeNull();
});

test("many live side by side, each on its own, and the last roar is heard to its end", () => {
  const there = new Set<unknown>();
  const stage = { add: (o: unknown) => there.add(o), take: (o: unknown) => there.delete(o), viewer: 0, cell: 40, footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), onScreen: (p: Vector3) => [p.x * 40, p.z * 40] } as unknown as Stage;
  const passage = new Passage(stage, { deckAt: () => null } as unknown as Made);
  const roars: (number | null)[] = [];
  passage.onRoar = (at) => void roars.push(at && Math.round(at.z - 0.5));
  const view = { x: 0, y: 0, w: 20, h: 20 };
  const set = (...monsters: Seen[]) => passage.set({ monsters }, view, { width: 20, height: 20 });
  const go = (seconds: number) => {
    for (let t = 0; t < seconds; t += DT) passage.update(t, DT);
  };
  const two = (more: Partial<Seen> = {}) => huge({ id: "huge2", y: 15, ...more });
  set(huge(), two());
  go(1);
  expect(there.size).toBe(2);
  expect([passage.under(0.5 * 40, 5.5 * 40), passage.under(0.5 * 40, 15.5 * 40), passage.under(400, 400)]).toEqual(["huge1", "huge2", null]);
  for (let x = 1; x < 6; x++) set(huge({ x }), two()), go(0.5);
  go(8);
  expect(passage.by("huge1")!.group.position.x).toBeCloseTo(5.5, 1);
  expect(passage.by("huge2")!.group.position.x).toBeCloseTo(0.5, 1);
  set(huge({ x: 5, roared: 3 }), two());
  go(2);
  set(huge({ x: 5, roared: 3 }), two({ roared: 5 }));
  go(2);
  expect(roars).toEqual([5, 15]);
  // One leaves, the other stays, dead or not.
  set(two({ dead: true, doing: "dead", roared: 5 }));
  go(3);
  expect(there.size).toBe(1);
  expect([passage.beds.length, passage.bodies.filter((b) => !b.dead).length]).toEqual([1, 0]);
  passage.clear();
  expect(there.size).toBe(0);
});

import { expect, test } from "vitest";
import type { Vector3 } from "three";
import { drawn, Herd, preyOf, Roller, wayOf } from "./herd";
import type { Made } from "./made";
import { middles } from "./outlines";
import type { Stage } from "./stage";

const run = (r: Roller, seconds: number, each?: (t: number) => void) => {
  for (let t = 0; t < seconds; t += 0.02) {
    each?.(t);
    r.update(t, 0.02, 0);
  }
};

test("it rolls to where the simulation has it, without a jump on the way", () => {
  const r = new Roller("deer", 5.5, 5.5);
  run(r, 1);
  const [x0, y0] = r.place;
  for (let i = 1; i <= 4; i++) r.step(5.5 + i, 5.5);
  let before = r.place;
  let most = 0;
  run(r, 6, () => {
    most = Math.max(most, Math.hypot(r.place[0] - before[0], r.place[1] - before[1]));
    before = r.place;
  });
  expect(r.place[0] - x0).toBeCloseTo(4, 1);
  expect(r.place[1] - y0).toBeCloseTo(0, 1);
  expect(most).toBeLessThan(0.12); // less than six cells per second
  expect(r.beast.speed).toBeLessThan(0.05);
});

test("over the edge of the world it doesn't roll across the whole picture", () => {
  const r = new Roller("wolf", 63.5, 5.5);
  run(r, 1);
  r.step(0.5, 5.5);
  run(r, 0.04);
  expect(r.place[0]).toBeLessThan(1);
});

test("however fast the simulation runs, it keeps up", () => {
  const r = new Roller("deer", 0.5, 0.5);
  run(r, 1);
  let x = 0;
  run(r, 5, (t) => {
    if (t * 8 > x) r.step(0.5 + ++x, 0.5); // eight cells per second
  });
  expect(x - r.place[0]).toBeLessThan(10);
});

test("wherever it stops, its face is up: no turning on the spot afterwards", () => {
  for (const kind of ["deer", "wolf"] as const) {
    for (const [dx, dy] of [[1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 2], [5, 0], [4, 4]]) {
      for (const pause of [0, 0.15, 0.4]) {
        const r = new Roller(kind, 5.5, 5.5);
        run(r, 1);
        const turned = () => (r.beast as unknown as { turned: number }).turned;
        const start = turned();
        // Cell by cell, as it comes from the simulation.
        const steps = Math.max(dx, dy);
        for (let i = 1; i <= steps; i++) {
          r.step(5.5 + Math.round((dx * i) / steps), 5.5 + Math.round((dy * i) / steps));
          if (pause) run(r, pause);
        }
        const far = () => Math.hypot(r.place[0] - 5.5 - dx, r.place[1] - 5.5 - dy);
        let [at, most, last] = [NaN, 0, turned()];
        run(r, 8, () => {
          most = Math.max(most, turned() - last);
          last = turned();
          at = r.beast.left > 0.02 ? NaN : Number.isNaN(at) && turned() > start ? turned() : at;
        });
        const name = `${kind} ${dx},${dy} every ${pause} s`;
        expect(far(), name).toBeLessThan(0.4);
        expect(Math.abs(turned() - at), name).toBeLessThan(0.2); // about 10 degrees at most
        expect(turned() - start, name).toBeGreaterThan(5); // but on its way it did roll
        expect(Math.abs(Math.sin(turned() / 2)), name).toBeLessThan(0.02);
        expect(most, name).toBeLessThan(0.7); // nor does it whirl
      }
    }
  }
});

test("what the simulation calls it", () => {
  expect(["grazing", "eating", "resting", "running", "roaming", "hunting Momo", "dead"].map(wayOf)).toEqual(["eating", "eating", "asleep", "awake", "awake", "awake", "dead"]);
  expect(drawn(0.35)).toBeLessThan(0.7);
  expect(drawn(1)).toBe(1);
});

test("killed on the run, it comes to rest with its face to the viewer and stays like that", () => {
  const r = new Roller("deer", 5.5, 5.5);
  run(r, 1);
  for (let i = 1; i <= 3; i++) r.step(5.5, 5.5 - i); // away from the viewer, who is at 0
  run(r, 0.3);
  r.beast.way = "dead";
  run(r, 5);
  expect(Math.cos(r.beast.group.rotation.y)).toBeGreaterThan(0.9);
  for (let t = 5; t < 8; t += 0.02) r.update(t, 0.02, 2); // one turns the world
  expect(Math.cos(r.beast.group.rotation.y)).toBeGreaterThan(0.9);
});

test("at rest an animal turns with the view in the same frame", () => {
  const r = new Roller("deer", 5.5, 5.5);
  run(r, 3);
  const before = r.beast.group.rotation.y;
  for (let i = 1; i <= 30; i++) r.update(3 + i / 50, 0.02, i * 0.05), expect(r.beast.group.rotation.y - i * 0.05).toBeCloseTo(before, 3);
});

test("a dead one can be clicked too, but the living come first", () => {
  const stage = { add: () => {}, comes: () => null, viewer: 0, cell: 100, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), splashes: { hop: () => {} }, shallows: () => null, snow: { step: () => {}, rest: () => {}, roll: () => {} }, onScreen: (v: Vector3) => [v.x * 100, v.z * 100] };
  const herd = new Herd(stage as unknown as Stage, { deckAt: () => null } as unknown as Made);
  const world = [{ x: 0, y: 0, w: 32, h: 32 }, { width: 32, height: 32 }] as const;
  herd.set({ wolves: [["snarl1", 5, 5, "dead", 0], ["snarl2", 20, 20, "dead", 0], ["snarl3", 5, 5, "roaming", 1]] }, ...world);
  herd.update(0, 0.02);
  expect(herd.at(550, 550)).toBe("snarl3");
  expect(herd.at(2050, 2050)).toBe("snarl2");
  expect(herd.at(1200, 1200)).toBeNull();
});

const bit = (tick: number, landed: boolean) => ({ tick, landed, at: [6.5, 5.5] as [number, number] });
const attackOf = (r: Roller) => (r.beast as unknown as { pounce?: { kind: string; since: number } }).pounce;

test("the dead show through trees and rock like the living, as long as they lie there", () => {
  const stage = { add: () => {}, take: () => {}, comes: () => null, viewer: 0, cell: 100, place: (x: number, y: number, to: Vector3) => to.set(x, 0, y), footing: (x: number, y: number, to: Vector3) => to.set(x, 0, y), splashes: { hop: () => {} }, shallows: () => null, snow: { step: () => {}, rest: () => {}, roll: () => {} }, onScreen: (v: Vector3) => [v.x * 100, v.z * 100] };
  const herd = new Herd(stage as unknown as Stage, { deckAt: () => null } as unknown as Made);
  const world = { width: 32, height: 32 }, view = { x: 0, y: 0, w: 32, h: 32 };
  herd.set({ deer: [["mellow1", 3, 3, "dead", 1], ["mellow2", 9, 9, "grazing", 1]], wolves: [["snarl1", 6, 6, "dead", 1, 1, null]] } as unknown as Parameters<Herd["set"]>[0], view, world);
  expect(herd.bodies).toHaveLength(3);
  expect(middles(herd.bodies)).toHaveLength(3); // each gets its hole in the trees
  herd.set({ deer: [["mellow2", 9, 9, "grazing", 1]], wolves: [] } as unknown as Parameters<Herd["set"]>[0], view, world);
  for (let t = 0; t < 4; t += 0.05) herd.update(t, 0.05); // the others shrink away
  expect(herd.bodies).toHaveLength(1);
});

test("a Snarl faces whom it attacks, and attacks once for every bite: it shakes them if it landed", () => {
  expect([preyOf("attacking mellow3"), preyOf("attacking Wubbo"), preyOf("hunting Wubbo"), preyOf("resting")]).toEqual(["mellow3", "Wubbo", null, null]);
  const r = new Roller("wolf", 5.5, 5.5);
  const pounce = () => (r.beast as unknown as { pounce?: { kind: string } }).pounce?.kind;
  r.attacks([6.5, 5.5], bit(10, true)); // from before one looked
  run(r, 2);
  expect(pounce()).toBeUndefined();
  expect(Math.sin(r.beast.group.rotation.y)).toBeGreaterThan(0.9); // to the east, not to the viewer
  expect(r.beast.prey).toBeGreaterThan(0.2);
  r.attacks([6.5, 5.5], bit(18, true));
  run(r, 0.1);
  expect(pounce()).toBe("shake");
  run(r, 2.5, () => r.attacks([6.5, 5.5], bit(18, true)));
  expect(pounce()).toBeUndefined(); // the same bite isn't seen twice
  r.attacks([6.5, 5.5], bit(26, false));
  run(r, 0.1);
  expect(["leap", "snaps"]).toContain(pounce());
  r.attacks(null, bit(26, false)); // it has killed them: it ends its leap all the same
  run(r, 0.1);
  expect(pounce()).toBeDefined();
  run(r, 2, () => r.attacks(null, bit(26, false)));
  expect(r.beast.prey).toBeNull();
});

test("with an older version it attacks by itself now and then, and never while it rolls", () => {
  const r = new Roller("wolf", 5.5, 5.5);
  let attacks = 0;
  let was = false;
  run(r, 12, () => {
    r.attacks([6.5, 5.5]);
    if (r.beast.pouncing && !was) attacks++;
    was = r.beast.pouncing;
  });
  expect(attacks).toBeGreaterThan(2);
  r.step(9.5, 5.5);
  run(r, 5, () => {
    r.attacks(null);
    if (r.beast.pouncing) expect(r.beast.speed).toBeLessThan(0.1); // it ends what it has begun, and then rolls
  });
  expect(r.beast.pouncing).toBe(false);
  expect(r.place[0]).toBeGreaterThan(9.2);
});

test("whoever is bitten and runs off in the same moment: it attacks where they were, and only then goes after them", () => {
  for (const landed of [true, false]) {
    const r = new Roller("wolf", 5.5, 5.5);
    r.attacks(null); // it is only hunting
    r.step(7.5, 5.5);
    run(r, 0.3); // still on its way as the bite comes
    r.attacks(null, { tick: 9, landed, at: [8.5, 5.5] }); // they are gone already
    r.step(8.5, 5.5);
    r.step(9.5, 5.5);
    let [began, where] = [false, 0];
    run(r, 6, () => {
      const it = attackOf(r);
      if (!it) return;
      began = true;
      expect(it.kind).not.toBe("shake"); // there is nobody left to shake
      where = r.place[0];
      expect(Math.abs(where - 7.5)).toBeLessThan(0.25); // it doesn't slide away in the middle of it
      expect(r.beast.prey).toBeGreaterThan(0.2);
    });
    expect(began).toBe(true);
    expect(r.place[0]).toBeGreaterThan(9.2); // and then it has caught up
  }
});

test("who gets away while being shaken is let go, and at high speed it doesn't stop to attack", () => {
  const r = new Roller("wolf", 5.5, 5.5);
  r.attacks([6.5, 5.5]);
  run(r, 0.2);
  r.attacks([6.5, 5.5], bit(9, true));
  run(r, 0.6);
  expect(attackOf(r)?.kind).toBe("shake");
  const since = attackOf(r)!.since;
  r.attacks(null, bit(9, true));
  run(r, 0.04);
  expect(attackOf(r)!.since).toBeGreaterThan(since + 0.2);
  run(r, 1);
  expect(attackOf(r)).toBeUndefined();
  let x = 5.5;
  run(r, 4, (t) => {
    if (t * 8 > x - 5.5) r.step(++x, 5.5), r.attacks(null, { tick: 10 + x, landed: false, at: [x + 1, 5.5] });
  });
  expect(x - r.place[0]).toBeLessThan(12); // eight cells a second, and it keeps up
});

/** The rowboats of the running world. The simulation moves them from cell to cell; here they glide. Whoever gets in hops into its boat first,
 *  and hops ashore from where it lies; in between the two are one: the boat goes where its rower goes. */

import { MathUtils } from "three";
import type { View } from "../net/link";
import { BENCH, Boat, DRAUGHT, SIZE, stroke } from "./boats";
import type { Crowd, Walker } from "./crowd";
import { wood } from "./made";
import type { Stage } from "./stage";

type Spot = [number, number];
export type Afloat = [id: string, x: number, y: number, state: number, rower: string | null];

/** How far the oars get in one stroke, in radians per cell, and at most per second, however fast the simulation runs. */
const STROKES = 4.2;
const BRISK = 10;
/** Seconds after which it no longer waits for its rower to get in or out. */
const PATIENCE = 2.5;
const SINKS = 1.4; // seconds
/** Where the oars are held while nobody rows: out of the water. */
const RESTS = Math.PI * 1.5;
const TOO_FAR = 6;

interface Lying {
  boat: Boat;
  /** Where it is to be seen, and where the simulation has it. */
  at: Spot;
  to: Spot;
  facing: number;
  /** Where it comes to rest while it is empty. */
  rest?: { at: Spot; facing: number };
  /** Who sits in it according to the simulation, who does here, and for how long the two have differed. */
  rower: string | null;
  aboard: Walker | null;
  waits: number;
  phase: number;
  /** 0: it sits with its back to the bow, 1: it looks ahead. */
  turned: number;
  size: number;
  gone?: number;
}

/** Each lies in a way of its own, always the same. */
export const lies = (id: string): number => ((Number(id.replace(/\D/g, "")) * 2.399) % (Math.PI * 2)) - Math.PI;

/** Where an empty one comes to rest in its cell, and which way: clear of the banks as far as there is room, and turned as little as possible. */
export function berth([x, y]: Spot, facing: number, clear: (x: number, y: number) => boolean): { at: Spot; facing: number } {
  let [dx, dy] = [0, 0];
  for (let k = 0; k < 8; k++) {
    const [s, c] = [Math.sin((k * Math.PI) / 4), Math.cos((k * Math.PI) / 4)];
    if (!clear(x + s * 0.75, y + c * 0.75)) [dx, dy] = [dx - s * 0.12, dy - c * 0.12];
  }
  const most = Math.max(1, Math.hypot(dx, dy) / 0.28);
  const at: Spot = [x + dx / most, y + dy / most];
  const bumps = (way: number) => [-1, 1].reduce((n, s) => n + (clear(at[0] + Math.sin(way) * 0.65 * s, at[1] + Math.cos(way) * 0.65 * s) ? 0 : 1), 0);
  let best = facing;
  for (let k = 1; k <= 8 && bumps(best); k++) for (const way of [facing + (k * Math.PI) / 16, facing - (k * Math.PI) / 16]) if (bumps(way) < bumps(best)) best = way;
  return { at, facing: best };
}

const far = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class Fleet {
  readonly boats = new Map<string, Lying>();

  constructor(
    private readonly stage: Stage,
    private readonly crowd: Crowd,
  ) {}

  /** All of them as the simulation has them now. */
  set(boats: Afloat[] = [], view: View, world: { width: number; height: number }): void {
    const here = new Set<string>();
    for (const [id, x, y, , rower] of boats) {
      const to: Spot = [MathUtils.euclideanModulo(x - view.x, world.width) + 0.5, MathUtils.euclideanModulo(y - view.y, world.height) + 0.5];
      if (to[0] > view.w || to[1] > view.h) continue; // outside the piece that is shown
      here.add(id);
      let b = this.boats.get(id);
      if (!b || b.gone !== undefined) {
        if (b) this.drop(id, b);
        const boat = new Boat(wood);
        this.boats.set(id, (b = { boat, at: [...to], to, facing: lies(id), rower, aboard: null, waits: PATIENCE, phase: RESTS, turned: 0, size: 0 }));
        this.stage.add(boat.group);
      }
      if (b.rower !== rower) [b.rower, b.waits] = [rower, 0];
      if (far(b.to, to) > 0.01) b.rest = undefined;
      b.to = to;
      if (!b.aboard && far(b.at, to) > TOO_FAR) b.at = [...to];
    }
    for (const [id, b] of this.boats) if (!here.has(id)) b.gone ??= 0;
  }

  /** After the crowd: whoever sits in a boat is put onto its bench. */
  update(t: number, dt: number): void {
    for (const [id, b] of this.boats) {
      if (b.gone !== undefined && (b.gone += dt) > SINKS) {
        this.drop(id, b);
        continue;
      }
      this.embark(b, dt);
      const w = b.aboard;
      const before: Spot = [...b.at];
      if (w) {
        b.at = [...w.place];
        b.facing = w.turned;
      } else {
        const near = 1 - Math.exp(-dt * 4);
        const rest = (b.rest ??= berth(b.to, b.facing, (x, y) => (this.stage.waterAt(x, y, null) ?? -Infinity) > this.stage.heightAt(x, y) + 0.05));
        b.at = [MathUtils.lerp(b.at[0], rest.at[0], near), MathUtils.lerp(b.at[1], rest.at[1], near)];
        b.facing = MathUtils.lerp(b.facing, rest.facing, near);
      }
      b.size += ((b.gone === undefined ? 1 : 0.8) - b.size) * (1 - Math.exp(-dt * 6));
      this.lay(b, t);
      if (w) this.seat(b, w, Math.min(far(before, b.at) * STROKES, BRISK * dt), dt);
      else b.boat.row(null);
    }
  }

  /** Whoever is to sit in it gets in once it has hopped there, and out once it is where the boat stays. */
  private embark(b: Lying, dt: number): void {
    const wanted = (b.gone === undefined && b.rower && this.crowd.walker(b.rower)) || null;
    if (wanted === b.aboard) return;
    b.waits += dt;
    const late = b.waits >= PATIENCE || b.gone !== undefined;
    if (b.aboard) {
      const there = far(b.aboard.place, b.to) < 0.15;
      const here = [...this.boats.values()].some((o) => o !== b && o.rower && this.crowd.walker(o.rower) === b.aboard);
      if (!late && !there && !here && this.crowd.has(b.aboard)) return;
      b.aboard.afloat = false;
      b.aboard.creature.rows = null;
      b.aboard = null;
    }
    if (!wanted || (!late && far(wanted.place, b.at) > 0.45)) return;
    b.aboard = wanted;
    b.rest = undefined;
    wanted.afloat = true;
    wanted.turned = b.facing;
    b.turned = 0;
  }

  /** On the water it goes along with the waves. */
  private lay(b: Lying, t: number): void {
    const { group } = b.boat;
    const [[x, y], size] = [b.at, SIZE * b.size];
    const fast = this.stage.snow.frozen(x, y); // in the ice
    const ground = this.stage.place(x, y, group.position).y;
    const level = (dx: number, dy: number) => this.stage.waterAt(x + dx, y + dy, fast ? null : t);
    const here = level(0, 0);
    group.position.y = here === null ? ground - 0.02 : Math.max(ground - 0.02, here - DRAUGHT * size); // in the shallows it touches the ground
    const slope = (dx: number, dy: number) => (here === null || fast ? 0 : 0.6 * Math.atan2((level(dx, dy) ?? here) - (level(-dx, -dy) ?? here), 2 * Math.hypot(dx, dy)));
    const [s, c] = [Math.sin(b.facing), Math.cos(b.facing)];
    group.rotation.set(-slope(s * 0.4, c * 0.4), b.facing, slope(c * 0.3, -s * 0.3));
    if (b.gone !== undefined) {
      const sunk = b.gone / SINKS;
      group.position.y -= sunk * 0.6;
      group.rotation.z += sunk * 0.5;
    }
    group.scale.setScalar(Math.max(0.001, size));
  }

  private seat(b: Lying, w: Walker, rowed: number, dt: number): void {
    const { creature } = w;
    const busy = creature.angling || !!creature.notes || !!creature.aims || creature.doing === "sleeping";
    if (rowed > 1e-4) b.phase += rowed;
    else {
      // The stroke is finished, and the blades stay out of the water.
      const left = MathUtils.euclideanModulo(RESTS - b.phase, Math.PI * 2);
      b.phase += Math.min(left, dt * 3);
    }
    b.turned += ((busy && creature.doing !== "sleeping" ? 1 : 0) - b.turned) * (1 - Math.exp(-dt * 7));
    b.boat.row(busy ? null : b.phase);
    creature.rows = busy ? 0 : -stroke(b.phase).turn;
    const { group } = b.boat;
    group.updateMatrixWorld();
    creature.group.position.set(0, BENCH.y - 0.02, BENCH.z + 0.04).applyMatrix4(group.matrixWorld);
    creature.group.rotation.set(0, b.facing + Math.PI * (1 - b.turned), 0);
  }

  private drop(id: string, b: Lying): void {
    if (b.aboard) (b.aboard.afloat = false), (b.aboard.creature.rows = null);
    this.stage.take(b.boat.group);
    this.boats.delete(id);
  }

  clear(): void {
    for (const [id, b] of this.boats) this.drop(id, b);
  }
}

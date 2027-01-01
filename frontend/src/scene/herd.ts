/** The deer and wolves of the running world. The simulation moves them from cell to cell; here they roll there. */

import { MathUtils, Vector3 } from "three";
import type { Header } from "../net/frame";
import type { View } from "../net/link";
import { Beast, chosen, type Way } from "./beasts";
import type { Made } from "./made";
import { pop } from "./passages";
import type { Body } from "./outlines";
import type { Stage } from "./stage";

type Spot = [number, number];

/** Further than this it didn't roll: it came over the edge of the world. */
const TOO_FAR = 6;
const LOST = 40; // cells behind: catch up at once

const turnTo = (from: number, to: number) => MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI;

/** What the simulation calls what they do. */
export function wayOf(doing: string): Way {
  if (doing === "dead") return "dead";
  if (doing === "resting") return "asleep";
  return doing === "grazing" || doing === "eating" ? "eating" : "awake";
}

/** Whom it attacks, if it has got there: the simulation says so in words. */
export const preyOf = (doing: string): string | null => doing.match(/^attacking (.+)$/)?.[1] ?? null;
/** So far from the middle of its prey it comes to a halt, in cells: then they touch. */
const TOUCHES = 0.42;
/** And no further than this it leaps. */
const FURTHEST = 1.3;
/** So many cells it may fall behind for the sake of an attack; at a higher speed it doesn't stop for it. */
const BEHIND = 3;
interface Bite {
  landed: boolean;
  /** Where its prey was. */
  at: Spot;
}
/** With older versions, which don't tell of each bite, it attacks every so many seconds. */
const BY_ITSELF = 2.6;

/** A fawn is a third of a grown deer; drawn as small as that, one would hardly see it. */
export const drawn = (size: number) => 0.45 + 0.55 * Math.min(1, size);

export class Roller {
  readonly beast: Beast;
  private at: Spot;
  private readonly path: Spot[] = [];
  private facing = Math.random() * Math.PI * 2;
  private heading = this.facing;
  private still = 9; // seconds since it last rolled
  private seen?: number; // where the viewer was a moment ago
  private size = 0;
  private goal = 1;
  private fallen = false;
  /** Not all of them sit in the very middle of their cell. */
  private readonly aside: Spot = [(Math.random() - 0.5) * 0.36, (Math.random() - 0.5) * 0.36];

  /** Where the one is that it attacks, while they are beside each other, and when its last bite was. */
  private prey: Spot | null = null;
  private bitten?: number;
  /** Seconds until it attacks although no bite was told of. Long at first: with newer versions one is told before. */
  private waits = 4;
  /** Bites that are still to be seen, each at the place on its way where it was then. It stops there for it, and only then goes on:
   *  whoever is bitten may be off again in the same moment. */
  private readonly bites = new Map<Spot | null, Bite>();
  /** The one it is at. */
  private bite?: Bite;

  /** `at`: where its prey is, beside it; null if it attacks nobody. `bit`: its last bite, and where, null if that is out of sight. */
  attacks(at: Spot | null, bit?: { tick: number; landed: boolean; at: Spot | null }): void {
    this.prey = at;
    if (!bit) return void (this.bitten ??= -1); // whatever comes now is its first
    this.waits = Infinity;
    if (this.bitten !== undefined && bit.tick > this.bitten && bit.at) this.bites.set(this.path.at(-1) ?? null, { landed: bit.landed, at: bit.at });
    this.bitten = bit.tick;
  }

  /** It has got to a place on its way: if it has bitten somebody there, that is next. */
  private arrives(p: Spot): void {
    const bite = this.bites.get(p);
    if (!bite) return;
    this.bites.delete(p);
    this.bites.set(null, bite);
  }

  /** What it has got hold of it shakes, unless it is on the run. */
  private pounce({ landed, at }: Bite): void {
    this.bite = { landed, at };
    this.aims();
    const held = landed && this.prey !== null && Math.hypot(this.prey[0] - at[0], this.prey[1] - at[1]) < 0.7;
    this.beast.pounces(held ? "shake" : Math.random() < 0.55 ? "leap" : "snaps");
  }

  /** Towards where it bites, or else its prey. Whether there is anything. */
  private aims(): boolean {
    const to = this.bite?.at ?? this.prey;
    const [dx, dy] = to ? [to[0] - this.at[0], to[1] - this.at[1]] : [0, 0];
    const far = Math.hypot(dx, dy);
    this.beast.prey = to ? Math.min(FURTHEST, Math.max(0.2, far - TOUCHES)) : null;
    if (far > 0.05) this.heading = Math.atan2(dx, dy);
    return to !== null;
  }

  constructor(kind: "deer" | "wolf", x: number, y: number) {
    this.beast = new Beast(chosen()[kind]);
    this.at = this.beside(x, y);
  }

  private beside(x: number, y: number): Spot {
    return [x + this.aside[0], y + this.aside[1]];
  }

  /** Where the simulation has it now. */
  step(x: number, y: number): void {
    const to = this.beside(x, y);
    const last = this.path.at(-1) ?? this.at;
    const far = Math.max(Math.abs(to[0] - last[0]), Math.abs(to[1] - last[1]));
    if (far < 0.5) return;
    if (far > TOO_FAR || this.path.length > LOST) {
      this.path.length = 0;
      this.bites.clear();
      this.beast.breaksOff();
      this.at = to;
      this.size = 0;
    } else this.path.push(to);
  }

  /** In a new world: seconds since it popped up, less than 0 before. */
  private popped?: number;
  lift = 0;
  comes(after: number): void {
    this.popped = -after;
  }

  leave(): void {
    [this.popped, this.lift] = [undefined, 0];
    this.goal = 0;
  }
  get gone(): boolean {
    return this.goal === 0 && this.size < 0.02;
  }
  get place(): Spot {
    return this.at;
  }

  update(t: number, dt: number, viewer: number): void {
    const { beast } = this;
    const dead = beast.way === "dead";
    if (!beast.pouncing) this.bite = undefined;
    if (dead || this.path.length > BEHIND) {
      this.bites.clear();
      if (this.path.length) beast.breaksOff();
    }
    // The further it still has to go, the faster it rolls; towards the end it runs out. It stops where it has bitten somebody.
    const stop = beast.pouncing || this.bites.has(null) ? 0 : this.path.findIndex((p) => this.bites.has(p)) + 1 || this.path.length;
    let left = 0;
    this.path.slice(0, stop).reduce((from, to) => ((left += Math.hypot(to[0] - from[0], to[1] - from[1])), to), this.at);
    if (left < 0.02 && stop) {
      this.at = this.path[stop - 1];
      this.path.splice(0, stop);
      left = 0;
      this.arrives(this.at);
    }
    const wanted = left < 0.02 ? 0 : Math.max(0.5, Math.min(1.1 + left * 0.9, left * 3.2));
    beast.left = left;
    beast.speed += (wanted - beast.speed) * (1 - Math.exp(-dt * 7));
    let go = Math.min(left, beast.speed * dt);
    while (go > 0 && left > 0 && this.path.length) {
      const [x, y] = this.path[0];
      const [dx, dy] = [x - this.at[0], y - this.at[1]];
      const far = Math.hypot(dx, dy);
      if (far > 1e-4) this.heading = Math.atan2(dx, dy);
      if (far > go) {
        this.at = [this.at[0] + (dx / far) * go, this.at[1] + (dy / far) * go];
        break;
      }
      this.at = [x, y];
      this.arrives(this.path.shift()!);
      go -= far;
    }
    if (left < 0.02) {
      beast.speed = Math.max(0, beast.speed - dt * 8);
      this.still += dt;
    } else this.still = 0;
    const there = !dead && left < 0.02 && (beast.speed < 0.05 || beast.pouncing) && this.aims();
    if (!there) beast.prey = null;
    const now = this.bites.get(null);
    if (there || (now && !dead && left < 0.02 && beast.speed < 0.05)) {
      if (now && !beast.pouncing) {
        this.bites.delete(null);
        this.pounce(now);
      } else if (this.bite && (!this.prey || Math.hypot(this.prey[0] - this.bite.at[0], this.prey[1] - this.bite.at[1]) > 0.7)) beast.loses();
      else if (this.prey && (this.waits -= dt) < 0) {
        this.pounce({ landed: Math.random() < 0.5, at: this.prey });
        this.waits = BY_ITSELF * (0.7 + Math.random() * 0.6);
      }
    }
    // At rest it turns so that one sees its face; as it falls, once for good.
    const show = (past: number) => {
      const away = turnTo(this.heading, viewer);
      if (Math.abs(away) > past) this.heading += Math.sign(away) * (Math.abs(away) - past);
    };
    const lies = dead && left < 0.02;
    if (!dead && !there && !beast.pouncing && this.still) {
      // With the viewer at once, so that one sees the same side of it all the time.
      this.heading += viewer - (this.seen ?? viewer);
      this.facing += viewer - (this.seen ?? viewer);
    }
    this.seen = viewer;
    if (lies && !this.fallen) show(0.3);
    else if (!dead && !there && !beast.pouncing && this.still > 1) show(0.85);
    this.fallen = lies;
    this.facing += turnTo(this.facing, this.heading) * (1 - Math.exp(-dt * (this.still ? 4 : 11)));
    if (this.popped === undefined) this.size += (this.goal - this.size) * (1 - Math.exp(-dt * 6));
    else {
      const { size, up, done } = pop((this.popped += dt));
      [this.size, this.lift] = [size, up];
      if (done) [this.popped, this.size, this.lift] = [undefined, 1, 0];
    }
    beast.group.rotation.y = this.facing;
    beast.group.scale.setScalar(Math.max(0.001, this.size));
    beast.update(t, dt);
  }
}

export class Herd {
  private readonly all = new Map<string, Roller>();
  private readonly spot = new Vector3();

  constructor(
    private readonly stage: Stage,
    private readonly made: Made,
  ) {}

  /** All of them as the simulation has them now. */
  set({ deer = [], wolves = [], agents = [] }: Pick<Header, "deer" | "wolves" | "agents">, view: View, world: { width: number; height: number }): void {
    const here = new Set<string>();
    const spotOf = (cx: number, cy: number): Spot => [MathUtils.euclideanModulo(cx - view.x, world.width) + 0.5, MathUtils.euclideanModulo(cy - view.y, world.height) + 0.5];
    const put = (kind: "deer" | "wolf", id: string, cx: number, cy: number, doing: string, size: number) => {
      const [x, y] = spotOf(cx, cy);
      if (x > view.w || y > view.h) return; // outside the piece that is shown
      here.add(id);
      let r = this.all.get(id);
      if (!r) {
        this.all.set(id, (r = new Roller(kind, x, y)));
        this.stage.add(r.beast.group);
        const first = this.stage.comes(this.all.size);
        if (first !== null) r.comes(first);
      }
      r.step(x, y);
      r.beast.way = wayOf(doing);
      r.beast.grown = drawn(size);
    };
    for (const [id, x, y, doing, size] of deer) put("deer", id, x, y, doing, size);
    for (const [id, x, y, doing, , , bit] of wolves) {
      put("wolf", id, x, y, doing, 1);
      const whom = preyOf(doing);
      const mellow = whom && deer.find((d) => d[0] === whom);
      const being = whom && !mellow ? agents.find((a) => a.id === whom) : undefined;
      const at = mellow ? (this.all.get(whom)?.place ?? spotOf(mellow[1], mellow[2])) : being ? spotOf(being.x, being.y) : null;
      const own = this.all.get(id);
      const from = spotOf(x, y);
      // Over the edge of the world it can't be seen.
      const beside = (p: Spot | null) => p && Math.hypot(p[0] - from[0], p[1] - from[1]) < 2.5;
      const spot = bit && spotOf(bit[2], bit[3]);
      own?.attacks(beside(at) ? at : null, bit && { tick: bit[0], landed: bit[1], at: spot && beside(spot) ? spot : null });
    }
    for (const [id, r] of this.all) if (!here.has(id)) r.leave();
  }

  update(t: number, dt: number): void {
    for (const [id, r] of this.all) {
      r.update(t, dt, this.stage.viewer);
      const { position } = r.beast.group;
      const deck = this.made.deckAt(...r.place);
      position.copy(this.stage.footing(...r.place, this.spot)).y -= 0.02;
      if (deck !== null) position.y = deck + 0.04;
      position.y += r.lift;
      if (deck === null && !r.lift) this.stage.snow.roll(...r.place, r.beast.radius * 1.05);
      if (r.gone) this.drop(id, r);
    }
  }

  /** Where grass gives way, from the middle of the block. */
  get beds(): { x: number; z: number; wide: number }[] {
    return [...this.all.values()].map(({ beast }) => ({ x: beast.group.position.x, z: beast.group.position.z, wide: beast.radius * 2.1 }));
  }

  /** For whatever hides them, or stands in front of them. The dead count as well: there is meat on them, and one wants to see where others are going. */
  get bodies(): Body[] {
    return [...this.all.values()].map(({ beast: b }) => ({ shape: b.group, color: b.design.tone, at: b.group.position, middle: b.radius }));
  }

  /** The one at a point of the screen, or the nearest one within reach of a finger; the living before the dead. */
  at(x: number, y: number): string | null {
    const reach = Math.max(12, this.stage.cell * 0.4);
    let best: [string, number] | null = null;
    for (const [id, { beast }] of this.all) {
      const dead = beast.way === "dead";
      this.spot.copy(beast.group.position).y += beast.radius;
      const p = this.stage.onScreen(this.spot);
      const away = p ? Math.hypot(p[0] - x, p[1] - y) : Infinity;
      const rank = away + (dead ? reach : 0);
      if (away < reach && rank < (best?.[1] ?? Infinity)) best = [id, rank];
    }
    return best?.[0] ?? null;
  }

  one(id: string): Beast | undefined {
    return this.all.get(id)?.beast;
  }

  clear(): void {
    for (const [id, r] of this.all) this.drop(id, r);
  }

  private drop(id: string, r: Roller): void {
    this.stage.take(r.beast.group);
    r.beast.dispose();
    this.all.delete(id);
  }
}

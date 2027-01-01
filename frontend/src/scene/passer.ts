/** The monsters of the running world. The simulation moves them from cell to cell and says when they strike and roar; here they walk there,
 *  and do each of these once. */

import { MathUtils, Vector3 } from "three";
import type { Header } from "../net/frame";
import type { View } from "../net/link";
import type { Made } from "./made";
import { dress, Monster, STAG } from "./monster";
import type { Body } from "./outlines";
import type { Stage } from "./stage";
import { STRIKES } from "./strikes";

export type Seen = NonNullable<Header["monsters"]>[number];
type Spot = [number, number];

/** How large it is, next to how it was built. */
export const BULK = 0.65;
/** Further than this it didn't walk: another one has come, or the world has jumped. */
const TOO_FAR = 6;
const LOST = 12; // cells behind: it hurries on at once instead of striking first
/** For so long it roars, and strikes, once: seconds, at the speed of the poses. */
const ROARS = 3.9;
const once = (how: keyof typeof STRIKES) => (how === "fists" ? 1.45 : STRIKES[how].poses.at(-1)!.t);

const turnTo = (from: number, to: number) => MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI;

export class Passer {
  readonly monster = new Monster(STAG);
  private at: Spot;
  private path: Spot[] = [];
  private heading: number;
  private grown = 0;
  private goal = 1;
  /** What it still has to do, and for how long it goes on with it. */
  private next?: { act: "roaring" } | { act: "striking"; how: keyof typeof STRIKES; at: Spot };
  private left = 0;
  private struck?: number;
  private roared?: number;
  private aims?: Spot;
  dead = false;

  constructor(x: number, y: number, facing: number) {
    this.at = [x, y];
    this.heading = this.monster.group.rotation.y = facing;
  }

  /** What the simulation says of it now. `x`, `y`, `at`: places in the block. `fresh`: it is there for the first time. */
  told(m: Seen, x: number, y: number, at: Spot | null, fresh: boolean): void {
    const last = this.path.at(-1) ?? this.at;
    const far = Math.max(Math.abs(x - last[0]), Math.abs(y - last[1]));
    if (far > TOO_FAR) [this.path, this.at, this.grown] = [[], [x, y], 0];
    else if (far > 0.5) this.path.push([x, y]);
    this.dead = !!m.dead;
    // A roar long ago needn't be heard again by whoever has just opened the page.
    if (m.roared !== undefined && m.roared !== this.roared) {
      if (!fresh || m.doing === "roaring") this.next = { act: "roaring" };
      this.roared = m.roared;
    }
    if (m.strike && m.strike.tick !== this.struck) {
      if ((!fresh || m.doing === "striking") && at) this.next = { act: "striking", how: m.strike.how, at };
      this.struck = m.strike.tick;
    }
  }

  leave(): void {
    this.goal = 0;
  }
  get gone(): boolean {
    return this.goal === 0 && this.grown < 0.02;
  }
  get place(): Spot {
    return this.at;
  }

  update(t: number, dt: number, viewer: number): void {
    const m = this.monster;
    const near = (rate: number) => 1 - Math.exp(-dt * rate);
    this.left = Math.max(0, this.left - dt);
    let ahead = 0;
    this.path.reduce((from, to) => ((ahead += Math.hypot(to[0] - from[0], to[1] - from[1])), to), this.at);
    if (this.dead) [this.next, this.left] = [undefined, 0];
    else if (this.next && (this.left < 0.3 || ahead > LOST)) {
      const { next } = this;
      this.next = undefined;
      // The same again begins anew.
      if (m.act === next.act) m.again();
      m.act = next.act;
      if (next.act === "striking") {
        [m.strike, this.aims] = [STRIKES[next.how], next.at];
        this.left = once(next.how) / m.pace;
      } else this.left = ROARS;
    }
    const busy = this.left > 0 && ahead < LOST;
    // The further it has to go, the faster it walks; it never slides.
    const wanted = busy || this.dead || ahead < 0.02 ? 0 : Math.max(0.45, Math.min(0.75 + ahead * 0.55, ahead * 2.5));
    m.speed += (wanted - m.speed) * near(5);
    let go = Math.min(ahead, m.speed * dt);
    while (go > 0 && this.path.length) {
      const [dx, dy] = [this.path[0][0] - this.at[0], this.path[0][1] - this.at[1]];
      const far = Math.hypot(dx, dy);
      if (far > 0.05) this.heading = Math.atan2(dx, dy);
      if (far > go) {
        this.at = [this.at[0] + (dx / far) * go, this.at[1] + (dy / far) * go];
        break;
      }
      this.at = this.path.shift()!;
      go -= far;
    }
    if (this.dead) m.act = "dead";
    else if (!busy) m.act = m.speed > 0.08 ? "walking" : "standing";
    if (busy && m.act === "striking" && this.aims) {
      const [dx, dy] = [this.aims[0] - this.at[0], this.aims[1] - this.at[1]];
      if (Math.hypot(dx, dy) > 0.3) this.heading = Math.atan2(dx, dy);
    } else if (busy && m.act === "roaring") this.heading += turnTo(this.heading, viewer) * near(1.2);
    m.group.rotation.y += turnTo(m.group.rotation.y, this.heading) * near(busy ? 9 : 4);
    this.grown += (this.goal - this.grown) * near(4);
    m.size = Math.max(0.001, this.grown * BULK);
    m.update(t, dt);
  }
}

/** All of them that are in the piece that is shown: mostly none, once a year one, and as many as somebody lets in (ui/Tuning.tsx). */
export class Passage {
  private readonly all = new Map<string, Passer>();
  /** The one that roared last: only when it is done is it quiet. */
  private loud?: Passer;
  private readonly spot = new Vector3();
  /** One hears one roar from a place, or no longer. */
  onRoar?: (at: Vector3 | null) => void;

  constructor(
    private readonly stage: Stage,
    private readonly made: Made,
  ) {
    dress("tufts");
  }

  /** As the simulation has them now. */
  set({ monsters = [] }: Pick<Header, "monsters">, view: View, world: { width: number; height: number }): void {
    const inBlock = (x: number, y: number): Spot => [MathUtils.euclideanModulo(x - view.x, world.width) + 0.5, MathUtils.euclideanModulo(y - view.y, world.height) + 0.5];
    const here = new Set<string>();
    for (const m of monsters) {
      const [x, y] = inBlock(m.x, m.y);
      if (x > view.w || y > view.h) continue; // outside the piece that is shown
      here.add(m.id);
      const there = this.all.get(m.id);
      const one = there ?? this.comes(m.id, x, y, view);
      one.told(m, x, y, m.strike ? inBlock(...m.strike.at) : null, !there);
    }
    for (const [id, one] of this.all) if (!here.has(id)) one.leave();
  }

  private comes(id: string, x: number, y: number, view: View): Passer {
    // It looks into the land it comes to.
    const one = new Passer(x, y, Math.atan2(view.w / 2 - x, view.h / 2 - y));
    const { monster } = one;
    monster.onRoar = () => this.onRoar?.(((this.loud = one), monster.group.position));
    monster.onHush = () => this.hush(one);
    this.stage.add(monster.group);
    this.all.set(id, one);
    return one;
  }
  private hush(one: Passer): void {
    if (this.loud !== one) return;
    this.loud = undefined;
    this.onRoar?.(null);
  }

  update(t: number, dt: number): void {
    for (const [id, one] of this.all) {
      // Its place first: the trails of its eyes hang in the world.
      const { group } = one.monster;
      const put = () => {
        const deck = this.made.deckAt(...one.place);
        group.position.copy(this.stage.footing(...one.place, this.spot));
        if (deck !== null) group.position.y = deck + 0.04;
      };
      put();
      one.update(t, dt, this.stage.viewer);
      put();
      if (one.gone) this.drop(id, one);
    }
  }

  /** Where grass gives way, from the middle of the block. */
  get beds(): { x: number; z: number; wide: number }[] {
    return [...this.all.values()].map(({ monster: { group } }) => ({ x: group.position.x, z: group.position.z, wide: 1.9 * BULK }));
  }
  /** For whatever hides them, or stands in front of them. */
  get bodies(): Body[] {
    return [...this.all.values()].map(({ monster: m, dead }) => ({ shape: m.body, color: m.tone, at: m.group.position, middle: 1.4 * BULK, dead }));
  }

  /** Which of them is at a point of the screen: the nearest to it. */
  under(x: number, y: number): string | null {
    let [best, least] = [null as string | null, Math.max(16, this.stage.cell * 1.5 * BULK)];
    for (const [id, one] of this.all) {
      this.spot.copy(one.monster.group.position).y += (one.dead ? 0.6 : 1.6) * BULK;
      const p = this.stage.onScreen(this.spot);
      const far = p ? Math.hypot(p[0] - x, p[1] - y) : Infinity;
      if (far < least) [best, least] = [id, far];
    }
    return best;
  }
  by(id: string): Monster | undefined {
    return this.all.get(id)?.monster;
  }

  clear(): void {
    for (const [id, one] of this.all) this.drop(id, one);
  }
  private drop(id: string, one: Passer): void {
    this.hush(one);
    this.stage.take(one.monster.group);
    one.monster.dispose();
    this.all.delete(id);
  }
}

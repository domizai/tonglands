/** All creatures of the running world. The simulation moves them from cell to cell, often in fits and
 *  starts because it waits for thoughts; here every such step becomes a hop. */

import { MathUtils, Vector3 } from "three";
import type { Being, Happening, View } from "../net/link";
import { Ablaze, type Burns, flare } from "./ablaze";
import { bared } from "./bones";
import { type Doing, coatOf, Creature, furOf, HOP, hop, legs, run, type Life } from "./creature";
import { FOODS, type Load } from "./loads";
import { arrow, held, SHOT } from "./archery";
import { noting, type Notes } from "./notebook";
import { School } from "./school";
import { type Made, spear, wood } from "./made";
import { feelings, Temper } from "./moods";
import { GOLD, Passages, pop, whirl } from "./passages";
import type { Body } from "./outlines";
import type { Stage } from "./stage";
import { Throws } from "./throws";

type Spot = [number, number];

/** How to hop with so many cells still to go: alone, one cell at ease; the further behind, the longer
 *  and quicker the hops. */
export function pace(behind: number): { cells: number; seconds: number } {
  const late = Math.max(0, behind - 1);
  return { cells: 1 + Math.floor(late / 2), seconds: Math.max(0.16, HOP / (1 + late * 0.4)) };
}

/** The same for the being of the person who watches: it keeps up, so that it is there when it sets to work. */
export function keepUp(behind: number): { cells: number; seconds: number } {
  const cells = behind < 4 ? Math.min(behind, 2) : Math.ceil(behind / 2);
  return { cells, seconds: cells > 1 ? 0.3 : 0.22 };
}

/** Seconds for one cell of a run, for whoever is on fire: as evenly as the simulation sends it on, a little quicker the
 *  further behind it is, and never with a stop. `beat`: seconds between two of its steps there. */
export const stride = (beat: number, behind: number) => MathUtils.clamp((beat * 1.03) / (1 + 0.3 * Math.max(0, behind - 1)), 0.07, HOP);

/** Seconds for one cell in a boat: evenly from one to the next, however slowly the simulation sends it on. */
export const glide = (beat: number, behind: number) => MathUtils.clamp((beat * 1.03) / (1 + 0.3 * Math.max(0, behind - 1)), 0.07, 3);

/** Further than this it isn't walking: it was somewhere else, or came over the edge of the world. */
const TOO_FAR = 6;
/** From so many sides the sparks come when a person steps in. */
const WAYS = 3;
/** Seconds for which one sees a fire at least, however fast the simulation runs. */
const BURNS = 1.6;
const LOST = 40; // cells behind, at the highest speeds: catch up at once

/** How long a body lies before it is gone, in ticks, for versions that don't say how far along it is. */
const LIES = 1200;
const CRUMBLES = 1.5; // seconds, at least, however fast the simulation runs

/** The shortest turn from one direction to another. */
const turnTo = (from: number, to: number) => MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI;

/** An arrow flies flatter and faster than a spear. */
export const ARROW = { high: [0.08, 0.055], seconds: [0.08, 0.034] };

/** A shelter is open at both ends: which way somebody in it looks, to be seen by the viewer. `out`: which way one of the ends is. Seen from a
 *  corner of the world it is the nearer end. While one goes from there to the next corner, it stays or turns around, evenly all the way. */
export function endOf(out: number, viewer: number): number {
  const [quarter, gone] = [Math.PI / 2, MathUtils.euclideanModulo(viewer - out + Math.PI / 4, Math.PI * 2)];
  return out + 2 * (MathUtils.clamp(gone - quarter, 0, quarter) + MathUtils.clamp(gone - 3 * quarter, 0, quarter));
}

export class Walker {
  readonly creature: Creature;
  readonly temper = new Temper();
  private at: Spot;
  private from: Spot;
  private readonly path: Spot[] = [];
  private to?: Spot;
  private progress = 0;
  private seconds = HOP;
  /** It is the being of the person who watches. */
  mine = false;
  /** It sits in a boat (fleet.ts): it glides instead of hopping, and doesn't turn to the viewer. */
  afloat = false;
  get turned(): number {
    return this.facing;
  }
  set turned(to: number) {
    this.facing = this.heading = to;
  }
  /** In a shelter: which way is out of it. */
  out: number | null = null;
  /** It shoots there with its bow: for how long already, and what happens once the arrow flies. */
  private shot?: { at: Spot; t: number; loose?: () => void };
  shoot(at: Spot, loose: () => void): void {
    this.shot?.loose?.();
    this.shot = { at, t: 0, loose };
  }
  /** It reads or writes in its notebook: for how long already. */
  private notes?: { how: Notes; t: number };
  /** Not if it has its hands full or is on its way. */
  note(how: Notes): void {
    const free = this.creature.doing === "standing" && !this.to && !this.path.length && !this.creature.angling && !this.creature.burns && !this.shot;
    if (free) this.notes = { how, t: 0 };
  }
  private scribe(dt: number): void {
    if (!this.notes) return;
    this.notes.t += dt;
    const goes = this.creature.doing === "standing" && !this.to && !this.path.length && !this.creature.burns && !this.shot;
    this.creature.notes = goes ? noting(this.notes.how, this.notes.t) : null;
    if (!this.creature.notes) this.notes = undefined;
  }
  private aim(dt: number): void {
    if (!this.shot) return;
    this.shot.t += dt;
    if (this.shot.t >= SHOT.loose) this.shot.loose?.(), (this.shot.loose = undefined);
    this.creature.aims = this.creature.doing === "standing" ? held(this.shot.t) : null;
    if (!this.creature.aims) return void (this.shot = undefined);
    const [x, y] = [this.shot.at[0] - this.at[0], this.shot.at[1] - this.at[1]];
    if (Math.hypot(x, y) > 0.1) this.heading = Math.atan2(x, y);
  }
  /** The one it teaches, or learns from: they face each other. */
  other?: Spot;
  /** It explains something. */
  explains = false;
  /** The water it fishes in: it looks there, whoever talks to it. */
  water?: Spot;
  private facing = Math.random() * Math.PI * 2;
  private heading = this.facing;
  private still = 9; // seconds since the last hop
  private seen?: number; // where the viewer was a moment ago
  private size = 0;
  private goal = 1;

  constructor(x: number, y: number, name = "") {
    this.creature = new Creature(name);
    this.at = this.from = [x, y];
  }

  /** Seconds between two of its steps, and since the last one. */
  private beat = 0.25;
  private waited = 0;
  /** Where the simulation has it now. */
  step(x: number, y: number): void {
    const last = this.path.at(-1) ?? this.to ?? this.at;
    const far = Math.max(Math.abs(x - last[0]), Math.abs(y - last[1]));
    if (far < 0.5) return;
    if (far > TOO_FAR || this.path.length > LOST) {
      this.path.length = 0;
      this.to = undefined;
      this.at = [x, y];
      this.size = 0;
    } else this.path.push([x, y]);
    if (this.waited < (this.afloat ? 4 : 1)) this.beat += (this.waited - this.beat) * 0.4; // not if it has only just set off
    this.waited = 0;
  }

  /** Turns to a place, unless it is on its way. */
  look([x, y]: Spot): void {
    if (this.afloat || this.water || this.to || this.path.length || this.creature.doing !== "standing") return;
    if (Math.hypot(x - this.at[0], y - this.at[1]) > 0.1) this.heading = Math.atan2(x - this.at[0], y - this.at[1]);
  }

  /** Turns towards the viewer until it looks past by no more than `past`, so that one sees its face. */
  private show(viewer: number, past: number): void {
    const away = turnTo(this.heading, viewer);
    if (Math.abs(away) > past) this.heading += Math.sign(away) * (Math.abs(away) - past);
  }
  private fallen = false;
  /** What it did last while it lived, and whether it still looks like that because nobody would see it fall yet. */
  lately: Doing = "standing";
  dying = false;
  /** For how many seconds trees still give way in front of it, dead as it is. */
  mourned = 0;
  /** Dead: the share of the time it lies there that has passed, and the tick it was first seen dead. */
  lain = 0;
  died?: number;
  /** How strongly it burns, 0 to 1, and for how long still at least. */
  flames = 0;
  readonly own = Math.random();
  private on = false;
  private shows = 0;
  burn(how: Burns): void {
    if (how && !this.on) this.shows = BURNS;
    this.on = how !== "";
    if (how) this.creature.burns = how;
  }
  private flicker(dt: number): void {
    this.shows = this.creature.doing === "dead" ? 0 : Math.max(0, this.shows - dt);
    const burning = this.on || this.shows > 0;
    if (!burning) this.creature.burns = "";
    this.flames = flare(this.flames, burning, dt);
  }

  /** Undefined for people, who need none. */
  energy?: number;

  /** About to be born: seconds since it popped up, less than 0 before. */
  private popped?: number;
  /** How high it jumps as it does. */
  lift = 0;
  comes(after: number): void {
    this.popped = -after;
  }
  /** Not there yet. */
  get awaited(): boolean {
    return this.popped !== undefined && this.popped <= 0;
  }

  /** On its way out of the world: how many seconds it takes, and how many have passed. */
  private whirled?: { s: number; seconds: number };
  /** Goes away in a whirl, instead of only shrinking. */
  whirl(seconds: number): void {
    this.whirled = { s: 0, seconds };
    this.path.length = 0;
    this.to = undefined;
    this.creature.hopping = null;
  }
  get whirls(): boolean {
    return this.whirled !== undefined;
  }
  /** It is among those who are sent: if it was leaving, it has come back. */
  stay(): void {
    if (this.whirled) [this.whirled, this.size] = [undefined, 0];
    this.goal = 1;
  }

  leave(): void {
    this.popped = undefined;
    this.lift = 0;
    this.goal = 0;
  }
  get gone(): boolean {
    return this.whirled ? this.whirled.s >= this.whirled.seconds : this.goal === 0 && this.size < 0.02;
  }
  get place(): Spot {
    return this.at;
  }

  /** `viewer`: which way the viewer is. Whoever is at rest turns with that at once, so that one sees the same side of it all the time. */
  update(t: number, dt: number, viewer: number): void {
    const seen = this.seen ?? viewer;
    this.seen = viewer;
    this.waited += dt;
    if (!this.to && this.path.length) {
      const { cells, seconds } = this.afloat && this.path.length < 9 ? { cells: 1, seconds: glide(this.beat, this.path.length) } : this.creature.burns && this.path.length < 9 ? { cells: 1, seconds: stride(this.beat, this.path.length) } : (this.mine ? keepUp : pace)(this.path.length);
      this.to = this.path.splice(0, cells).at(-1)!;
      this.from = this.at;
      this.seconds = seconds;
      this.heading = Math.atan2(this.to[0] - this.from[0], this.to[1] - this.from[1]);
      this.progress %= 1; // what was left of the last hop, so that a row of them keeps its beat
    }
    if (this.to) {
      this.progress += dt / this.seconds;
      const along = this.afloat ? Math.min(1, this.progress) : (this.creature.burns ? run : hop)(Math.min(1, this.progress)).along;
      this.at = [MathUtils.lerp(this.from[0], this.to[0], along), MathUtils.lerp(this.from[1], this.to[1], along)];
      this.creature.hopping = this.afloat ? null : Math.min(1, this.progress);
      this.still = 0;
      if (this.progress >= 1) {
        this.at = this.to;
        this.to = undefined;
        if (!this.path.length) [this.creature.hopping, this.progress] = [null, 0];
      }
    } else if (this.creature.doing === "dead" || this.afloat) this.still += dt;
    else if (this.out !== null) {
      this.heading = endOf(this.out, viewer);
      this.facing += this.heading - endOf(this.out, seen);
    } else if (this.water) this.heading = Math.atan2(this.water[0] - this.at[0], this.water[1] - this.at[1]);
    else {
      this.heading += viewer - seen;
      this.facing += viewer - seen;
      // Whoever reads or writes turns so that one sees the book.
      this.still += dt;
      if (this.other && this.creature.doing === "standing" && Math.hypot(this.other[0] - this.at[0], this.other[1] - this.at[1]) > 0.1) {
        // Towards each other, but so that one still sees their faces.
        const to = Math.atan2(this.other[0] - this.at[0], this.other[1] - this.at[1]);
        this.heading = to + turnTo(to, viewer) * 0.4;
      } else if (this.still > 1.2 && this.creature.doing === "standing") this.show(viewer, 0.9);
      if (this.notes) this.show(viewer, 0.6);
    }
    // As it falls, once; after that it lies there however one turns the world.
    if (this.creature.doing === "dead" && !this.fallen) this.show(viewer, 0.25);
    this.fallen = this.creature.doing === "dead";
    this.mourned = Math.max(0, this.mourned - dt);
    this.aim(dt);
    this.scribe(dt);
    const goal = this.fallen ? bared(this.lain) : 0;
    const now = this.creature.bared;
    // At once if it only just came into view, or lives.
    this.creature.bared = !this.fallen || this.size < 0.05 ? goal : MathUtils.clamp(goal, now - dt / CRUMBLES, now + dt / CRUMBLES);
    this.facing += turnTo(this.facing, this.heading) * (1 - Math.exp(-dt * (this.creature.burns ? 7 : this.afloat ? 3.5 : this.to || this.shot ? 14 : 4)));
    if (this.popped === undefined) this.size += (this.goal - this.size) * (1 - Math.exp(-dt * 7));
    else {
      const { size, up, done } = pop((this.popped += dt));
      [this.size, this.lift] = [size, up];
      if (done) [this.popped, this.size, this.lift] = [undefined, 1, 0];
    }
    this.flicker(dt);
    this.temper.pass(dt);
    this.creature.mood = this.creature.burns ? "scared" : this.explains && this.temper.mood === "calm" ? "talking" : this.temper.mood;
    this.creature.group.rotation.y = this.facing;
    this.creature.group.scale.setScalar(Math.max(0.001, this.size));
    if (this.whirled) {
      const { turn, wide, tall } = whirl((this.whirled.s += dt) / this.whirled.seconds);
      this.creature.group.rotation.y += turn;
      this.creature.group.scale.set(Math.max(0.001, wide), Math.max(0.001, tall), Math.max(0.001, wide));
    }
    this.creature.update(t);
  }
}

/** What one sees of its age and its genes. */
export function lifeOf({ grown, old, build, look }: Being): Life {
  if (!look) return { grown, old, build };
  const [top, waist, corner, slender, hue, light] = look;
  return { grown, old, build, shape: { top, waist, corner, slender, crooked: 0 }, coat: { hue, light } };
}

/** What a being carries, as far as there is a shape for it. */
export function load(b: Being): Load {
  const { wood: pieces, spears, axe, pickaxe, bow, arrows, stone, food, pot } = b.carries ?? {};
  return { wood: pieces, spears, ...(axe ? { axe } : {}), ...(pickaxe ? { pickaxe } : {}), ...(bow ? { bow } : {}), ...(arrows ? { arrows } : {}), ...(stone ? { stone } : {}), ...(pot ? { pot } : {}), ...(b.alive && b.state === "fishing" ? { rod: true } : {}), food: FOODS.find((f) => f === food) };
}

export class Crowd {
  private readonly walkers = new Map<string, Walker>();
  private readonly spot = new Vector3();
  private readonly colours = new Map<string, string>();

  private readonly throws = new Throws(spear(), wood);
  private readonly arrows = new Throws(arrow(), wood, ARROW, 0.9);
  /** Births and deaths. */
  readonly passages = new Passages();
  /** Those on fire. */
  readonly ablaze = new Ablaze();
  /** Who teaches whom. */
  readonly school = new School();
  /** How many have come into this world so far. */
  private arrived = 0;
  /** Those who are born but not yet among those who are sent: seconds until they are to be seen. */
  private readonly expected = new Map<string, number>();
  /** The first sparks of a birth, somebody pops up, or lets go: to be heard. */
  onPassage?: (kind: "begins" | "born" | "died" | "leaves", id: string, at: Vector3) => void;
  /** From a cell of the world to one of the piece that is shown. */
  local = (x: number, y: number): Spot => [x, y];

  constructor(
    private readonly stage: Stage,
    private readonly made: Made,
  ) {
    stage.add(this.throws.group);
    stage.add(this.arrows.group);
    stage.add(this.passages.group);
    stage.add(this.ablaze.group);
    stage.add(this.school.group);
  }

  /** A spear is in the air; until it lands it doesn't lie on the ground yet. */
  get throwing(): boolean {
    return this.throws.busy;
  }

  /** Everybody as the simulation has them now. */
  set(beings: Being[], view: View, world: { width: number; height: number }, tick = 0): void {
    const here = new Set<string>();
    this.local = (x, y) => [MathUtils.euclideanModulo(x - view.x, world.width) + 0.5, MathUtils.euclideanModulo(y - view.y, world.height) + 0.5];
    for (const b of beings) {
      const [x, y] = this.local(b.x, b.y);
      if (x > view.w || y > view.h) continue; // outside the piece that is shown
      here.add(b.id);
      let w = this.walkers.get(b.id);
      if (!w) {
        this.walkers.set(b.id, (w = new Walker(x, y, b.id)));
        w.mine = !!b.human;
        this.stage.add(w.creature.group);
        const after = this.expected.get(b.id);
        if (after !== undefined) w.comes(after), this.expected.delete(b.id);
        // The first ones of a new world.
        const first = b.alive ? this.stage.comes(this.arrived++) : null;
        if (first !== null) {
          const { creature } = w;
          w.comes(first);
          this.passages.arrival(this.stage.place(x, y, new Vector3()), () => creature.coat, first);
        }
        w.creature.bald = !b.alive && this.passages.strength > 0; // nobody saw it
      }
      w.stay();
      if (b.alive) w.creature.bald = false;
      w.step(x, y);
      if (b.alive) w.lately = b.state === "sleeping" ? "sleeping" : "standing";
      w.creature.doing = b.alive || w.dying ? w.lately : "dead";
      w.water = b.alive && b.fishes ? this.local(...b.fishes) : undefined;
      w.died = b.alive ? undefined : (w.died ?? tick);
      w.lain = b.alive ? 0 : (b.lain ?? (tick - w.died!) / LIES);
      w.creature.carry(load(b));
      w.creature.life = lifeOf(b);
      if (w.creature.life.coat && !this.colours.has(b.id)) this.colours.set(b.id, `#${coatOf(w.creature.life.coat).getHexString()}`);
      w.temper.starving = b.starving ?? false;
      w.energy = b.energy;
      w.temper.fire = b.fire ?? false;
      w.temper.mind = b.mood ?? "";
      w.creature.calls = !!b.calls && b.alive;
      w.burn((this.ablaze.strength > 0 && b.alive && b.ablaze) || "");
    }
    for (const [id, w] of this.walkers) if (!here.has(id)) w.leave();
    this.school.set(beings);
  }

  /** Faces follow what happens; whoever speaks and whoever listens look at each other. */
  happened(e: Happening): void {
    if (e.kind === "born" || e.kind === "entered") this.born(e);
    if (e.kind === "left") this.left(e);
    this.school.happened(e);
    for (const [id, mood] of feelings(e)) this.walkers.get(id)?.temper.feel(mood);
    const how = e.kind === "wrote" && !e.asleep ? "write" : e.kind === "read" ? "read" : null;
    if (how && e.agent) this.walkers.get(e.agent)?.note(how);
    if (e.shot && e.agent && e.x !== undefined && e.y !== undefined) this.loose(e.agent, this.local(e.x, e.y), !!e.landed);
    if (e.thrown && e.agent && e.x !== undefined && e.y !== undefined) this.fling(e.agent, this.local(e.x, e.y));
    if ((e.kind !== "said" && e.kind !== "called") || !e.agent) return;
    const speaker = this.walkers.get(e.agent);
    if (!speaker) return;
    speaker.temper.speak(Math.min(6, 0.8 + (e.text?.length ?? 0) * 0.04));
    for (const id of e.heard_by ?? []) this.walkers.get(id)?.look(speaker.place);
    const other = this.walkers.get((Array.isArray(e.to) && e.to[0]) || "");
    if (other) speaker.look(other.place);
  }

  /** A child, or the person at the screen, who steps into the world just like that. */
  private born(e: Happening): void {
    if (!e.agent || e.x === undefined || e.y === undefined) return;
    const id = e.agent;
    const at = this.stage.place(...this.local(e.x, e.y), new Vector3());
    const parents = (e.parents ?? []).flatMap((p) => {
      const c = this.walkers.get(p)?.creature;
      return c && c.group.position.distanceTo(at) < TOO_FAR ? [{ at: c.group.position, color: c.coat }] : [];
    });
    // Nobody brings a person: their sparks come from all around, in the colour they will have, but stronger, and in gold.
    const own = this.walkers.get(id)?.creature.coat ?? furOf(id);
    if (e.kind === "entered") for (let k = 0; k < WAYS; k++) {
      const angle = (k / WAYS) * Math.PI * 2;
      parents.push({ at: at.clone().add(this.spot.set(Math.cos(angle) * 1.5, -0.5, Math.sin(angle) * 1.5)), color: k ? own.clone().offsetHSL(0, 0.25, -0.12) : GOLD });
    }
    const between = parents.reduce((mix, p, i) => mix.lerp(p.color, 1 / (i + 1)), furOf(id));
    const after = this.passages.birth({ at, parents, color: () => this.walkers.get(id)?.creature.coat ?? between, onPop: () => this.onPassage?.("born", id, at) });
    if (after === null) return;
    this.onPassage?.("begins", id, at);
    const w = this.walkers.get(id);
    if (w) w.comes(after);
    else this.expected.set(id, after);
  }

  /** In how many seconds a person leaves in a whirl; 0: they only shrink. */
  vortex = 0;
  private left(e: Happening): void {
    const w = this.walkers.get(e.agent ?? "");
    if (!w || w.awaited || this.vortex <= 0) return;
    const at = w.creature.group.position.clone();
    if (!this.passages.leaving({ at, color: w.creature.coat, seconds: this.vortex, grass: this.stage.grassy(...w.place) })) return;
    w.whirl(this.vortex);
    this.onPassage?.("leaves", e.agent!, at);
  }

  /** For how many seconds one still sees somebody behind trees who has just died; after that they lie there unseen. */
  mourns = 6;
  /** Somebody has died. It falls only when what this returns is called: the camera may still be on its way there. */
  dies(e: Happening): () => void {
    const w = this.walkers.get(e.agent ?? "");
    if (!w) return () => {};
    w.dying = true;
    w.creature.doing = w.lately;
    return () => {
      if (!w.dying || this.walkers.get(e.agent!) !== w) return; // another world by now
      w.dying = false;
      w.creature.doing = "dead";
      w.mourned = this.mourns;
      this.died(e);
    };
  }
  private died(e: Happening): void {
    const c = this.walkers.get(e.agent ?? "")?.creature;
    if (!c || this.passages.strength <= 0) return;
    const at = c.group.position.clone();
    const shown = this.passages.death({ at, color: c.coat, leaves: () => (c.doing === "dead" ? c.letGo() : null), onLetGo: () => this.onPassage?.("died", e.agent!, at) });
    if (!shown) c.bald = true;
  }

  /** First it draws its bow, then the arrow flies: to whom it hits, or past them into the ground. */
  private loose(id: string, at: Spot, lands: boolean): void {
    const w = this.walkers.get(id);
    if (!w) return;
    w.shoot(at, () => {
      const from = w.creature.group.position.clone();
      const to = this.stage.place(...at, new Vector3());
      const far = from.distanceTo(to);
      if (far > 24) return; // over the edge of the piece that is shown
      const way = to.clone().sub(from).normalize();
      from.addScaledVector(way, 0.45).y += 0.42 * w.creature.high + 0.1;
      if (lands) to.y += 0.35;
      else to.addScaledVector(way, 0.9).add(new Vector3(way.z, 0, -way.x).multiplyScalar(Math.random() < 0.5 ? 0.7 : -0.7));
      this.arrows.throw(from, to);
    });
  }

  private fling(id: string, [x, y]: Spot): void {
    const w = this.walkers.get(id);
    if (!w) return;
    w.look([x, y]);
    const from = w.creature.group.position.clone();
    from.y += 0.7;
    const to = this.stage.place(x, y, new Vector3());
    to.y += 0.35;
    if (from.distanceTo(to) < 12) this.throws.throw(from, to);
  }

  /** A point just above a creature's head, if it is there and alive. */
  above(id: string, to: Vector3, words = false): Vector3 | null {
    const w = this.walkers.get(id);
    if (!w || w.awaited || w.whirls || w.creature.doing === "dead") return null;
    to.copy(w.creature.group.position).y += 0.27 + 0.93 * w.creature.high + (words ? this.school.room(id) : 0);
    return to;
  }

  /** Where its head ends, or the roof over it. */
  private head(id: string, to: Vector3): Vector3 | null {
    const w = this.walkers.get(id);
    if (!w || w.awaited || w.whirls || w.creature.doing === "dead") return null;
    to.copy(w.creature.group.position).y += Math.max(w.creature.high, w.creature.under?.high ?? 0);
    return to;
  }

  walker(id: string): Walker | undefined {
    return this.walkers.get(id);
  }
  has(w: Walker): boolean {
    return [...this.walkers.values()].includes(w);
  }

  one(id: string): Creature | undefined {
    return this.walkers.get(id)?.creature;
  }

  /** The creature at a point of the screen, or the nearest one within reach of a finger. The dead only if nobody
   *  living is there. */
  at(x: number, y: number): string | null {
    const reach = Math.max(14, this.stage.cell * 0.55);
    let best: [string, number] | null = null;
    for (const [id, w] of this.walkers) {
      const dead = w.creature.doing === "dead";
      this.spot.copy(w.creature.group.position).y += (dead ? 0.15 : 0.45) * w.creature.high;
      const p = this.stage.onScreen(this.spot);
      const away = p ? Math.hypot(p[0] - x, p[1] - y) : Infinity;
      const rank = away + (dead ? reach : 0);
      if (away < reach && rank < (best?.[1] ?? Infinity)) best = [id, rank];
    }
    return best?.[0] ?? null;
  }

  update(t: number, dt: number): void {
    this.throws.update(dt);
    this.arrows.update(dt);
    this.passages.update(dt, this.stage.grain);
    for (const [id, after] of this.expected) after < -2 ? this.expected.delete(id) : this.expected.set(id, after - dt);
    for (const [id, w] of this.walkers) {
      w.out = this.made.wayOut(...w.place);
      w.creature.under = w.creature.doing === "dead" ? null : this.made.roofOver(...w.place);
      const lesson = this.school.of(id);
      w.other = lesson ? this.walkers.get(lesson.other)?.place : undefined;
      w.explains = !!lesson?.talks;
      const free = w.creature.hopping === null && !w.creature.burns;
      [w.creature.teaches, w.creature.nods] = lesson && free ? [lesson.teaches, lesson.nods] : [0, 0];
      w.update(t, dt, this.stage.viewer);
      const { position } = w.creature.group;
      const deck = this.made.deckAt(...w.place);
      position.copy(this.stage.footing(...w.place, this.spot)).y -= 0.04;
      if (deck !== null) position.y = deck + 0.04;
      position.y += w.lift;
      const { creature: c } = w;
      // Prints where it stands or comes down, none where it is in the air.
      if (deck === null && !w.afloat && !w.lift && (c.hopping === null || c.hopping < 0.3)) this.stage.snow[c.doing === "sleeping" || c.doing === "dead" || c.burns === "rolls" ? "rest" : "step"](...w.place, c.group.rotation.y, c.high);
      const wades = deck === null && !w.afloat && !w.lift;
      this.stage.splashes.hop(w, c.hopping, wades ? this.stage.shallows(...w.place) : null, position.x, position.z, c.group.rotation.y, c.high);
      if (w.gone) this.drop(id, w);
    }
    this.school.update(dt, (id, to) => this.head(id, to), this.stage.viewer, this.stage.cell, this.stage.dark);
    this.stage.snow.lines([...this.walkers.values()].flatMap((w) => (w.water ? (w.creature.hook(new Vector3()) ?? []) : [])));
    const torches = [...this.walkers.values()].filter((w) => w.flames > 0.02).map(({ creature: c, flames, own }) => ({ at: c.group.position, facing: c.group.rotation.y, high: c.high * 0.95, strong: flames, rolled: c.rolled, own }));
    this.ablaze.update(t, dt, torches, this.stage.viewer, this.stage.dark);
  }

  /** Where grass gives way so that one sees their legs, from the middle of the block. */
  get beds(): { x: number; z: number; wide: number }[] {
    if (!legs.long) return [];
    return [...this.walkers.values()].map(({ creature: { group, high } }) => ({ x: group.position.x, z: group.position.z, wide: 0.42 * Math.max(0.75, high) }));
  }

  /** Where the living are, in cells of the block. */
  get places(): (readonly [number, number])[] {
    return [...this.walkers.values()].filter((w) => w.creature.doing !== "dead").map((w) => w.place);
  }

  /** For whatever hides them, or stands in front of them. */
  get bodies(): Body[] {
    return [...this.walkers.values()].map(({ creature: c, mourned }) => ({ shape: c.group, color: c.coat, at: c.group.position, middle: 0.45 * c.high, dead: c.doing === "dead" && !mourned }));
  }

  clear(): void {
    this.colours.clear();
    this.throws.clear();
    this.arrows.clear();
    this.passages.clear();
    this.ablaze.clear();
    this.expected.clear();
    this.school.clear();
    this.arrived = 0;
    for (const [id, w] of this.walkers) this.drop(id, w);
  }

  private drop(id: string, w: Walker): void {
    this.stage.take(w.creature.group);
    w.creature.dispose();
    this.walkers.delete(id);
  }

  /** Of how many it knows the colour. */
  get known(): number {
    return this.colours.size;
  }

  /** The colour of someone's fur, also of those who are gone. */
  colour(id: string): string {
    return this.colours.get(id) ?? `#${furOf(id).getHexString()}`;
  }

  /** The living, in the order of their names. */
  get living(): [string, Walker][] {
    return [...this.walkers].filter(([, w]) => w.creature.doing !== "dead").sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  }
}

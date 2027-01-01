/** The style test: a still piece of world with one creature on it. */

import { Ablaze, type Burns, flare } from "./ablaze";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import type { Told } from "./arise";
import { arrow, held, SHOT } from "./archery";
import { noting, type Notes } from "./notebook";
import { BENCH, Boat, DRAUGHT, SIZE, stroke } from "./boats";
import type { Load } from "./loads";
import { ARROW, endOf } from "./crowd";
import { Throws } from "./throws";
import { Beast, darkness, designs, type Way } from "./beasts";
import { type Pounce, POUNCES } from "./pounce";
import { type Form, type House, type Roof, ROOFS, type Walls, WALLS } from "./houses";
import { KINDS, roofOf, type Shelter, SHELTERS } from "./shelters";
import { PACE, STRIKES, type Way as Blow } from "./strikes";
import { BULK } from "./passer";
import { type Act, dress, forget, Monster, type Pelt, STAG } from "./monster";
import { Block, Veg } from "./block";
import { coatOf, Creature, type Doing, HOP, hop, run, legs, type Life, type Mood } from "./creature";
import { Made, nothing, wood } from "./made";
import { Passages, pop, whirl } from "./passages";
import { press } from "./pressed";
import { type Body, middles, outline } from "./outlines";
import { showBehind } from "./see";
import { BEAN, GENES, type Shape } from "./shape";
import { showers } from "./skies";
import type { Snowing } from "./snow";
import { Stage } from "./stage";
import { type Ending, Floating, glowing, legible, LESSON, Lesson } from "./lessons";
import { TOPICS } from "./topics";
import { CAST, hillside, lake, meadow, paddock, thicket, fields, things } from "./still";
import { Tinder } from "./tinder";

/** Who on the meadow has a child, by their number there, and where; and who dies. */
const BIRTH = { parents: [0, 3], at: [3.9, 11.1] as [number, number] };
const DEATH = 8;
const ROUND = 1.7; // cells: the circle it hops along
const HOP_LENGTH = 0.85;

/** One life from left to right, and in front the ways in which grown ones differ. */
const FAMILY: [string, Life][][] = [
  [["Newborn", { grown: 0 }], ["Child", { grown: 0.35 }], ["Youth", { grown: 0.7 }], ["Grown", {}], ["Old", { old: 0.4 }], ["Very old", { old: 1 }]],
  [["Weak", { build: [0.55, 1, 1] }], ["Strong", { build: [1.7, 1, 1] }], ["Carries little", { build: [1, 0.65, 1] }], ["Carries much", { build: [1, 1.5, 1] }], ["Slow", { build: [1, 1, 0.65] }], ["Fast", { build: [1, 1, 1.5] }]],
];

/** In different colours, for where one can hide. */
/** Who can be put into the shelters. How tall and wide the first two are follows from `stature`. */
/** The scenes on an open meadow. */
const OPEN = ["beasts", "family", "shapes", "voices", "monsters", "shelters", "houses", "lessons"];
export const OCCUPANTS: Record<"tallest" | "widest" | "usual" | "child" | "nobody", { name: string; life: Life | null }> = {
  tallest: { name: "The tallest", life: { build: [3, 1, 1], shape: { ...BEAN, slender: 1 }, coat: { hue: 0.55, light: 0.4 } } },
  widest: { name: "The widest", life: { build: [3, 1, 1], shape: { ...BEAN, slender: -1 }, coat: { hue: 0.75, light: 0.4 } } },
  usual: { name: "An average one", life: { coat: { hue: 0.05, light: 0.5 } } },
  child: { name: "A child", life: { grown: 0.25, coat: { hue: 0.3, light: 0.4 } } },
  nobody: { name: "Nobody", life: null },
};
/** How houses stand on the style page: all kinds of them apart, or some on neighbouring cells. */
export type Stand = "apart" | "pair" | "row" | "corner" | "block";
const PLOT = new MeshBasicMaterial({ color: "#ffffff" });
const HIDERS: [string, Life][] = [0.02, 0.6, 0.13, 0.33, 0.8, 0.5].map((hue, i) => [String(i), { coat: { hue, light: 0.4 }, ...(i === 1 ? { grown: 0.2 } : {}) }]);

const like = (shape: Partial<Shape>): Life => ({ shape: { ...BEAN, ...shape } });
/** Shapes one has a name for, though nobody in the world knows them. */
const SHAPES: [string, Life][] = [
  ["Bean", like({})], ["Pear", like({ top: -0.9, waist: 0.15 })], ["Upside-down pear", like({ top: 0.9 })],
  ["Butternut", like({ top: -0.55, waist: 0.9, slender: 0.5 })], ["Egg", like({ top: -0.45, waist: -0.4, corner: -0.6 })], ["Pumpkin", like({ slender: -1, corner: 0.5, waist: -0.5 })],
];
/** Two founders and their children, by the rules of Tonglands (agents/genome.py) with the values of its config. */
const relatives = (): [string, Life][] => {
  const gene = () => Math.random() * 2 - 1;
  const founder = () => ({ shape: { top: gene(), waist: gene(), corner: gene(), slender: gene(), crooked: 0 }, coat: { hue: Math.random(), light: Math.random() } });
  const [a, b] = [founder(), founder()];
  const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  const weight = (): number => {
    // Beta(0.3, 0.3), as Jöhnk draws it.
    for (;;) {
      const [x, y] = [Math.random() ** (1 / 0.3), Math.random() ** (1 / 0.3)];
      if (x + y > 0 && x + y <= 1) return x / (x + y);
    }
  };
  const mix = (p: number, q: number, low: number) => {
    const v = p + weight() * (q - p) + normal() * 0.08 * (1 - low);
    return Math.max(low, Math.min(1, v < low ? 2 * low - v : v > 1 ? 2 - v : v));
  };
  const child = (): Life => {
    const way = ((b.coat.hue - a.coat.hue + 1.5) % 1) - 0.5; // the shorter one around the circle
    const shape = Object.fromEntries(GENES.map((g) => [g, g === "crooked" ? 0 : mix(a.shape[g], b.shape[g], -1)])) as unknown as Shape;
    return { shape, coat: { hue: (a.coat.hue + weight() * way + normal() * 0.08 + 2) % 1, light: mix(a.coat.light, b.coat.light, 0) } };
  };
  return [["Parent", a], ["Child", child()], ["Child", child()], ["Child", child()], ["Child", child()], ["Parent", b]];
};

/** What one sees at so much of a life, 0 to 1, with the shares from the config of Tonglands. */
export const lifeAt = (share: number): Life => ({ grown: Math.min(1, share / 0.15), old: Math.max(0, (share - 0.7) / 0.3) });

/** How many cells one sees from top to bottom when the monster is shown from further off. */
const LAIR = 14;

export class Demo {
  readonly stage: Stage;
  private readonly creature = new Creature("A1");
  private home: [number, number] = [0, 0];
  private readonly spot = new Vector3();
  private hops = false;
  /** It is to be a skeleton. */
  private bony = false;
  readonly made = new Made();
  private landed = -1;
  /** The others on the made-up meadow. */
  private readonly cast = CAST.slice(1).map((a, i) => ({ ...a, creature: new Creature(`A${i + 2}`) }));
  private block?: Block;
  private still = false;
  private readonly state = { kept: 1, wood: 4, wet: 0 };
  private readonly weather = { on: true, rain: 0.4, wind: 1, soft: true };
  /** How far the wind has carried the rain, and how far it had when the map was made: a whole number of cells. */
  private readonly carried = [0, 0];
  private mapped = [NaN, NaN];

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.stage.steady(0); // here one judges the look: always all of it
    this.stage.add(this.creature.group);
    this.stage.add(this.made.group);
    this.stage.built = () => this.made.large;
    this.stage.add(this.passages.group);
    this.stage.add(this.ablaze.group);
    this.stage.pickable = (x, y) => this.under(x, y) !== null;
    this.stage.onPick = (x, y) => {
      const who = this.under(x, y);
      if (who) this.speak(who.label);
    };
    this.stage.onFrame = (t, dt) => {
      this.drift(dt);
      this.burn(dt);
      if (this.bony) this.creature.bared = Math.min(1, this.creature.bared + dt / 5);
      this.frame(t);
      this.settle();
      this.pass(t, dt);
      this.smoulder(t, dt);
    };
  }

  /** Winter: snow on the ground, whether more of it falls, and ice. */
  winter(how: Snowing, falls: boolean, leaves: number, autumn: boolean, year: number): void {
    this.stage.setSnow(how);
    this.stage.setYear(year);
    this.stage.snow.falling = falls ? 1 : 0;
    const other = this.season.leaves !== leaves || this.season.autumn !== autumn;
    this.season = { falls, leaves, autumn };
    if (this.block && other) this.stage.renew((this.block = this.dressed(this.block)), true);
    this.cool();
    this.thaw();
  }
  private season = { falls: false, leaves: 1, autumn: false };
  private dressed(b: Block): Block {
    const { leaves, autumn } = this.season;
    const to = b.with({ leaves: new Uint8Array(b.w * b.h).fill(Math.round(leaves * 255)), snow: new Uint8Array(b.w * b.h).fill(255), ice: new Uint8Array(b.w * b.h).fill(255) });
    to.autumn = autumn;
    return to;
  }
  private cool(): void {
    if (this.block) this.stage.cool(this.block, () => this.season.falls);
  }
  /** All tracks are gone. */
  sweep(): void {
    this.stage.snow.clear();
    this.thaw();
  }
  /** Fires and shelters keep the ground around them free. */
  private thaw(): void {
    const b = this.block;
    if (b) this.stage.snow.free(this.still ? this.made.burning.map(({ at, strong }) => ({ x: at.x + b.w / 2, y: at.z + b.h / 2, strong })) : [], this.still ? things(this.state.kept, this.state.wood, this.state.wet).shelters : []);
  }
  /** Stands on the snow, and treads it down. */
  private treads(c: Creature, x: number, y: number): void {
    const { snow } = this.stage;
    c.group.position.y += snow.underfoot(x, y);
    if (c.doing === "sleeping" || c.doing === "dead" || c.burns) snow.roll(x, y, 0.32 * c.high);
    else snow.step(x, y, c.group.rotation.y, c.high);
  }

  /** Births and deaths. */
  readonly passages = new Passages();
  /** Somebody is born or dies: it is to be heard. `x`: where on the screen. */
  onPassage?: (kind: "begins" | "born" | "died" | "leaves", name: string, life: Life, x: number | null) => void;
  /** The one in front is on fire. */
  readonly ablaze = new Ablaze();
  private flames = 0;
  setFire(how: Burns): void {
    if (how && !this.creature.burns) this.onSpeak?.("Momo", this.creature.life, this.stage.onScreen(this.creature.group.position.clone())?.[0] ?? null, true);
    [this.creature.burns, this.hops] = [how, how === "panics"];
    this.creature.doing = "standing";
    this.creature.mood = how ? "scared" : "calm";
    this.creature.carry(how || !this.still ? {} : (CAST[0].load ?? {})); // or its arms would be full
  }
  private smoulder(t: number, dt: number): void {
    const c = this.creature;
    this.flames = flare(this.flames, c.burns !== "", dt);
    this.ablaze.update(t, dt, [{ at: c.group.position, facing: c.group.rotation.y, high: c.high * 0.95, strong: this.flames, rolled: c.rolled, own: 0.3 }], this.stage.viewer, this.stage.dark);
  }

  private child?: { creature: Creature; at: [number, number]; s: number };
  private readonly dying = new Map<Creature, number>();

  /** What is shown comes into being anew. */
  rise(seconds: number, wiggle: number, told?: Told): void {
    this.passages.clear();
    this.stage.whole();
    this.stage.rise(seconds, wiggle, told);
    this.settlers.forEach(({ creature }, i) => this.passages.arrival(creature.group.position.clone(), () => creature.coat, this.stage.comes(i) ?? 0));
  }
  private get settlers(): { creature: Creature }[] {
    return [...(this.creature.group.visible ? [{ creature: this.creature }] : []), ...(this.still ? this.cast : []), ...this.family];
  }
  /** In a new world they aren't there at once. */
  private settle(): void {
    this.settlers.forEach(({ creature: { group } }, i) => {
      const { size, up } = this.stage.popped(i);
      group.scale.setScalar(Math.max(0.001, size));
      group.position.y += up;
    });
    this.made.group.scale.y = Math.max(0.001, this.stage.popped(0).size);
  }

  /** Two on the meadow have a child, which stays for a while. */
  bear(): void {
    if (!this.still || this.child) return;
    const [a, b] = BIRTH.parents.map((i) => (i ? this.cast[i - 1].creature : this.creature));
    const creature = new Creature();
    creature.life = { grown: 0, coat: { hue: Math.random(), light: Math.random() } };
    creature.mood = "happy";
    creature.group.scale.setScalar(0.001);
    creature.update(this.last);
    this.stage.add(creature.group);
    const at = this.stage.place(...BIRTH.at, new Vector3());
    const tell = (kind: "begins" | "born") => this.onPassage?.(kind, "Sprout", creature.life, this.stage.onScreen(at)?.[0] ?? null);
    const after = this.passages.birth({ at, parents: [a, b].map((c) => ({ at: c.group.position, color: c.coat })), color: () => creature.coat, onPop: () => tell("born") });
    if (after !== null) tell("begins");
    this.child = { creature, at: BIRTH.at, s: -(after ?? 0) };
  }

  /** One of them dies, and stands there again after a while. */
  bury(): void {
    const { creature } = this.cast[DEATH - 1];
    if (!this.still || this.dying.has(creature)) return;
    creature.doing = "dead";
    creature.carry({});
    this.dying.set(creature, 7.5);
    const at = creature.group.position.clone();
    this.passages.death({ at, color: creature.coat, leaves: () => creature.letGo(), onLetGo: () => this.onPassage?.("died", "Moffli", creature.life, this.stage.onScreen(at)?.[0] ?? null) });
  }

  /** The one in front leaves the world in a whirl, and is back after a while. */
  vanish(seconds: number): void {
    const { creature: c } = this;
    if (this.gone || !c.group.visible) return;
    this.gone = { s: 0, seconds };
    const at = c.group.position.clone();
    this.passages.leaving({ at, color: c.coat, seconds, grass: this.stage.grassy(...this.home) });
    this.onPassage?.("leaves", "Momo", c.life, this.stage.onScreen(at)?.[0] ?? null);
  }
  private gone?: { s: number; seconds: number };

  private pass(t: number, dt: number): void {
    this.passages.update(dt, this.stage.grain);
    if (this.gone) {
      const { group } = this.creature;
      const s = (this.gone.s += dt);
      const back = pop(s - this.gone.seconds - 1.6);
      const { turn, wide, tall } = whirl(s / this.gone.seconds);
      group.rotation.y += turn;
      group.position.y += back.up;
      group.scale.set(Math.max(0.001, wide + back.size), Math.max(0.001, tall + back.size), Math.max(0.001, wide + back.size));
      if (back.done) group.scale.setScalar(1), (this.gone = undefined);
    }
    for (const [c, left] of this.dying) {
      if (left > dt) this.dying.set(c, left - dt);
      else this.dying.delete(c), Object.assign(c, { doing: "standing", bald: false }), c.carry(CAST[DEATH].load ?? {});
    }
    if (!this.child) return;
    const { creature, at } = this.child;
    const s = (this.child.s += dt);
    const { size, up } = pop(s);
    const goes = 1 - Math.min(1, Math.max(0, (s - 6) * 3));
    creature.group.position.copy(this.stage.place(...at, this.spot)).y += up - 0.04;
    creature.group.rotation.y = this.stage.viewer - 0.1;
    creature.group.scale.setScalar(Math.max(0.001, size * goes));
    creature.update(t);
    if (goes > 0) return;
    this.stage.take(creature.group);
    creature.dispose();
    this.child = undefined;
  }

  async show(name: string): Promise<void> {
    const still = name === "things";
    const open = OPEN.includes(name);
    const block = this.dressed(still ? meadow() : open ? paddock() : name === "rock" ? hillside() : name === "lake" || name === "boats" ? lake() : name === "wading" ? lake(0.035, 0.1) : name === "hidden" ? thicket() : name === "grain" ? fields() : await Block.load(name));
    this.still = still;
    this.passages.clear();
    this.dying.clear();
    this.gone = undefined;
    if (this.child) this.child.s = 99, this.pass(0, 0);
    this.block = block;
    this.tinder = undefined;
    this.name = name;
    this.home = still ? [CAST[0].x, CAST[0].y] : name === "beasts" ? this.spread(2.5, 0.35) : name === "monsters" ? this.spread(2.5, 2.4) : name === "shelters" ? this.spread(1.5, 2) : name === "houses" ? this.spread(2.5, 4) : name === "family" || name === "shapes" || name === "voices" ? this.spread(2.5, 3.3) : name === "lessons" ? this.spread(2.5, -1) : name === "boats" ? [47, 28] : name === "wading" ? [45, 31] : name === "rock" ? [11.5, 10.5] : name === "hidden" ? this.spread(2.5, 0.6) : name === "grain" ? [13.5, 13.5] : clearing(block);
    this.stage.show(block);
    this.cool();
    this.creature.carry((still && CAST[0].load) || {});
    this.creature.group.visible = name !== "voices" && name !== "grain"; // only those with a name have a voice
    for (const { creature, doing, mood, load, life, calls } of this.cast) {
      this.stage.take(creature.group);
      if (!still) continue;
      this.stage.add(creature.group);
      [creature.doing, creature.mood, creature.bald] = [doing ?? "standing", mood ?? "calm", false];
      creature.carry(load ?? {});
      creature.calls = calls ?? false;
      creature.life = life ?? {};
    }
    this.keep({});
    this.sky({});
    this.stage.whole();
    this.herd(name === "beasts");
    this.lair(name === "monsters");
    this.lodge();
    this.launch();
    this.school();
    if (name === "shelters") this.stage.closer(9);
    if (name === "houses") this.stage.closer(16.5);
    if (name === "grain") this.stage.closer(20), this.stage.lookAt(14.4, 11.6);
    if (name === "lessons") this.stage.closer(12), this.stage.lookAt(...this.home);
    if (name === "boats") this.stage.closer(9), this.stage.lookAt(...this.home);
    if (name === "wading") this.stage.closer(7), this.stage.lookAt(...this.home);
    if (name === "monsters") this.face(true);
    this.gather(name === "family" ? FAMILY : name === "shapes" ? [SHAPES, relatives()] : name === "voices" ? this.speakers() : name === "hidden" ? [HIDERS] : []);
  }

  /** Deer in the row at the back, wolves in the one in front. */
  readonly beasts: { beast: Beast; label: string; at: [number, number] }[] = [];
  rolling = false;
  /** What they do when they don't roll. */
  way: Way = "awake";
  /** The Snarls attack the Mellows; how, or in turns if it is null. */
  attack = false;
  pounce: Pounce | null = null;
  /** Where a label belongs on the screen, or null if it is out of sight. */
  onLabels?: (labels: { text: string; at: [number, number] | null }[]) => void;

  /** A place in the paddock as one sees it at first: the how manieth from the left, and how far to the front. */
  private spread(n: number, front: number): [number, number] {
    const across = (n - 2.5) * 2.15;
    return [10 + (across + front) / Math.SQRT2, 10 + (-across + front) / Math.SQRT2];
  }

  private herd(there: boolean): void {
    for (const { beast } of this.beasts.splice(0)) {
      this.stage.take(beast.group);
      beast.dispose();
    }
    if (there) {
      const { deer, wolves } = designs();
      [deer, wolves].forEach((row, r) => row.forEach((d, i) => this.beasts.push({ beast: new Beast(d), label: `${r ? "Snarl" : "Mellow"} ${i + 1}: ${d.name}`, at: this.spread(i, r ? 2 : -1.6) })));
      for (const { beast } of this.beasts) this.stage.add(beast.group);
      this.stage.closer(11.5);
    }
    this.onLabels?.([]);
  }

  /** The monster, where it stands, and what it does. */
  private monster?: Monster;
  private den: [number, number] = [0, 0];
  act: Act = "standing";
  /** How it strikes, and how fast. */
  blow: Blow = "slam";
  pace = PACE;
  /** One hears it roar, or no longer. */
  onRoar?: (roars: boolean) => void;
  bulk = BULK;
  pelt: Pelt = "tufts";
  /** How many times as many tufts it has as meant, and how much longer and thicker these are. */
  readonly coarse = { many: 1, long: 1, thick: 1 };
  private lair(there: boolean): void {
    const old = this.monster;
    if (old) {
      this.onRoar?.(false);
      this.stage.take(old.group);
      old.dispose();
      forget(old.look);
      this.monster = undefined;
    }
    if (!there) return;
    dress(this.pelt);
    const { many, long, thick } = this.coarse;
    const { hair } = STAG;
    this.monster = new Monster({ ...STAG, hair: { ...hair, many: hair.many * many, long: hair.long * long, thick: hair.thick * thick } });
    this.monster.onRoar = () => this.onRoar?.(true);
    this.monster.onHush = () => this.onRoar?.(false);
    this.den = this.spread(2.5, -0.4);
    this.stage.add(this.monster.group);
  }

  /** Other tufts. It stays where it is, and so does whoever is close to it. */
  comb(change: Partial<Demo["coarse"]>): void {
    const [before, close] = [this.monster?.group, this.stage.closeUp];
    Object.assign(this.coarse, change);
    this.lair(true);
    const now = this.monster!.group;
    if (before) now.rotation.copy(before.rotation), now.position.copy(before.position), Object.assign(now.userData, before.userData);
    if (close) this.stage.follow(now);
  }

  /** Goes close to it, or shows it from further off. */
  face(close: boolean): void {
    if (close && this.monster) return this.stage.follow(this.monster.group);
    this.stage.whole();
    this.stage.closer(LAIR);
  }

  private prowl(monster: Monster, t: number): void {
    const dt = Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    const g = monster.group;
    const walks = this.act === "walking";
    const round = 1.6;
    const near = (rate: number) => 1 - Math.exp(-dt * rate);
    monster.speed += ((walks ? 0.95 : 0) - monster.speed) * near(4);
    const a = (g.userData.way = (g.userData.way ?? 0) + (monster.speed * dt) / round);
    const off = (g.userData.off = (g.userData.off ?? 0) + ((walks ? round : 0) - (g.userData.off ?? 0)) * near(1.5));
    g.position.copy(this.stage.place(this.den[0] + Math.sin(a) * off, this.den[1] + Math.cos(a) * off, this.spot));
    const facing = walks ? a + Math.PI / 2 : this.stage.viewer + 0.3;
    g.rotation.y += Math.atan2(Math.sin(facing - g.rotation.y), Math.cos(facing - g.rotation.y)) * near(5);
    [monster.act, monster.size, monster.strike, monster.pace] = [this.act, this.bulk, STRIKES[this.blow], this.pace];
    monster.update(t, dt);
    darkness.value = this.stage.dark;
  }

  readonly family: { creature: Creature; label: string; at: [number, number] }[] = [];
  private gather(rows: [string, Life][][]): void {
    for (const { creature } of this.family.splice(0)) {
      this.stage.take(creature.group);
      creature.dispose();
    }
    if (!rows.length) return;
    // All of one colour: what differs is only what the labels say.
    rows.forEach((row, r) => row.forEach(([label, life], i) => this.family.push({ creature: Object.assign(new Creature(), { life }), label, at: this.spread(i, this.name === "hidden" ? -0.2 : r ? 0.8 : -2.4) })));
    for (const { creature } of this.family) this.stage.add(creature.group);
    this.stage.closer(11.5);
  }

  /** Those one can listen to: in front a family, behind them others. */
  private speakers(): [string, Life][][] {
    const names = ["Zuzu", "Bubbo", "Tuffo", "Moffli", "Kurbel", "Wuki"];
    const r = () => Math.random() * 2 - 1;
    const strangers = names.map((n, i): [string, Life] => [n, {
      shape: { top: r(), waist: r(), corner: r(), slender: r(), crooked: 0 }, coat: { hue: (i / names.length + Math.random() * 0.1) % 1, light: Math.random() },
      build: [0.65 + Math.random() * 0.8, 0.7 + Math.random() * 0.6, 0.7 + Math.random() * 0.6], ...(i === 5 ? { old: 1 } : {}),
    }]);
    const kin = relatives().map(([, life]) => life);
    const home = ["Momo", "Luna", "Fluffo", "Nubo", "Sprout", "Pip"].map((n, i): [string, Life] => [n, { ...kin[i], ...(i === 1 ? { grown: 0.05 } : i === 2 ? { grown: 0.4 } : {}) }]);
    return [strangers, home];
  }

  /** Who stands where one has clicked, on the screen. */
  private under(x: number, y: number): { creature: Creature; label: string } | null {
    if (this.name !== "voices") return null;
    const near = this.family.map((f) => {
      const at = this.stage.onScreen(this.stage.place(...f.at, this.spot).clone().setY(this.spot.y + 0.45));
      return { f, away: at ? Math.hypot(at[0] - x, at[1] - y) : Infinity };
    }).sort((p, q) => p.away - q.away)[0];
    return near && near.away < this.stage.cell * 0.8 ? near.f : null;
  }
  /** Somebody is to speak: it says for how many seconds. `x`: where it stands on the screen. */
  onSpeak?: (name: string, life: Life, x: number | null, calls: boolean) => number;
  private readonly talking = new Map<Creature, number>();
  private time = 0;

  speak(name: string, calls = false): void {
    const who = this.family.find((f) => f.label === name);
    if (!who) return;
    const at = this.stage.onScreen(this.stage.place(...who.at, this.spot).clone());
    const long = this.onSpeak?.(name, who.creature.life, at && at[0], calls) ?? 0;
    if (long && calls) this.waving.set(who.creature, this.time + 4);
    if (long) this.talking.set(who.creature, this.time + long);
  }
  get names(): string[] {
    return this.family.map((f) => f.label);
  }

  /** Two other parents, and their children. */
  reroll(): void {
    const all = relatives();
    this.family.slice(6).forEach((f, i) => (f.creature.life = all[i][1]));
  }

  /** The shape and colour of the creature in front, or of the only one. */
  setShape(shape: Shape, coat: Life["coat"]): void {
    this.creature.life = { ...this.creature.life, shape, coat };
  }

  /** They do what the creature in front of them does. */
  private pose(t: number): void {
    this.time = t;
    const { doing, mood, bared } = this.creature;
    for (const { creature, at } of this.family) {
      const talks = (this.talking.get(creature) ?? 0) > t;
      Object.assign(creature, { doing, mood: talks ? "talking" : mood, bared, calls: (this.waving.get(creature) ?? 0) > t, hopping: this.hops ? (t / HOP) % 1 : null });
      creature.group.position.copy(this.stage.place(...at, this.spot)).y -= 0.04;
      creature.group.rotation.y = this.stage.viewer - 0.2;
      this.treads(creature, ...at);
      creature.update(t);
    }
    if (this.name !== "hidden") this.onLabels?.(this.family.map(({ label, at }) => ({ text: label, at: this.stage.onScreen(this.stage.place(...at, this.spot).clone()) })));
  }

  /** How much of its life the creature in front has behind it, 0 to 1. */
  setAge(share: number): void {
    this.creature.life = { ...this.creature.life, ...lifeAt(share) };
  }

  /** Goes close to one of them, or shows them all. */
  visit(n: number | null): void {
    if (n === null) {
      this.stage.whole();
      this.stage.closer(11.5);
    } else this.stage.follow(this.beasts[n].beast.group);
  }

  /** Each beside a Mellow, a little behind it so that one sees its face: on the right, or on the left if there is another one already. */
  private fight(beast: Beast, n: number, mellows: number, t: number, dt: number): void {
    const [x, y] = this.beasts[n % mellows].at;
    const side = n < mellows ? 1 : -1;
    const [far, right, behind] = [1.05, side * 0.85, 0.62];
    const g = beast.group;
    const at: [number, number] = [x + (right - behind) / Math.SQRT2, y - (right + behind) / Math.SQRT2];
    g.position.copy(this.stage.place(...at, this.spot)).y += this.stage.snow.underfoot(...at);
    g.rotation.y = Math.atan2(x - at[0], y - at[1]);
    [beast.speed, beast.way, beast.prey] = [0, "awake", far - 0.42];
    const kinds = Object.keys(POUNCES) as Pounce[];
    const turn = Math.floor((t + n * 0.7) / 3);
    if (g.userData.turn !== turn) {
      g.userData.turn = turn;
      beast.pounces(this.pounce ?? kinds[(turn + n) % kinds.length]);
    }
    beast.update(t, dt);
  }

  private last = 0;
  private roam(t: number): void {
    const dt = Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    const mellows = this.beasts.findIndex(({ label }) => label.startsWith("Snarl"));
    this.beasts.forEach(({ beast, at }, i) => {
      if (this.attack && !this.rolling && i >= mellows) return this.fight(beast, i - mellows, mellows, t, dt);
      beast.prey = null;
      const round = 0.62;
      // They rest a moment now and then.
      const wants = this.rolling && Math.sin(t * 0.7 + i * 1.3) > -0.55;
      // It brakes where it will come to rest with its face up.
      const go = wants || (beast.speed > 0.1 && Math.abs(beast.untilUp - beast.speed / 6) > beast.speed * dt);
      beast.speed += ((go ? 1.5 : 0) - beast.speed) * (1 - Math.exp(-dt * 6));
      const g = beast.group;
      g.userData.way = (g.userData.way ?? i) + (beast.speed * dt) / round;
      const a = g.userData.way;
      const off = this.rolling ? round : round * Math.min(1, beast.speed);
      g.userData.off = (g.userData.off ?? 0) + (off - (g.userData.off ?? 0)) * (1 - Math.exp(-dt * 3));
      const [x, y] = [at[0] + Math.sin(a) * g.userData.off, at[1] + Math.cos(a) * g.userData.off];
      g.position.copy(this.stage.place(x, y, this.spot)).y += this.stage.snow.underfoot(x, y);
      this.stage.snow.roll(x, y, 0.27);
      const facing = beast.speed > 0.15 ? a + Math.PI / 2 : this.stage.viewer + Math.sin(i * 2.3) * 0.22;
      const turn = Math.atan2(Math.sin(facing - g.rotation.y), Math.cos(facing - g.rotation.y));
      g.rotation.y += turn * (1 - Math.exp(-dt * 8));
      beast.way = this.way;
      beast.update(t, dt);
    });
    darkness.value = this.stage.dark;
    this.onLabels?.(this.beasts.map(({ label, at }, i) => ({ text: label, at: this.attack && i >= mellows ? null : this.stage.onScreen(this.stage.place(at[0], at[1], this.spot).clone()) })));
  }

  /** Rain and the clouds it falls from: over how much of the land, how windy, and whether they end softly at the edge. */
  sky(change: Partial<typeof this.weather>): void {
    const w = Object.assign(this.weather, change);
    const { clouds, wind } = this.stage;
    clouds.edge = w.soft ? 2 : 0;
    wind.set(0.9, 0.35).multiplyScalar(w.wind);
    this.mapped = [NaN, NaN];
    if (w.on) this.drift(0);
    else this.stage.setWeather(null);
  }

  /** Lightning strikes right beside the one in front. */
  strikeHere(): void {
    const [x, y] = [this.home[0] + 1.1, this.home[1] - 0.6];
    this.stage.strike(x, y);
    this.onStrike?.(this.stage.heardFrom(x, y));
  }

  /** Lightning strikes somewhere under a cloud, or anywhere if there is none. */
  strike(): void {
    const b = this.block;
    if (!b) return;
    let [x, y] = [0, 0];
    for (let i = 0; i < 200; i++) {
      [x, y] = [Math.random() * b.w, Math.random() * b.h];
      if (this.stage.clouds.rainAt(x, y) > 0.2) break;
    }
    this.stage.strike(x, y);
    this.onStrike?.(this.stage.heardFrom(x, y));
  }
  onStrike?: (from: { far: number; pan: number }) => void;

  private name = "things";
  private tinder?: Tinder;
  private burnt = 0;

  /** Sets fire to something that burns: at a place, or wherever the wind has the most land before it. */
  ignite(x?: number, y?: number): void {
    const b = this.block;
    if (!b) return;
    this.tinder ??= new Tinder(b);
    const { wind } = this.stage;
    let best: [number, number, number] = [-Infinity, 0, 0];
    for (let j = 1; j < b.h - 1; j++) {
      for (let i = 1; i < b.w - 1; i++) {
        if (b.wet(i, j) || b.veg(i, j) === Veg.NONE || b.built.has(`${i},${j}`)) continue;
        const upwind = -((i - b.w / 2) * wind.x + (j - b.h / 2) * wind.y) / Math.max(0.1, wind.length()) / b.w;
        const wood = b.veg(i, j) === Veg.TREE || b.veg(i, j) === Veg.GRAIN ? 0.25 : 0;
        const score = -Math.abs(upwind - 0.2) + wood + Math.random() * 0.5;
        if (score > best[0]) best = [score, i, j];
      }
    }
    const [i, j] = x === undefined || y === undefined ? best.slice(1) : [x, y];
    for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) if (b.inside(Math.floor(i + dx), Math.floor(j + dy))) this.tinder.light(i + dx, j + dy);
  }

  /** Everything as it was before the fire. */
  async regrow(): Promise<void> {
    this.tinder = undefined;
    const block = this.dressed(this.still ? meadow() : OPEN.includes(this.name) ? paddock() : this.name === "rock" ? hillside() : this.name === "lake" || this.name === "boats" ? lake() : this.name === "wading" ? lake(0.035, 0.1) : this.name === "hidden" ? thicket() : this.name === "grain" ? fields() : await Block.load(this.name));
    this.stage.burn(block);
    this.stage.renew((this.block = block), true);
  }

  private burn(dt: number): void {
    const t = this.tinder;
    if (!t || !this.block) return;
    this.burnt += dt;
    if (this.burnt < 0.12) return;
    this.burnt = 0;
    t.step(this.stage.wind);
    this.stage.burn(t);
    // What has burnt down goes, as soon as there is time to build the land anew.
    if (!this.stage.rested) return;
    const after = t.after(this.block);
    if (after) this.stage.renew((this.block = after));
  }

  private drift(dt: number): void {
    const { on, rain } = this.weather;
    const b = this.block;
    if (!b || !on) return;
    this.carried[0] += this.stage.wind.x * dt;
    this.carried[1] += this.stage.wind.y * dt;
    // A new map only after a whole cell: its points then lie where the old ones were, and nothing jerks.
    const [x, y] = this.carried.map(Math.floor);
    if (x !== this.mapped[0] || y !== this.mapped[1]) {
      this.mapped = [x, y];
      this.stage.setWeather(showers(b.w, b.h, rain, x, y));
    }
    this.stage.clouds.carry(this.carried[0] - x, this.carried[1] - y);
  }

  /** How well what was built is kept, 0 to 1, how many pieces of wood are on the fire, and how wet it is. */
  keep(change: Partial<typeof this.state>): void {
    Object.assign(this.state, change);
    const b = this.block;
    if (!b) return;
    const ground = { heightAt: (x: number, y: number) => this.stage.heightAt(x, y), waterIn: (x: number, y: number) => (b.wet(x, y) ? b.level(x, y) : null) };
    this.huts = this.name === "shelters" ? KINDS.map((kind, i) => ({ kind, at: [9 + (i - 1) * 3, 9 - (i - 1) * 3] as [number, number] })) : this.name === "hidden" ? [{ kind: "straw", at: [14, 7] }] : this.name === "houses" && this.street.stand === "apart" ? [{ kind: "straw", at: [10, 10] }] : []; // among the houses to compare the straw
    this.made.kindOf = (x, y) => this.huts.find(({ at }) => at[0] === x && at[1] === y)?.kind ?? this.hut;
    this.made.set(this.still ? things(this.state.kept, this.state.wood, this.state.wet) : { ...nothing(), shelters: this.huts.map(({ at }) => [...at, this.state.kept]), houses: this.village().map(({ at, house }) => [...at, this.state.kept, house]) }, ground, b.w, b.h);
    this.stake();
    this.thaw();
  }

  /** Houses of every look: the round ones behind, the rectangular ones in front of them. */
  readonly street = { painted: false, round: 1, size: 1, seed: 1, cells: true, stand: "apart" as Stand, join: true, cover: "wood" as Roof, lived: true };
  build(change: Partial<typeof this.street>): void {
    Object.assign(this.street, change);
    this.made.houseSize = this.street.size;
    this.made.connect = this.street.join;
    this.keep({});
    if (change.stand) this.stage.closer(change.stand === "apart" ? 16.5 : 7);
  }
  /** A white line around the cell each house stands on. */
  private readonly plots = new Group();
  private stake(): void {
    this.stage.take(this.plots);
    for (const m of this.plots.children) (m as Mesh).geometry.dispose();
    this.plots.clear();
    if (this.name !== "houses" || !this.street.cells) return;
    for (const { at: [x, y] } of this.village()) {
      for (const [dx, dy, w, d] of [[0.5, 0, 1, 0.03], [0.5, 1, 1, 0.03], [0, 0.5, 0.03, 1], [1, 0.5, 0.03, 1]]) {
        const line = new Mesh(new BoxGeometry(w, 0.02, d), PLOT);
        line.position.copy(this.stage.place(x + dx, y + dy, this.spot));
        this.plots.add(line);
      }
    }
    this.stage.add(this.plots);
  }
  private village(): { house: House; at: [number, number] }[] {
    if (this.name !== "houses") return [];
    const { painted, round, seed, stand, join, cover } = this.street;
    if (stand !== "apart") {
      // Four of them on neighbouring cells, each with other walls and another roof.
      const four: [Form, Walls, Roof][] = [["rect", "stone", "stone"], ["round", "clay", "straw"], ["rect", "clay", "wood"], ["round", "stone", "wood"]];
      const cells = { pair: [[9, 9], [10, 9]], row: [[8, 9], [9, 9], [10, 9], [11, 9]], corner: [[9, 9], [10, 9], [9, 10]], block: [[9, 9], [10, 9], [9, 10], [10, 10]] }[stand];
      // Only those that are covered alike connect.
      return cells.map((at, i) => [...four[i], at] as const).map(([form, walls, roof, at], i) => ({
        house: { form, walls, roof: join ? cover : roof, round, seed: seed * 12 + i, ...(painted && walls === "clay" ? { paint: coatOf({ hue: 0.6 + i * 0.13, light: 0.35 }) } : {}) },
        at: at as [number, number],
      }));
    }
    const kinds: [Walls, Roof][] = [["clay", "straw"], ["stone", "stone"], ["clay", "wood"], ["stone", "straw"], ["clay", "stone"], ["stone", "wood"]];
    return (["round", "rect"] as const).flatMap((form, row) =>
      kinds.map(([walls, roof], i) => {
        const [middle, off] = [row ? 11 : 8, 2 * i - 5];
        return {
          house: { form, walls, roof, round, seed: seed * 12 + row * 6 + i, ...(painted && walls === "clay" ? { paint: coatOf({ hue: 0.09 + (row * 3 + i / 2) / 6, light: 0.35 }) } : {}) },
          at: [middle + off, middle - off] as [number, number],
        };
      }),
    );
  }

  /** The kinds of shelters beside each other, and the one there is among everything else that is made. */
  private huts: { kind: Shelter; at: [number, number] }[] = [];
  hut: Shelter = "leaves";

  /** To try out how large a shelter has to be: who is in it, and the same one beside it in front. The tallest there can be is strong and
   *  slender, the widest strong and short; `ducks`: whether they sit and make themselves small in there. */
  readonly trial = { size: 1, who: "tallest" as keyof typeof OCCUPANTS, asleep: false, ducks: true };
  private lodgers: { creature: Creature; at: [number, number]; inside: boolean }[] = [];
  lodge(change: Partial<typeof this.trial> = {}): void {
    Object.assign(this.trial, change);
    for (const { creature } of this.lodgers.splice(0)) this.stage.take(creature.group), creature.dispose();
    const here = this.name === "shelters";
    this.made.shelterSize = here ? this.trial.size : 1;
    this.keep({});
    if (!here) return;
    const life = OCCUPANTS[this.trial.who].life;
    this.creature.group.visible = false;
    if (!life) return;
    for (const { at, inside } of [...this.huts.map(({ at: [x, y] }) => ({ at: [x + 0.5, y + 0.5] as [number, number], inside: true })), { at: this.home, inside: false }]) {
      const creature = Object.assign(new Creature(), { life });
      this.lodgers.push({ creature, at, inside });
      this.stage.add(creature.group);
    }
  }
  /** In front one teaches another, behind them all there is a model of. */
  readonly teaching = { topic: "houses", ...LESSON };
  private pupils: { creature: Creature; at: [number, number] }[] = [];
  private models: { model: Floating; topic: string; at: [number, number] }[] = [];
  private lesson?: Lesson;
  /** How far it has got, and when the page was last drawn. */
  private taught = { done: 0, t: 0 };
  school(change: Partial<typeof this.teaching> = {}): void {
    Object.assign(this.teaching, change);
    if (this.name === "lessons" && this.pupils.length && !("topic" in change)) return;
    if (this.lesson) this.stage.take(this.lesson.group), this.lesson.dispose(), (this.lesson = undefined);
    if (this.name === "lessons" && this.pupils.length) return void this.begin();
    for (const { creature } of this.pupils.splice(0)) this.stage.take(creature.group), creature.dispose();
    for (const { model } of this.models.splice(0)) this.stage.take(model.mesh), model.dispose();
    if (this.name !== "lessons") return;
    this.creature.group.visible = false;
    this.pupils = [{}, { coat: { hue: 0.45, light: 0.5 } }].map((life, i) => ({ creature: Object.assign(new Creature(), { life }), at: this.spread(i ? 3.1 : 1.9, 3.5) }));
    this.models = TOPICS.map((topic, i) => ({ model: new Floating(topic), topic, at: this.spread(2.5 + ((i % 7) - (i < 14 ? 3 : 2.5)) * 0.78, -0.6 - Math.floor(i / 7) * 2.9) }));
    for (const { creature } of this.pupils) this.stage.add(creature.group);
    for (const { model } of this.models) this.stage.add(model.mesh);
    this.begin();
  }
  private begin(): void {
    this.lesson = new Lesson(this.teaching.topic);
    this.taught.done = 0;
    this.stage.add(this.lesson.group);
  }
  /** It is learned, or broken off. */
  dismiss(how: Ending): void {
    this.lesson?.end(how);
  }
  private instruct(t: number): void {
    const dt = Math.min(0.1, Math.max(0, t - this.taught.t));
    this.taught.t = t;
    const { size, talk } = this.teaching;
    glowing(this.stage.dark);
    const facing = Math.atan2(this.pupils[1].at[0] - this.pupils[0].at[0], this.pupils[1].at[1] - this.pupils[0].at[1]);
    const does = this.lesson!.gestures;
    const heads = this.pupils.map(({ creature, at }, i) => {
      creature.group.position.copy(this.stage.place(...at, this.spot)).y -= 0.04;
      // Towards each other, but so that one still sees their faces.
      const [to, us] = [facing + i * Math.PI, this.stage.viewer];
      creature.group.rotation.y = to + Math.atan2(Math.sin(us - to), Math.cos(us - to)) * 0.4;
      [creature.teaches, creature.nods, creature.mood] = [i ? 0 : does.teaches, i ? does.nods : 0, talk && !i ? "talking" : "calm"];
      creature.update(t);
      return creature.group.position.clone().setY(creature.group.position.y + creature.high);
    });
    this.taught.done = Math.min(1, this.taught.done + dt / 24);
    if (this.taught.done === 1) this.lesson!.end("learned");
    this.lesson!.size = size * legible(this.stage.cell);
    this.lesson!.update(dt, heads[0], heads[1], this.taught.done, this.stage.viewer);
    if (this.lesson!.over) {
      this.stage.take(this.lesson!.group);
      this.lesson!.dispose();
      this.begin();
    }
    this.models.forEach(({ model, at }, i) => {
      model.mesh.position.copy(this.stage.place(...at, this.spot)).y += 0.62 + Math.sin(t * 1.5 + i) * 0.025;
      model.mesh.rotation.y = this.stage.viewer + Math.sin(t * 0.55 + i) * 0.6;
      model.mesh.scale.setScalar(0.62 * size);
    });
    this.onLabels?.(this.models.map(({ topic, at }) => ({ text: topic[0].toUpperCase() + topic.slice(1), at: this.stage.onScreen(this.stage.place(...at, this.spot).clone()) })));
  }

  /** Rowboats at the shore of an island: one lies on land, one floats empty, one is rowed about, and one is laden. */
  readonly regatta = { size: 1, who: "usual" as keyof typeof OCCUPANTS, rows: true };
  private boats: { boat: Boat; land?: boolean; creature?: Creature; round?: [x: number, y: number, r: number, from: number]; at: [number, number]; facing: number }[] = [];
  launch(change: Partial<typeof this.regatta> = {}): void {
    Object.assign(this.regatta, change);
    for (const { boat, creature } of this.boats.splice(0)) {
      this.stage.take(boat.group);
      if (creature) this.stage.take(creature.group), creature.dispose();
    }
    if (this.name !== "boats") return;
    this.creature.group.visible = false;
    const life = OCCUPANTS[this.regatta.who].life;
    const crew = (load: Load, coat?: Life["coat"]) => {
      if (!life) return undefined;
      const creature = Object.assign(new Creature(), { life: coat ? { ...life, coat } : life });
      creature.carry(load);
      return creature;
    };
    this.boats = [
      { boat: new Boat(wood), land: true, at: [46.4, 26.2], facing: 0.9 },
      { boat: new Boat(wood), at: [49.3, 25.4], facing: 2.2 },
      { boat: new Boat(wood), at: [0, 0], facing: 0, round: [49.2, 29.6, 1.5, 0], creature: crew({}) },
      { boat: new Boat(wood), at: [45.4, 30.4], facing: 0.75, creature: crew({ wood: 4, axe: true, food: "berries" }, { hue: 0.45, light: 0.5 }) },
    ];
    for (const { boat, creature } of this.boats) {
      this.stage.add(boat.group);
      if (creature) this.stage.add(creature.group);
    }
  }
  private row(t: number): void {
    const { rows } = this.regatta;
    const size = SIZE * this.regatta.size;
    const b = this.block!;
    for (const it of this.boats) {
      const { boat: { group }, creature, round } = it;
      const phase = rows && creature && round ? t * 2.6 : null;
      let [x, y, facing] = [...it.at, it.facing] as [number, number, number];
      if (round) {
        // A little quicker while the blades are in the water.
        const way = (rows ? (t * 2.6 - 0.35 * Math.sin(2 * t * 2.6) * 0.5) * 0.16 : 0) + round[3];
        [x, y, facing] = [round[0] + Math.cos(way) * round[2], round[1] + Math.sin(way) * round[2], -way];
      }
      const level = (dx: number, dy: number) => (it.land ? this.stage.heightAt(x + dx, y + dy) : (this.stage.waterAt(x + dx, y + dy, t) ?? this.stage.heightAt(x + dx, y + dy)));
      const [ahead, aside] = [[Math.sin(facing), Math.cos(facing)], [Math.cos(facing), -Math.sin(facing)]];
      const tilt = ([dx, dy]: number[], far: number) => Math.atan2(level(dx * far, dy * far) - level(-dx * far, -dy * far), 2 * far);
      const calm = it.land ? 1 : 0.6;
      group.position.set(x - b.w / 2, level(0, 0) - (it.land ? 0.02 : DRAUGHT * size), y - b.h / 2);
      group.rotation.set(-tilt(ahead, 0.4) * calm, facing, tilt(aside, 0.3) * calm + (it.land ? 0.16 : 0));
      group.scale.setScalar(size);
      it.boat.row(creature && !it.land ? (phase ?? Math.PI * 1.5) : null);
      if (!creature) continue;
      group.updateMatrixWorld();
      // With its back to the bow, as one rows: it pulls the handles towards itself.
      creature.rows = phase === null ? 0 : -stroke(phase).turn;
      creature.group.position.set(0, BENCH.y - 0.02, BENCH.z + 0.04).applyMatrix4(group.matrixWorld);
      creature.group.rotation.set(0, facing + Math.PI, 0);
      creature.update(t);
    }
  }

  /** The archer of "What they make" shoots at the grass: how long already, and whether the arrow still has to fly. */
  private readonly arrows = new Throws(arrow(), wood, ARROW, 0.9);
  private shot?: { t: number; loaded: boolean };
  private before = 0;
  shoot(): void {
    if (!this.arrows.group.parent) this.stage.add(this.arrows.group);
    this.shot = { t: 0, loaded: true };
  }
  /** All of them read or write: how long already. */
  private notes?: { how: Notes; t: number };
  note(how: Notes): void {
    this.notes = { how, t: 0 };
  }
  private scribes(dt: number): void {
    if (this.notes) this.notes.t += dt;
    const now = this.notes && this.still ? noting(this.notes.how, this.notes.t) : null;
    for (const a of this.cast) if (!a.load?.rod && a.doing !== "sleeping") a.creature.notes = now;
    this.creature.notes = now;
    if (!now) this.notes = undefined;
  }
  private archery(dt: number): void {
    this.scribes(dt);
    this.arrows.update(dt);
    const archer = this.cast.find((a) => a.load?.bow);
    if (!this.shot || !archer?.to) return;
    this.shot.t += dt;
    archer.creature.aims = this.still ? held(this.shot.t) : null;
    if (this.shot.loaded && this.shot.t >= SHOT.loose) {
      this.shot.loaded = false;
      const from = archer.creature.group.position.clone();
      const to = this.stage.place(...archer.to, new Vector3());
      from.addScaledVector(to.clone().sub(from).normalize(), 0.45).y += 0.5;
      if (this.still) this.arrows.throw(from, to);
    }
    if (!archer.creature.aims) this.shot = undefined;
  }

  /** Which way somebody in a shelter looks, or null if it is in none. */
  private inThere(out: number | null, { doing }: Creature): number | null {
    return out === null || doing === "dead" ? null : endOf(out, this.stage.viewer);
  }
  private lodging(t: number): void {
    const { size, asleep, ducks } = this.trial;
    for (const { creature: c, at, inside } of this.lodgers) {
      c.group.position.copy(this.stage.place(...at, this.spot)).y -= 0.04;
      c.group.rotation.y = this.inThere(inside ? this.made.wayOut(...at) : null, c) ?? this.stage.viewer - 0.25;
      c.doing = inside && asleep ? "sleeping" : "standing";
      c.under = inside && ducks ? roofOf(size) : null;
      c.update(t);
    }
  }

  /** Whoever calls for help: where what it says belongs on the screen. */
  onCalls?: (all: { id: string; at: [number, number] | null }[]) => void;
  /** Until when they do so where one can listen to them. */
  private readonly waving = new Map<Creature, number>();
  private cries(): void {
    const all = [...(this.still ? this.cast.map((c) => ({ id: "Tuffo", c: c.creature })) : []), ...this.family.map((f) => ({ id: f.label, c: f.creature }))].filter(({ c }) => c.calls && !this.stage.rises);
    this.onCalls?.(all.map(({ id, c }) => ({ id, at: this.stage.onScreen(this.spot.copy(c.group.position).setY(c.group.position.y + 0.27 + 0.93 * c.high)) })));
  }

  private frame(t: number): void {
    this.picture(t);
    const bodies = this.bodies();
    showBehind(middles(bodies));
    outline(bodies, this.stage.dark);
    this.cries();
  }

  private picture(t: number): void {
    const c = this.creature;
    const n = t / (c.burns === "panics" ? HOP * 0.55 : HOP); // in panic it runs
    c.hopping = this.hops ? n % 1 : null;
    const wide = c.burns === "panics" ? 1.05 : ROUND;
    const round = this.hops ? ((Math.floor(n) + (c.burns ? run : hop)(n % 1).along) * HOP_LENGTH) / wide : 0;
    const [x, y] = [this.home[0] + Math.sin(round) * wide, this.home[1] + (Math.cos(round) - 1) * wide];
    c.group.position.copy(this.stage.place(x, y, this.spot)).y -= 0.04;
    if (c.group.visible) this.stage.splashes.hop(c, c.hopping, this.stage.shallows(x, y), c.group.position.x, c.group.position.z, round + Math.PI / 2);
    c.group.rotation.y = this.hops ? round + Math.PI / 2 : this.stage.viewer - 0.25;
    // It leaves prints where it comes down, none where it is in the air.
    if (!c.group.visible) this.landed = -1;
    else if (!this.hops || Math.floor(n) !== this.landed || c.burns) this.treads(c, x, y), (this.landed = Math.floor(n));
    else c.group.position.y += this.stage.snow.underfoot(x, y);
    c.update(t);
    if (this.name === "houses") this.made.home(this.street.lived ? this.village().map(({ at: [x, y] }) => [x, y] as const) : []);
    this.made.update(t, this.stage.viewer, this.stage.dark);
    if (this.beasts.length) this.roam(t);
    if (this.monster) this.prowl(this.monster, t);
    if (this.name === "shelters") this.onLabels?.(this.huts.map(({ kind, at }) => ({ text: SHELTERS[kind].name, at: this.stage.onScreen(this.stage.place(at[0] + 1.35, at[1] + 1.35, this.spot).clone()) })));
    this.lodging(t);
    if (this.boats.length) this.row(t);
    if (this.pupils.length) this.instruct(t);
    if (this.name === "houses") this.onLabels?.(this.street.stand !== "apart" ? [] : this.village().map(({ house, at }) => {
      // Above those at the back, below those in front, so that no name lies on a house; beside them where they stand one behind the other.
      const [sin, cos, back] = [Math.sin(this.stage.viewer), Math.cos(this.stage.viewer), house.form === "round"];
      const [x, y, up] = Math.abs(sin - cos) > 1 ? [back ? -1 : 1, back ? -1 : 1, 0.6] : back ? [0, 0, 1.7 + 1.9 * this.street.size] : [sin * 1.13, cos * 1.13, 0];
      const spot = this.stage.place(at[0] + 0.5 + x, at[1] + 0.5 + y, this.spot).clone();
      return { text: `${WALLS[house.walls]}, ${ROOFS[house.roof].toLowerCase()}`, at: this.stage.onScreen(spot.setY(spot.y + up)) };
    }));
    if (this.family.length) this.pose(t);
    if (this.block) {
      const all = this.still ? [c, ...this.cast.map((q) => q.creature)] : [c];
      press(this.block.w, this.block.h, legs.long ? all.map(({ group: { position } }) => ({ x: position.x, z: position.z, wide: 0.42 })).concat(this.boats.filter(({ land }) => land).map(({ boat: { group: { position } } }) => ({ x: position.x, z: position.z, wide: 0.75 }))) : []);
    }
    if (!this.still) return;
    this.archery(Math.max(0, Math.min(0.1, t - this.before)));
    this.before = t;
    for (const { x, y, to, creature } of this.cast) {
      const { position, rotation } = creature.group;
      position.copy(this.stage.place(x, y, this.spot)).y -= 0.04;
      const deck = this.made.deckAt(x, y);
      if (deck !== null) position.y = deck + 0.04;
      else this.treads(creature, x, y);
      const own = this.stage.viewer + Math.sin(x * 5 + y) * 0.5;
      creature.under = this.made.roofOver(x, y);
      rotation.y = this.inThere(this.made.wayOut(x, y), creature) ?? (creature.doing === "sleeping" ? this.stage.viewer - Math.PI / 4 : to ? Math.atan2(to[0] - x, to[1] - y) : own);
      creature.update(t);
    }
    this.stage.snow.lines([this.creature, ...this.cast.map((a) => a.creature)].flatMap((q) => q.hook(new Vector3()) ?? []));
  }

  /** All that something could hide. */
  private bodies(): Body[] {
    const { monster } = this;
    const beings = [this.creature, ...(this.still ? this.cast : this.name === "shelters" ? this.lodgers : this.name === "boats" ? this.boats.flatMap(({ creature }) => (creature ? [{ creature }] : [])) : this.name === "lessons" ? this.pupils : this.family).map((a) => a.creature)].filter((q) => q.group.visible);
    return [
      ...beings.map((q) => ({ shape: q.group, color: q.coat, at: q.group.position, middle: 0.45 * q.high, dead: q.doing === "dead" })),
      ...this.beasts.map(({ beast: b }) => ({ shape: b.group, color: b.design.tone, at: b.group.position, middle: b.radius, dead: b.way === "dead" })),
      ...(monster ? [{ shape: monster.body, color: monster.tone, at: monster.group.position, middle: 1.4 * BULK }] : []),
    ];
  }

  closeUp(): void {
    this.stage.follow(this.creature.group);
  }
  setMood(mood: Mood): void {
    this.creature.mood = mood;
  }
  setDoing(doing: Doing | "hopping" | "bones"): void {
    this.hops = doing === "hopping";
    this.bony = doing === "bones";
    this.creature.doing = doing === "hopping" ? "standing" : doing === "bones" ? "dead" : doing;
    if (!this.bony) this.creature.bared = 0;
  }
}

/** Open grass with room to move about, near water if there is any. */
function clearing(b: Block): [number, number] {
  let best = -Infinity;
  let spot: [number, number] = [b.w / 2, b.h / 2];
  for (let y = 4; y < b.h - 4; y++) {
    for (let x = 4; x < b.w - 4; x++) {
      if (b.veg(x, y) !== Veg.GRASS || b.wet(x, y)) continue;
      let score = -Math.hypot(x - b.w * 0.6, y - b.h * 0.6) * 0.08;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const near = Math.max(Math.abs(dx), Math.abs(dy)) <= 2;
          const v = b.veg(x + dx, y + dy);
          if (b.wet(x + dx, y + dy)) score += near ? -3 : 0.12;
          else if (v === Veg.TREE || v === Veg.FRUIT_TREE) score -= near || (dx > 0 && dy > 0) ? 2 : 0;
          else if (v !== Veg.GRASS && near) score -= 1.5;
        }
      }
      if (score > best) [best, spot] = [score, [x + 0.5, y + 0.5]];
    }
  }
  return spot;
}

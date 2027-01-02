/** The running world on the stage. */

import { Ear } from "../sound/ear";
import { Pace, Voices } from "../sound/player";
import { soundOf, type Voice, voiceOf } from "../sound/voice";
import { Birds, birdsOf } from "../sound/birds";
import { birthOf, BirthSound } from "../sound/birth";
import { buttonsOf, ButtonSound } from "../sound/buttons";
import { Campfire, campfireOf } from "../sound/campfire";
import { Music, musicOf } from "../sound/music";
import { NightSounds, nightOf } from "../sound/night";
import { Stream, streamOf } from "../sound/stream";
import { Weather, weatherOf } from "../sound/weather";
import { WildfireSound, wildfireOf } from "../sound/wildfire";
import { WindSound, windOf } from "../sound/wind";
import { type Autosave, type Choice, type Choices, type Chronicle, type Length, type Being, type Details, type Happening, type Listener, type Me, type Meta, type Outside, type Place, type Save, type SaveState, type Source, type Status, type Thinks, type Summoned, type Tuned, type View, type Keeping } from "../net/link";
import type { Connections, Provider } from "../net/keyring";
import { Keeper } from "../net/keeper";
import { BesideWorld } from "../net/beside";
import { INSIDE, InsideWorld } from "../net/inside";
import type { Frame, Header } from "../net/frame";
import { Object3D, Vector3 } from "three";
import { Bubbles } from "../ui/bubbles";
import { HEIGHT, Meters } from "../ui/meters";
import type { Params } from "../ui/tune";
import { inSteps, event, type Event as Happened, calendar, dayOf, line, type Line } from "../ui/words";
import { type GuideFacts, USUAL } from "../ui/chapters";
import { Block, type Sides } from "./block";
import { darkness } from "./beasts";
import { Crowd } from "./crowd";
import { Fleet } from "./fleet";
import { Herd } from "./herd";
import { Passage } from "./passer";
import { Roar, roarOf } from "../sound/roar";
import { cleared, Made, nothing, type Things } from "./made";
import { press } from "./pressed";
import { border, dashed, lowest } from "./earshot";
import { middles, outline } from "./outlines";
import { givesWay, showBehind } from "./see";
import { flakes } from "./snow";
import { seen } from "./seen";
import { Early } from "./early";
import { InTurn } from "./inturn";
import { Transcript } from "./transcript";
import { kindIn, leftIn } from "./shelters";
import { type Look, LOOK, lookFrom, slower, type Spared } from "../look";
import { sets } from "./palette";
import { hit, landing, type Target, targets } from "./targets";
import { wayOf } from "../ui/person";
import { Stage } from "./stage";

/** A deer, a wolf or the monster one is with. */
export interface Animal {
  id: string;
  kind: "deer" | "wolf" | "monster";
  doing: string;
  /** 1: grown up, and unhurt. */
  size: number;
  health: number;
  /** If it is dead: what it died of, and what is left of it. */
  remains?: string[];
}

/** So many lines of the conversation are kept. */
const LINES = 300;
/** And of the events. */
const EVENTS = 30;
/** What has just happened before what is known already, the latest first. */
const latest = (now: Happening[], before: Happened[]): Happened[] => {
  const last = before[0]?.id ?? -1;
  return [...now.map(event).filter((e) => e !== null && e.id > last).reverse() as Happened[], ...before].slice(0, EVENTS);
};
/** Two clicks within so many milliseconds are one double click. */
const TWICE = 450;
/** Milliseconds between two looks at the one one is with. */
const LOOKS = 1000;

export interface News {
  problem: string | null;
  /** Another world has been asked for and isn't there yet: a saved one is loaded, a new one is built. */
  loading: "Getting the world ready…" | "Loading…" | "Building…" | null;
  status?: Status;
  day: number;
  living: number;
  /** Whom the camera follows. */
  with: string | null;
  /** What there is to say about that one: a creature, or an animal. */
  about: Details | null;
  /** Whom the world waits for; null with older versions. */
  thinks: Thinks | null;
  animal: Animal | null;
  /** A plant, water or something made that was clicked on. */
  place: Place | null;
  lines: Line[];
  /** What happened last, the latest first. */
  events: Happened[];
  dayTicks: number;
  /** What the guide says of this world in numbers. */
  guide: GuideFacts;
  /** Everybody, the dead ones too, as long as they lie there. */
  beings: Being[];
  /** The worlds that were kept; null if this version doesn't tell. */
  saves: Save[] | null;
  /** How it stands with the keys, if the world runs in the page. */
  connections: Connections | null;
  /** Where, and whether they can be had as files. */
  keeping: Keeping;
  /** Whether they can be deleted. */
  deletes: boolean;
  /** Null with older versions. */
  autosave: Autosave | null;
  /** How the last save or load went. */
  saveState: SaveState | null;
  /** One's own being, if one is in the world, and why the last thing didn't work. */
  me: Me | null;
  myProblem: string | null;
  /** One has done something and has to wait before the next, for longer than one would notice. */
  late: boolean;
  /** Who one could be again, and how one died. */
  outside: Outside | null;
  /** What one can do with the thing one has clicked on. */
  menu: Choices | null;
  /** The reports, or null with an older version. */
  chronicle: Chronicle | null;
  /** What can be tuned, and what of it new worlds begin with. */
  params: Params | null;
  tuned: Tuned;
  /** How many worlds have been shown: one more says that another has come. */
  worlds: number;
  /** The program is older than what stands in its files, or than this page. */
  outdated: boolean;
  seed: number;
  size: [width: number, height: number];
  /** Which kind it is, or "". */
  landscape: string;
  /** Whether nothing has happened in it yet. */
  fresh: boolean;
  /** The hour at which new worlds begin. */
  starts: number;
  /** Whether this version lets one choose the hour; older ones begin at midnight. */
  timed: boolean;
  /** How many Tonglings new worlds begin with, if one doesn't say; null with older versions. */
  founders: number | null;
  /** Whether the time of day can be set; not with older versions. */
  leaps: boolean;
  /** Whether one can let monsters in, and what became of it last. */
  summons: boolean;
  summoned: Summoned | null;
  /** Whether there is a button for the Debug panel. */
  debug: boolean;
  /** Whether something has happened since the last save. */
  unsaved: boolean;
  /** Of how many the colour is known: when it changes, names get other colours. */
  known: number;
}

/** Rain this strong is drawn as hard as it gets: about what falls at the start of a shower. As sent, 255 is 0.004
 *  layers per tick. */
const HEAVY = (0.0009 / 0.004) * 255;
/** The density at which a cloud begins to rain, as sent: 255 is 0.1 layers. */
const DENSE = (0.03 / 0.1) * 255;

/** Humidity as sent: 255 is 1.2 times what the air can hold. */
const DAMP = 1.2 / 255;

/** Cells smaller than this on the screen: the whole world is in view, and long speeches would cover it. */
const SMALL = 30;

/** Pixels a cell has on the screen when voices are as loud as they get. */
const NEAR = 60;

/** Milliseconds one has to wait before one is told: most waits are shorter, and it would only flicker. */
const PATIENCE = 300;

/** A line around a cell: a light one on a dark one. */
const framed = () => Object.assign(document.createElementNS("http://www.w3.org/2000/svg", "svg"), { innerHTML: "<polygon/><polygon/>" });
/** The same for lines of any shape. */
const traced = () => Object.assign(document.createElementNS("http://www.w3.org/2000/svg", "svg"), { innerHTML: "<path/><path/>" });

/** Milliseconds a message is shown at least before the world it announces. */
const SOONEST = 1300;
/** How much of the land one sees when lightning strikes, as a multiple of the closest view: enough for the flash as well. */
const FLASH = 2.2;

export class Live implements Listener {
  readonly stage: Stage;
  readonly crowd: Crowd;
  readonly fleet: Fleet;
  readonly herd: Herd;
  readonly passage: Passage;
  private readonly link: Source;
  private meta?: Meta;
  private view?: View;
  private block?: Block;
  private hour?: number;
  private wanted = 12;
  private status?: Status;
  private news: News = { problem: "Getting the world ready…", outdated: false, loading: null, day: 0, living: 0, with: null, about: null, thinks: null, animal: null, place: null, lines: [], events: [], connections: null, deletes: false, keeping: { files: false, keepIn: "folder" }, dayTicks: 1200, guide: USUAL, beings: [], known: 0, saves: null, autosave: null, saveState: null, me: null, myProblem: null, late: false, outside: null, menu: null, chronicle: null, params: null, tuned: { kept: 0, said: null }, worlds: 0, seed: 0, size: [0, 0], landscape: "", fresh: false, starts: 6, timed: true, founders: null, leaps: true, summons: true, summoned: null, debug: false, unsaved: false };

  private readonly bubbles: Bubbles;
  readonly meters: Meters;
  private readonly made = new Made();
  private things: Things = nothing();
  /** What of it is on the stage. */
  private built = "";

  /** `layer` lies over the canvas and holds the speech bubbles. */
  constructor(canvas: HTMLCanvasElement, layer: HTMLElement, private readonly tell: (news: News) => void, from?: (to: Listener) => Source) {
    this.bubbles = new Bubbles(layer);
    this.meters = new Meters(layer);
    this.pointer.className = "pointer";
    layer.append(this.farsight, this.earshot, this.sees, this.heard, this.pointer, this.dots, this.frame, this.aimed);
    this.earshot.classList.add("earshot");
    this.farsight.classList.add("earshot", "farsight");
    for (const f of [this.frame, this.aimed]) f.classList.add("cell-frame");
    this.stage = new Stage(canvas);
    this.crowd = new Crowd(this.stage, this.made);
    this.crowd.onPassage = (kind, id, at) => (kind === "begins" ? this.begins(id, at) : kind === "leaves" ? this.leaves(at) : this.utter(id, at, (...from) => this.voices.passes(kind, id, ...from)));
    this.fleet = new Fleet(this.stage, this.crowd);
    this.herd = new Herd(this.stage, this.made);
    this.passage = new Passage(this.stage, this.made);
    this.passage.onRoar = (at) => {
      const from = at && this.audible && !document.hidden && this.from(at);
      if (from) void this.throat.sounds(...from);
      else this.throat.hush();
    };
    const under = (x: number, y: number) => this.crowd.at(x, y) ?? this.herd.at(x, y) ?? this.passage.under(x, y);
    this.stage.add(this.made.group);
    this.stage.built = () => this.made.large;
    this.stage.pickable = (x, y) => this.walking || under(x, y) !== null || (this.thingAt(x, y)?.flat ?? true) === false;
    this.stage.onFlicker = ({ far, pan }) => {
      if (this.audible && !document.hidden) this.weathers.strikes(far, pan, true);
    };
    this.stage.onPick = (x, y) => {
      const id = under(x, y);
      if (this.walking) return this.ask(x, y, id);
      if (this.news.menu) return this.closeMenu();
      if (id) return this.goTo(id);
      const thing = this.thingAt(x, y);
      // With somebody, a click beside them is mostly a slip: the ground then takes two.
      if (!thing || (thing.flat && this.follows && this.stage.closeUp)) return this.lookAway();
      const same = this.looked?.cell.join() === thing.cell.join();
      if (!same) return this.lookAt(thing);
      if (performance.now() - this.since > TWICE) this.lookAway(); // the second click on it, but not that of a double click
    };
    this.stage.onPickOther = (x, y) => {
      if (this.news.me) this.ask(x, y, under(x, y), true);
      return true; // without a being of one's own it does nothing, and the browser's menu has no place here either
    };
    this.stage.onPickTwice = (x, y) => {
      if (this.walking || !this.follows || !this.stage.closeUp || under(x, y)) return;
      const thing = this.thingAt(x, y);
      if (thing?.flat) this.lookAt(thing);
    };
    // Who only moves the land goes on reading about whom they were with.
    this.stage.onView = (close, dragged) => void (close || dragged || this.leave());
    this.stage.onFrame = (t, dt) => {
      this.build();
      this.made.update(t, this.stage.viewer, this.stage.dark);
      this.crowd.update(t, dt);
      this.fleet.update(t, dt);
      this.made.home(this.crowd.places);
      darkness.value = this.stage.dark;
      this.herd.update(t, dt);
      this.passage.update(t, dt);
      const bodies = [...this.crowd.bodies, ...this.herd.bodies, ...this.passage.bodies];
      showBehind(middles(bodies));
      outline(bodies, this.stage.dark);
      if (this.block) press(this.block.w, this.block.h, [...this.crowd.beds, ...this.herd.beds, ...this.passage.beds]);
      this.light(dt);
    };
    const spot = new Vector3();
    const over = (id: string) => {
      const at = this.crowd.above(id, spot);
      return at && this.stage.onScreen(at);
    };
    this.stage.onShown = (dt) => {
      this.inTurn.pass(performance.now() / 1000);
      const t = this.news.place && this.looked;
      const { me } = this.news;
      if (this.marked && performance.now() > this.marked.until) this.marked = undefined;
      const asked = this.news.menu && this.asks?.thing;
      const spotted = t || (me && this.heading) || this.marked?.spot;
      this.outline(this.frame, asked ? asked.cell : spotted && spotted.flat ? spotted.cell : null);
      // In the world oneself, one always sees which cell a click would mean.
      const [x, y] = (me && this.steers && this.stage.pointed) || [];
      this.outline(this.aimed, x !== undefined && y !== undefined ? this.cellAt(x, y, under(x, y)) : null);
      this.carries();
      this.hang(over);
      // Above the thing one looks at; otherwise above oneself, to be found among the others.
      const top = t ? !t.flat && this.stage.onScreen(spot.set(t.x, t.foot + t.tall + 0.15, t.z)) : me && over(me.id);
      const dots = me && this.news.late && !me.asleep && over(me.id);
      this.dots.hidden = !dots;
      if (dots) this.dots.style.transform = `translate(${Math.round(dots[0])}px, ${Math.round(dots[1])}px)`;
      this.pointer.hidden = !top || (!t && !!dots);
      if (top) this.pointer.style.transform = `translate(${Math.round(top[0])}px, ${Math.round(top[1])}px)`;
      const bars = this.crowd.living.filter(([, w]) => w.energy !== undefined);
      this.meters.update(bars.map(([id, w]) => ({ id, at: over(id), energy: w.energy!, starving: w.temper.starving })), this.stage.cell);
      this.bubbles.update(
        dt,
        (id) => {
          const top = this.crowd.above(id, spot, true); // higher where a lesson goes on, or it would cover what it is about
          const at = top && this.stage.onScreen(top);
          return at && (this.meters.shown ? [at[0], at[1] - HEIGHT] : at);
        },
        (id) => this.stage.cell < SMALL && this.news.with !== id,
        this.running,
      );
    };
    this.soonest = from ? 0 : SOONEST; // made-up worlds are there at once
    this.link = new Keeper(this, from ?? ((to) => INSIDE ? new InsideWorld(to) : new BesideWorld(to)));
  }

  private say(news: Partial<News>): void {
    this.news = { ...this.news, ...news };
    this.tell(this.news);
  }

  /** Bubbles to look at for as long as the world is paused. */
  show(lines: [id: string, text: string][]): void {
    for (const [id, text] of lines) this.bubbles.say(id, text, true);
  }

  /** What the config says, what is being tried out instead (ui/Debug.tsx) until the page is loaded anew, and both together. */
  usual: Look = LOOK;
  private tried: Partial<Look> = {};
  look: Look = LOOK;
  private pixels = true;

  /** Tries out another value; the one of the config is as good as none. */
  try<K extends keyof Look>(key: K, value: Look[K]): void {
    this.tried = { ...this.tried, [key]: value };
    if (value === this.usual[key]) delete this.tried[key];
    this.dress();
  }
  /** Keeps something as it is wanted, however slowly pictures come, or no longer. */
  force(what: Spared, on: boolean): void {
    if (on) this.stage.forced.add(what);
    else this.stage.forced.delete(what);
    this.dress();
  }
  /** Everything as the config says, and nothing forced. */
  untry(): void {
    this.tried = {};
    this.stage.forced.clear();
    this.dress();
  }
  private dress(): void {
    this.look = { ...this.usual, ...this.tried };
    this.stage.load(this.look);
    this.pixelate();
  }

  /** Pixel art, or for looking closely the smooth picture. */
  pixelate(on = this.pixels): void {
    this.pixels = on;
    const { pixel_size, colours, dithering } = this.look;
    this.stage.pixelate(on ? pixel_size : 0, colours ? sets[colours] : [], dithering, on ? slower(this.look, this.stage.forced).map((s) => ({ size: s.size, colours: s.colours ? sets[s.colours] : [] })) : []);
  }

  /** Points at the thing one has clicked on. */
  private readonly pointer = document.createElement("div");
  /** Above oneself, while one has to wait for the others. */
  private readonly dots = Object.assign(document.createElement("div"), { className: "dots", hidden: true, innerHTML: "<i></i><i></i><i></i>" });
  /** And draws a line around the cell, if it is only ground. */
  private readonly frame = framed();
  /** Another one goes with the mouse while one is in the world oneself. */
  private readonly aimed = framed();
  /** How far one's voice carries: as long as one is about to speak. */
  private readonly earshot = traced();
  speaking = false;
  /** How far the one sees that one reads about; its voice has the same line as one's own. And what is written on both. */
  private readonly farsight = traced();
  private readonly sees = Object.assign(document.createElement("div"), { className: "reach dark", hidden: true });
  private readonly heard = Object.assign(document.createElement("div"), { className: "reach", hidden: true });
  /** Whether that is to be shown, and whether a panel covers the left of the picture as well: labels keep clear of them. */
  reaches = false;
  crowded = false;
  private carries(): void {
    const { me, about } = this.news;
    const { block: b, view, meta, mine } = this;
    const speaks = this.speaking && me?.hearing !== undefined && mine && !me.asleep;
    const other = this.reaches && !speaks && about?.alive && about.now ? this.latest?.beings.find((o) => o.id === about.id && !o.human) : undefined;
    const drawn = { ear: "", eye: "" };
    const marks: { ear: [number, number] | null; eye: [number, number] | null } = { ear: null, eye: null };
    if ((speaks || other) && b && view && meta) {
      const at = new Vector3();
      const on = (x: number, y: number): [number, number] => {
        const [i, j] = [Math.max(0, Math.min(b.w - 1, Math.floor(x))), Math.max(0, Math.min(b.h - 1, Math.floor(y)))];
        const high = Math.max(this.stage.heightAt(x, y), b.wet(i, j) ? b.level(i, j) : -Infinity);
        const [u, v] = this.stage.onPicture(at.set(x - b.w / 2, high + 0.05, y - b.h / 2));
        return [Math.round(u), Math.round(v)];
      };
      const { clientWidth: wide, clientHeight: tall } = this.stage.canvas;
      const [panel, half] = [wide > 700 ? 310 : 0, 88]; // of a label
      const free = { left: (this.crowded ? panel : 0) + half, right: wide - panel - half, top: 24, bottom: tall - 100 };
      const line = (which: "ear" | "eye", from: Being, reach: number, thin = false) => {
        const all = border(from, reach, view, meta);
        const ends = (thin ? dashed(all) : all).map(([p, q]) => [on(...p), on(...q)] as const);
        drawn[which] = ends.map(([p, q]) => `M${p}L${q}`).join("");
        marks[which] = lowest(ends.map(([p]) => p), free, !!speaks);
      };
      if (speaks) {
        line("ear", mine, me.hearing!);
        this.heard.textContent = `Talks ${inSteps(me.hearing!)}`;
      } else if (other) {
        const { sight, hearing } = about!.now!;
        if (hearing !== undefined) line("ear", other, hearing);
        // Who sleeps sees nothing. Where it sees exactly as far as it is heard, both lines have to be seen.
        if (other.state !== "sleeping") line("eye", other, Math.floor(sight), sight === hearing);
        this.heard.textContent = `${other.state === "sleeping" ? "Hears" : "Talks and hears"} ${inSteps(hearing ?? 0)}`;
        this.sees.textContent = `Sees ${inSteps(sight)}`;
      }
    }
    for (const [svg, d] of [[this.earshot, drawn.ear], [this.farsight, drawn.eye]] as const) {
      svg.style.display = d ? "" : "none";
      if (d) for (const p of svg.children) p.setAttribute("d", d);
    }
    if (marks.ear && marks.eye && Math.abs(marks.ear[0] - marks.eye[0]) < 110 && Math.abs(marks.ear[1] - marks.eye[1]) < 26) marks.eye = [marks.ear[0], marks.ear[1] - 26];
    for (const [label, mark] of [[this.heard, marks.ear], [this.sees, marks.eye]] as const) {
      label.hidden = !mark;
      if (mark) label.style.transform = `translate(${mark[0]}px, ${mark[1]}px) translate(-50%, -50%)`;
    }
  }
  private looked?: Target;
  /** When one began to look at it. */
  private since = 0;

  private outline(frame: SVGSVGElement, cell: [x: number, y: number] | null): void {
    const b = this.block;
    let points = "";
    if (cell && b) {
      const [x, y] = cell;
      const level = b.wet(x, y) ? b.level(x, y) : null;
      const at = new Vector3();
      const all = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => this.stage.onPicture(at.set(x + i - b.w / 2, (level ?? this.stage.heightAt(x + i, y + j)) + 0.04, y + j - b.h / 2)));
      points = all.map((p) => p.map(Math.round).join()).join(" ");
    }
    frame.style.display = points ? "" : "none";
    if (points) for (const p of frame.children) p.setAttribute("points", points);
  }
  /** The cell a click there would mean: that of the creature or thing one sees there, or else of the ground. */
  private cellAt(x: number, y: number, id: string | null): [number, number] | null {
    const b = this.block;
    const who = id ? (this.crowd.one(id)?.group ?? (this.herd.one(id) ?? this.passage.by(id))?.group) : undefined;
    if (who && b) return [Math.floor(who.position.x + b.w / 2), Math.floor(who.position.z + b.h / 2)];
    return this.thingAt(x, y)?.cell ?? null;
  }
  private asking = 0;
  private reachable: Target[] = [];
  private listed = "";

  /** What stands or lies at a point of the screen, other than the living: the first thing one sees there. */
  private thingAt(x: number, y: number): Target | null {
    const b = this.block;
    if (!b) return null;
    const ground = { heightAt: (u: number, v: number) => this.stage.heightAt(u, v) };
    // Listed anew only when something may have changed.
    const now = `${this.grown},${this.built}`;
    if (now !== this.listed) [this.listed, this.reachable] = [now, targets(b, this.things, ground)];
    const ray = this.stage.ray(x, y);
    const thing = hit(this.reachable, ray);
    const spot = landing(b, ground, ray);
    if (thing && (!spot || thing.far < spot.far + 1)) return thing.target;
    if (!spot) return null;
    const cell: [number, number] = [Math.floor(spot.x), Math.floor(spot.y)];
    const same = this.reachable.find((t) => t.cell[0] === cell[0] && t.cell[1] === cell[1] && t.tall < 0.6); // low things fill their cell
    if (same) return same;
    return { cell, x: spot.x - b.w / 2, z: spot.y - b.h / 2, foot: 0, tall: 0, wide: 0.5, flat: true };
  }
  /** Counts how often the land has come. */
  private grown = 0;

  private lookAt(thing: Target): void {
    if (!this.view || !this.meta) return;
    const { view, meta } = this;
    this.looked = thing;
    this.since = performance.now();
    const at = { x: (thing.cell[0] + view.x) % meta.width, y: (thing.cell[1] + view.y) % meta.height };
    const look = () => this.link.send({ type: "inspect", ...at });
    clearInterval(this.asking);
    look();
    this.asking = window.setInterval(look, LOOKS);
  }

  /** At no thing any more. */
  lookAway(): void {
    clearInterval(this.asking);
    this.looked = undefined;
    if (this.news.place) this.say({ place: null });
  }

  place(place: Place): void {
    const { looked: t, view, meta } = this;
    if (!t || !view || !meta || (t.cell[0] + view.x) % meta.width !== place.x || (t.cell[1] + view.y) % meta.height !== place.y) return;
    if (place.things.length || t.flat) this.say({ place });
    else this.lookAway(); // eaten, burnt or taken away
  }

  /** Whether clicks and arrow keys are meant for one's own being: as long as its panel is open. While the world is paused one can only
   *  look, as everybody stands still: then they do what they do for those who aren't in the world. */
  steers = false;
  get walking(): boolean {
    return this.steers && this.news.me !== null;
  }
  /** One has gone up to somebody. */
  onMeet?: (id: string) => void;
  private heading?: Target;
  private polling = 0;
  private entering = false;
  private askedAt = 0;

  /** What was clicked on last, until the simulation has said what one can do with it. */
  private asks?: { n: number; id: string | null; thing: Target | null; at: { x: number; y: number }; other: boolean };
  private questions = 0;
  /** The menu on the screen; it stays beside its thing. */
  menu?: HTMLElement;

  /** What can one's own being do with that? Asked by a click while one is in the world, or with the `other` button at any time. A click on
   *  the ground means to walk there. */
  private ask(x: number, y: number, id: string | null, other = false): void {
    const { view, meta } = this;
    if (this.news.menu && !other) return this.closeMenu();
    const thing = id ? null : this.thingAt(x, y);
    if (!view || !meta || (!id && !thing)) return this.closeMenu();
    const at = thing ? { x: (thing.cell[0] + view.x) % meta.width, y: (thing.cell[1] + view.y) % meta.height } : { x: 0, y: 0 };
    this.asks = { n: ++this.questions, id, thing, at, other };
    this.link.send({ type: "avatar_options", ...at, id: id ?? "", n: this.questions });
  }

  choices(menu: Choices): void {
    const { asks } = this;
    if (!asks || menu.n !== asks.n || !(this.walking || (asks.other && this.news.me))) return; // an answer that came too late
    if (menu.plain && !asks.other && asks.thing) return this.walkTo(asks.thing.cell);
    this.say({ menu });
  }

  /** Whether a menu is open. */
  get asked(): boolean {
    return this.news.menu !== null;
  }

  closeMenu(): void {
    this.asks = undefined;
    if (this.news.menu) this.say({ menu: null });
  }

  /** One of the menu has been chosen. `words`: what one has written for it; `label`: how to call it, with the choices before it. */
  choose(choice: Choice, words = "", label = choice.label): void {
    const { asks } = this;
    this.closeMenu();
    if (choice.talk) return this.meet(choice.talk);
    if (choice.walk) return asks?.thing ? this.walkTo(asks.thing.cell) : undefined;
    if (choice.act) this.act({ do: "act", label, ...choice.act, ...(choice.ask ? { [choice.ask.field]: words } : {}) } as { do: string });
  }

  /** Looks at what the menu belongs to, as those do who aren't in the world. Whom, if it is a creature. */
  lookCloser(): string | null {
    const { asks } = this;
    this.closeMenu();
    if (asks?.thing) this.lookAt(asks.thing);
    else if (asks?.id) this.goTo(asks.id);
    return asks?.id ?? null;
  }

  private readonly hook = new Vector3();
  /** Keeps the menu beside its thing, and on the screen. */
  private hang(over: (id: string) => [number, number] | null | undefined): void {
    const { menu, asks, hook } = this;
    if (!menu || !asks || !this.news.menu) return;
    const { id, thing: t } = asks;
    const animal = id ? (this.herd.one(id) ?? this.passage.by(id)) : undefined;
    const at = t ? this.stage.onScreen(hook.set(t.x, t.flat ? this.stage.heightAt(t.cell[0] + 0.5, t.cell[1] + 0.5) : t.foot + t.tall / 2, t.z)) : animal ? this.stage.onScreen(hook.copy(animal.group.position)) : (id && over(id)) || (id && this.crowd.one(id) && this.stage.onScreen(hook.copy(this.crowd.one(id)!.group.position)));
    if (!at) return this.closeMenu(); // out of the picture
    const [w, h] = [menu.offsetWidth, menu.offsetHeight];
    const [wide, high] = [this.stage.canvas.clientWidth, this.stage.canvas.clientHeight];
    const x = at[0] + 26 + w > wide - 8 ? at[0] - 26 - w : at[0] + 26;
    const y = Math.max(8, Math.min(high - h - 8, at[1] - 22));
    menu.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(y)}px)`;
    menu.style.visibility = "visible";
  }

  private patience?: ReturnType<typeof setTimeout>;
  private ticked = { tick: -1, at: 0 };
  /** One has to wait, or no longer. */
  private wait(on: boolean): void {
    if (!on) {
      clearTimeout(this.patience);
      this.patience = undefined;
      if (this.news.late) this.say({ late: false });
    } else this.patience ??= setTimeout(() => this.say({ late: true }), PATIENCE);
  }
  /** On a walk one waits again and again. As long as the ticks follow each other quickly, one only sees oneself walk. */
  private beat(tick: number): void {
    if (tick === this.ticked.tick) return;
    const quick = performance.now() - this.ticked.at < PATIENCE;
    this.ticked = { tick, at: performance.now() };
    if (!this.patience || this.news.me?.asleep || (this.news.late && !quick)) return;
    this.wait(false);
    this.wait(true);
  }

  /** Not what was chosen last, or not there, after all. */
  forget(): void {
    this.heading = undefined;
    this.act({ do: "forget" });
  }
  /** Whether something waits to be done that one could still take back. */
  get plans(): boolean {
    const { me } = this.news;
    return this.walking && !!me && (this.running ? !!me.waits && (!!me.next || !!me.walks) : !!me.next);
  }

  avatar(me: Me | null, problem?: string, outside: Outside | null = null): void {
    this.wait(!!me?.waits && this.running);
    if (me?.asleep && this.running && !this.news.late) this.say({ late: true }); // no matter how quickly the night passes
    if (!me) this.closeMenu();
    if (!me && this.news.me && this.news.with === this.news.me.id) this.say({ about: null }); // hidden so far; asked for anew if a body is left
    this.say({ me, outside: me ? null : outside, ...(problem ? { myProblem: `${problem.charAt(0).toUpperCase()}${problem.slice(1)}.` } : {}) });
    if (problem) this.entering = false;
    clearInterval(this.polling);
    if (!me) return void (this.heading = undefined);
    this.polling = window.setInterval(() => this.link.send({ type: "avatar_state" }), 700);
    if (this.entering && this.crowd.one(me.id)) {
      this.entering = false;
      this.goTo(me.id);
    }
  }

  act(what: { do: string } & Record<string, string | number>): void {
    if (this.news.myProblem) this.say({ myProblem: null });
    this.link.send({ type: "avatar", ...what });
  }

  /** Beside whom one is with, otherwise in the middle of what one sees. */
  enter(name: string): void {
    const { view, meta, block: b } = this;
    if (!view || !meta || !b) return;
    const near = this.stage.closeUp ? this.latest?.beings.find((o) => o.id === this.news.with) : undefined; // unless one has moved on
    const [x, y] = this.stage.middle;
    const at = near ? [near.x + 2, near.y] : [Math.floor(Math.max(0, Math.min(b.w - 1, x))) + view.x, Math.floor(Math.max(0, Math.min(b.h - 1, y))) + view.y];
    this.entering = true;
    this.act({ do: "enter", name, x: at[0] % meta.width, y: at[1] % meta.height });
  }

  private get mine(): Being | undefined {
    return this.latest?.beings.find((o) => o.human && o.alive);
  }

  /** Up to somebody, to talk. */
  private meet(id: string): void {
    const { meta, mine: me } = this;
    const being = this.latest?.beings.find((o) => o.id === id);
    if (!meta || !being || !me) return;
    this.onMeet?.(being.id);
    const way = (from: number, to: number, size: number) => Math.sign(((((to - from) % size) + size * 1.5) % size) - size / 2);
    this.heading = undefined;
    this.act({ do: "walk", label: `Go to ${being.id}`, x: being.x - way(me.x, being.x, meta.width), y: being.y - way(me.y, being.y, meta.height) });
  }

  /** To a cell of the block. */
  private walkTo(cell: [x: number, y: number]): void {
    const { view, meta } = this;
    if (!view || !meta) return;
    this.heading = { cell, x: 0, z: 0, foot: 0, tall: 0, wide: 0.5, flat: true };
    this.act({ do: "walk", label: "Walk there", x: (cell[0] + view.x) % meta.width, y: (cell[1] + view.y) % meta.height });
  }

  /** Some steps in a direction of the screen: -1, 0 or 1 to the right and up. */
  steer(right: number, up: number): void {
    const me = this.mine;
    if (!me || !this.walking || !this.running || this.news.me?.asleep) return;
    this.closeMenu();
    const [x, y] = wayOf(right, up, this.stage.turned);
    this.heading = undefined;
    this.act({ do: "walk", x: me.x + x * 2, y: me.y + y * 2 });
  }

  /** With nobody any more. */
  private leave(): void {
    clearInterval(this.looking);
    this.say({ with: null, about: null, animal: null });
  }
  private looking = 0;
  /** All of them as they came last. */
  private latest?: { beings: Being[]; header: Header };

  about(details: Details): void {
    if (details.id !== this.news.with) return; // an answer that came too late
    if (!details.missing) this.say({ about: details });
  }

  said(lines: Happening[], events: Happening[]): void {
    // What still waits for its turn is among them, or belongs to another world.
    this.early.clear();
    this.inTurn.clear();
    this.chat.reset(lines);
    this.say({ lines: this.chat.lines, events: latest(events, []) });
  }

  private animal({ deer = [], wolves = [], monsters = [] }: Header): Animal | null {
    const id = this.news.with;
    const m = monsters.find((q) => q.id === id);
    if (m) return { id: m.id, kind: "monster", doing: m.dead ? "dead" : m.doing, size: 1, health: m.health, remains: m.remains };
    const d = deer.find((q) => q[0] === id);
    if (d) return { id: d[0], kind: "deer", doing: d[3], size: d[4], health: d[5], remains: d[7] };
    const w = wolves.find((q) => q[0] === id);
    return w ? { id: w[0], kind: "wolf", doing: w[3], size: 1, health: w[4], remains: w[5]?.length ? w[5] : undefined } : null;
  }

  saves(saves: Save[], deletes: boolean, keeping: Keeping = { files: false, keepIn: "folder" }): void {
    this.say({ saves, deletes, keeping });
  }

  params(params: Params): void {
    this.say({ params });
  }

  tuned(tuned: Tuned): void {
    this.say({ tuned });
  }

  chronicle(chronicle: Chronicle): void {
    this.say({ chronicle });
  }
  /** Asks for a report about what has happened since the last one. */
  /** `model`: who is to write it. */
  report(length: Length, model?: string): void {
    this.link.send({ type: "chronicle_now", length, ...(model ? { model } : {}) });
  }

  tune(section: string, key: string, value: number): void {
    this.link.send({ type: "set_param", section, key, value });
  }
  /** Gives one of them another model to think with, or all of them new ones by their shares. */
  think(id: string, name: string): void {
    this.link.send({ type: "model", id, name });
  }
  dealModels(): void {
    this.link.send({ type: "deal_models" });
  }
  connections(connections: Connections): void {
    this.say({ connections });
  }
  /** A key for a provider of models, or "" to have it forgotten. */
  connect(provider: Provider, key: string): void {
    this.link.send({ type: "connect", provider, key });
  }
  remember(on: boolean): void {
    this.link.send({ type: "remember", on });
  }
  countAnew(): void {
    this.link.send({ type: "count_anew" });
  }
  /** Lets monsters in, whatever day it is. */
  summon(many: number): void {
    this.say({ summoned: null });
    this.link.send({ type: "summon", many });
  }
  summoned(summoned: Summoned): void {
    this.say({ summoned });
  }
  untune(): void {
    this.link.send({ type: "default_params" });
  }
  keepTuned(): void {
    this.link.send({ type: "save_params" });
  }
  forgetTuned(): void {
    this.link.send({ type: "forget_params" });
  }

  thinks(now: Thinks): void {
    this.say({ thinks: now });
  }

  autosave(autosave: Autosave): void {
    if (autosave.tick !== undefined) [this.kept, this.keptAs] = [autosave.tick, "autosave"];
    this.say({ autosave, unsaved: !this.news.fresh && this.status?.tick !== this.kept });
  }
  /** Has the simulation save by itself from now on, or not. */
  autosaves(on: boolean): void {
    this.link.send({ type: "autosave", on });
  }

  saveState(state: SaveState): void {
    if (state.tick !== undefined) [this.kept, this.keptAs] = [state.tick, state.saved ?? state.loaded ?? ""];
    if (state.deleted !== undefined && (state.deleted === this.keptAs || (this.keptAs === "autosave" && state.deleted.startsWith("autosave")))) this.kept = undefined; // it isn't kept any more
    this.say({ saveState: state, ...(state.problem ? { loading: null } : {}), unsaved: !this.news.fresh && this.status?.tick !== this.kept });
  }
  /** The tick at which this world was saved or loaded, until it goes on. */
  private kept?: number;
  /** And under what name. */
  private keptAs = "";

  save(name: string, overwrite = false): void {
    this.link.send({ type: "save", name: name.trim(), overwrite });
  }
  load(name: string): void {
    this.loads = true;
    this.say({ loading: "Loading…" });
    this.begun = performance.now();
    this.link.send({ type: "load", name });
  }
  /** A kept world as a file, for the browser to save. */
  download(name: string): void {
    this.link.send({ type: "download", name });
  }
  /** Goes on from such a file. */
  openFile(file: File): void {
    this.loads = true;
    this.say({ loading: "Loading…" });
    this.begun = performance.now();
    this.link.send({ type: "open_file", file });
  }
  /** Deletes a kept world for good. */
  discard(name: string): void {
    this.link.send({ type: "delete_save", name });
  }
  /** What comes next was kept: it isn't new. */
  private loads = false;
  /** Another world has taken the place of the one that was shown. */
  private other = false;
  /** Begins from the first day: `any`: another seed will do if nobody can live there. Without an hour, when this one began. */
  begin(seed: number, size?: number, any = false, hour?: number, count?: number): void {
    this.loads = false;
    this.say({ saveState: null, loading: "Building…" });
    this.begun = performance.now();
    this.link.send({ type: "control", action: "reset", seed, any, ...(size ? { size } : {}), ...(hour === undefined ? {} : { hour }), ...(count === undefined ? {} : { count }) });
  }

  /** The hour that is shown instead of the real one, while somebody chooses. */
  private shown?: number;
  private showing = 0;

  /** Only the light of another hour. */
  preview(hour: number): void {
    clearTimeout(this.showing);
    this.wanted = this.shown = hour;
  }

  /** The clock jumps to that hour, today or tomorrow. */
  /** Another day of the year, from 1 on. */
  setDay(day: number): void {
    this.link.send({ type: "set_day", day });
  }

  setTime(hour: number): void {
    this.preview(hour);
    this.link.send({ type: "set_time", hour });
    this.showing = window.setTimeout(() => {
      this.shown = undefined;
      if (this.status) this.wanted = this.status.time_of_day * 24;
    }, 2000);
  }

  /** `speed`: so many times as fast as at first; 0 is as fast as it goes. */
  setSpeed(speed: number): void {
    this.link.send({ type: "control", speed });
  }

  world(meta: Meta, view: View): void {
    this.usual = lookFrom(meta.look);
    this.look = { ...this.usual, ...this.tried };
    Object.assign(this.voices.tuning, soundOf(this.look));
    this.inTurn.gap = this.look.speech_gap;
    Object.assign(this.weathers.tuning, weatherOf(this.look));
    this.stream.volume = streamOf(this.look);
    this.music.volume = musicOf(this.look);
    this.campfire.volume = campfireOf(this.look);
    this.blaze.volume = wildfireOf(this.look);
    this.nights.tuning = nightOf(this.look);
    this.births.tuning = birthOf(this.look);
    this.buttons.tuning = buttonsOf(this.look);
    this.birds.tuning = birdsOf(this.look);
    this.gale.tuning = windOf(this.look);
    this.throat.tuning = roarOf(this.look);
    this.stage.dress(this.look);
    this.crowd.passages.strength = this.look.life_effects;
    this.crowd.vortex = this.look.leave_whirl;
    this.stage.setHollows(this.look.hollows, this.look.hollows_trees, this.look.hollows_sun);
    this.crowd.mourns = Math.max(3, this.look.visit_deaths + 2); // until the camera is on its way back
    this.crowd.ablaze.strength = this.look.burning_tonglings;
    this.made.setSparks(this.look.campfire_sparks);
    givesWay.value = this.look.see_through;
    this.pixelate();
    [this.meta, this.view, this.block, this.hour] = [meta, view, undefined, undefined];
    // By their place in the world, not in the piece that is shown, and in another world anew.
    this.made.kindOf = (x, y) => kindIn((view.x + x) % meta.width + meta.seed, (view.y + y) % meta.height);
    this.made.leftOf = (x, y) => leftIn((view.x + x) % meta.width + meta.seed, (view.y + y) % meta.height);
    this.things = nothing();
    this.built = "";
    this.stage.clouds.set(null);
    this.made.set(this.things, { heightAt: () => 0, waterIn: () => null }, 1, 1);
    this.fleet.clear();
    this.crowd.clear();
    this.herd.clear();
    this.passage.clear();
    this.bubbles.clear();
    this.early.clear();
    this.inTurn.clear();
    this.leave();
    this.lookAway();
    this.closeMenu();
    this.other = this.news.worlds > 0 && !this.loads;
    this.loads = false;
    clearTimeout(this.waitsToShow);
    if (!this.news.loading) this.say({ loading: "Getting the world ready…" }); // until it can be seen
    this.say({ outdated: meta.outdated !== false, worlds: this.news.worlds + 1, dayTicks: meta.day_ticks, guide: { ...USUAL, ...meta.guide }, seed: meta.seed, size: [meta.width, meta.height], landscape: meta.landscape ?? "", starts: meta.starts ?? 6, timed: meta.starts !== undefined, founders: meta.founders ?? null, leaps: meta.leaps ?? false, summons: meta.summons ?? false, summoned: null, debug: this.look.debug_button });
  }

  /** When something was last begun that one has to wait for, and the land that has come meanwhile. */
  private begun = performance.now();
  private soonest = 0;
  private waitsToShow = 0;
  land(frame: Frame, sides: Sides): void {
    const first = !this.block;
    // A message that is gone at once only flickers.
    const left = first ? this.begun + this.soonest - performance.now() : 0;
    clearTimeout(this.waitsToShow);
    if (left > 0) return void (this.waitsToShow = window.setTimeout(() => this.land(frame, sides), left));
    this.block = new Block(frame, sides, this.block);
    this.block.round = !!this.view && !!this.meta && this.view.w === this.meta.width && this.view.h === this.meta.height;
    this.block.autumn = ((frame.header.status ?? this.status)?.year ?? 0) > 0.5;
    if (this.view && this.meta) {
      const things = seen(frame.header, this.view, this.meta);
      for (const [x, y] of things.soil) this.block.tended.add(`${x},${y}`);
      for (const cell of cleared(things)) this.block.built.add(cell);
    }
    if (first) {
      this.stage.show(this.block);
      if (this.news.loading) this.say({ loading: null });
      const at = (frame.header.status ?? this.status)?.tick ?? Infinity;
      if (this.other && this.look.world_rises > 0 && at <= (this.meta?.began ?? 0)) {
        const heard = () => this.audible && !document.hidden;
        this.stage.rise(this.look.world_rises, this.look.world_wiggle, {
          opens: () => void (heard() && this.births.pop()),
          lives: () => void (heard() && this.births.play()),
        });
        if (heard()) this.births.prepare();
      }
      // Whoever came before there was any ground; a paused world wouldn't send them again at once.
      if (this.latest && this.status) this.tick(this.latest.beings, this.status, this.latest.header);
    } else this.stage.renew(this.block);
    this.built = ""; // the ground may lie differently now
    this.grown++;
    this.stage.burn(this.block);
    this.cool(frame);
    this.weather(frame);
    const { humidity } = frame.layers;
    if (humidity) this.stage.setHumidity((x, y) => humidity[y * frame.header.cols + x] * DAMP);
  }

  /** Hands on where snow lies, what is frozen, and where snow would fall. */
  private cool(frame: Frame): void {
    const b = this.block!;
    const until = (frame.header.status ?? this.status)?.snows;
    this.stage.cool(b, (x, y) => flakes(b.warmth(x, y) ?? 20, b.snow(x, y), until));
    this.stage.setYear((frame.header.status ?? this.status)?.year ?? 0.5);
    const { rain, temperature, snow } = frame.layers;
    let [land, falls] = [0, 0];
    if (rain && temperature) for (let k = 0; k < rain.length; k++) land++, (falls += Number(rain[k] > 0 && flakes((temperature[k] / 255) * 60 - 20, (snow?.[k] ?? 0) / 255, until)));
    this.stage.snow.falling = land ? Math.min(1, (3 * falls) / land) : 0;
  }

  /** Hands on where it rains, and how far the wind carries the clouds in a tick. */
  private weather(frame: Frame): void {
    const { rain, cloud } = frame.layers;
    const s = frame.header.status ?? this.status;
    if (!rain || !cloud || !s || !this.view || !this.meta) return;
    const far = s.wind_strength * (s.cloud_speed ?? 0.3);
    const way = [Math.cos(s.wind_dir), Math.sin(s.wind_dir)];
    this.stage.wind.set(way[0], way[1]).multiplyScalar(s.wind_strength); // for the slant of the rain
    const whole = this.view.w === this.meta.width && this.view.h === this.meta.height;
    this.stage.followWeather(Float32Array.from(rain, (v) => Math.min(1, v / HEAVY)), Float32Array.from(cloud, (v) => v / DENSE), s.tick, [way[0] * far, way[1] * far], whole);
  }

  /** Puts up what was made, if anything about it has changed. */
  private build(): void {
    const b = this.block;
    if (!b || this.crowd.throwing) return;
    const now = JSON.stringify(this.things);
    if (now === this.built) return;
    this.built = now;
    this.made.set(this.things, { heightAt: (x, y) => this.stage.heightAt(x, y), waterIn: (x, y) => (b.wet(x, y) ? b.level(x, y) : null) }, b.w, b.h);
    this.stage.snow.free(this.made.burning.map(({ at, strong }) => ({ x: at.x + b.w / 2, y: at.z + b.h / 2, strong })), [...this.things.shelters, ...(this.things.houses ?? []).map(([x, y, state]) => [x, y, state] as const)]);
  }

  tick(beings: Being[], status: Status, header: Header): void {
    if (!this.view || !this.meta) return;
    this.things = seen(header, this.view, this.meta);
    // One was with oneself, and has left the world: there is nothing to follow or to tell any more.
    const left = this.latest?.beings.find((b) => b.human && b.id === this.news.with);
    if (left && !beings.some((b) => b.id === left.id)) this.stage.letGo(), this.leave();
    this.latest = { beings, header };
    if (this.block) {
      this.crowd.set(beings, this.view, this.meta, status.tick); // nobody stands on nothing
      this.fleet.set(header.boats, this.view, this.meta);
      this.herd.set({ ...header, agents: beings }, this.view, this.meta); // Snarls face whom they attack
      if (status.monster) this.throat.prepare();
      this.passage.set(header, this.view, this.meta);
    }
    this.status = status;
    this.beat(status.tick);
    calendar.shift = status.clock_shift ?? 0;
    if (status.day_ticks && status.day_ticks !== this.meta.day_ticks) this.say({ dayTicks: (this.meta.day_ticks = status.day_ticks) });
    const me = this.mine;
    // Entered or left, here or in another window.
    if (!me !== !this.news.me && performance.now() - this.askedAt > 500) {
      this.askedAt = performance.now();
      this.link.send({ type: "avatar_state" });
    }
    if (me && this.heading && this.view && (me.x - this.view.x + this.meta.width) % this.meta.width === this.heading.cell[0] && (me.y - this.view.y + this.meta.height) % this.meta.height === this.heading.cell[1]) this.heading = undefined;
    if (this.shown !== undefined && Math.abs(status.time_of_day * 24 - this.shown) < 0.1) this.shown = undefined; // it has arrived
    this.wanted = this.shown ?? status.time_of_day * 24;
    if (this.news.with) this.say({ animal: this.animal(header) });
    if (status.tick !== this.kept) this.kept = undefined;
    this.settle(status.tick);
    const fresh = status.tick <= (this.meta.began ?? 0);
    this.say({ beings, known: this.crowd.known, fresh, unsaved: !fresh && status.tick !== this.kept, status, day: dayOf(status.tick, this.meta.day_ticks), living: beings.filter((b) => b.alive).length });
  }

  /** What was decided to be said, as soon as it was: the others may still think for a while. */
  soon(words: Happening[]): void {
    if (!this.block) return;
    for (const w of words) {
      this.early.add(w);
      this.voice(w);
    }
    this.write();
  }
  /** What stands in the chat, as soon as the bubbles have shown it. */
  private readonly chat = new Transcript(line, LINES);
  private write(): void {
    if (this.chat.lines !== this.news.lines) this.say({ lines: this.chat.lines });
  }
  private told = 0;
  /** Everything up to the last frame has been told. */
  private settle(tick: number): void {
    this.chat.settle(this.told);
    this.told = tick;
    this.write();
  }

  private readonly early = new Early();
  private readonly inTurn = new InTurn();

  /** Words in a bubble, and heard: one after another, but a call for help at once, and so what one says oneself. */
  private voice(e: Happening): void {
    const { agent, text } = e;
    if (!agent || !text) return;
    const now = performance.now() / 1000;
    /** Also if there is no bubble, because nobody has looked for a while. */
    const write = () => (this.chat.show(e), this.write());
    if (e.kind === "said") {
      const say = () => {
        this.bubbles.say(agent, text);
        this.speak(agent, text);
        write();
      };
      this.inTurn.add(agent, now, say, agent === this.mine?.id, write);
    } else if (e.kind === "called") {
      const call = () => {
        this.bubbles.say(agent, `Help! ${text}`, false, true);
        this.speak(agent);
        write();
      };
      this.inTurn.add(agent, now, call, true);
    }
  }

  happened(events: Happening[]): void {
    const spoken = (e: Happening) => !!this.block && !!e.agent && !!e.text && (e.kind === "said" || e.kind === "called");
    const news = events.map((e) => {
      if (!spoken(e)) return void this.chat.add(e);
      const before = this.early.had(e);
      this.chat.said(before ?? e, e);
      return before;
    });
    this.write();
    const list = latest(events, this.news.events);
    if (list[0] !== this.news.events[0]) this.say({ events: list });
    if (!this.block) return;
    for (const [i, e] of events.entries()) {
      this.crowd.happened(e);
      const sky = e.kind === "struck"; // there were too many of them: a flash like any other, but it always kills
      if ((e.kind === "lightning" || sky) && e.x !== undefined && e.y !== undefined) {
        const at = this.crowd.local(e.x, e.y);
        const strikes = () => {
          this.stage.strike(...at);
          if (this.audible && !document.hidden && this.storm.allows(performance.now() / 1000)) {
            const { far, pan } = this.stage.heardFrom(...at);
            this.weathers.strikes(far, pan);
          }
        };
        if (!this.see(at, sky ? this.look.visit_deaths : this.look.visit_lightning, FLASH, strikes)) strikes();
      }
      if (e.kind === "born" && e.x !== undefined && e.y !== undefined) this.see(this.crowd.local(e.x, e.y), this.look.visit_births, 1.3);
      if (e.kind === "died") {
        const falls = this.crowd.dies(e);
        if (e.x === undefined || e.y === undefined || !this.see(this.crowd.local(e.x, e.y), this.look.visit_deaths, e.cause?.startsWith("struck") ? FLASH : 1.3, falls)) falls();
      }
      if (!news[i]) this.voice(e);
      if (e.kind === "caught_fire" && e.screams && e.agent && this.look.burning_tonglings > 0) this.speak(e.agent);
    }
  }

  private readonly ear = new Ear();
  private readonly voices = new Voices(this.ear);
  private readonly pace = new Pace(12, 1.2); // a whole group may speak, one after another (see inTurn)
  /** Two strikes in a row are heard, then one every few seconds: at high speeds it would thunder without end. */
  private readonly storm = new Pace(2, 3);
  private readonly weathers = new Weather(this.ear);
  private readonly stream = new Stream(this.ear);
  private readonly music = new Music(this.ear);
  private readonly campfire = new Campfire(this.ear);
  private readonly blaze = new WildfireSound(this.ear);
  private readonly nights = new NightSounds(this.ear);
  private readonly births = new BirthSound(this.ear);
  private readonly buttons = new ButtonSound(this.ear);
  private readonly birds = new Birds(this.ear);
  private readonly gale = new WindSound(this.ear);
  private readonly throat = new Roar(this.ear);
  /** The music, day and night, the wind, and the rain, the running water and the fires one sees. A tab in the background is silent. */
  private readonly listening = window.setInterval(() => {
    if (this.block && this.status) {
      const { actual_speed: pace, running } = this.status; // ticks a second
      this.onNight?.(this.stage.nighttime, running && pace ? (this.meta?.day_ticks ?? Infinity) / pace : undefined);
    }
    const hears = this.audible && !!this.block && !document.hidden;
    this.music.plays(this.audible && this.musical && !document.hidden, this.stage.nighttime, this.status?.year);
    const { share, pan, near } = this.stage.rainInSight();
    this.weathers.rains(hears ? share : 0, pan, near);
    this.stream.runs(hears ? this.stage.waterInSight() : null);
    this.campfire.burns(hears ? this.stage.firesInSight(this.made.burning) : null);
    this.blaze.rages(hears ? this.stage.wildfireInSight() : null);
    // No cricket sings in winter, just as in the rain: then one hears the wind.
    this.nights.falls(hears ? { dark: this.stage.nighttime, rain: this.stage.still ? 1 : share, near } : null, () => this.stage.anyTree());
    this.birds.sing(hears ? { dark: this.stage.nighttime, rain: share } : null, this.stage.birdsInSight());
    this.gale.blows(hears ? this.stage.wind.length() : null, this.stage.still ? this.stage.nighttime : 0);
  }, 250);
  /** Told again and again how far into the night it is, and how many seconds a day takes. */
  onNight?: (night: number, day?: number) => void;
  /** Whether one hears them; and the music, which one can do without. */
  audible = true;
  musical = true;

  /** A bleep from where it stands: from the left or the right, and fainter the smaller it is on the screen. Nobody is heard
   *  who is out of sight. At any speed: at the highest, too, the world waits for those who think. */
  private speak(id: string, text?: string): void {
    this.utter(id, this.crowd.above(id, new Vector3()), (...from) => (text === undefined ? this.voices.call(id, ...from) : this.voices.say(id, text, ...from))); // without words: for help
  }

  /** Something in the interface goes on or off. `anyway`: also if the sound is off, for that is just what was switched. */
  pressed(on: boolean, anyway = false): void {
    if (this.audible || anyway) void this.buttons.press(on);
  }

  /** The mouse comes over a button. */
  hovered(): void {
    if (this.audible) void this.buttons.hover();
  }

  /** A child is on its way, or oneself: that one hears wherever it is, as the camera is on its way there. */
  /** Whether the camera goes to see births, deaths and lightning. */
  visits = true;
  /** Goes to see what happens at a place of the piece, unless one is looking at a menu. False if it doesn't. */
  private see([x, y]: [number, number], stay: number, wide: number, then?: () => void): boolean {
    const b = this.block;
    if (!this.visits || stay <= 0 || document.hidden || this.news.menu || !b?.inside(Math.floor(x), Math.floor(y))) return false;
    return this.stage.visit(this.stage.place(x, y, new Vector3()).setY(this.stage.heightAt(x, y) + 0.5), stay, wide, then);
  }
  private begins(id: string, at: Vector3): void {
    const from = this.audible && !document.hidden && (this.mine?.id === id ? ([0, 1] as const) : this.from(at));
    if (from) void this.births.play(...from);
  }

  /** Oneself, in a whirl. */
  private leaves(at: Vector3): void {
    const from = this.audible && !document.hidden && this.from(at);
    if (from) void this.births.leave(this.crowd.vortex, ...from);
  }

  /** On which side a place is, -1 to 1, and how loud something is from there; null if one doesn't see it. */
  private from(at: Vector3): [pan: number, near: number] | null {
    const on = this.stage.onScreen(at);
    const wide = document.documentElement.clientWidth || 1;
    return on && [((on[0] / wide) * 2 - 1) * 0.7, Math.max(0.3, Math.min(1, this.stage.cell / NEAR))];
  }

  /** In its voice, as heard from a place. */
  private utter(id: string, at: Vector3 | null, say: (voice: Voice, pan: number, near: number) => void): void {
    const being = this.latest?.beings.find((b) => b.id === id);
    const from = at && this.from(at);
    if (!this.audible || !being || !from || document.hidden || !this.pace.allows(performance.now() / 1000)) return;
    const voice = voiceOf(id, being, this.voices.tuning.differ);
    say(voice, ...from);
  }

  problem(text: string | null): void {
    // Connected, but the world is yet to come: without a word in between, or what one sees while waiting would be gone for a blink.
    const loading = text ? null : this.news.loading ?? (this.block ? null : "Getting the world ready…");
    this.say({ problem: text, loading });
  }

  /** The hour glides after the simulation's, which comes in jumps. */
  private light(dt: number): void {
    if (this.hour === undefined) this.stage.setHour((this.hour = this.wanted));
    const away = ((this.wanted - this.hour + 36) % 24) - 12;
    if (Math.abs(away) < 0.002) return;
    this.hour = (this.hour + away * (1 - Math.exp(-dt * 2.5)) + 24) % 24;
    this.stage.setHour(this.hour);
  }

  get running(): boolean {
    return this.status?.running ?? false;
  }

  /** The number of the last line of the conversation. */
  get lastLine(): number {
    return this.chat.newest;
  }

  /** Whether a thing is being looked at. */
  get looksAt(): boolean {
    return this.news.place !== null;
  }

  /** Whether it is with someone. */
  get follows(): boolean {
    return this.news.with !== null;
  }

  /** `without`: also if nobody can think. */
  play(on: boolean, without = false): void {
    this.link.send({ type: "control", action: on ? "play" : "pause", ...(without ? { without } : {}) });
  }

  /** Goes to the next creature, or to the first one. */
  next(): void {
    const all = this.crowd.living;
    if (!all.length) return;
    this.goTo(all[(all.findIndex(([i]) => i === this.news.with) + 1) % all.length][0]);
  }

  /** Goes close to a creature and stays with it. */
  /** A place one has been taken to, marked for a moment. */
  private marked?: { spot: Target; until: number };
  /** Takes the view to a place in the world; whoever one was reading about stays in the panel. */
  visit(x: number, y: number): void {
    const { block: b, view } = this;
    if (!b || !view) return;
    const [u, v] = this.crowd.local(x, y);
    if (u > view.w || v > view.h) return; // outside the piece that is shown
    this.lookAway();
    const at = new Object3D();
    at.position.copy(this.stage.place(u, v, new Vector3()));
    this.stage.follow(at);
    this.marked = { spot: { cell: [Math.floor(u), Math.floor(v)], x: u - b.w / 2, z: v - b.h / 2, foot: 0, tall: 0, wide: 0.5, flat: true }, until: performance.now() + 4000 };
  }

  goTo(id: string): void {
    const thing = this.crowd.one(id) ?? this.herd.one(id) ?? this.passage.by(id);
    if (!thing) return;
    this.lookAway();
    this.marked = undefined;
    this.stage.follow(thing.group);
    const same = this.news.with === id;
    this.say({ with: id, ...(same ? {} : { about: null, animal: null }) });
    clearInterval(this.looking);
    if (this.herd.one(id) || this.passage.by(id)) return this.latest && this.say({ animal: this.animal(this.latest.header) });
    const look = () => this.link.send({ type: "agent", id });
    look();
    this.looking = window.setInterval(look, LOOKS);
  }

  stop(): void {
    clearInterval(this.looking);
    clearInterval(this.asking);
    clearInterval(this.polling);
    clearInterval(this.listening);
    this.weathers.close();
    this.stream.close();
    this.music.close();
    this.campfire.close();
    this.blaze.close();
    this.nights.close();
    this.births.close();
    this.buttons.close();
    this.birds.close();
    this.gale.close();
    this.throat.close();
    this.ear.close();
    this.link.close();
    this.stage.stop();
  }
}

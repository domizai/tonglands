/** Camera, light and the frame loop. Knows nothing of the page around it. */

import { CanvasTexture, Color, DirectionalLight, type Group, HemisphereLight, InstancedMesh, MathUtils, NeutralToneMapping, type Object3D, OrthographicCamera, PCFShadowMap, PointLight, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer } from "three";
import { type Look, LOOK, type Spared } from "../look";
import { type Bed, bedCosts, bedSteps, boulders, easeBed, setBed } from "./bed";
import { type Block, LAYER, Veg } from "./block";
import { remains } from "./bones";
import { billowy, clouded, Clouds, padded, type Weather } from "./clouds";
import { glinting, legs, lives, plush, shine, variety, waddle } from "./creature";
import { Floor } from "./floor";
import { Fling, landing, REST } from "./fling";
import { Flow } from "./flow";
import { fray } from "./fray";
import { Grass } from "./grass";
import { haze, setHaze } from "./haze";
import { Snow, type Snowing } from "./snow";
import { type Dusting, dustingOf, Sanddust } from "./sanddust";
import { type Drifting, driftingOf, Spindrift } from "./spindrift";
import { type Rock, setRock } from "./rock";
import { type Shore, shore, shoreColor } from "./shore";
import { setRipples } from "./ripples";
import { gleam, type Land, landing as raised, silk } from "./land";
import { gleams, glitters, Impact } from "./impact";
import { Splashes, type Water } from "./splashes";
import { glow, nearest } from "./lightning";
import { fire } from "./firelight";
import { exposed, life } from "./sparks";
import { type Burning, Wildfire } from "./wildfire";
import { blow, wind } from "./wind";
import { type Banks, banksOf } from "./banks";
import { buildPlants, LEAVES, planting, TREES } from "./plants";
import { finish, some, type Work } from "./work";
import * as palette from "./palette";
import { Rain } from "./rain";
import { Shoals } from "./fish";
import type { Ray } from "./targets";
import { Arise, type Told } from "./arise";
import { Flocks } from "./flocks";
import { Insects } from "./insects";
import { givesWay, places } from "./see";
import { finely, hollowed, hollows, skies } from "./hollows";
import { hazy } from "./shafts";
import { Eyes } from "./eyes";
import { Frogs } from "./frogs";
import { leaves as padsOf, Lilies } from "./lilies";
import { fitTurf, setTurf, type Turf } from "./turf";
import { setLeaves, showLeaves } from "./leaves";
import { Gauge } from "./gauge";
import { Pace } from "./pace";
import { type Sight, Trip } from "./trip";
import { lightLeft, nightly, paleness } from "./night";
import type { Fires } from "../sound/campfire";
import type { Running } from "../sound/stream";
import type { Blaze } from "../sound/wildfire";
import { type Dither, even, oklab, Pixels, toned } from "./pixels";
import { colour, height, stronger, type Twilight } from "./twilight";

export type Sky = keyof typeof palette.skies;

/** How damp the air is as long as nobody has said. */
const usual = () => 0.95;

/** Light over the day: hour, colour and strength of the sun, sky and ground colour and strength of
 *  the light all around, and how bright the background is. */
const HOURS: [number, string, number, string, string, number, number][] = [
  [0, "#b9c8ff", 1.15, "#8f9fdc", "#5c6590", 1.55, 0.3],
  [5, "#c3c8f5", 1.1, "#9aa5dc", "#666c94", 1.6, 0.36],
  [6.5, "#ffc79a", 2.4, "#c3cbe8", "#948a8c", 1.75, 0.8],
  [9, "#fff0d2", 3.1, "#d5e8ff", "#a3b896", 1.7, 1],
  [13, "#fff8ea", 3.3, "#dcedff", "#aabf98", 1.7, 1],
  [17, "#ffe6bd", 3.1, "#d8e0f5", "#aaa38e", 1.75, 0.96],
  [19, "#ffb27c", 2.6, "#c0b8e0", "#8f8092", 1.75, 0.72],
  [20.5, "#c0bff2", 1.3, "#959fd6", "#626996", 1.6, 0.4],
  [24, "#b9c8ff", 1.15, "#8f9fdc", "#5c6590", 1.55, 0.3],
];

/** While a cell grows from the one to the other share of the largest it can be, the clouds fade, so that
 *  nothing is in the way close up. */
const CLOUDS_FADE = [0.34, 0.58] as const;

/** Degrees above the ground, day and night. */
const SUN_HEIGHT = 42;

/** What of all that costs time is in the picture right now. */
export interface Drawn {
  /** Pictures a second below which something is left out; 0: never. */
  aim: number;
  /** There are fewer, but not because of what is in them (pace.ts). */
  elsewhere: boolean;
  /** Milliseconds the graphics card works on a picture, if the browser tells. */
  work?: number;
  /** Edge of a pixel in CSS pixels, 0: a smooth picture; how many colours there are, 0: all; and how wide the pattern is that mixes them. */
  pixel_size: number;
  colours: number;
  dithering: number;
  /** Tufts per cell, leaves per cell of crown; null: one is too far away to see any. */
  grass: number | null;
  leaves: number | null;
  /** Steps of the parallax mapping of the water's bed. */
  bed_steps: number;
  /** The haze at sunrise and sunset; null: there is none at this hour. */
  light_haze: number | null;
  fog: boolean;
  night_bloom: boolean;
  /** What of it there is less of than wanted, as pictures come too slowly. */
  less: ReadonlySet<Spared>;
}

/** What stays of them if there is no time at all. Leaves cost about ten times as much as grass. */
const FEWEST = { leaves: 0.15, grass: 0.5 };

/** How many insects and birds there are at a time of the year, 0 to 1 of those in summer. Insects come late and go early. */
export function lively(year: number): { insects: number; birds: number } {
  const warm = 0.5 - 0.5 * Math.cos(year * 2 * Math.PI);
  return { insects: MathUtils.smoothstep(warm, 0.25, 0.8), birds: 0.2 + 0.8 * MathUtils.smoothstep(warm, 0.1, 0.65) };
}

/** Milliseconds in every picture for making the land anew. */
const BUILDING = 2.5;

/** How far whoever swims is under water, in cells. */
const SINKS = 0.34;

export class Stage {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly sun = new DirectionalLight();
  private readonly air = new HemisphereLight();
  /** What the ground throws back onto the sides one looks at, so that they never go black. */
  private readonly bounce = new DirectionalLight();
  private readonly floor = new Floor();
  private readonly flow = new Flow();
  readonly clouds = new Clouds();
  private readonly rain = new Rain();
  readonly snow = new Snow();
  /** Snow the wind blows over the ground. */
  readonly spindrift = new Spindrift();
  readonly sanddust = new Sanddust();
  /** Mean share of the water that is frozen. */
  private icy = 0;
  /** Across the picture, and how wide a pixel is, in cells. */
  private right = new Vector3(1, 0, 0);
  private pixel = 0.1;
  /** Cells per second, as the clouds drift. */
  readonly wind = new Vector2(0.5, 0.2);
  private readonly pixels = new Pixels();
  private colours: readonly string[] = [];
  private sky: Sky = "pale";
  private land?: Land;
  private block?: Block;
  private plants?: Group;
  private readonly grass = new Grass();
  /** How much of the grass and the leaves there is time for. */
  readonly pace = new Pace();
  private readonly gauge: Gauge;
  private readonly insects = new Insects();
  readonly eyes = new Eyes();
  readonly frogs = new Frogs();
  readonly lilies = new Lilies();
  private readonly birds = new Flocks();
  /** They stay away when it rains on more than this share of the land in sight. */
  private birdRain = 0.1;
  private readonly fish = new Shoals();
  private readonly wildfire = new Wildfire(clouded);
  /** Sparks where lightning hits the ground. */
  readonly impact = new Impact();
  /** Drops and rings where somebody hops through shallow water. */
  readonly splashes = new Splashes();
  /** How large a cell may get on the screen, in CSS pixels. Any closer, and the picture no longer looks like
   *  pixel art. */
  private closestCell = LOOK.closest_zoom;

  private readonly target = new Vector3();
  private readonly aim = new Vector3();
  private yaw = Math.PI / 4;
  private turns = 0.5; // in quarter turns
  /** Degrees. 35.264 is isometric: all three axes equally long. At 30 the edges of the block climb one
   *  pixel for every two, the even steps of classic pixel art. */
  tilt = 35.264;
  private span = 60;
  private zoom = 60;
  private following?: Object3D;
  private last = 0;
  private rests = 0;
  /** Width on the right that the panel covers: the middle of the picture moves over. */
  covered = 0;
  /** `dragged`: one has only moved the land with the mouse, and may still be interested in whom one was with. */
  onView?: (closeUp: boolean, dragged?: boolean) => void;
  /** While the world turns: how far it is turned now. */
  onTurn?: (yaw: number) => void;
  private told = NaN;
  /** A click, not a drag, at a point of the canvas; and whether there is something to click at one. */
  onPick?: (x: number, y: number) => void;
  /** Twice in a row at the same place. */
  onPickTwice?: (x: number, y: number) => void;
  /** The right button; whether it means something. */
  onPickOther?: (x: number, y: number) => boolean;
  pickable?: (x: number, y: number) => boolean;
  /** Before every picture: the time, and how long the last one was ago, in seconds. */
  onFrame?: (t: number, dt: number) => void;
  /** After every picture: whatever lies on top of it can now be put in place. */
  onShown?: (dt: number) => void;
  /** What was built that somebody can stand behind. */
  built: () => Object3D[] = () => [];
  private shown: [number, number] = [1, 1];

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
    this.gauge = new Gauge(this.renderer.getContext() as WebGL2RenderingContext);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.toneMapping = NeutralToneMapping;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.045;
    this.sun.shadow.radius = 5;
    this.floor.mesh.visible = false; // without a world there is no shadow of one
    this.scene.add(this.sun, this.sun.target, this.air, this.bounce, this.bounce.target, this.floor.mesh, this.flow.mesh, this.clouds.mesh, this.clouds.lightning.group, this.rain.group, this.snow.mesh, this.spindrift.mesh, this.sanddust.mesh, this.grass.group, this.insects.group, this.eyes.mesh, this.frogs.group, this.lilies.mesh, this.birds.mesh, this.fish.mesh, this.wildfire.group, this.impact.group, this.splashes.group);
    this.dress(LOOK);
    this.snow.onChange = () => this.addSky();
    this.flow.frozen = (x, y) => this.snow.frozen(x, y);
    this.frogs.iced = (x, y) => this.snow.iced(x, y);
    this.setSky("pale");
    this.setHour(10);
    this.listen();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    this.renderer.setAnimationLoop((ms) => this.frame(ms / 1000));
  }

  /** Shows a piece of world from scratch. */
  show(block: Block): void {
    this.arise.stop();
    this.clear();
    this.build(block);
    const reach = Math.max(block.w, block.h);
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 6 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.setHour(this.hour);
    this.whole();
    this.zoom = this.span;
    this.target.copy(this.aim);
  }

  private readonly arise = new Arise();

  /** The piece that is shown comes into being. */
  rise(seconds: number, wiggle: number, told?: Told): void {
    const b = this.block;
    if (b && seconds > 0) this.arise.begin(seconds, wiggle, Math.hypot(b.w, b.h) / 2, told);
  }
  /** Whether it still does. */
  get rises(): boolean {
    return this.arise.on;
  }
  /** In how many seconds the `k`th of those who live there is to pop up; null if the world is there already. */
  comes(k: number): number | null {
    return this.arise.on ? Math.max(0, this.arise.comes(k)) : null;
  }
  /** How large it is by now, and how high it jumps. */
  popped(k: number): { size: number; up: number } {
    return this.arise.popped(k);
  }

  private spring(dt: number): number {
    const step = this.arise.pass(dt);
    const { wide, tall, twist } = this.arise.land;
    this.scene.scale.set(wide, tall, wide);
    this.scene.rotation.y = twist;
    this.sun.shadow.intensity = this.arise.shadows;
    this.clouds.share = this.arise.air;
    this.pixels.fog.yet = this.arise.air * (1 - 0.75 * this.icy); // over ice there is little of it
    this.insects.group.visible = this.eyes.mesh.visible = this.frogs.group.visible = this.arise.air > 0;
    return step;
  }

  /** The same piece a little later: only what has changed is made anew, a little in every picture, and it is shown once all of it is there.
   *  Large pieces take longer, so they wait longer in between. `now`: at once. */
  renew(block: Block, now = false): void {
    if (now) this.work = undefined;
    else if (this.work || performance.now() < this.rests) return void (this.later = block);
    this.later = undefined;
    const { land, plants } = this.block ? block.changes(this.block) : { land: true, plants: true };
    if (!land && !plants) return;
    [this.work, this.spent] = [this.raising(block, land, plants || land), 0];
    if (now) this.raise(Infinity);
  }
  /** What is being made, how long it has taken so far, and what has come in the meantime. */
  private work?: Work<() => void>;
  private spent = 0;
  private later?: Block;

  /** Goes on with it for so many milliseconds. Whether there was anything to do. */
  private raise(ms: number): boolean {
    if (!this.work && this.later) this.renew(this.later);
    if (!this.work && this.snow.wants) [this.work, this.spent] = [this.snow.first(), 0];
    if (!this.work) return false;
    const start = performance.now();
    const made = some(this.work, ms);
    if (made) {
      this.work = undefined;
      made[0]();
    }
    this.spent += performance.now() - start;
    if (made) this.rests = performance.now() + this.spent * 50;
    return true;
  }

  /** Whether renew() would do anything now. */
  get rested(): boolean {
    return !this.work && performance.now() >= this.rests;
  }

  private build(block: Block): void {
    [this.work, this.later] = [undefined, undefined];
    finish(this.raising(block, true, true))();
    this.snow.patient = true;
  }

  /** Makes what is new without touching what is shown; what comes of it puts it in its place. */
  private *raising(block: Block, land: boolean, plants: boolean): Work<() => void> {
    const next = land || !this.land ? yield* raised(block) : this.land;
    const blanket = next === this.land ? undefined : yield* this.snow.making(block, next);
    const green = plants ? yield* planting(block, next, this.banks) : null;
    const sky = hollows.hollow.value > 0 && (next !== this.land || plants || !hollows.hollowMap.value) ? yield* skies(block, (x, y) => next.heightAt(x, y), finely(block)) : null;
    return () => {
      const old = this.land;
      if (next !== old) {
        this.land = next;
        next.enter();
        this.scene.add(next.group);
        if (old) {
          this.scene.remove(old.group);
          old.dispose();
        }
        this.flow.set(block, next);
        this.snow.over(block, next, blanket);
        this.pixels.fog.set(block, this.humidity);
      }
      if (green) this.replant(green);
      if (sky) hollowed(block, sky);
      this.block = block;
      this.sanddust.over(block, next);
      this.grass.over(block, next);
      this.insects.over(block, next);
      this.eyes.over(block, next);
      if (next !== old || !this.frogs.all.length) this.frogs.over(block, next);
      this.float();
      this.birds.over({ w: block.w, h: block.h, high: (block.high - block.low) * LAYER });
      this.fish.over(block, next);
      this.floor.fit(block, next);
      this.floor.mesh.visible = true;
    };
  }

  /** How dark it is in hollows, 0 to 1, and under trees: hollows.ts. */
  setHollows(strength: number, trees: number, sun: number): void {
    const first = strength > 0 && hollows.hollow.value <= 0;
    [hollows.hollow.value, hollows.hollowTrees.value, hollows.hollowSun.value] = [strength, trees, sun];
    const { block, land } = this;
    if (first && block && land) hollowed(block, finish(skies(block, (x, y) => land.heightAt(x, y), finely(block))));
  }

  private banks: Banks = { grass: 0, bushes: 0 };
  /** High grass and small bushes along the water: how densely, 0 to 1. */
  setBanks(banks: Banks): void {
    if (banks.grass === this.banks.grass && banks.bushes === this.banks.bushes) return;
    this.banks = { ...banks };
    if (this.block && this.land) this.plant(this.block);
  }

  private plant(block: Block): void {
    this.replant(buildPlants(block, this.land!, this.banks));
  }
  private replant(plants: Group): void {
    const old = this.plants;
    this.plants = plants;
    this.scene.add(plants);
    if (old) this.remove(old);
  }

  private remove(group: Group): void {
    this.scene.remove(group);
    group.traverse((o) => void (o instanceof InstancedMesh && o.dispose()));
  }

  private clear(): void {
    [this.work, this.later] = [undefined, undefined];
    if (this.land) {
      this.scene.remove(this.land.group);
      this.land.dispose();
    }
    if (this.plants) this.remove(this.plants);
    this.land = this.plants = this.block = undefined;
    this.wildfire.clear();
    this.impact.clear();
    this.splashes.clear();
    this.birds.clear();
    this.humidity = usual; // that of another world means nothing here
  }

  add(thing: Object3D): void {
    this.scene.add(thing);
  }
  take(thing: Object3D): void {
    this.scene.remove(thing);
  }

  /** How many pictures have been drawn. */
  pictures = 0;
  /** How wide a pixel of the picture is, in cells. */
  get grain(): number {
    return this.pixel;
  }

  /** 0 by day, about 0.7 at midnight. */
  get dark(): number {
    return 1 - this.scene.backgroundIntensity;
  }

  /** How high the water stands, with its waves; null where there is none. */
  waterAt(x: number, y: number, seconds: number | null): number | null {
    return this.land?.waterAt(x, y, seconds) ?? null;
  }
  heightAt(x: number, y: number): number {
    return this.land?.heightAt(x, y) ?? 0;
  }

  /** The point on the ground at a place in the block, counted in cells from its north-west corner. */
  place(x: number, y: number, to: Vector3): Vector3 {
    const [w, h] = [this.block?.w ?? 0, this.block?.h ?? 0];
    return to.set(x - w / 2, this.land?.heightAt(x, y) ?? 0, y - h / 2);
  }

  /** Where a point of the world is on the screen, in CSS pixels, or null if it is outside. */
  onScreen(point: Vector3): [number, number] | null {
    const [x, y] = this.onPicture(point);
    return x < 0 || y < 0 || x > this.canvas.clientWidth || y > this.canvas.clientHeight ? null : [x, y];
  }

  /** The same, also for what lies outside the picture. */
  onPicture(point: Vector3): [number, number] {
    const p = point.clone().project(this.camera);
    const [w, h] = this.shown; // the pixel picture begins at the lower left, and may stand out above and on the right
    return [((p.x + 1) / 2) * w, this.canvas.clientHeight - ((p.y + 1) / 2) * h];
  }

  /** Where the mouse is over the picture; null while it is somewhere else. A finger points at nothing until it touches. */
  pointed: [x: number, y: number] | null = null;

  /** How many cells there are from top to bottom when one is as close as one may get. */
  private get closest(): number {
    return this.canvas.clientHeight / this.closestCell;
  }

  /** How large a cell is on the screen, in CSS pixels. */
  get cell(): number {
    return this.canvas.clientHeight / this.zoom;
  }

  /** How much of the land one sees it rains on, 0 to 1, on which side more, -1 to 1, and from how near one looks, 0 to 1. */
  rainInSight(): { share: number; pan: number; near: number } {
    const [w, h] = [this.canvas.clientWidth - this.covered, this.canvas.clientHeight];
    let [sum, side, land] = [0, 0, 0];
    const [across, down] = [12, 8];
    for (let j = 0; j < down; j++) {
      for (let i = 0; i < across; i++) {
        const [u, v] = [(i + 0.5) / across, (j + 0.5) / down];
        const at = this.groundAt(u * w, v * h);
        if (!at || !this.block?.inside(Math.floor(at[0]), Math.floor(at[1]))) continue; // beside the world
        land++;
        const rain = Math.min(1, this.clouds.rainAt(...at) * 1.6);
        sum += rain;
        side += rain * (u * 2 - 1);
      }
    }
    return { share: land ? sum / land : 0, pan: sum ? side / sum : 0, near: this.nearness };
  }

  /** The running water one sees: how much of the land it is, how fast, and where. Lakes don't count. */
  waterInSight(): Running {
    const [w, h] = [this.canvas.clientWidth - this.covered, this.canvas.clientHeight];
    const b = this.block;
    let [land, runs, speed, sides] = [0, 0, 0, 0];
    const [across, down] = [28, 18]; // streams are narrow
    for (let j = 0; b && j < down; j++) {
      for (let i = 0; i < across; i++) {
        const u = (i + 0.5) / across;
        const at = this.groundAt(u * w, ((j + 0.5) / down) * h);
        if (!at) continue;
        const [x, y] = at.map(Math.floor);
        if (!b.inside(x, y)) continue;
        land++;
        const s = this.flow.streamAt(x, y);
        if (!s) continue;
        runs++;
        speed += s;
        sides += u * 2 - 1;
      }
    }
    return { share: land ? runs / land : 0, speed: runs ? speed / runs : 0, pan: runs ? sides / runs : 0, near: this.nearness };
  }

  /** Which of these fires one sees, and where. */
  firesInSight(burning: { at: Vector3; strong: number }[]): Fires {
    const wide = this.canvas.clientWidth - this.covered;
    const each = burning.flatMap(({ at, strong }) => {
      const on = this.onScreen(at);
      return on && on[0] <= wide ? [{ strong, pan: (on[0] / wide) * 2 - 1 }] : [];
    });
    return { each, near: this.nearness };
  }

  /** How much burns of what one sees, and where. */
  wildfireInSight(): Blaze {
    const wide = this.canvas.clientWidth - this.covered;
    const p = new Vector3();
    let [size, sides] = [0, 0];
    this.wildfire.each((x, y, strong) => {
      const on = this.onScreen(this.place(x + 0.5, y + 0.5, p));
      if (!on || on[0] > wide) return;
      size += strong;
      sides += strong * ((on[0] / wide) * 2 - 1);
    });
    return { size, pan: size ? sides / size : 0, near: this.nearness };
  }

  /** One of the trees, as heard from here: an owl may sit there. Null if there is none. */
  anyTree(): { far: number; pan: number } | null {
    const b = this.block;
    if (!b) return null;
    const trees: [number, number][] = [];
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.veg(x, y) === Veg.TREE && !b.burning(x, y)) trees.push([x, y]);
    return trees.length ? this.heardFrom(...trees[Math.floor(Math.random() * trees.length)]) : null;
  }

  /** How far away a place seems, 0 in the middle of what one sees from close by, 1 at the horizon, and on which side. */
  heardFrom(x: number, y: number): { far: number; pan: number } {
    const p = this.place(x, y, new Vector3());
    const cells = Math.hypot(p.x - this.target.x, p.z - this.target.z);
    const s = p.clone().project(this.camera);
    return { far: Math.min(1, cells / 55 + (1 - this.nearness) * 0.45), pan: Math.max(-1, Math.min(1, s.x)) };
  }

  /** A cloud in sight flashes inside: from where it is heard. */
  set onFlicker(tell: (from: { far: number; pan: number }) => void) {
    this.clouds.lightning.onFlicker = (x, z) => {
      if (!this.block) return;
      const from = this.heardFrom(x + this.block.w / 2, z + this.block.h / 2);
      if (Math.abs(from.pan) < 1) tell(from);
    };
  }

  /** 1 as close as one gets, 0 from far above. */
  private get nearness(): number {
    return Math.max(0, Math.min(1, (this.cell - 8) / 60));
  }

  /** The place in the block that is seen at a point of the screen, taken as flat. */
  private groundAt(x: number, y: number): [number, number] | null {
    const { from, way } = this.ray(x, y);
    if (!this.block || way.y > -0.01) return null;
    const far = (this.target.y - from.y) / way.y;
    return [from.x + way.x * far + this.block.w / 2, from.z + way.z * far + this.block.h / 2];
  }

  /** The line of sight through a point of the screen. */
  ray(x: number, y: number): Ray {
    const [w, h] = this.shown;
    const p = new Vector3((x / w) * 2 - 1, ((this.canvas.clientHeight - y) / h) * 2 - 1, -1);
    return { from: p.unproject(this.camera), way: this.camera.getWorldDirection(new Vector3()) };
  }

  /** The direction in which something looks at the viewer, at this very moment: also while the world turns. */
  get viewer(): number {
    return this.yaw;
  }

  private hour = 10;
  setHour(hour: number): void {
    this.hour = hour;
    const i = Math.max(1, HOURS.findIndex((h) => h[0] >= hour));
    const [a, b] = [HOURS[i - 1], HOURS[i]];
    const t = (hour - a[0]) / (b[0] - a[0]);
    const mix = (p: string, q: string) => new Color(p).lerp(new Color(q), t);
    const light = { sun: mix(a[1], b[1]), air: mix(a[3], b[3]), ground: mix(a[4], b[4]) };
    const tint = colour(light, hour, this.twilight);
    const other = !tint.equals(this.tint);
    this.tint = tint;
    this.sun.color = light.sun;
    const bright = MathUtils.lerp(a[6], b[6], t);
    const left = lightLeft(bright, this.night);
    paleness.value = this.pale * nightly(bright);
    this.nighttime = nightly(bright);
    this.pixels.bloom.strength = this.glow * nightly(bright);
    this.wetLight = (0.35 + 0.65 * bright) * left ** 0.8;
    const up = MathUtils.degToRad(height(hour, SUN_HEIGHT, this.twilight));
    // Low light only grazes the ground, which would go dark: the sun makes up for some of it.
    this.sun.intensity = MathUtils.lerp(a[2], b[2], t) * left * (Math.sin(MathUtils.degToRad(SUN_HEIGHT)) / Math.sin(up)) ** 0.8 * stronger(hour, this.twilight);
    this.air.color = light.air;
    this.air.groundColor = light.ground;
    this.air.intensity = MathUtils.lerp(a[5], b[5], t) * left;
    this.bounce.color = light.air;
    this.bounce.intensity = (0.95 * bright + 0.15) * left;
    this.scene.backgroundIntensity = bright * left;
    shine.value = Math.sqrt(left); // less than the rest: faces should still be found
    if (other) this.setSky(this.sky);
    else this.addSky();
    // One light goes round once a day, at the same height but for sunrise and sunset, so that nothing ever jumps. By day it
    // comes from behind the block as seen at first: shadows fall to the side and towards the viewer.
    const around = ((hour - 6) / 24) * Math.PI * 2; // east at 6, north at noon
    const far = Math.max(this.block?.w ?? 40, this.block?.h ?? 40) * 2.2;
    this.sun.position.set(Math.cos(around) * Math.cos(up), Math.sin(up), -Math.sin(around) * Math.cos(up)).multiplyScalar(far);
    this.floor.light(this.sun.position, MathUtils.lerp(0.5, 0.68, bright), left);
  }

  /** Sunrise and sunset. */
  setTwilight(t: Twilight): void {
    this.twilight = { ...t };
    this.setHour(this.hour);
  }
  private twilight: Twilight = { strength: 0, hours: 2.5, low: 0 };
  /** What they do to the colour of the background and the haze. */
  private tint = new Color(1, 1, 1);

  /** How much darker the night is, 0 to 1. */
  setNight(strength: number): void {
    this.night = strength;
    this.setHour(this.hour);
  }
  private night = 0;

  /** How much colours fade at night where no fire or lightning shines, 0 to 1. */
  setPale(strength: number): void {
    this.pale = strength;
    this.setHour(this.hour);
  }
  private pale = 0;
  /** How far into the night it is: 0 by day, 1 at midnight. */
  nighttime = 0;
  /** How bright rain is without any fire nearby. */
  private wetLight = 1;

  /** Clouds and rain over the block, or none. */
  setWeather(weather: Weather | null): void {
    const b = this.block;
    if (!b) return;
    this.clouds.fit(b.w, b.h, b.high * LAYER - b.low * LAYER);
    this.clouds.set(weather);
  }

  /** The weather of the running world, over the block without a margin. `round`: the block is the whole world. */
  followWeather(rain: Weather, density: Weather, tick: number, perTick: [number, number], round: boolean): void {
    const b = this.block;
    if (!b) return;
    this.clouds.fit(b.w, b.h, b.high * LAYER - b.low * LAYER, round);
    const [r, d] = [rain, density].map((v) => (round ? v : padded(v, b.w, b.h)));
    this.clouds.follow(r, d, tick, perTick);
  }

  /** Short grass: how many tufts in a cell where it grows best (0: none), and how tall, in cells. */
  setGrass(many: number, tall: number): void {
    this.grass.set(many, tall);
  }

  /** Pixels in other shades of green on the ground under the grass. */
  setTurf(turf: Turf): void {
    setTurf(turf);
  }

  /** How much what is far away fades into a slate blue, 0 to 1. */
  setDistance(strength: number): void {
    haze.hazeStrength.value = strength;
    this.addSky();
  }

  /** Pictures per second below which leaves and grass are thinned out, and what pixelate() says for slower ones; 0: never. */
  steady(fps: number): void {
    this.pace.aim(fps);
  }

  /** Borders between kinds of ground: how far they are frayed and how large the tongues are, in cells, and how much of it
   *  are single grains, 0 to 1. */
  setFray(wide: number, size: number, grain: number): void {
    [fray.frayWide.value, fray.fraySize.value, fray.frayGrain.value] = [wide, size, grain];
  }

  /** What stays as it is wanted, however slowly pictures come. */
  readonly forced = new Set<Spared>();
  /** How much of something there is time for, 0 to 1. `fewest`: what stays of it if there is none. */
  private part(of: "grass" | "leaves" | "bed_steps" | "light_haze", fewest = 0): number {
    return this.forced.has(of) ? 1 : fewest + (1 - fewest) * this.pace.share;
  }
  /** Whether leaves are large enough on the screen to be seen. */
  private leafy = false;

  get drawn(): Drawn {
    const { ways, way, pace, look, pixels } = this;
    const [now, best] = [ways[way], ways[0]];
    const less = new Set<Spared>();
    if (now && now.size > best.size) less.add("pixel_size");
    if (now && now.colours !== best.colours) less.add("colours");
    const [grass, leaves, bed_steps] = [this.grass.group.visible ? look.grass * this.part("grass", FEWEST.grass) : null, this.leafy ? look.leaves * this.part("leaves", FEWEST.leaves) : null, bedSteps()];
    if (grass !== null && grass < look.grass) less.add("grass");
    if (leaves !== null && leaves < look.leaves) less.add("leaves");
    if (bedCosts() && bed_steps < Math.round(look.bed_steps)) less.add("bed_steps");
    const light_haze = pixels.size > 0 && pixels.shafts.now > 0.01 ? look.light_haze * this.part("light_haze") : null;
    if (light_haze !== null && light_haze < look.light_haze) less.add("light_haze");
    return {
      aim: pace.perSecond, elsewhere: pace.elsewhere, work: this.gauge.ms, pixel_size: pixels.size, colours: pixels.size ? (now?.colours.length ?? 0) : 0, dithering: pixels.size && now?.colours.length ? this.dither : 0,
      grass, leaves, bed_steps, light_haze, fog: pixels.size > 0 && pixels.fog.shown, night_bloom: pixels.size > 0 && pixels.glows, less,
    };
  }

  private look: Look = LOOK;
  /** What costs the graphics card the most, and can be tried out while one looks (ui/Debug.tsx). It then begins again with everything. */
  load(look: Look): void {
    this.look = look;
    this.setGrass(look.grass, look.grass_height);
    this.setLeaves(look.leaves, look.leaf_length);
    this.setBed({ clear: look.water_clear, stones: look.bed_stones, size: look.bed_size, deep: look.bed_depth, steps: look.bed_steps, bend: look.bed_bend, light: look.bed_light, rocks: look.water_rocks });
    this.setFog(look.fog, look.fog_height, look.fog_share, look.fog_bank);
    this.setShafts(look.light_haze, look.light_haze_height, look.light_haze_day, look.light_haze_ahead);
    this.setBloom(look.night_bloom, look.bloom_threshold);
    this.steady(look.steady_fps);
  }

  /** Everything about the look but the pixels, which can be turned off. */
  dress(look: Look): void {
    this.setTurf({ noise: look.grass_noise, hue: look.grass_hue, size: look.grass_grain, share: look.grass_share, clumps: look.grass_clumps });
    this.setFray(look.border_fray, look.border_size, look.border_grain);
    this.setGusts(look.gusts, look.gust_size);
    this.setInsects(look.insects);
    this.setEyes(look.night_eyes);
    this.setBanks(banksOf(look));
    this.setFrogs(look.frogs);
    this.setLilies(look.water_lilies);
    this.setFish(look.fish);
    this.setBirds(look.birds, look.bird_rain);
    this.setLegs(look.legs, look.leg_width);
    this.setWaddle(look.waddle);
    this.setSkeleton(look.skeleton);
    this.setLives(look.newborn_size, look.old_age, look.size_variation);
    this.setWildfire(look.flames, look.smoke, look.wildfire_sparks);
    exposed.value = look.spark_trails;
    life.value = look.spark_life;
    this.impact.strength = look.lightning_sparks;
    Object.assign(this.splashes.tuning, { many: look.splash_drops, high: look.splash_height, size: look.splash_size, rings: look.splash_rings });
    glitters.value = look.lightning_spark_life;
    gleams.value = look.lightning_spark_glow;
    glow.value = look.lightning_glow;
    this.setRock({ rugged: look.rock_ruggedness, facets: look.rock_facets, slabs: look.rock_slabs, cracks: look.rock_cracks, greys: look.rock_greys });
    this.setSnow({ much: 1, deep: look.snow_height, cling: look.snow_cling, prints: look.footprints, lasts: look.footprints_last, glitter: look.snow_glitter, ice: 1 });
    this.setSpindrift(driftingOf(look));
    this.setSanddust(dustingOf(look));
    this.setBurnt(look.burnt_texture, look.burnt_coarseness, look.burnt_soil);
    this.closestCell = look.closest_zoom;
    this.clouds.height = look.cloud_height;
    this.clouds.thick = look.cloud_thickness;
    gleam.value = look.water_shine;
    setRipples({ variety: look.water_variety, rough: look.water_roughness, size: look.water_wave_size, gusts: look.water_gusts });
    this.setShore({ wide: look.shore_width, white: look.shore_white, strong: look.shore_strength, soft: look.shore_softness, waves: look.shore_waves, uneven: look.shore_uneven });
    variety.value = look.fur_variation;
    this.setDistance(look.distance_haze);
    this.setShadow(look.shadow_softness);
    this.setTwilight({ strength: look.twilight, hours: look.twilight_hours, low: look.twilight_low });
    this.setNight(look.night_darkness);
    this.setPale(look.night_paleness);
    this.load(look);
  }

  /** Snow on the ground, on trees and roofs, and ice. `falls`: rain comes down as snow. */
  setSnow(how: Snowing): void {
    this.snow.set(how);
    this.icy = this.snow.icy;
  }

  /** The veil of snow that a wind drags over the ground. */
  setSpindrift(how: Drifting): void {
    this.spindrift.how = { ...how };
  }

  /** And the sand it drags over sand. */
  setSanddust(how: Dusting): void {
    this.sanddust.how = { ...how };
  }

  /** Winter in the piece that is shown: how much snow, ice and leaves there are in every cell, and where it is cold enough for snow
   *  to fall. */
  cool(b: Block, snows: (x: number, y: number) => boolean): void {
    this.snow.cells(b, (x, y) => ({ snow: b.snow(x, y), ice: b.ice(x, y), leaf: b.leaf(x, y), falls: snows(x, y) }));
    this.icy = this.snow.icy;
  }
  /** How far into the year it is: 0 midwinter, 0.5 midsummer. In winter there are few birds and no insects. */
  setYear(year: number): void {
    this.year = year;
    const now = lively(year);
    if (Math.abs(now.insects - this.lively.insects) + Math.abs(now.birds - this.lively.birds) < 0.01) return;
    this.lively = now;
    this.insects.set(this.insectsWanted * now.insects);
    this.birds.set(this.birdsWanted * now.birds);
  }
  lively = lively(0.5);
  private year = 0.5;
  /** The cold time of the year, from late autumn to early spring: no cricket sings and no owl hoots, one hears the wind. */
  get still(): boolean {
    return this.lively.insects < 0.2;
  }
  private insectsWanted = 0;
  private birdsWanted = 0;

  /** Where somebody stands: on the ground, on trodden snow or on the ice. */
  footing(x: number, y: number, to: Vector3): Vector3 {
    this.place(x, y, to);
    const ice = this.snow.frozen(x, y);
    const level = this.land?.waterAt(x, y, ice ? null : this.last) ?? null;
    if (ice && level !== null && level > to.y) to.y = level + 0.04;
    else if (!ice && level !== null && level - SINKS > to.y) to.y = level - SINKS; // too deep to stand: it swims
    else to.y += this.snow.underfoot(x, y);
    return to;
  }

  /** The water somebody stands in there, or null if there is none, it is frozen, or too deep to stand in. */
  shallows(x: number, y: number): Water | null {
    if (!this.land || this.snow.frozen(x, y)) return null;
    const level = this.land.waterAt(x, y, this.last);
    const deep = level === null ? 0 : level - this.land.heightAt(x, y);
    return deep > 0 && deep <= SINKS ? { level: level!, deep } : null;
  }

  /** Clear shallows and the bed one sees through them. */
  setBed(to: Bed): void {
    if (setBed(to) && this.block) this.build(this.block);
  }

  /** The bright seam along the water: how wide in cells, from light blue (0) to white (1), how strong, how soft, how much it
   *  moves and how uneven it is. */
  setShore({ wide, white, strong, soft, waves, uneven }: Shore): void {
    shore.shoreWide.value = wide;
    shore.shoreStrong.value = strong;
    shore.shoreSoft.value = soft;
    shore.shoreWaves.value = waves;
    shore.shoreUneven.value = uneven;
    shoreColor(white);
  }

  /** Water of facets, or smooth. */
  smoothWater(on: boolean): void {
    silk.value = on ? 1 : 0;
  }

  smoothCreatures(on: boolean): void {
    plush.value = on ? 1 : 0;
  }

  /** Lightning strikes a place of the block. */
  strike(x: number, y: number): void {
    const b = this.block;
    if (!b) return;
    const base = (b.high - b.low) * LAYER + this.clouds.height;
    // The picture is a little behind, and at the edge of the block clouds fade: it comes out of one that is seen.
    const [u, v] = nearest(x, y, (a, c) => this.clouds.rainAt(a, c) > 0.12);
    const ground = this.place(x, y, new Vector3());
    this.impact.hit(ground);
    this.clouds.lightning.strike(ground, [u - b.w / 2, v - b.h / 2], base, this.right, this.pixel);
  }

  private pixelSize = 0;
  /** The picture as it should be, and with less and less in it for when pictures come too slowly (pace.ts). */
  private ways: { size: number; colours: readonly string[] }[] = [];
  private way = 0;
  private dither: Dither = 4;
  /** As pixel art: the edge of a pixel on the screen, in CSS pixels (0: smooth), the only colours there are (none: all)
   *  and the width of the pattern that mixes them. */
  // `slower`: the same with less to do, one after the other, for when pictures come too slowly.
  pixelate(size: number, colours: readonly string[] = [], dither: Dither = 4, slower: { size: number; colours: readonly string[] }[] = []): void {
    this.dither = dither;
    this.ways = [{ size, colours }, ...slower];
    this.pace.steps = slower.length;
    this.go(this.pace.step = 0);
  }

  private go(way: number): void {
    this.way = way;
    this.gauge.clear();
    const { dither } = this;
    const { size, colours } = this.ways[way];
    this.pixelSize = size;
    [this.pixels.size, this.pixels.dither, this.colours] = [even(size, this.renderer.getPixelRatio()), dither, colours];
    this.setSky(this.sky);
  }

  /** Haze that shows the light of a low sun, and the shadows in it: how dense, how high above the ground, how much of it by day as well, and how
   *  much brighter towards the sun. Only in the pixel picture. */
  setShafts(strength: number, height: number, day: number, ahead: number): void {
    Object.assign(this.pixels.shafts, { strength, height, day, ahead });
  }

  /** Ground fog over water and in hollows. Only over the pixel picture. `height`: in cells above the ground, `share`:
   *  how much of the land banks of fog pass over at a time, `bank`: how large one is, in cells. */
  setFog(strength: number, height: number, share = 1, bank = 14): void {
    Object.assign(this.pixels.fog, { strength, height, share, bank });
  }

  /** Clouds laid softly over the finished pixel picture, or made of pixels like everything else. */
  softClouds(on: boolean): void {
    this.pixels.veil = on ? this.clouds.mesh : null;
  }

  /** The same for fog. */
  softFog(on: boolean): void {
    this.pixels.coarseFog = !on;
  }

  /** Leaves and needles on trees: how many for every cell squared of crown (0: none), and how long, in cells. */
  setLeaves(many: number, long: number): void {
    setLeaves(many, long);
  }

  /** Where it burns and where ash lies. */
  burn(b: Burning): void {
    this.wildfire.set(b);
  }

  /** How large the flames of a wildfire are, and how much smoke and how many sparks it makes: 1 as they were made, 0 none. */
  setWildfire(flames: number, smoke: number, sparking: number): void {
    Object.assign(this.wildfire, { flames, smoke, sparking });
  }

  /** How soft the shadow of the block on the ground around it is, 0 to 1 or more. */
  setShadow(soft: number): void {
    this.floor.softness = soft;
  }

  /** Bare rock: how rugged, how finely split, how large its slabs are, and its cracks and greys. */
  setRock(to: Rock): void {
    if (!setRock(to) || !this.block) return;
    this.build(this.block);
  }

  /** The pattern of burnt ground: how clear it is, 0 to 1 or more, and how coarse, 1 as it was made. `soil`: how much of it
   *  is brown soil with a texture like that of grass, 0 to 1. */
  setBurnt(mottled: number, coarse: number, soil: number): void {
    fire.fireSoil.value = soil;
    fire.fireMottled.value = mottled;
    fire.fireCoarse.value = Math.max(0.1, coarse);
  }

  /** Tiny legs for the creatures: how long (0: none) and how thick, in shares of their size. */
  setLegs(long: number, thick: number): void {
    Object.assign(legs, { long, thick });
  }

  /** How large newborns are, how much one sees of old age, and how much the creatures differ in size. */
  setLives(newborn: number, ageing: number, builds: number): void {
    Object.assign(lives, { newborn, ageing, builds });
  }

  /** After what share of the time a body lies there only its bones are left; 1: never. */
  setSkeleton(after: number): void {
    remains.after = after;
  }

  /** How far creatures lean from side to side as they hop, 1 as it was made. */
  setWaddle(much: number): void {
    waddle.value = much;
  }

  /** Butterflies and bugs by day, fireflies at night: how many of each for every hundred cells. */
  setInsects(many: number): void {
    this.insectsWanted = many;
    this.insects.set(many * this.lively.insects);
  }

  /** Eyes in the woods on spring and summer nights: so many pairs for every hundred cells. */
  setEyes(many: number): void {
    this.eyes.many = many;
  }
  private pads = 0;
  /** Leaves of water lilies: how much of the open, quiet water has some, 0 to 1. */
  setLilies(share: number): void {
    if (share === this.pads) return;
    this.pads = share;
    this.float();
  }
  private float(): void {
    const { block, land } = this;
    if (block && land) this.lilies.set(block, land, padsOf(block, this.pads, (x, y) => this.flow.streamAt(x, y), boulders(block)));
  }
  /** Frogs by the water in spring and summer: so many for every cell of bank. */
  setFrogs(many: number): void {
    this.frogs.many = many;
  }
  /** What gives light on the ground, looked for only now and then. */
  private lights: { x: number; y: number }[] = [];
  private looks = 0;
  private peer(t: number, dt: number, { w, h }: Block): void {
    this.looks -= dt;
    if (this.looks <= 0) {
      this.looks = 0.5;
      const at = new Vector3();
      this.lights = [];
      this.scene.traverse((o) => void (o instanceof PointLight && o.intensity > 0 && this.lights.push({ x: o.getWorldPosition(at).x + w / 2, y: at.z + h / 2 })));
    }
    const beings = places().map((p) => ({ x: p.x + w / 2, y: p.z + h / 2 }));
    this.lilies.update(t);
    this.frogs.update(t, dt, { year: this.year, pixel: this.pixel, beings });
    const back = this.camera.getWorldDirection(new Vector3()).negate();
    const flat = Math.hypot(back.x, back.z) || 1;
    this.eyes.update(dt, {
      dark: this.nighttime, year: this.year, pixel: this.pixel, front: { x: back.x / flat, y: back.z / flat }, steep: back.y / flat, turn: this.camera.quaternion, right: this.right,
      lights: this.lights, beings,
    });
  }

  /** Small birds that fly across by day: flocks in a minute, on average, and on how much of the land it may rain. */
  setBirds(often: number, rain = this.birdRain): void {
    this.birdRain = rain;
    this.birdsWanted = often;
    this.birds.set(often * this.lively.birds);
  }

  /** Some fly by now, whatever the hour and the weather. */
  sendBirds(): void {
    this.birds.send(this.passing);
  }

  /** From close by one would hardly ever see any: then they pass above what one looks at. */
  private readonly passing = (up: number): [number, number] => {
    const [w, h] = [this.block?.w ?? 0, this.block?.h ?? 0];
    const near = Math.min(1, this.nearness * 3);
    // What flies that high is seen further up: in the middle of the picture it is closer to the viewer.
    const back = (up - this.target.y) / Math.tan(MathUtils.degToRad(this.tilt));
    const [x, y] = [this.target.x + Math.sin(this.yaw) * back + w / 2, this.target.z + Math.cos(this.yaw) * back + h / 2];
    const some = (size: number) => size * (0.25 + 0.5 * Math.random());
    const about = () => (Math.random() - 0.5) * 4;
    return [MathUtils.lerp(some(w), x + about(), near), MathUtils.lerp(some(h), y + about(), near)];
  };

  /** The birds one sees fly by: how far away they are, and on which side. Null if there are none. */
  birdsInSight(): { far: number; pan: number } | null {
    const wide = this.canvas.clientWidth - this.covered;
    let [n, sides, cells] = [0, 0, 0];
    this.birds.each((at) => {
      const on = this.onScreen(at);
      if (!on || on[0] > wide) return;
      n++;
      sides += (on[0] / wide) * 2 - 1;
      cells += Math.hypot(at.x - this.target.x, at.z - this.target.z);
    }, this.last, new Vector3());
    return n ? { far: Math.min(1, cells / n / 55 + (1 - this.nearness) * 0.45), pan: sides / n } : null;
  }

  /** Small fish, for every hundred cells of water. */
  setFish(many: number): void {
    this.fish.set(many);
  }

  /** How much stronger the wind is in a gust (0: it blows evenly), and how large gusts are, in cells. */
  setGusts(strength: number, size: number): void {
    wind.gustiness.value = strength;
    wind.gustSize.value = size;
  }

  /** How damp the air is over every cell, as a share of what it can hold: the more, the more fog. */
  setHumidity(humidity: (x: number, y: number) => number): void {
    this.humidity = humidity;
    if (this.block) this.pixels.fog.moisten(humidity);
  }
  private humidity: (x: number, y: number) => number = usual;

  /** A soft glow around what is brighter than the threshold, both 0 to 1. Only over the pixel picture, and only at
   *  night: by day white clouds would lose their shape in it. */
  setBloom(strength: number, threshold: number): void {
    this.glow = strength;
    this.pixels.bloom.threshold = threshold;
    this.setHour(this.hour);
  }
  private glow = 0;

  /** The colours the picture has been given, and where they are in Oklab. */
  private given?: { of: readonly string[]; cold: boolean; sky: Vector3 };
  private labs?: { of: readonly string[]; at: Vector3[] };
  /** The background, as bright as it is at this hour, is one of the few colours. */
  private addSky(): void {
    const sky = toned(new Color(palette.skies[this.sky][0]).multiply(this.tint).multiplyScalar(this.scene.backgroundIntensity));
    const far = haze.hazeStrength.value > 0 ? [toned(palette.distance.clone().multiply(this.tint).multiplyScalar(this.scene.backgroundIntensity))] : [];
    this.pixels.passing = this.colours.length ? [sky, ...far] : [];
    // The background takes the place of colours nearly like it, or the two would draw a halo around the block. Where there are many, one
    // sees no step from one to the next, and at night much would be missing that is as dark as the sky. By day and by night those
    // are always the same. Only when the sky has become a little different, or snow comes or goes, is the picture given a new set: that
    // costs something, the more colours there are, and at dawn it would otherwise happen in almost every picture.
    if (this.labs?.of !== this.colours) this.labs = { of: this.colours, at: this.colours.map((c) => oklab(new Color(c))) };
    const [here, labs] = [oklab(sky), this.labs.at];
    const cold = this.snow.mesh.visible && this.colours.length >= 256;
    if (this.given?.of === this.colours && this.given.cold === cold && this.given.sky.distanceTo(here) < 0.012) return;
    this.given = { of: this.colours, cold, sky: here };
    this.pixels.colours = this.colours.length ? [...this.colours.filter((_, i) => labs[i].distanceTo(here) > (this.colours.length > 1024 ? 0.015 : 0.05)), ...(cold ? palette.wintry : [])] : [];
  }

  setSky(name: Sky): void {
    this.sky = name;
    const shade = palette.skies[name][2];
    const [inner, edge] = palette.skies[name].map((c) => `#${new Color(c).multiply(this.tint).getHexString()}`);
    // With few colours, a background that fades would be full of dots.
    const even = this.pixels.size > 0 && this.colours.length > 0;
    const outer = even ? inner : edge;
    this.addSky();
    this.floor.setShade(shade);
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(256, 330, 20, 256, 256, 400);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    (this.scene.background as CanvasTexture | null)?.dispose();
    this.scene.background = texture;
  }

  turn(by: number): void {
    this.turns += by;
  }

  get closeUp(): boolean {
    return this.following !== undefined;
  }

  whole(): void {
    this.running = false;
    this.endTrip();
    const b = this.block;
    if (!b) return;
    const sky = Math.max(0, this.clouds.top - b.w * 0.12); // clouds need room as well
    this.aim.set(0, (b.high - b.low) * 0.25 - 1.5 + sky * 0.4, 0);
    const wide = (b.w + b.h) * Math.SQRT1_2;
    const aspect = (this.canvas.clientWidth - this.covered) / Math.max(1, this.canvas.clientHeight);
    this.following = undefined;
    this.span = Math.max((wide / aspect) * 1.08, wide * 0.7 + 3 + sky * 0.8);
    this.onView?.(false);
  }

  /** So that about this many cells fit into the height of the picture. */
  closer(cells: number): void {
    this.span = Math.max(this.closest, cells);
  }

  /** What one looks at, in cells from the corner of the block, and how far the world is turned. */
  get middle(): [number, number] {
    return [this.target.x + (this.block?.w ?? 0) / 2, this.target.z + (this.block?.h ?? 0) / 2];
  }
  get turned(): number {
    return this.turns * (Math.PI / 2);
  }

  /** Stays where it is, with nobody any more. */
  letGo(): void {
    if (!this.following) return;
    this.following = undefined;
    this.onView?.(false);
  }

  /** The same, because one moves the land oneself. */
  private pullAway(): void {
    if (!this.following) return;
    this.following = undefined;
    this.onView?.(false, true);
  }

  /** Whether blades of grass stand in a cell. */
  grassy(x: number, y: number): boolean {
    const b = this.block;
    return !!b && b.inside(Math.floor(x), Math.floor(y)) && b.veg(Math.floor(x), Math.floor(y)) === Veg.GRASS;
  }

  /** Looks at a place in the block at once. */
  lookAt(x: number, y: number): void {
    this.following = undefined;
    this.place(x, y, this.aim);
  }

  /** Goes close to something and stays with it. */
  follow(thing: Object3D): void {
    this.running = false;
    this.endTrip();
    this.following = thing;
    this.span = this.closest;
    this.onView?.(true);
  }

  private trip?: Trip;
  /** Goes to see something and comes back to where one is. `wide`: how much of the land around it one sees, 1 as close as one gets. False
   *  if it doesn't: one sees it well already, or has the land in one's hand. */
  visit(at: Vector3, stay: number, wide: number, then?: () => void): boolean {
    const sight: Sight = { at: at.clone(), span: this.closest * wide, stay, then };
    if (this.held || this.rises) return false;
    if (this.trip) return this.trip.also(sight);
    if (this.target.distanceTo(at) < this.zoom * 0.25 && this.zoom < sight.span * 1.5) return false;
    this.trip = new Trip({ zoom: this.zoom, target: this.target }, sight);
    return true;
  }
  private endTrip(): void {
    const { trip } = this;
    this.trip = undefined;
    trip?.begin();
    trip?.left?.then?.();
  }
  /** One takes over oneself, on such a trip: from what one sees. */
  private takeOver(): void {
    if (!this.trip) return;
    this.endTrip();
    this.pullAway();
    this.aim.copy(this.target);
    this.span = this.zoom;
  }
  /** Whether a button of the mouse is down on the land. */
  private held = false;

  private readonly fling = new Fling();
  /** Let go of, and not yet at rest. */
  private running = false;

  private listen(): void {
    const c = this.canvas;
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.takeOver();
      this.span = MathUtils.clamp(this.span * Math.exp(e.deltaY * 0.0012), this.closest, 160);
    }, { passive: false });
    // A hand is never quite still: only from a few pixels on is it a drag.
    let from: [number, number] | null = null;
    let dragging = false;
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      this.held = true;
      [from, dragging] = [[e.offsetX, e.offsetY], false];
      this.fling.start();
      // Caught while it was still running on.
      if (this.running) [this.aim.x, this.aim.z] = [this.target.x, this.target.z];
      this.running = false;
    });
    c.addEventListener("pointerup", (e) => {
      if (from && !dragging && e.button === 0) this.onPick?.(e.offsetX, e.offsetY);
      if (dragging && this.block) {
        const [x, z] = this.fling.rest(e.timeStamp);
        this.aim.x = landing(this.aim.x, x, this.block.w / 2);
        this.aim.z = landing(this.aim.z, z, this.block.h / 2);
        this.running = true;
      }
      [from, dragging] = [null, false];
      this.held = false;
    });
    c.addEventListener("pointercancel", () => (this.held = false));
    c.addEventListener("contextmenu", (e) => {
      if (this.onPickOther?.(e.offsetX, e.offsetY)) e.preventDefault();
    });
    c.addEventListener("dblclick", (e) => this.onPickTwice?.(e.offsetX, e.offsetY));
    c.addEventListener("pointerleave", () => (this.pointed = null));
    c.addEventListener("pointermove", (e) => {
      this.pointed = e.pointerType === "touch" ? null : [e.offsetX, e.offsetY];
      if (!e.buttons) return void c.classList.toggle("over", this.pickable?.(e.offsetX, e.offsetY) ?? false);
      if (!dragging && from && Math.hypot(e.offsetX - from[0], e.offsetY - from[1]) < 5) return;
      dragging = true;
      this.takeOver();
      this.pullAway();
      // Along the ground, as if one held it.
      const unit = this.zoom / c.clientHeight;
      const across = -e.movementX * unit;
      const along = (-e.movementY * unit) / Math.sin(MathUtils.degToRad(this.tilt));
      const [x, z] = [Math.cos(this.yaw) * across + Math.sin(this.yaw) * along, -Math.sin(this.yaw) * across + Math.cos(this.yaw) * along];
      this.aim.x += x;
      this.aim.z += z;
      this.fling.moved(x, z, e.timeStamp);
      this.target.copy(this.aim);
    });
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.pixels.size = even(this.pixelSize, this.renderer.getPixelRatio()); // another screen may have finer ones
    this.renderer.setSize(w, h, false);
    this.span = Math.max(this.span, this.closest);
  }

  /** How far off the camera is: beyond the corners, wherever one looks, or it would cut off the nearest. */
  private get away(): number {
    return Math.max(200, this.block ? Math.hypot(this.block.w, this.block.h) : 0);
  }

  private frame(t: number): void {
    if (this.pace.aims) this.gauge.begin();
    this.draw(t);
    this.gauge.end();
  }

  private travel(trip: Trip, dt: number): void {
    trip.home = { zoom: this.zoom, target: this.target.clone() };
    trip.pass(dt);
    const { zoom, target } = trip.view;
    this.zoom = zoom;
    this.target.copy(target);
    if (trip.near) trip.begin(); // only now: how it sounds depends on where one is
    if (!trip.done) return;
    this.trip = trip.left && new Trip(trip.home, trip.left);
  }

  private draw(t: number): void {
    const dt = MathUtils.clamp(t - this.last, 0, 0.1);
    const ease = 1 - Math.exp(-dt * 9); // the same pace at any frame rate
    this.yaw += (this.turns * (Math.PI / 2) - this.yaw) * ease;
    if (!(Math.abs(this.yaw - this.told) < 0.002)) this.onTurn?.((this.told = this.yaw));
    if (this.trip) this.zoom = this.trip.home.zoom, this.target.copy(this.trip.home.target);
    this.zoom += (this.span - this.zoom) * ease;
    this.target.lerp(this.aim, this.running ? 1 - Math.exp(-dt * REST) : ease);
    if (this.trip) this.travel(this.trip, dt);

    let [w, h] = [this.canvas.clientWidth, Math.max(1, this.canvas.clientHeight)];
    const unit = this.zoom / h;
    const size = this.pixels.size;
    if (size) [w, h] = this.pixels.fit(w, h).map((n) => n * size);
    Object.assign(this.camera, { left: (-unit * w) / 2, right: (unit * w) / 2, top: (unit * h) / 2, bottom: (-unit * h) / 2, near: 1, far: 2 * this.away + 200 });
    this.shown = [w, h];
    this.camera.setViewOffset(w, h, this.covered / 2, 0, w, h);
    const e = MathUtils.degToRad(this.tilt);
    const middle = this.target.clone();
    let [across, up] = [0, 0];
    if (size) {
      // The view moves over the world by whole pixels, or every edge would flicker.
      for (const [axis, i] of [[new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), 0], [new Vector3(-Math.sin(this.yaw) * Math.sin(e), Math.cos(e), -Math.cos(this.yaw) * Math.sin(e)), 1]] as const) {
        const at = this.target.dot(axis) / (unit * size);
        if (i) up = Math.round(at);
        else across = Math.round(at);
        middle.addScaledVector(axis, (Math.round(at) - at) * unit * size);
      }
    }
    this.camera.position.set(Math.sin(this.yaw) * Math.cos(e), Math.sin(e), Math.cos(this.yaw) * Math.cos(e)).multiplyScalar(this.away).add(middle);
    this.camera.lookAt(middle);
    this.bounce.position.set(Math.sin(this.yaw - 0.25), 0.12, Math.cos(this.yaw - 0.25)).multiplyScalar(50).add(this.target);
    this.bounce.target.position.copy(this.target);
    this.camera.updateProjectionMatrix();

    const step = this.spring(dt);
    const busy = this.raise(BUILDING);
    if (this.land && this.block) {
      this.land.update(t);
      fray.frayFine.value = fitTurf(unit * (size || 1.3));
      this.flow.update(t, dt, this.zoom);
      blow(t, dt, this.wind);
      this.grass.update(this.cell, this.yaw, this.target, Math.hypot(w / 2, h / 2 / Math.sin(e)) / this.cell, this.part("grass", FEWEST.grass), busy);
      const leaves = (this.leafy = showLeaves(this.cell, this.part("leaves", FEWEST.leaves)));
      this.pace.work = this.gauge.ms;
      const { forced } = this;
      const spare = (leaves && !forced.has("leaves")) || (this.grass.group.visible && !forced.has("grass")) || (bedCosts() && !forced.has("bed_steps")) || (this.pixels.shafts.now > 0.01 && !forced.has("light_haze")) || this.pace.steps > 0;
      this.pace.frame(t - this.last, spare ? this.cell : 0);
      if (this.pace.step !== this.way) this.go(this.pace.step); // for the next picture
      easeBed(this.part("bed_steps"));
      const foliage = this.plants?.getObjectByName(LEAVES);
      if (foliage) foliage.visible = leaves;
      const day = 1 - this.dark;
      // It belongs to the world: counted from the middle of the block to its far corner, wherever one looks.
      const across = ((Math.abs(Math.sin(this.yaw)) * this.block.w + Math.abs(Math.cos(this.yaw)) * this.block.h) / 2) * Math.cos(e);
      const look = middle.clone().sub(this.camera.position).normalize();
      setHaze(-look.dot(this.camera.position), across, day, this.tint);
      const light = (color: Color, strength: number) => color.clone().multiplyScalar(strength / Math.PI);
      this.clouds.update(dt, look, this.sun.position, light(this.sun.color.clone().lerp(new Color("#ffffff"), 0.55 * day * day), this.sun.intensity), light(this.air.color, this.air.intensity), day, 1 - MathUtils.smoothstep(this.cell / this.closestCell, ...CLOUDS_FADE), this.wind);
      const soft = this.pixels.veil !== null;
      this.clouds.marking = !(size > 0 && soft); // for the fog, and for the outlines that show on them
      this.clouds.banded = !(size > 0 && soft);
      if (this.pixels.fog.shown) {
        const lamps: PointLight[] = [];
        this.scene.traverse((o) => void (o instanceof PointLight && lamps.push(o)));
        // Lit from all around; what the sun adds goes through it.
        const air = light(this.sun.color, this.sun.intensity * 0.5).add(light(this.air.color, this.air.intensity * 0.65));
        this.pixels.fog.update(dt, billowy(), air, this.wind, lamps);
      }
      const { shafts } = this.pixels;
      shafts.now = shafts.strength > 0 ? hazy(this.hour, this.twilight.hours, shafts.day) * this.arise.air : 0;
      shafts.spared = this.part("light_haze");
      if (shafts.now > 0) shafts.update(dt, billowy(), this.sun, light(this.air.color, this.air.intensity * 0.3), this.pixels.fog.ground, this.wind);
      this.rain.group.visible = this.clouds.raining && this.arise.air > 0.5;
      const { land, block } = this;
      this.rain.below = { w: block.w, h: block.h, wet: (x, y) => block.wet(x, y) && !this.snow.frozen(x, y), snows: (x, y) => this.snow.snows(x, y), rain: (x, y) => this.clouds.rainAt(x, y), heightAt: land.heightAt, waterAt: land.waterAt };
      this.rain.update(t, dt, this.clouds.base, (this.right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw))), (this.pixel = unit * (size || 1.3)), this.wind, this.wetLight);
      this.insects.update(t, dt, this.pixel, this.nighttime, this.wind, this.rain.below.rain);
      this.peer(t, dt, block);
      this.birds.update(t, dt, this.pixel, () => this.nighttime < 0.25 && this.rainInSight().share <= this.birdRain, this.passing);
      this.fish.update(t, dt, this.pixel, this.nighttime);
      glinting.value = this.cell > 68;
      this.wildfire.update(t, dt, this.dark, this.yaw);
      this.impact.update(t, this.dark);
      this.onFrame?.(t, step);
      this.splashes.update(dt, this.pixel, this.wetLight);
      this.snow.update(dt, this.pixel);
      this.spindrift.update(dt, this.block, this.snow.mesh, this.snow.per, busy);
      this.sanddust.update(dt, busy);
      if (this.following) this.aim.copy(this.following.position).add(new Vector3(0, 0.5, 0));
    }
    this.last = t;
    this.floor.prepare(this.renderer);
    const [{ outlines }, plants] = [this.pixels, this.plants?.children ?? []];
    outlines.cover = this.land ? [...this.land.solid, ...plants.filter((o) => o.name.startsWith("rock")), ...this.built()] : [];
    outlines.trees = givesWay.value ? [] : plants.filter((o) => TREES.test(o.name));
    const foliage = givesWay.value ? undefined : this.plants?.getObjectByName(LEAVES);
    outlines.leaves = foliage?.visible ? (foliage.children as InstancedMesh[]).filter((o) => TREES.test(o.name.replace("leaves of ", ""))) : [];
    if (size) this.pixels.render(this.renderer, this.scene, this.camera, across, up);
    else this.pixels.plain(this.renderer, this.scene, this.camera);
    this.pictures++;
    this.onShown?.(dt);
  }

  stop(): void {
    this.renderer.setAnimationLoop(null);
    this.pixels.dispose();
    this.renderer.dispose();
  }
}

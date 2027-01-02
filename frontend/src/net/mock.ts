/** A stand-in for the running simulation: it tells the page a made-up story, and answers what the panels ask. */

import { Block, LAYER, Mat, Veg } from "../scene/block";
import type { Header } from "./frame";
import { type Being, type Choice, type Chronicle, type Happening, type Inspected, type Length, type Keeping, type Listener, type Me, placeOf, type Save, type SaveState, type Source, type Status, type Thing } from "./link";
import { cast, CHAPTERS, DAY, future, learned, made, NOW, past, reported, reportsOf, type Role, savesOf, tunable, visitor } from "./story";

/** full: three days with much to tell. new: a world that has just begun, with empty panels. offline: no simulation. */
/** "night": as "full", but at ten in the evening. */
/** "monster": the same at dusk, and the monster comes through. */
export type Mock = "full" | "night" | "monster" | "new" | "over" | "stuck" | "waits" | "offline";
const BEAT = 250; // ms
/** Of the monster: for how many beats it roars first, and how many cells it walks in each after that. */
const [ROARS, PACE] = [16, 0.2];
/** At the highest speed: so many times as fast. */
const MAX = 200;

/** Now, as the simulation writes it. */
const stamp = () => {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
};

type Asked = { type: string; do?: string; [key: string]: unknown };

/** Made-up worlds only show the buttons. */
const KEEPING: Keeping = { files: true, keepIn: "folder" };

export class MockWorld implements Source {
  private roles!: Role[];
  private readonly events: Happening[] = [];
  private status!: Status;
  private readonly timer: ReturnType<typeof setInterval>;
  private block?: Block;
  private loaded?: Block;
  private seed = 42;
  private began = 0;
  private readonly saves: Save[] = savesOf();
  private readonly tunable = tunable();
  private chronicle!: Chronicle;
  private next = 0;
  private due!: number;
  private shift = 0;
  private ids = 0;
  /** Whether the monster comes, and for how many beats it has been on its way. */
  private visited = false;
  /** How many come side by side. */
  private lanes = 1;
  private since = 0;

  constructor(
    private readonly to: Listener,
    private kind: Mock = "full",
    load: () => Promise<Block> = () => Block.load("valley"),
  ) {
    this.start(kind);
    if (kind === "night") this.later(22);
    this.visited = kind === "monster";
    if (this.visited) this.later(19);
    this.timer = setInterval(() => this.beat(), BEAT);
    if (kind === "offline") setTimeout(() => to.problem("Tonglands isn't running. Start it with: uv run tonglands"));
    else void load().then((block) => this.begin(block));
  }

  /** The story from its beginning, or a world in which nothing has happened yet. */
  private start(kind: Mock, hour = 6): void {
    const fresh = kind === "new";
    this.kind = kind === "night" || kind === "monster" ? "full" : kind;
    this.homes = undefined;
    [this.next, this.shift] = [0, 0];
    this.events.length = 0;
    this.roles = cast();
    if (fresh) {
      // The first ones as they open their eyes.
      this.roles = this.roles.filter((r) => ["Momo", "Pip", "Zuzu", "Tuffo", "Fluffo", "Bubbo"].includes(r.being.id));
      this.roles.forEach(({ being: b, details: d }) => {
        Object.assign(b, { state: "standing", energy: 10000, carries: undefined, starving: undefined, calls: undefined, grown: undefined, old: undefined });
        Object.assign(d, {
          state: "standing", energy: 10000, thoughts_left: 250, thought: "", thoughts: [], action: null, plan: null, target_is: undefined, too_young_for: [], looks: "grown", age_ticks: 2.5 * DAY, memory: [], notebook: [], bonds: [],
          knows: CHAPTERS.filter((_, i) => i % 3 === b.id.length % 3), knows_not: CHAPTERS.filter((_, i) => i % 3 !== b.id.length % 3), parents: [], children: [], skills: {}, carrying: [], wood: 0, spears: 0, water: 0, seeds: {},
        });
      });
    } else for (const e of past) this.events.push({ ...e, id: ++this.ids });
    if (kind === "over") {
      this.roles.forEach(({ being: b, details: d }) => {
        Object.assign(b, { alive: false, state: "dead", energy: 0, calls: undefined, starving: undefined, carries: undefined });
        Object.assign(d, { alive: false, state: "dead", energy: 0, cause: d.cause ?? "starved" });
      });
      this.events.push({ id: ++this.ids, tick: NOW - 1, kind: "died", agent: "Momo", cause: "starved" });
    }
    const tick = fresh ? Math.ceil((hour / 24) * DAY - 1e-6) : NOW;
    this.began = fresh ? tick : 0;
    clearTimeout(this.writer);
    const reports = fresh ? [] : reportsOf();
    this.chronicle = { reports, writing: "", error: "", since: reports.at(-1)?.to_tick ?? tick, again: reports.at(-1)?.from_tick ?? null, models: [{ name: "Qwen", paid: false }, { name: "Haiku 5.5", paid: true }], model: "Qwen" };
    this.due = tick + future[0].after;
    this.status = { tick, time_of_day: (tick % DAY) / DAY, wind_dir: 0.6, wind_strength: 0.7, cloud_speed: 0.3, running: false, waiting_for_minds: false, speed: this.status?.speed ?? 0,
      stuck: kind === "stuck" ? { why: "spent" } : kind === "waits" ? { why: "waits", said: "Anthropic can't be reached" } : null,
      ended: kind === "over" ? { lived: 11, last: { agent: "Momo", cause: "starved", tick: NOW - 1 } } : null,
      actual_speed: 1, tick_ms: 1.4, takes: 1.8, takes_of: 20, works_ms: 1.4, works_of: 100, overruns: 0, errors: 0, error: null, burning: 0, deer: 0, wolves: 0,
      climate: { raining: fresh ? 0 : 6.3, clouds: fresh ? 12 : 31.5, temp_min: 11.2, temp_max: 16.8, surface: 412, soil: 187, vapour: 96, cloud: 21 },
      stocks: { water: 23.44, wood: [18.25, 1167], food: [6.5, 58], metal: [0.38, 13], grass: 41.2, soil: 62.1, sand: 7.9, clay: 3.05, stone: 3.13 },
      minds: { model: fresh ? "not yet asked" : "online", thinking: 0, calls: fresh ? 0 : 1284, tokens: fresh ? 0 : 2914300, errors: 0, last_error: "", avg_seconds: fresh ? 0 : 3.4, avg_of: fresh ? 0 : 100, usd: fresh ? 0 : 0.0291, switch: true, dealt: null, limit: 5, world_from: 0, models: [{ name: "Qwen", ready: true, wanted: true, share: 1, state: "online", said: "", living: 5, calls: fresh ? 0 : 96, read: fresh ? 0 : 206400, written: fresh ? 0 : 11600, judged: fresh ? 0 : 3, world: fresh ? null : { calls: 903, read: 1941000, written: 109100, judged: 12 }, most: fresh ? 0 : 8650, holds: 8192 }, { name: "Haiku 5.5", ready: true, wanted: true, share: 1, state: "online", said: "", living: 2, calls: fresh ? 0 : 35, read: fresh ? 0 : 75200, written: fresh ? 0 : 4200, world: fresh ? null : { calls: 381, read: 818400, written: 45800, reports: 2, usd: 0.2141 }, most: fresh ? 0 : 10321, holds: null, usd: fresh ? 0 : 0.0209 }, ...(fresh ? [] : [{ name: "GPT-6 Luna", ready: true, wanted: false, share: 0, state: "online", said: "", living: 0, calls: 24, read: 180100, written: 3500, world: null, usd: 0.0082 }])] },
    };
  }

  /** The field of the story grows grain, and nothing wild stands where they have built. */
  private planted(block: Block): Block {
    if (this.kind === "new") return block;
    const { veg, growth, food } = block.frame.layers;
    const layers = { ...block.frame.layers, veg: veg.slice(), growth: growth.slice(), food: food.slice() };
    const { crops = [], shelters = [], houses = [], campfires = [], structures = [] } = this.header();
    for (const [x, y] of [...shelters, ...houses, ...campfires, ...structures]) layers.veg[y * block.w + x] = Veg.GRASS;
    for (const [x, y, kind, grown] of crops) [layers.veg[y * block.w + x], layers.growth[y * block.w + x], layers.food[y * block.w + x]] = [kind, grown * 255, 0];
    return new Block({ header: block.frame.header, layers }, block.sides);
  }

  private begin(loaded: Block): void {
    this.loaded = loaded;
    const block = (this.block = this.planted(loaded));
    const { w, h } = block;
    this.to.problem(null);
    this.to.world({ outdated: false, seed: this.seed, width: w, height: h, day_ticks: DAY, landscape: "hills", began: this.began, starts: 6, founders: 6, leaps: true, summons: true }, { x: 0, y: 0, w, h });
    this.to.said([...this.events], [...this.events]);
    this.to.saves([...this.saves], true, KEEPING);
    this.to.autosave({ on: false, minutes: 5 });
    this.to.params(structuredClone(this.tunable));
    this.to.chronicle(structuredClone(this.chronicle));
    this.tell();
    this.to.land({ header: { ...block.frame.header, ...this.header() }, layers: block.frame.layers }, block.sides);
    this.tell();
  }

  close(): void {
    clearInterval(this.timer);
    clearTimeout(this.writer);
    clearInterval(this.legs);
  }

  /** Goes on to that hour. */
  private later(hour: number): void {
    const by = (((Math.ceil((hour / 24) * DAY - 1e-6) - Math.floor(this.status.tick)) % DAY) + DAY) % DAY;
    this.status.tick += by;
    this.due += by;
    this.status.time_of_day = (this.status.tick % DAY) / DAY;
  }

  send(message: object): void {
    const m = message as { type: string; action?: string; speed?: number; id?: string };
    if (m.type === "set_time") {
      this.later((message as { hour: number }).hour);
      return this.tell();
    }
    if (m.type === "model" || m.type === "deal_models") {
      const { id, name } = message as { id?: string; name?: string };
      const minds = this.status.minds!;
      const of = this.roles.filter((r) => r.being.alive && !r.being.human && (!id || r.being.id === id));
      of.forEach((r, i) => ((r.details.model = name ?? minds.models![i % 2].name), delete r.details.fills));
      if (!id) minds.dealt = { said: `Now ${Math.ceil(of.length / 2)} have ${minds.models![0].name} and ${Math.floor(of.length / 2)} have ${minds.models![1].name}.`, tick: this.status.tick };
      if (id && of[0]) setTimeout(() => this.to.about(structuredClone(of[0].details)));
      return this.tell();
    }
    if (m.type === "summon") {
      const { many } = message as { many: number };
      if (!this.visited) [this.visited, this.since, this.lanes] = [true, 0, 0];
      const came = Math.min(many, 10 - this.lanes);
      this.lanes += came;
      this.to.summoned({ wanted: many, came });
      return this.tell();
    }
    if (m.type === "set_param" || m.type === "default_params") {
      const { section, key, value } = message as { section?: string; key?: string; value?: number };
      if (this.tunable.difficulty && (section === "difficulty" || m.type === "default_params")) this.tunable.difficulty.level = value ?? this.tunable.difficulty.default;
      for (const p of this.tunable.params) if (m.type === "default_params" || (p.section === section && p.key === key)) p.value = m.type === "default_params" ? p.default! : value!;
      return void setTimeout(() => this.to.params(structuredClone(this.tunable)), 60);
    }
    if (m.type === "avatar_options") return this.options(message as { x: number; y: number; id: string; n: number });
    if (m.type === "avatar" || m.type === "avatar_state") return this.person(message as { type: string; do?: string; [key: string]: unknown });
    if (m.type === "chronicle_now") return this.report((message as { length: Length }).length, (message as { model?: string }).model);
    if (m.type === "autosave") {
      const { on } = message as { on: boolean };
      this.to.autosave({ on, minutes: 5 });
      if (on) setTimeout(() => this.to.autosave({ on, minutes: 5, tick: Math.floor(this.status.tick), at: stamp() }), 400);
      return;
    }
    if (m.type === "save" || m.type === "load") return this.keep(message as { type: string; name?: string });
    if (m.type === "download") return this.to.file?.({ ref: (message as { ref: number }).ref, name: "", problem: "this world is only made up, so there is no file of it" });
    if (m.type === "open_file") return void setTimeout(() => this.to.saveState({ problem: "this world is only made up and can't open files" }), 300);
    if (m.type === "delete_save") {
      const { name } = message as { name: string };
      this.saves.splice(this.saves.findIndex((s) => s.name === name), 1);
      this.to.saves([...this.saves], true, KEEPING);
      return this.to.saveState({ deleted: name });
    }
    if (m.type === "control" && m.action === "reset") {
      // Always the same valley, but from its first day.
      this.seed = (message as { seed: number }).seed;
      this.start("new", (message as { hour?: number }).hour);
      this.begin(this.loaded!);
    } else if (m.type === "control") {
      if (m.action) this.status.running = m.action === "play";
      if (this.status.running && this.roles.some((r) => r.being.human)) setTimeout(() => this.goOn());
      if (m.speed !== undefined) this.status.speed = m.speed;
      this.tell();
    } else if (m.type === "inspect") {
      const place = placeOf(this.inspect(message as { x: number; y: number }));
      setTimeout(() => this.to.place(place));
    } else if (m.type === "agent") {
      const role = this.roles.find((r) => r.being.id === m.id);
      // Later, as over a real connection, and a copy, so that nobody sees it change.
      if (role) setTimeout(() => this.to.about(structuredClone(role.details)));
    }
  }

  /** What there is in a cell, as the simulation would send it: things from the story, what grows there, and ground that
   *  fits to what one sees. */
  private inspect({ x, y }: { x: number; y: number }): Inspected {
    const b = this.block!;
    const things: Thing[] = this.kind === "full" && made[`${x},${y}`] ? [made[`${x},${y}`]] : [];
    const nature: Thing[] = [];
    const [growth, food, moisture, water] = [b.growth(x, y), b.food(x, y), b.moisture(x, y), b.wet(x, y) ? b.depth(x, y) : 0];
    const names: Record<number, string> = { [Veg.BUSH]: "Bush", [Veg.TREE]: "Tree", [Veg.GRAIN]: "Wild grain", [Veg.BERRY]: "Berry bush", [Veg.FRUIT_TREE]: "Fruit tree", [Veg.ROOTS]: "Wild roots", [Veg.MUSHROOM]: "Pink mushrooms", [Veg.TOADSTOOL]: "White mushrooms" };
    const name = names[b.veg(x, y)];
    if (water) {
      nature.push({ title: "Lake", facts: [`${water.toFixed(1)} layers deep here, ${water > 0.5 ? "too deep to walk through" : "shallow enough to walk through"}`, water > 0.3 ? "Many fish" : "Too shallow for fish"], bars: water > 0.3 ? [{ name: "Fish", share: 0.72 }] : [] });
    } else if (name && !things.length) {
      const gives = name === "Tree" ? [`Gives ${Math.floor(growth / 0.2)} pieces of wood`] : name === "Bush" ? [] : [food >= 0.05 ? `Bears ${food.toFixed(2)} food` : "Bears nothing right now"];
      nature.push({ title: name, facts: [...gives, `${Math.round(growth * 100)}% grown, ${(2 + ((x * 7 + y * 3) % 40) / 10).toFixed(1)} days old`], bars: [{ name: "Growth", share: growth }] });
    }
    // As high as the four cells that meet there are on average, in layers.
    const high = (i: number, j: number) => b.ground(Math.max(0, Math.min(b.w - 1, i)), Math.max(0, Math.min(b.h - 1, j))) / LAYER;
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => (high(x + i - 1, y + j - 1) + high(x + i, y + j - 1) + high(x + i - 1, y + j) + high(x + i, y + j)) / 4);
    const mats = Object.fromEntries(Object.entries(Mat).map(([k, v]) => [v, k.toLowerCase()]));
    const surface = mats[b.surface(x, y)];
    // Two or three layers of what lies on top, clay in some places, and stone with a little ore below.
    const top = surface === "stone" ? 0 : 1 + ((x + y * 2) % 3);
    const column = Array.from({ length: 6 }, (_, i) => (i < top ? surface : i === top && (x + y) % 2 ? "clay" : i === 4 && (x * 5 + y * 3) % 7 === 0 ? "ore" : "stone"));
    const veg = Object.keys(Veg)[Object.values(Veg).indexOf(b.veg(x, y) as 0)].toLowerCase();
    return {
      x, y, things, nature, beings: this.roles.map((r) => r.being.id), veg, surface, spring: false, burning: false, column,
      slope: { falls: Math.max(...corners) - Math.min(...corners), most: 1 },
      values: {
        water, growth, food, moisture, fertility: 0.35 + 0.5 * moisture, temperature: 14, rain: 0, fuel: veg === "none" ? 0 : 0.2, ash: b.ash(x, y), gw_depth: water ? -water : 5.6 - 5 * moisture,
        elev: b.ground(x, y), soil: 0.3 * moisture, fish: water > 0.3 ? 0.72 : 0, vigor: 0.6 + 0.4 * moisture, heat: 0, humidity: 0.68, cloud: 0.021,
      },
      structure: things.some((t) => t.title === "Wall") ? "wall" : null, shelter: things.some((t) => t.title === "Shelter") ? 1 : 0, river: false, flow: 1 + ((x * 13 + y * 7) % 40),
      plant: { tended: things.some((t) => t.title.includes("planted")) ? 0.8 : 0, age_days: 2 + ((x * 7 + y * 3) % 40) / 10, genome: { yield: 0.9 + ((x * 5 + y) % 30) / 100, drought: 0.2 + ((x + y * 3) % 40) / 100, speed: 0.95 + ((x * 3 + y) % 20) / 100 } },
    };
  }

  private writer?: ReturnType<typeof setTimeout>;

  /** The model takes a while, and the world goes on meanwhile. */
  private report(length: Length, model = "Qwen"): void {
    const c = this.chronicle;
    if (c.writing) return;
    const to = Math.floor(this.status.tick);
    const from = to > c.since ? c.since : c.again;
    const tell = (change: Partial<Chronicle>) => this.to.chronicle(structuredClone(Object.assign(c, change)));
    if (from === null || this.kind === "new") return tell({ error: "Nothing has happened yet that could be told." });
    tell({ writing: length, writer: model, error: "" });
    this.writer = setTimeout(() => tell({ writing: "", since: to, again: from, reports: [...c.reports, { id: c.reports.length + 1, from_tick: from, to_tick: to, length, model, text: reported[length] }] }), 2500);
  }

  /** Saves and loads take a moment, as they do in the simulation. */
  private keep(m: { type: string; name?: string; overwrite?: boolean }): void {
    const { tick } = this.status;
    const answer = (state: SaveState, ms = 700) => void setTimeout(() => this.to.saveState(state), ms);
    if (m.type === "load") {
      const save = this.saves.find((s) => s.name === m.name)!;
      return void setTimeout(() => {
        this.seed = save.seed;
        this.start("full");
        this.begin(this.loaded!);
        this.to.saveState({ loaded: save.name, tick: Math.floor(this.status.tick) });
      }, 700);
    }
    const name = m.name || `seed ${this.seed}, day ${(tick / DAY).toFixed(1)}`;
    if (!/^[\w-][\w\-., ()]{0,59}$/.test(name)) return answer({ problem: "a name has up to 60 letters, digits, spaces, dots, commas, hyphens or brackets" }, 100);
    const old = this.saves.findIndex((s) => s.name === name);
    if (old >= 0 && !m.overwrite) return answer({ exists: name }, 100);
    if (old >= 0) this.saves.splice(old, 1);
    const saved = stamp();
    this.saves.unshift({ name, saved, day: tick / DAY, seed: this.seed, size: [this.block!.w, this.block!.h], alive: this.roles.filter((r) => r.being.alive).length });
    setTimeout(() => this.to.saves([...this.saves], true, KEEPING), 690);
    answer({ saved: name, tick: Math.floor(tick) });
  }

  /** An empty rowboat, in the first deep water beside land. */
  private get moored(): [string, number, number, number, null][] {
    const b = this.block;
    if (!b) return [];
    for (let y = 1; y < b.h - 1; y++) for (let x = 1; x < b.w - 1; x++) if (b.wet(x, y) && b.depth(x, y) > 0.5 && !b.wet(x - 1, y)) return [["boat1", x, y, 0.8, null]];
    return [];
  }

  private header(): Partial<Header> {
    if (this.kind === "new") return { campfires: [], shelters: [], structures: [], spears: [], crops: [], deer: [["mellow1", 24, 6, "grazing", 1, 1, 8], ["mellow2", 26, 7, "grazing", 1, 1, 8]], wolves: [], events: [] };
    return {
      campfires: [[8, 12, 500]], shelters: [[7, 10, 0.9]],
      houses: [[13, 9, 1, "rect", "stone", "straw", null], [14, 9, 1, "round", "clay", "straw", [0.6, 0.4]], [14, 10, 1, "rect", "clay", "straw", null], [18, 11, 0.6, "rect", "stone", "wood", null]], boats: this.moored, structures: [[5, 9, 1, 0.7], [5, 10, 1, 0.8], [5, 11, 1, 0.35]], spears: [[14, 14]], lying: [[16, 13, "axe", 9], [17, 14, "wood", 2]], events: [],
      crops: [[11, 14, Veg.GRAIN, 0.6, 0, 0.6], [12, 14, Veg.GRAIN, 0.5, 0, 0.4], [11, 15, Veg.GRAIN, 0.7, 0, 0.3]],
      deer: [["mellow1", 24, 6, "grazing", 1, 1, 8], ["mellow2", 26, 7, "grazing", 1, 0.55, 8], ["mellow3", 25, 8, "resting", 0.4, 1, 3]],
      wolves: [["snarl1", 31, 12, "resting", 1], ["snarl2", 27, 11, "dead", 0, ["Killed by Tuffo", "2.0 meat on it, rotten in 4.2 days"]]],
    };
  }

  /** Trees in its way are broken, and some beside it: they are gone, and a stump is left. */
  private trodden = -1;
  private breaks(to: number, y: number): void {
    const b = this.block!;
    if (to <= this.trodden) return;
    const { veg, broken = new Uint8Array(b.w * b.h), growth } = b.frame.layers;
    const layers = { ...b.frame.layers, veg: veg.slice(), growth: growth.slice(), broken: broken.slice() };
    let fell = false;
    for (let x = this.trodden + 1; x <= to; x++) {
      for (let dy = -1; dy <= 1; dy++) {
        const k = (y + dy) * b.w + x;
        if (y + dy < 0 || y + dy >= b.h || (veg[k] !== Veg.TREE && veg[k] !== Veg.FRUIT_TREE) || (dy && b.random(x, y + dy, 7) > 0.4)) continue;
        [layers.veg[k], layers.growth[k], layers.broken[k], fell] = [Veg.NONE, 0, 255, true];
      }
    }
    this.trodden = to;
    if (!fell) return;
    this.block = new Block({ header: b.frame.header, layers }, b.sides);
    this.to.land({ header: { ...b.frame.header, ...this.header() }, layers }, b.sides);
  }

  /** Right across the block, step by step. On the way it roars, and strikes twice. */
  private passing(): Header["monsters"] {
    const b = this.block;
    if (!this.visited || !b) return undefined;
    // At its own pace, however fast the clock runs: one wants to watch it.
    const gone = this.since;
    const x = Math.floor(Math.max(0, gone - ROARS) * PACE);
    if (x >= b.w) return void (this.visited = false);
    const last = [90, 40].find((t) => gone >= t);
    return Array.from({ length: Math.min(this.lanes, b.h) }, (_, k) => (17 + 5 * k) % b.h).map((y, k) => (this.breaks(x, y), { id: `huge${k + 1}`, x, y, doing: gone < ROARS ? "roaring" : last && gone - last < 8 ? "striking" : "crossing the land to the east", health: 0.82, roared: 1, ...(last ? { strike: { how: last === 40 ? "claws" : "fists", tick: last, at: [Math.min(b.w - 1, x + 1), Math.max(0, y - 1)] } } : {}) }));
  }

  private tell(events: Happening[] = []): void {
    if (!this.block) return;
    const monsters = this.passing();
    const header = { ...this.block.frame.header, ...this.header(), ...(monsters ? { monsters } : {}), layers: [] } as Header;
    [this.status.monster, this.status.monsters] = [!!monsters, monsters?.length ?? 0];
    // A new list with new beings each time, as they come from the simulation.
    const s = this.status;
    s.actual_speed = s.speed || MAX;
    [s.deer, s.wolves] = [header.deer?.filter((d) => d[3] !== "dead").length ?? 0, header.wolves?.filter((w) => w[3] !== "dead").length ?? 0];
    this.to.tick(this.roles.map((r) => ({ ...r.being })), { ...s }, header);
    if (events.length) this.to.happened(events);
  }

  /** A quarter of a second goes by. */
  private beat(): void {
    const s = this.status;
    if (!s.running || !this.block || this.awaited) return;
    this.since++;
    const before = Math.floor(s.tick);
    s.tick += (s.speed || MAX) * (BEAT / 1000);
    if (Math.floor(s.tick) === before) return;
    const gone = Math.floor(s.tick) - before;
    s.time_of_day = (s.tick % DAY) / DAY;
    for (const { being: b, details: d } of this.roles) {
      if (!b.alive || b.human) continue;
      d.age_ticks += gone;
      b.energy = d.energy = Math.max(b.starving ? 60 : 900, d.energy - gone * 0.2);
      d.thoughts_left = Math.floor(d.energy / 41);
    }
    this.teach();
    this.wander();
    const events: Happening[] = [];
    if (this.kind === "full" && s.tick >= this.due) events.push(this.happen());
    const whole = s.tick;
    s.tick = Math.floor(whole);
    this.tell(events);
    s.tick = whole;
  }

  /** Before somebody has learned something it is taught that, for as long as the two things before it take. */
  private teach(): void {
    if (this.kind !== "full" && this.kind !== "night") return;
    const [ahead, comes] = [this.kind === "night" ? 0 : [0, 1, 2].find((i) => future[(this.next + i) % future.length].event.kind === "learned"), future.find(({ event }) => event.kind === "learned")!.event];
    const [teacher, learner] = [comes.of, comes.agent].map((id) => this.roles.find((r) => r.being.id === id)?.being);
    if (!teacher || !learner) return;
    if (ahead === undefined) return void (teacher.teaches && (teacher.teaches = undefined));
    const left = this.kind === "night" ? 7 : this.due - this.status.tick + [...Array(ahead).keys()].reduce((sum, i) => sum + future[(this.next + 1 + i) % future.length].after, 0);
    teacher.teaches = { who: learner.id, about: comes.what!, done: Math.max(0, Math.min(1, 1 - left / 20)) };
  }

  /** The next part of the story. When it is over it begins again. */
  private happen(): Happening {
    const { event, thought } = future[this.next];
    this.next = (this.next + 1) % future.length;
    this.due = this.status.tick + future[this.next].after;
    const tick = Math.floor(this.status.tick);
    const e: Happening = { ...event, id: ++this.ids, tick };
    const of = (id?: string) => this.roles.find((r) => r.being.id === id)?.details;
    const remember = (id: string | undefined, text: string) => {
      const d = of(id);
      if (d) d.memory = [...d.memory, `t${tick}: ${text}`].slice(-30);
    };
    const doer = of(e.agent);
    const m = this.status.minds!;
    Object.assign(m, { calls: m.calls + 1, tokens: m.tokens + 2270 });
    if (doer && thought) {
      doer.thought = thought;
      doer.thoughts = [...(doer.thoughts ?? []), { tick, text: thought }].slice(-17);
    }
    const others = Array.isArray(e.to) ? e.to : e.to ? [e.to] : [];
    const caller = this.roles.find((r) => r.being.id === e.agent);
    if (caller && (e.kind === "said" || e.kind === "called")) caller.being.calls = caller.details.calls = e.kind === "called" ? e.text : undefined;
    if (e.kind === "called") {
      if (doer) Object.assign(doer, { action: { action: "call_for_help", text: e.text }, plan: null, target_is: undefined });
      remember(e.agent, `you call for help: "${e.text}" (5 could hear it)`);
    } else if (e.kind === "said") {
      if (doer) Object.assign(doer, { action: { action: "say", text: e.text }, plan: null, target_is: undefined });
      remember(e.agent, `you say "${e.text}" (5 could hear it)`);
      for (const id of others) remember(id, `${e.agent} says "${e.text}"`);
    } else if (e.kind === "learned") {
      if (doer) Object.assign(doer, learned(e.agent!, [e.what!]));
      remember(e.agent, `${e.of} teaches you about ${e.what}; you know about it from now on`);
      const teacher = of(e.of);
      if (teacher) Object.assign(teacher, { action: { action: "teach", target: e.agent, text: e.what }, plan: null, target_is: undefined });
      remember(e.of, `you teach ${e.agent} about ${e.what}`);
    } else if (e.kind === "gave") {
      if (doer) Object.assign(doer, { action: { action: "give", target: others[0], text: e.what }, plan: null, target_is: undefined });
      remember(e.agent, `you give ${others[0]} ${e.what}`);
      remember(others[0], `${e.agent} gives you ${e.what}`);
    }
    return e;
  }

  private legs?: ReturnType<typeof setInterval>;
  private halt(): void {
    clearInterval(this.legs);
    this.legs = undefined;
  }
  private bag = new Set<string>();
  private offers: { from: string; give: string; want: string }[] = [];

  /** Someone at the screen steps in: enough of it to see the panel at work. */
  private person(m: { type: string; do?: string; [key: string]: unknown }): void {
    const me = this.roles.find((r) => r.being.human);
    const of = (id: unknown) => this.roles.find((r) => r.being.id === id && r.being.alive);
    const tick = Math.floor(this.status.tick);
    const happened = (text: string) => void (me && (me.details.memory = [...me.details.memory, `t${tick}: ${text}`].slice(-30)));
    const emit = (e: Omit<Happening, "id" | "tick">) => this.tell([{ ...e, id: ++this.ids, tick: Math.floor(this.status.tick) }]);
    const answer = (problem?: string) => setTimeout(() => this.to.avatar(this.me(), problem));
    if (m.type === "avatar_state") return void answer();
    if (m.do === "enter") {
      const name = String(m.name);
      if (me) return void answer("you are already in the world");
      if (!/^[A-Za-zÀ-ÿ]{2,12}$/.test(name) || of(name)) return void answer("choose a name of 2 to 12 letters that isn't taken");
      const [x, y] = this.free(Number(m.x), Number(m.y));
      this.roles.push(visitor(name, x, y));
      this.bag = new Set();
      this.wishes = this.kind === "full" ? ["Pip"] : [];
      this.offers = this.kind === "full" ? [{ from: "Zuzu", give: "berries", want: "wood" }] : [];
      emit({ kind: "entered", agent: name, x, y });
      return void answer();
    }
    if (!me) return void answer("you are not in the world");
    const { being: b } = me;
    if (this.asleep && m.do !== "leave") return void answer("you are asleep");
    if (m.do === "forget") {
      if (!this.kept.words && !this.kept.deed) this.halt();
      this.kept = {};
      return void answer();
    }
    if (m.do === "decline") { // no deed: also while the world stands still
      if (m.what === "child") this.wishes = this.wishes.filter((w) => w !== m.from);
      else this.offers = this.offers.filter((o) => o.from !== m.from);
      if (!m.quiet) emit({ kind: "declined", agent: b.id, partner: String(m.from), what: String(m.what) });
      return void answer();
    }
    if (m.do !== "leave" && (!this.status.running || (this.awaited && m.do !== "walk"))) {
      this.kept[m.do === "say" ? "words" : "deed"] = m;
      return void answer();
    }
    if (m.do === "leave") {
      this.halt();
      this.roles.splice(this.roles.indexOf(me), 1);
      emit({ kind: "left", agent: b.id });
    } else if (m.do === "walk") {
      const [x, y] = this.free(Number(m.x), Number(m.y));
      this.halt();
      let steps = 0;
      this.legs = setInterval(() => {
        if (this.awaited) return;
        if (steps++ % 4 === 3) return this.think(2500), void this.to.avatar(this.me()); // now and then
        const next = [b.x + Math.sign(x - b.x), b.y + Math.sign(y - b.y)];
        if (this.free(next[0], next[1]).join() !== next.join() || (b.x === x && b.y === y)) return this.halt(), void this.to.avatar(this.me());
        [b.x, b.y] = next;
        this.tell();
      }, 1000 / 3);
    } else if (m.do === "say") {
      const text = String(m.text);
      const to = [...text.matchAll(/@(\w+)/g)].map((w) => w[1]).filter(of);
      happened(`you say "${text}"`);
      emit({ kind: "said", agent: b.id, text, to, heard_by: this.near(b).map((r) => r.being.id) });
      const other = to[0] ?? this.near(b)[0]?.being.id;
      if (other) setTimeout(() => this.roles.includes(me) && emit({ kind: "said", agent: other, text: `@${b.id} Hello, ${b.id}. I have not seen you here before.`, to: [b.id] }), 1800);
    } else if (m.do === "take") {
      const what = { food: "berries", wood: "wood", water: "water" }[String(m.what)]!;
      this.bag.add(what);
      happened(`you take ${what}`);
    } else if (m.do === "pour") {
      this.bag.delete("water");
      happened("you pour out your water; the soil here is wet now");
    } else if (m.do === "give") {
      this.bag.delete(String(m.what));
      happened(`you give ${m.to} ${m.what}`);
      emit({ kind: "gave", agent: b.id, to: String(m.to), what: String(m.what) });
    } else if (m.do === "accept") {
      const o = this.offers[0];
      if (!this.bag.has(o.want)) return void answer(`you carry no ${o.want}`);
      this.bag.delete(o.want);
      this.bag.add(o.give);
      this.offers = [];
      happened(`you and ${o.from} trade: your ${o.want} for ${o.give}`);
      emit({ kind: "traded", agent: b.id, to: o.from, give: o.want, get: o.give });
    } else if (m.do === "act") {
      const [action, what] = [String(m.action), String(m.text ?? m.target ?? "")];
      const goods = ["wood", "berries", "water"].find((g) => what.includes(g));
      if (action === "take" && goods) this.bag.add(goods);
      if ((action === "give" || action === "eat") && goods) this.bag.delete(goods);
      if (action === "reproduce" && m.child) this.wishes = [];
      if (action === "sleep") {
        this.asleep = 7;
        const night = setInterval(() => (--this.asleep || clearInterval(night), this.to.avatar(this.me())), 1000);
      }
      happened(`you ${action.replaceAll("_", " ")}${m.id ? ` ${m.id}` : what ? ` ${what}` : ""}`);
    }
    if (!["leave", "walk"].includes(String(m.do))) {
      b.energy = me.details.energy = b.energy - 87;
      this.think(3500);
    }
    b.carries = { ...(this.bag.has("wood") ? { wood: 1 } : {}), ...(this.bag.has("berries") ? { food: "berries" } : {}) };
    this.tell();
    answer();
  }

  /** The others think, and the world waits for them. */
  private think(ms: number): void {
    this.awaited = this.roles.filter((r) => r.being.alive && !r.being.human && r.being.state !== "sleeping").slice(0, 1 + (this.waits++ % 4)).map((r) => r.being.id);
    this.status.waiting_for_minds = true;
    const all = this.awaited;
    // One after the other makes up its mind.
    all.forEach((_, i) => setTimeout(() => this.to.thinks({ left: all.slice(i) }), (ms * i) / all.length));
    setTimeout(() => {
      this.awaited = undefined;
      this.to.thinks({ left: [] });
      this.status.waiting_for_minds = false;
      this.goOn();
    }, ms);
  }

  private wishes: string[] = [];
  /** After each deed the others think for a while. */
  private awaited?: string[];
  private waits = 0;
  private asleep = 0;
  private kept: { words?: Asked; deed?: Asked } = {};
  /** What was chosen meanwhile, one after the other. */
  private goOn(): void {
    const which = this.kept.words ? "words" : "deed";
    const m = this.kept[which];
    if (!m || !this.status.running || this.awaited) return void this.to.avatar(this.me());
    delete this.kept[which];
    this.person(m);
  }

  /** Something of every kind the menu can show. */
  private options({ x, y, id, n }: { x: number; y: number; id: string; n: number }): void {
    const b = this.block!;
    const act = (label: string, action: string, more: object = {}): Choice => ({ label, act: { action, ...(id ? { id } : { x, y }), ...more } });
    const who = this.roles.find((r) => r.being.id === id);
    const { nature, things } = this.inspect({ x, y });
    const title = who ? who.being.id : id || [...(things ?? []), ...(nature ?? [])][0]?.title;
    const bag = [...this.bag];
    const walk: Choice = { label: "Walk here", walk: [x, y] };
    let options: Choice[] = [];
    if (who?.being.human) options = [...bag.filter((g) => g === "berries").map((g) => act(`Eat ${g}`, "eat", { target: g })), act("Sleep", "sleep"), { ...act("Call for help", "call_for_help"), ask: { field: "text", hint: "What you need" } }];
    else if (who) {
      const child: Choice = this.wishes.includes(id) ? { ...act("Agree to have a child", "reproduce"), ask: { field: "child", hint: "Name of the child" } } : who.being.grown ? act("Have a child together", "reproduce") : { label: "Have a child together", why: "your body needs more time since the last child" };
      options = [
        { label: "Talk", talk: id }, ...(bag.length ? [{ label: "Give", options: bag.map((g) => act(g, "give", { text: g })) }] : []),
        { label: "Offer a trade", options: [{ label: "Get 2 wood", options: [act("for 0.50 berries", "trade"), act("for 3 berry seeds", "trade")] }, { label: "Get a spear", options: [act("for 2 wood", "trade")] }] },
        { label: "Teach", options: ["fire", "farming"].map((c) => act(`About ${c}`, "teach", { text: c })) }, child, act("Steal 0.50 berries", "steal"), act("Attack", "attack"),
      ];
    } else if (id) options = [act("Hunt", "attack")];
    else if (title === "Tree") options = [act("Break off wood", "take", { target: "wood" })];
    else if (title === "Lake") options = [act("Take water", "take", { target: "water" }), act("Fish", "fish")];
    else if (title === "Campfire") options = [...(this.bag.has("wood") ? [act("Put wood on it", "build")] : []), act("Put it out", "pour")];
    else if (title && b.food(x, y) >= 0.05) options = [act("Eat", "eat", { target: "berries" }), act("Pick some", "take", { target: "berries" }), walk];
    else if (title) options = [walk];
    else options = [walk, ...(this.bag.has("wood") ? [act("Build a shelter here", "build"), act("Light a campfire here", "build")] : []), act("Dig a ditch here", "dig")];
    setTimeout(() => this.to.choices({ n, title: title ?? "Ground", options, plain: !title }));
  }

  private near(b: Being): Role[] {
    const far = (r: Role) => Math.max(Math.abs(r.being.x - b.x), Math.abs(r.being.y - b.y));
    return this.roles.filter((r) => r.being.alive && r.being !== b).sort((p, q) => far(p) - far(q)).filter((r) => far(r) <= 8);
  }

  private me(): Me | null {
    const me = this.roles.find((r) => r.being.human);
    if (!me) return null;
    const near = this.near(me.being).map((r) => r.being.id);
    const { energy } = me.being;
    return { here: true, id: me.being.id, hearing: 8, energy, deeds: Math.floor(energy / 87), waits: !!this.awaited || !!this.legs || !!this.asleep, ...(this.asleep ? { asleep: this.asleep } : {}), walks: !!this.legs, awaited: this.awaited, next: [this.kept.words, this.kept.deed].filter((k) => k !== undefined).map((k) => String(k.label ?? "")).join(", then "), looks: "grown", days: 9.4, bag: [...this.bag].map((g) => ({ wood: "2 wood", berries: "0.50 berries", water: "0.8 water" })[g] ?? g), wishes: this.wishes.filter((i) => near.includes(i)), carrying: [...this.bag], near, nearest: near[0] ?? null, offers: [...this.offers], happened: me.details.memory.slice(-6) };
  }

  /** The cell itself, or the next one where one can stand. */
  private free(x: number, y: number): [number, number] {
    const b = this.block!;
    for (let r = 0; r < 12; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const [u, v] = [x + i, y + j];
      if (Math.max(Math.abs(i), Math.abs(j)) === r && b.inside(u, v) && !b.wet(u, v) && !this.roles.some((q) => q.being.x === u && q.being.y === v)) return [u, v];
    }
    return [x, y];
  }

  /** Some of them take a step, but not far from where they belong. */
  private wander(): void {
    const b = this.block!;
    const homes = (this.homes ??= new Map(this.roles.map((r) => [r.being.id, [r.being.x, r.being.y]])));
    this.shift++;
    this.roles.forEach(({ being, roams }, i) => {
      if (!roams || (this.shift + i * 3) % 9) return;
      const way = (this.shift * 7 + i * 5) % 8;
      const [x, y] = [being.x + Math.round(Math.cos((way * Math.PI) / 4)), being.y + Math.round(Math.sin((way * Math.PI) / 4))];
      const [hx, hy] = homes.get(being.id)!;
      const taken = this.roles.some((r: Role) => r.being.x === x && r.being.y === y) || (x === 8 && y === 12);
      if (taken || Math.abs(x - hx) > 3 || Math.abs(y - hy) > 3 || !b.inside(x, y) || b.wet(x, y) || b.veg(x, y) === Veg.TREE) return;
      Object.assign(being, { x, y } satisfies Partial<Being>);
    });
  }
  private homes?: Map<string, number[]>;
}

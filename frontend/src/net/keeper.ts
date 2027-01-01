/** Between the page and the world: sees to it that worlds are kept, handed out as files and opened again. Usually they are kept in this
 *  browser (shelf.ts): the simulation only packs the world it runs, and goes on from one it gets, such as the last one after it was started
 *  anew. With [saves] keep_in = "folder" the simulation keeps them, and all that is done here is turning them into files and back. For the
 *  page it is the same. Settings that new worlds are to begin with are kept here, too. */

import { type Autosave, type Listener, type Meta, type Params, type SaveState, type Source, type Status, through, type WorldFile } from "./link";
import { BrowserShelf, type Info, type Shelf } from "./shelf";

/** What the files are called at the end, and how large they may be: LARGEST in saves.py. */
export const ENDING = ".tonglands";
const LARGEST = 50_000_000;
/** Seconds between two autosaves at least, when the page is hidden again and again. */
const APART = 20;
/** A new world is saved for the first time after so many. */
const FIRST = 10;
/** Where the settings for new worlds are kept: "section.key" and the value. */
const USUAL = "tuned";
const LOST = "the connection was lost before an answer came";

export function toText(file: ArrayBuffer): string {
  const bytes = new Uint8Array(file);
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
export const toBytes = (text: string): ArrayBuffer => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

/** The browser saves it where it saves everything. */
function give(name: string, file: ArrayBuffer): void {
  const url = URL.createObjectURL(new Blob([file], { type: "application/octet-stream" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The name, or the next one that nothing has yet: free() in saves.py. */
export function free(name: string, taken: (name: string) => boolean): string {
  let out = name;
  for (let n = 2; taken(out); n++) out = `${name.slice(0, 60 - ` (${n})`.length).trimEnd()} (${n})`;
  return out;
}

const why = (e: unknown): string => {
  if (e instanceof DOMException && e.name === "QuotaExceededError") return "this browser has no room left. Download some worlds and delete them here";
  return e instanceof Error ? e.message : String(e);
};

interface Outside {
  shelf: () => Shelf;
  give: (name: string, file: ArrayBuffer) => void;
  store?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  now: () => number;
  /** Whether the page saves by itself if nobody has said anything about it. */
  autosaves: boolean;
}

/** All that is otherwise than usual, by its name. */
export function changes(params?: Params): Record<string, number> {
  const out: Record<string, number> = {};
  const hard = params?.difficulty;
  if (hard && hard.level !== hard.default) out["difficulty.level"] = hard.level;
  for (const p of params?.params ?? []) if (p.default !== undefined && Math.abs(p.value - p.default) > Math.abs(p.default) * 1e-6) out[`${p.section}.${p.key}`] = p.value;
  return out;
}

export class Keeper implements Source {
  private readonly inner: Source;
  private readonly outside: Outside;
  /** Only if this browser keeps them. */
  private shelf?: Shelf;
  private refs = 0;
  private readonly asked = new Map<number, (f: WorldFile) => void>();
  private opened?: (s: SaveState) => void;
  private minutes = 5;
  private params?: Params;
  private tick?: number;
  private last: { when: number; tick?: number; saved?: boolean } = { when: 0 };
  private saving = false;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly to: Listener, from: (to: Listener) => Source, outside: Partial<Outside> = {}) {
    this.outside = { shelf: () => new BrowserShelf(), give, store: typeof localStorage === "undefined" ? undefined : localStorage, now: () => performance.now() / 1000, autosaves: true, ...outside };
    const mine: Partial<Listener> = {
      saves: (saves, deletes, more) => {
        if (!this.greeted) this.greet();
        if (more?.keepIn !== "browser") return to.saves(saves, deletes, more);
        if (!this.shelf) (this.shelf = this.outside.shelf()).changed = () => void this.list();
        void this.list();
        if (more.goesOn) void this.resume();
      },
      params: (params) => {
        this.params = params;
        to.params(params);
        this.tellUsual();
      },
      autosave: (state) => {
        this.minutes = state.minutes;
        if (this.shelf) this.tellAutosave();
        else to.autosave(state);
      },
      saveState: (state) => (this.opened ? this.opened(state) : to.saveState(state)),
      file: (f) => (f.ref === 0 ? void this.handed(f) : (this.asked.get(f.ref)?.(f), void this.asked.delete(f.ref))),
      world: (meta: Meta, view) => {
        [this.tick, this.last] = [undefined, { when: this.outside.now() }]; // another one: it counts from now
        to.world(meta, view);
      },
      tick: (beings, status: Status, header) => {
        this.tick = status.tick;
        this.last.tick ??= status.tick;
        to.tick(beings, status, header);
      },
      problem: (text) => {
        if (text !== null) {
          for (const [ref, answer] of this.asked) answer({ ref, name: "", problem: LOST });
          this.asked.clear();
          this.opened?.({ problem: LOST });
          this.greeted = false; // it may have been started anew
        }
        to.problem(text);
      },
    };
    this.inner = from(through(to, mine));
    this.timer = setInterval(() => this.due(this.last.saved ? 60 * this.minutes : FIRST) && void this.autosave(), 1000);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.hidden);
  }

  send(message: object): void {
    const m = message as { type: string; name?: string; overwrite?: boolean; on?: boolean; file?: File };
    if (m.type === "download") void this.answer(() => this.download(m.name!));
    else if (m.type === "open_file") void this.answer(() => this.openFile(m.file!));
    else if (m.type === "save_params") this.setUsual(changes(this.params));
    else if (m.type === "forget_params") this.setUsual({});
    else if (!this.shelf) this.inner.send(message);
    else if (m.type === "save") void this.answer(() => this.save(m.name!, m.overwrite));
    else if (m.type === "load") void this.answer(() => this.load(m.name!));
    else if (m.type === "delete_save") void this.answer(() => this.discard(m.name!));
    else if (m.type === "autosave") {
      this.outside.store?.setItem("autosave", m.on ? "on" : "off");
      this.tellAutosave();
      if (m.on) void this.autosave(); // at once, so that one sees that it works
    } else this.inner.send(message);
  }

  close(): void {
    clearInterval(this.timer);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.hidden);
    this.shelf?.close();
    this.inner.close();
  }

  private async answer(does: () => Promise<SaveState | null>): Promise<void> {
    const state = await does().catch((e): SaveState => ({ problem: why(e) }));
    if (state) this.to.saveState(state);
  }

  /** The world as a file, from the simulation. */
  private ask(what: { name?: string; as?: string; auto?: boolean }): Promise<Required<Pick<WorldFile, "name" | "file">> & { info?: Info }> {
    const ref = ++this.refs;
    return new Promise((yes, no) => {
      this.asked.set(ref, (f) => (f.problem !== undefined ? no(new Error(f.problem)) : yes({ name: f.name, file: f.file!, info: f.info ?? undefined })));
      this.inner.send({ type: "download", ref, ...what });
    });
  }

  private greeted = false;
  /** A program that was just connected, or started anew, doesn't know yet what new worlds are to begin with. */
  private greet(): void {
    this.greeted = true;
    const values = this.usual;
    if (Object.keys(values).length) this.inner.send({ type: "usual", values });
  }
  private get usual(): Record<string, number> {
    try {
      const all = JSON.parse(this.outside.store?.getItem(USUAL) ?? "{}") as Record<string, unknown>;
      return Object.fromEntries(Object.entries(all).filter((e): e is [string, number] => typeof e[1] === "number"));
    } catch {
      return {};
    }
  }
  private setUsual(values: Record<string, number>): void {
    const many = Object.keys(values).length;
    try {
      if (many) this.outside.store?.setItem(USUAL, JSON.stringify(values));
      else this.outside.store?.removeItem(USUAL);
    } catch {
      // no room, or forbidden: it holds as long as the program runs
    }
    this.inner.send({ type: "usual", values });
    this.to.tuned({ kept: many, said: many ? "Saved. Every new world begins with these." : "New worlds begin as usual again." });
  }
  private tellUsual(): void {
    this.to.tuned({ kept: Object.keys(this.usual).length, said: null });
  }

  /** The program has begun a new world by itself, as it does when it is started: whoever comes back wants to go on with the last one. */
  private async resume(): Promise<void> {
    const [info] = await this.shelf!.list().catch(() => []);
    const file = info && (await this.shelf!.get(info.name).catch(() => undefined));
    if (!file) return;
    const { info: _, ...state } = await this.goOnFrom(info.name, file);
    this.to.saveState(state.problem ? state : { ...state, loaded: info.name });
  }

  /** The program is being stopped, and hands over the world as it is now. */
  private async handed(f: WorldFile): Promise<void> {
    if (!this.shelf || !this.autosaves || !f.file || !f.info) return;
    await this.shelf.put(f.info, toBytes(f.file)).catch(() => {});
    await this.list();
  }

  private async list(): Promise<void> {
    let problem: string | undefined;
    const all = await this.shelf!.list().catch((e): Info[] => ((problem = why(e)), [])); // a private window may have none
    this.to.saves(all, true, { files: true, keepIn: "browser", ...(problem ? { problem } : {}) });
  }

  private async save(as: string, overwrite = false): Promise<SaveState> {
    const f = await this.ask({ as });
    if (!overwrite && (await this.shelf!.list()).some((s) => s.name === f.name)) return { exists: f.name };
    await this.shelf!.put(f.info!, toBytes(f.file));
    await this.list();
    return { saved: f.name, tick: f.info!.tick };
  }

  private async kept(name: string): Promise<ArrayBuffer> {
    const file = await this.shelf!.get(name);
    if (!file) throw new Error(`there is no save called “${name}”`);
    return file;
  }

  private async load(name: string): Promise<SaveState> {
    const { info: _, ...state } = await this.goOnFrom(name, await this.kept(name));
    return state.problem ? state : { ...state, loaded: name };
  }

  private async discard(name: string): Promise<SaveState> {
    await this.shelf!.remove(name);
    await this.list();
    return { deleted: name };
  }

  private async download(name: string): Promise<null> {
    this.outside.give(name + ENDING, this.shelf ? await this.kept(name) : toBytes((await this.ask({ name })).file));
    return null;
  }

  private async openFile(from: File): Promise<SaveState> {
    if (from.size > LARGEST) throw new Error(`“${from.name}” is too large`);
    const file = await from.arrayBuffer();
    const { info, ...state } = await this.goOnFrom(from.name, file);
    if (state.problem || !this.shelf || !info) return state;
    const taken = new Set((await this.shelf.list()).map((s) => s.name));
    const name = free(state.loaded!, (n) => taken.has(n));
    await this.shelf.put({ ...info, name }, file);
    await this.list();
    return { ...state, loaded: name };
  }

  private async goOnFrom(name: string, file: ArrayBuffer): Promise<SaveState> {
    try {
      return await new Promise<SaveState>((yes) => {
        this.opened = yes;
        this.inner.send({ type: "open_file", name, file: toText(file) });
      });
    } finally {
      this.opened = undefined;
    }
  }

  private get autosaves(): boolean {
    return (this.outside.store?.getItem("autosave") ?? (this.outside.autosaves ? "on" : "off")) === "on";
  }
  private tellAutosave(more: Partial<Autosave> = {}): void {
    this.to.autosave({ on: this.autosaves, minutes: this.minutes, page: true, ...more });
  }
  /** Whether it is on, something has happened since the last one, and that was long enough ago. */
  private due(seconds: number): boolean {
    return !!this.shelf && !this.saving && this.autosaves && this.tick !== undefined && this.tick !== this.last.tick && this.outside.now() - this.last.when >= seconds;
  }
  private readonly hidden = () => void (document.hidden && this.due(APART) && this.autosave()); // it may be closed next

  /** One for each world, written over each time. */
  private async autosave(): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    this.last = { when: this.outside.now(), tick: this.tick, saved: true };
    try {
      const { info, file } = await this.ask({ auto: true });
      await this.shelf!.put(info!, toBytes(file));
      await this.list();
      this.tellAutosave({ tick: info!.tick, at: info!.saved });
    } catch (e) {
      this.tellAutosave({ problem: why(e) });
    } finally {
      this.saving = false;
    }
  }
}

import { afterEach, expect, test, vi } from "vitest";
import { free, Keeper, toBytes, toText } from "./keeper";
import type { Autosave, Listener, SaveState, WorldFile } from "./link";
import { type Info, type Shelf, soon, WAITS } from "./shelf";

const bytes = (...n: number[]) => new Uint8Array(n).buffer;
const info = (name: string, tick = 7): Info => ({ name, tick, saved: "2026-12-31 12:00:00", day: 1, seed: 5, size: [48, 48], alive: 6 });

/** A shelf that forgets everything. */
function shelf() {
  const all = new Map<string, { info: Info; file: ArrayBuffer }>();
  const s: Shelf & { all: typeof all; full: boolean } = {
    all, full: false,
    list: async () => [...all.values()].map((x) => x.info).reverse(),
    get: async (name) => all.get(name)?.file,
    put: async (i, file) => {
      if (s.full) throw new DOMException("full", "QuotaExceededError");
      all.delete(i.name), all.set(i.name, { info: i, file });
    },
    remove: async (name) => void all.delete(name),
    close: vi.fn(),
  };
  return s;
}

/** A page and a simulation with a Keeper between them. */
function between(keepIn: "folder" | "browser", autosaves = false) {
  const to = { saves: vi.fn(), autosave: vi.fn(), saveState: vi.fn(), problem: vi.fn(), world: vi.fn(), tick: vi.fn(), happened: vi.fn(), params: vi.fn(), tuned: vi.fn() };
  const sent: Record<string, unknown>[] = [], given: [string, ArrayBuffer][] = [], kept = shelf(), store = new Map<string, string>();
  let sim!: Listener, now = 0;
  /** How the simulation answers. */
  const answers: Record<string, (m: Record<string, unknown>) => void> = {
    download: (m) => sim.file!({ ref: m.ref as number, name: String(m.name ?? (m.auto ? "autosave, seed 5" : m.as || "seed 5, day 1.0")), file: toText(bytes(1, 2, 3)), info: info(String(m.auto ? "autosave, seed 5" : m.as || "seed 5, day 1.0")) } as WorldFile),
    open_file: (m) => sim.saveState({ loaded: String(m.name).replace(".tonglands", ""), tick: 7, info: info("as it was called") }),
  };
  const keeper = new Keeper(to as unknown as Listener, (l) => ((sim = l), { send: (m) => (sent.push(m as Record<string, unknown>), answers[(m as { type: string }).type]?.(m as Record<string, unknown>)), close: vi.fn() }), {
    shelf: () => kept, give: (name, file) => given.push([name, file]), now: () => now, autosaves,
    store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
  });
  open.push(keeper);
  sim.saves(keepIn === "folder" ? [info("in the folder")] : [], true, { files: true, keepIn });
  sim.autosave({ on: false, minutes: 5 });
  const state = async (): Promise<SaveState> => (await vi.waitFor(() => expect(to.saveState).toHaveBeenCalled()), to.saveState.mock.lastCall![0]);
  return { to, sent, given, kept, answers, store, sim: () => sim, state, pass: (s: number) => (now += s), names: () => to.saves.mock.lastCall![0].map((s: Info) => s.name), send: (m: object) => (to.saveState.mockClear(), keeper.send(m)) };
}
const open: Keeper[] = [];
afterEach(() => (open.splice(0).forEach((k) => k.close()), vi.useRealTimers()));

test("a file stays what it is on its way as text", () => {
  const all = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) % 256);
  expect(new Uint8Array(toBytes(toText(all.buffer)))).toEqual(all);
  const taken = ["a", "a (2)", "b".repeat(60)];
  expect([free("c", (n) => taken.includes(n)), free("a", (n) => taken.includes(n))]).toEqual(["c", "a (3)"]);
  expect(free("b".repeat(60), (n) => taken.includes(n))).toBe(`${"b".repeat(56)} (2)`);
});

test("with the folder everything goes to the simulation, only files are turned into files", async () => {
  const b = between("folder");
  expect(b.names()).toEqual(["in the folder"]);
  expect(b.to.autosave).toHaveBeenLastCalledWith({ on: false, minutes: 5 });
  for (const m of [{ type: "save", name: "x", overwrite: false }, { type: "load", name: "x" }, { type: "delete_save", name: "x" }, { type: "autosave", on: true }, { type: "inspect", x: 1 }]) {
    b.send(m);
    expect(b.sent.at(-1)).toBe(m);
  }
  b.send({ type: "download", name: "in the folder" });
  await vi.waitFor(() => expect(b.given).toHaveLength(1));
  expect(b.given[0][0]).toBe("in the folder.tonglands"), expect(new Uint8Array(b.given[0][1])).toEqual(new Uint8Array([1, 2, 3]));
  b.send({ type: "open_file", file: new File([bytes(4, 5)], "From a friend.tonglands") });
  expect(await b.state()).toEqual({ loaded: "From a friend", tick: 7 });
  expect(b.sent.at(-1)).toEqual({ type: "open_file", name: "From a friend.tonglands", file: toText(bytes(4, 5)) });
  expect(b.kept.all.size).toBe(0);
});

test("in the browser the simulation only packs the world and goes on from one", async () => {
  const b = between("browser");
  b.send({ type: "save", name: "One", overwrite: false });
  expect(await b.state()).toEqual({ saved: "One", tick: 7 });
  expect(b.names()).toEqual(["One"]);
  b.send({ type: "save", name: "One", overwrite: false });
  expect(await b.state()).toEqual({ exists: "One" });
  b.send({ type: "save", name: "One", overwrite: true });
  expect(await b.state()).toMatchObject({ saved: "One" });
  b.send({ type: "load", name: "One" });
  expect(await b.state()).toEqual({ loaded: "One", tick: 7 });
  b.send({ type: "open_file", file: new File([bytes(9)], "One.tonglands") });
  expect(await b.state()).toEqual({ loaded: "One (2)", tick: 7 });
  expect(b.names()).toEqual(["One (2)", "One"]);
  expect(b.kept.all.get("One (2)")!.info.name).toBe("One (2)");
  b.send({ type: "download", name: "One (2)" });
  await vi.waitFor(() => expect(b.given[0]?.[0]).toBe("One (2).tonglands"));
  b.send({ type: "delete_save", name: "One" });
  expect(await b.state()).toEqual({ deleted: "One" });
  expect(b.names()).toEqual(["One (2)"]);
  expect(b.sent.every((m) => ["download", "open_file"].includes(String(m.type)))).toBe(true);
});

test("what goes wrong is told, and nothing is kept of it", async () => {
  const b = between("browser");
  b.send({ type: "load", name: "gone" });
  expect((await b.state()).problem).toContain("no save called “gone”");
  b.answers.open_file = () => b.sim().saveState({ problem: "“x” isn't a saved world, or is damaged" });
  b.send({ type: "open_file", file: new File([bytes(1)], "x") });
  expect((await b.state()).problem).toContain("isn't a saved world");
  b.send({ type: "open_file", file: { name: "huge", size: 1e9 } });
  expect((await b.state()).problem).toBe("“huge” is too large");
  b.kept.full = true;
  b.send({ type: "save", name: "x" });
  expect((await b.state()).problem).toContain("no room left");
  b.answers.download = () => {}; // no answer comes any more
  b.send({ type: "save", name: "y" });
  b.sim().problem("Tonglands isn't running");
  expect((await b.state()).problem).toContain("connection was lost");
  expect(b.kept.all.size).toBe(0);
});

test("the page saves by itself: only what has gone on, one for each world, and not in another world at once", async () => {
  vi.useFakeTimers();
  const b = between("browser");
  const tick = (n: number) => b.sim().tick([], { tick: n } as never, {} as never);
  const last = (): Autosave => b.to.autosave.mock.lastCall![0];
  const autos = () => b.sent.filter((m) => m.auto).length;
  expect(last()).toEqual({ on: false, minutes: 5, page: true });
  tick(1), tick(2), b.pass(1000), await vi.advanceTimersByTimeAsync(2000);
  expect(autos()).toBe(0); // it is off
  b.send({ type: "autosave", on: true });
  await vi.advanceTimersByTimeAsync(10);
  expect(last()).toEqual({ on: true, minutes: 5, page: true, tick: 7, at: "2026-12-31 12:00:00" });
  b.pass(400), await vi.advanceTimersByTimeAsync(2000);
  expect(autos()).toBe(1); // nothing has happened since
  tick(3), await vi.advanceTimersByTimeAsync(2000);
  expect(autos()).toBe(2);
  tick(4), b.pass(200), await vi.advanceTimersByTimeAsync(2000);
  expect(autos()).toBe(2); // too soon
  b.sim().world({} as never, {} as never), tick(50), b.pass(1000), await vi.advanceTimersByTimeAsync(2000);
  expect(autos()).toBe(2); // another world, untouched
  tick(51), await vi.advanceTimersByTimeAsync(2000);
  expect(autos()).toBe(3), expect(b.kept.all.size).toBe(1);
  b.kept.full = true;
  tick(52), b.pass(400), await vi.advanceTimersByTimeAsync(2000);
  expect(last().problem).toContain("no room left");
});

test("where the world is gone with the page it is saved by itself, for the first time soon, unless one doesn't want that", async () => {
  vi.useFakeTimers();
  const b = between("browser", true);
  const tick = (n: number) => b.sim().tick([], { tick: n } as never, {} as never);
  const autos = () => b.sent.filter((m) => m.auto).length;
  expect(b.to.autosave.mock.lastCall![0].on).toBe(true);
  b.sim().world({} as never, {} as never), tick(1), tick(2), b.pass(8), await vi.advanceTimersByTimeAsync(1000);
  expect(autos()).toBe(0);
  b.pass(3), await vi.advanceTimersByTimeAsync(1000);
  expect(autos()).toBe(1);
  tick(3), b.pass(30), await vi.advanceTimersByTimeAsync(1000);
  expect(autos()).toBe(1); // from now on as usual
  b.pass(300), await vi.advanceTimersByTimeAsync(1000);
  expect(autos()).toBe(2);
  b.send({ type: "autosave", on: false });
  tick(4), b.pass(999), await vi.advanceTimersByTimeAsync(1000);
  expect(autos()).toBe(2), expect(b.to.autosave.mock.lastCall![0].on).toBe(false);
});

test("a program that was started anew goes on with the last world of this browser, unless one has asked for a new one", async () => {
  const b = between("browser");
  await b.kept.put(info("My last one"), bytes(4, 5));
  b.sent.length = 0;
  b.sim().saves([], true, { files: true, keepIn: "browser" }); // somebody wanted a new one, or it has run already
  await vi.waitFor(() => expect(b.names()).toEqual(["My last one"]));
  expect(b.sent).toEqual([]);
  b.sim().saves([], true, { files: true, keepIn: "browser", goesOn: true });
  expect(await b.state()).toMatchObject({ loaded: "My last one", tick: 7 });
  expect(b.sent).toEqual([{ type: "open_file", name: "My last one", file: toText(bytes(4, 5)) }]);
  const none = between("browser");
  none.sim().saves([], true, { files: true, keepIn: "browser", goesOn: true });
  await new Promise((r) => setTimeout(r, 5));
  expect(none.sent).toEqual([]), expect(none.to.saveState).not.toHaveBeenCalled(); // there is none: the new one stays
});

test("before it stops it hands over the world, which is kept if the page saves by itself", async () => {
  for (const on of [true, false]) {
    const b = between("browser", on);
    b.sim().file!({ ref: 0, name: "autosave, seed 5", file: toText(bytes(9)), info: info("autosave, seed 5") });
    await new Promise((r) => setTimeout(r, 5));
    expect(await b.kept.get("autosave, seed 5")).toEqual(on ? bytes(9) : undefined);
  }
});

const param = (section: string, key: string, value: number, usual: number) => ({ section, key, label: key, min: 0, max: 9, log: false, integer: false, value, default: usual });
test("one's own settings are kept here, and every new world begins with them, also after the program was started anew", () => {
  const b = between("browser");
  const now = { difficulty: { level: 0.7, default: 0.5 }, params: [param("agents", "metabolism", 40, 60), param("agents", "count", 6, 6)] };
  b.sim().params(now as never);
  expect(b.to.tuned).toHaveBeenLastCalledWith({ kept: 0, said: null });
  b.sent.length = 0;
  b.send({ type: "save_params" });
  const values = { "difficulty.level": 0.7, "agents.metabolism": 40 };
  expect([b.sent, JSON.parse(b.store.get("tuned")!)]).toEqual([[{ type: "usual", values }], values]);
  expect(b.to.tuned.mock.lastCall![0]).toEqual({ kept: 2, said: "Saved. Every new world begins with these." });
  b.sent.length = 0;
  b.sim().saves([], true, { files: true, keepIn: "browser" }); // told again after every save: nothing new
  expect(b.sent).toEqual([]);
  b.sim().problem("It isn't running"), b.sim().saves([], true, { files: true, keepIn: "browser" });
  expect(b.sent).toEqual([{ type: "usual", values }]);
  b.sent.length = 0;
  b.send({ type: "forget_params" });
  expect([b.sent, b.store.has("tuned"), b.to.tuned.mock.lastCall![0].kept]).toEqual([[{ type: "usual", values: {} }], false, 0]);
});

test("whatever stands where the settings are kept, one can go on", () => {
  for (const text of ["nonsense", "null", "[]", '{"a.b":"x","c.d":3}']) {
    const b = between("browser");
    b.store.set("tuned", text);
    b.sent.length = 0;
    b.sim().problem("gone"), b.sim().saves([], true, { files: true, keepIn: "browser" });
    expect(b.sent, text).toEqual(text.includes("c.d") ? [{ type: "usual", values: { "c.d": 3 } }] : []);
  }
});

test("if the browser doesn't hand out its worlds, that is said, and not for ever waited for", async () => {
  await expect(soon(new Promise(() => {}), 5)).rejects.toThrow(WAITS);
  await expect(soon(Promise.resolve(3), 5)).resolves.toBe(3);
  const b = between("browser");
  b.kept.list = () => Promise.reject(new Error(WAITS));
  b.sim().saves([], true, { files: true, keepIn: "browser" });
  await vi.waitFor(() => expect(b.to.saves.mock.lastCall![2]).toEqual({ files: true, keepIn: "browser", problem: WAITS }));
});

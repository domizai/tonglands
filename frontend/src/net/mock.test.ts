import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Block } from "../scene/block";
import { line } from "../ui/words";
import { decodeFrame } from "./frame";
import type { Being, Details, Listener, Status } from "./link";
import { type Mock, MockWorld } from "./mock";
import { cast, future, NOW, past } from "./story";

const valley = async () => {
  const bin = readFileSync("public/samples/valley.bin");
  return new Block(decodeFrame(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length) as ArrayBuffer), JSON.parse(readFileSync("public/samples/valley.json", "utf8")));
};
let to: { [K in keyof Listener]: ReturnType<typeof vi.fn> };
let world: MockWorld;
const open = async (kind: Mock = "full") => {
  world = new MockWorld(to as unknown as Listener, kind, valley);
  await vi.advanceTimersByTimeAsync(10);
};
beforeEach(() => {
  vi.useFakeTimers();
  to = { world: vi.fn(), tick: vi.fn(), happened: vi.fn(), soon: vi.fn(), land: vi.fn(), problem: vi.fn(), said: vi.fn(), about: vi.fn(), thinks: vi.fn(), place: vi.fn(), saves: vi.fn(), autosave: vi.fn(), saveState: vi.fn(), params: vi.fn(), tuned: vi.fn(), summoned: vi.fn(), chronicle: vi.fn(), avatar: vi.fn(), choices: vi.fn() };
});
afterEach(() => {
  world.close();
  vi.useRealTimers();
});

test("the story fits together: nobody speaks of or to someone who isn't there, and time runs forward", async () => {
  const ids = new Set(cast().map((r) => r.being.id));
  for (const { being: b, details: d } of cast()) {
    expect(d.id).toBe(b.id);
    for (const other of [...d.parents, ...d.children, ...d.bonds.map((q) => q.id)]) expect(ids.has(other), `${b.id} knows ${other}`).toBe(true);
    expect([b.alive, b.state, b.energy]).toEqual([d.alive, d.state, d.energy]);
    const ticks = d.memory.map((m) => Number(/^t(\d+): /.exec(m)![1]));
    expect(ticks).toEqual([...ticks].sort((p, q) => p - q));
    expect(Math.max(0, ...ticks)).toBeLessThanOrEqual(NOW);
  }
  const events = [...past, ...future.map((f) => ({ ...f.event, tick: NOW + 1 }))];
  for (const [i, e] of events.entries()) {
    const l = line({ ...e, id: i })!;
    expect(l, e.kind).not.toBeNull();
    for (const id of l.about) expect(ids.has(id), `${id} in “${l.text}”`).toBe(true);
    if (i) expect(e.tick).toBeGreaterThanOrEqual(events[i - 1].tick);
  }
  await open();
  const [beings] = to.tick.mock.lastCall!;
  const block = await valley();
  for (const b of beings) expect(block.wet(b.x, b.y), b.id).toBe(false);
  expect(new Set(beings.map((b: { x: number; y: number }) => `${b.x},${b.y}`)).size).toBe(beings.length);
});

test("it is paused at first; played, time passes and the story goes on, at the speed that was chosen", async () => {
  await open();
  expect(to.land).toHaveBeenCalledOnce();
  expect(to.said.mock.lastCall![0]).toHaveLength(past.length);
  await vi.advanceTimersByTimeAsync(5000);
  expect(to.tick.mock.lastCall![1].tick).toBe(NOW);
  world.send({ type: "control", speed: 1 }); // at first it is as fast as it goes
  world.send({ type: "control", action: "play" });
  await vi.advanceTimersByTimeAsync(10000);
  expect(to.tick.mock.lastCall![1].tick).toBe(NOW + 10);
  const slow = to.happened.mock.calls.flatMap(([e]) => e).length;
  expect(slow).toBeGreaterThan(0);
  world.send({ type: "control", speed: 20 });
  await vi.advanceTimersByTimeAsync(10000);
  expect(to.tick.mock.lastCall![1].tick).toBe(NOW + 210);
  const events = to.happened.mock.calls.flatMap(([e]) => e);
  expect(events.length).toBeGreaterThan(future.length); // it began again
  const numbers = events.map((e) => e.id);
  expect(new Set(numbers).size).toBe(numbers.length);
  world.send({ type: "control", action: "pause" });
  const { tick } = to.tick.mock.lastCall![1];
  await vi.advanceTimersByTimeAsync(3000);
  expect(to.tick.mock.lastCall![1].tick).toBe(tick);
});

test("it tells of everybody when asked, and what happens changes what there is to tell", async () => {
  await open();
  const ask = async (id: string): Promise<Details> => {
    world.send({ type: "agent", id });
    await vi.advanceTimersByTimeAsync(5);
    return to.about.mock.lastCall![0];
  };
  const before = await ask("Luna");
  world.send({ type: "control", action: "play" });
  await vi.advanceTimersByTimeAsync(6000);
  const after = await ask("Luna");
  expect(after.memory.length).toBeGreaterThan(before.memory.length);
  expect(after.thought).not.toBe(before.thought);
  expect(after.thoughts!.at(-1)!.text).toBe(after.thought);
  expect(after.age_ticks).toBeGreaterThan(before.age_ticks);
  expect((await ask("Bolbo")).cause).toBe("old age");
});

test("a new world has empty panels, and offline there is only a message", async () => {
  await open("new");
  expect(to.said.mock.lastCall![0]).toEqual([]);
  expect(to.tick.mock.lastCall![0].map((b: { id: string }) => b.id)).toEqual(["Momo", "Pip", "Zuzu", "Tuffo", "Fluffo", "Bubbo"]);
  world.close();
  to.world.mockClear();
  await open("offline");
  expect(to.world).not.toHaveBeenCalled();
  expect(to.problem.mock.lastCall![0]).toContain("uv run tonglands");
});

test("saving, loading and beginning again, as with the simulation", async () => {
  await open();
  const answer = () => to.saveState.mock.lastCall![0];
  const count = to.saves.mock.lastCall![0].length;
  expect(count).toBeGreaterThan(1);
  world.send({ type: "save", name: "" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(answer()).toMatchObject({ saved: "seed 42, day 3.7", tick: NOW });
  expect(to.saves.mock.lastCall![0]).toHaveLength(count + 1);
  world.send({ type: "save", name: "seed 42, day 3.7" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(answer()).toEqual({ exists: "seed 42, day 3.7" });
  world.send({ type: "save", name: "seed 42, day 3.7", overwrite: true });
  await vi.advanceTimersByTimeAsync(1000);
  expect(to.saves.mock.lastCall![0]).toHaveLength(count + 1);
  world.send({ type: "save", name: "../x" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(answer().problem).toContain("a name has");
  world.send({ type: "control", action: "reset", seed: 9 });
  expect(to.world.mock.lastCall![0].seed).toBe(9);
  expect(to.tick.mock.lastCall![1].tick).toBe(300); // six in the morning
  world.send({ type: "control", action: "reset", seed: 9, hour: 18 });
  expect(to.tick.mock.lastCall![1].tick).toBe(900);
  expect(to.said.mock.lastCall![0]).toEqual([]);
  expect(to.tick.mock.lastCall![1].running).toBe(false);
  world.send({ type: "load", name: "before the Snarls came" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(answer().loaded).toBe("before the Snarls came");
  expect(to.said.mock.lastCall![0]).toHaveLength(past.length);
});

test("a kept world can be deleted", async () => {
  await open();
  const names = () => to.saves.mock.lastCall![0].map((s: { name: string }) => s.name);
  const all = names();
  expect(to.saves.mock.lastCall![1]).toBe(true);
  world.send({ type: "delete_save", name: all[1] });
  expect(names()).toEqual(all.filter((n: string) => n !== all[1]));
  expect(to.saveState.mock.lastCall![0]).toEqual({ deleted: all[1] });
});

test("parameters can be changed, saved and set back", async () => {
  await open();
  const now = (key: string) => to.params.mock.lastCall![0].params.find((p: { key: string }) => p.key === key)!.value;
  expect([now("wind_strength"), now("bite")]).toEqual([1.6, 350]);
  world.send({ type: "set_param", section: "wolves", key: "bite", value: 500 });
  await vi.advanceTimersByTimeAsync(100);
  expect(now("bite")).toBe(500);
  world.send({ type: "default_params" });
  world.send({ type: "save_params" });
  await vi.advanceTimersByTimeAsync(100);
  expect([now("wind_strength"), now("bite")]).toEqual([0.8, 350]);
});

test("one can step in, talk, take, trade and leave", async () => {
  await open();
  const act = async (what: object, ms = 50) => {
    world.send({ type: "avatar", ...what });
    await vi.advanceTimersByTimeAsync(ms);
    return to.avatar.mock.lastCall!;
  };
  expect(await act({ do: "say", text: "hi" })).toEqual([null, "you are not in the world"]);
  expect((await act({ do: "enter", name: "Momo", x: 10, y: 12 }))[1]).toContain("isn't taken");
  const [me] = await act({ do: "enter", name: "Nurel", x: 10, y: 12 });
  expect(me).toMatchObject({ id: "Nurel", carrying: [], offers: [{ from: "Zuzu" }] });
  expect(me.near.length).toBeGreaterThan(2);
  // While the world is paused, a message and a deed are kept.
  await act({ do: "act", action: "take", target: "water", label: "Take water" });
  expect((await act({ do: "say", text: "First", label: "Say First" }))[0]).toMatchObject({ next: "Say First, then Take water", carrying: [] });
  world.send({ type: "control", action: "play" });
  await vi.advanceTimersByTimeAsync(100);
  expect(to.avatar.mock.lastCall![0]).toMatchObject({ next: "Take water", carrying: [] });
  await vi.advanceTimersByTimeAsync(8000);
  expect(to.avatar.mock.lastCall![0]).toMatchObject({ next: "", carrying: ["water"] });
  await act({ do: "say", text: "@Momo Hello" }, 2500);
  expect(to.happened.mock.calls.flatMap(([e]) => e).slice(-2).map((e: { agent: string }) => e.agent)).toEqual(["Nurel", "Momo"]);
  await vi.advanceTimersByTimeAsync(2000);
  expect((await act({ do: "accept", from: "Zuzu" }))[1]).toBe("you carry no wood");
  await act({ do: "take", what: "wood" });
  // The others think first; what one chooses meanwhile comes after.
  expect((await act({ do: "accept", from: "Zuzu", label: "Trade with Zuzu" }))[0]).toMatchObject({ waits: true, next: "Trade with Zuzu", carrying: ["water", "wood"] });
  expect((await act({ do: "forget" }))[0]).toMatchObject({ waits: true, next: "" });
  expect((await act({ do: "forget" }, 4000))[0]).toMatchObject({ waits: false, carrying: ["water", "wood"] });
  expect((await act({ do: "accept", from: "Zuzu" }))[0]).toMatchObject({ carrying: ["water", "berries"], offers: [] });
  const at = () => to.tick.mock.lastCall![0].find((b: { human?: boolean }) => b.human);
  const from = [at().x, at().y];
  expect((await act({ do: "walk", x: from[0] + 3, y: from[1] }, 1200))[0]).toMatchObject({ waits: true, walks: true });
  expect([at().x, at().y]).toEqual(from); // not while the others think
  await vi.advanceTimersByTimeAsync(3500);
  expect([at().x, at().y]).not.toEqual(from);
  expect((await act({ do: "leave" }))[0]).toBeNull();
  expect(at()).toBeUndefined();
});

test("one can say no to a wish or leave it unanswered, also while the world stands still", async () => {
  await open();
  world.send({ type: "avatar", do: "enter", name: "Nurel", x: 10, y: 12 });
  const no = async (what: object) => {
    world.send({ type: "avatar", do: "decline", ...what });
    await vi.advanceTimersByTimeAsync(10);
    return to.avatar.mock.lastCall![0];
  };
  expect(await no({ from: "Pip", what: "child", quiet: "" })).toMatchObject({ wishes: [], offers: [{ from: "Zuzu" }] });
  const told = () => to.happened.mock.calls.flatMap(([e]) => e).filter((e: { kind: string }) => e.kind === "declined").length;
  expect(told()).toBe(1);
  expect(await no({ from: "Zuzu", what: "trade", quiet: "quiet" })).toMatchObject({ wishes: [], offers: [] });
  expect(told()).toBe(1);
});

test("a click says what can be done with a thing, and the ground is plain", async () => {
  await open();
  world.send({ type: "avatar", do: "enter", name: "Nurel", x: 10, y: 12 });
  const ask = async (what: object) => {
    world.send({ type: "avatar_options", x: 0, y: 0, id: "", n: 7, ...what });
    await vi.advanceTimersByTimeAsync(10);
    return to.choices.mock.lastCall![0];
  };
  const momo = await ask({ id: "Momo" });
  expect(momo).toMatchObject({ n: 7, title: "Momo", plain: false });
  expect(momo.options.map((o: { label: string }) => o.label)).toContain("Talk");
  expect((await ask({ id: "Pip" })).options.find((o: { ask?: object }) => o.ask)).toMatchObject({ label: "Agree to have a child", ask: { field: "child" } });
  expect((await ask({ id: "Nurel" })).options.at(-1)).toMatchObject({ label: "Call for help" });
});

test("the clock jumps to another hour, never backwards", async () => {
  await open();
  const now = () => to.tick.mock.lastCall![1];
  world.send({ type: "set_time", hour: 20 });
  expect([now().tick, now().time_of_day]).toEqual([4600, 20 / 24]);
  world.send({ type: "set_time", hour: 6 });
  expect(now().tick).toBe(5100); // the next morning
});

test("a report is written when one asks, about what is new, or about the same time again", async () => {
  await open();
  const now = () => to.chronicle.mock.lastCall![0];
  expect(now().reports).toHaveLength(2);
  world.send({ type: "chronicle_now", length: "detailed" });
  expect([now().writing, now().reports.length]).toEqual(["detailed", 2]);
  await vi.advanceTimersByTimeAsync(3000);
  const first = now().reports.at(-1);
  expect([now().writing, first.length, first.from_tick, first.to_tick]).toEqual(["", "detailed", 3600, NOW]);
  world.send({ type: "chronicle_now", length: "highlights" });
  await vi.advanceTimersByTimeAsync(3000);
  expect([now().reports.at(-1).from_tick, now().reports.at(-1).to_tick]).toEqual([3600, NOW]);
  // Everybody in it is somebody of the story.
  const ids = new Set(cast().map((r) => r.being.id));
  for (const [, who] of first.text.matchAll(/\b(Momo|Pip|Zuzu|Tuffo|Fluffo|Bubbo|Luna|Bolbo|Wobbo)\b/g)) expect(ids.has(who), who).toBe(true);
});

test("a world in which everybody has died says so, and one can begin again", async () => {
  await open("over");
  const last = () => to.tick.mock.calls.at(-1)! as [Being[], Status];
  expect(last()[0].some((b) => b.alive)).toBe(false);
  expect(last()[1]).toMatchObject({ running: false, ended: { last: { agent: "Momo", cause: "starved" } } });
  world.send({ type: "control", action: "reset", seed: 5 });
  world.send({ type: "control", action: "play" });
  expect(last()[0].every((b) => b.alive)).toBe(true);
  expect(last()[1]).toMatchObject({ running: true, ended: null });
});

test("the monster breaks the trees in its way, and stumps are left", async () => {
  await open("monster");
  const land = () => to.land.mock.lastCall![0].layers as Record<string, Uint8Array>;
  const trees = () => land().veg.reduce((n, v) => n + Number(v === 3 || v === 6), 0);
  const before = trees();
  world.send({ type: "control", action: "play" });
  await vi.advanceTimersByTimeAsync(40000);
  const broken = land().broken.reduce((n, v) => n + Number(v > 0), 0);
  expect(broken).toBeGreaterThan(3);
  expect(before - trees()).toBe(broken);
});

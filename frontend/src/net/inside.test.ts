import { expect, test, vi } from "vitest";
import { InsideWorld, latest, type Runs } from "./inside";
import type { Listener } from "./link";
import type { Info, Shelf } from "./shelf";
import { program } from "../../tools/world";

const kept = (...names: string[]) => {
  const shelf = { list: async () => names.map((name) => ({ name }) as Info), get: vi.fn(async (name: string) => new TextEncoder().encode(name).buffer as ArrayBuffer), put: vi.fn(), remove: vi.fn(), close: vi.fn() };
  return shelf satisfies Shelf;
};
const text = (b?: ArrayBuffer) => b && new TextDecoder().decode(b);

function inside(shelf = kept()) {
  const to = { problem: vi.fn(), said: vi.fn(), saves: vi.fn(), params: vi.fn(), world: vi.fn(), tick: vi.fn(), saveState: vi.fn() };
  const runs: Runs = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null };
  vi.stubGlobal("document", { baseURI: "https://example.org/tonglands/" });
  const it = new InsideWorld(to as unknown as Listener, () => runs, () => shelf);
  const hears = (data: unknown) => runs.onmessage!({ data } as MessageEvent);
  /** A frame with nothing but how the world stands. */
  const shows = (tick: number) => {
    hears(JSON.stringify({ type: "meta", width: 4, height: 4 }));
    const head = new TextEncoder().encode(JSON.stringify({ agents: [], status: { tick }, layers: [] }));
    const frame = new Uint8Array(4 + head.length);
    new DataView(frame.buffer).setUint32(0, head.length, true);
    frame.set(head, 4);
    hears(frame.buffer);
  };
  return { to, runs, it, hears, shows };
}

test("one goes on with the world that was saved last, whoever saved it", async () => {
  const last = async (...names: string[]) => {
    const found = await latest(kept(...names));
    return found && [found.info.name, text(found.file)];
  };
  expect(await last("autosave, seed 5, 48 x 48", "My own")).toEqual(["autosave, seed 5, 48 x 48", "autosave, seed 5, 48 x 48"]);
  expect(await last("My own", "autosave, seed 5, 48 x 48")).toEqual(["My own", "My own"]);
  expect(await last()).toBeUndefined();
  const broken = { ...kept(), list: () => Promise.reject(new Error("a private window")) };
  expect(await latest(broken)).toBeUndefined(), expect(broken.close).toHaveBeenCalled();
});

test("then it counts as loaded, but not if a new one had to be made", async () => {
  for (const [tick, says] of [[70, [[{ loaded: "My own", tick: 70 }]]], [120, []]] as const) {
    const shelf = { ...kept(), list: async () => [{ name: "My own", tick: 70 } as Info], get: vi.fn(async () => new ArrayBuffer(1)) };
    const w = inside(shelf);
    await vi.waitFor(() => expect(w.runs.postMessage).toHaveBeenCalled());
    w.shows(tick), w.shows(tick);
    expect(w.to.saveState.mock.calls).toEqual(says);
    w.it.close();
  }
});

test("the world gets what it needs to begin, and says how far it is", async () => {
  const w = inside(kept("autosave, x"));
  await vi.waitFor(() => expect(w.runs.postMessage).toHaveBeenCalled());
  const [start] = vi.mocked(w.runs.postMessage).mock.calls[0] as unknown as [{ from: string; kept: ArrayBuffer }];
  expect(start.from).toBe("https://example.org/tonglands/world/"), expect(text(start.kept)).toBe("autosave, x");
  w.it.send({ type: "too early" });
  expect(w.runs.postMessage).toHaveBeenCalledTimes(1);
  w.hears({ stage: "Making a world…" });
  expect(w.to.problem).toHaveBeenLastCalledWith("Making a world…");
  w.hears(JSON.stringify({ type: "saves", saves: [], deletes: true, files: true, keep_in: "browser" }));
  expect(w.to.saves).toHaveBeenCalledWith([], true, { files: true, keepIn: "browser" });
  w.it.send({ type: "inspect", x: 1, y: 2 });
  expect(w.runs.postMessage).toHaveBeenLastCalledWith('{"type":"inspect","x":1,"y":2}');
  w.it.close();
  expect(w.runs.terminate).toHaveBeenCalled();
});

test("why it can't begin is told", () => {
  const w = inside();
  w.hears({ problem: "no memory" });
  expect(w.to.problem.mock.lastCall![0]).toMatch(/can't be started in this browser: no memory\. Load the page again/);
  w.runs.onerror!({ message: "" } as ErrorEvent);
  expect(w.to.problem.mock.lastCall![0]).toContain("it doesn't say why");
  w.it.close();
});

test("the page brings the simulation along, but not what only a program of its own needs, and no keys", () => {
  const files = JSON.parse(program()) as Record<string, string>;
  const names = Object.keys(files);
  expect(names).toEqual(expect.arrayContaining(["config/default.toml", "src/tonglands/browser.py", "src/tonglands/host.py", "src/tonglands/agents/mind.py", "src/tonglands/systems/__init__.py"]));
  expect(names).not.toContain("src/tonglands/server.py");
  expect(names.filter((n) => !/^(config\/default\.toml|src\/tonglands\/[\w/]+\.py)$/.test(n))).toEqual([]);
});

import { expect, test, vi } from "vitest";
import { ONLY } from "../../tools/world";
import { connected, promises, saidOf, settled, WHO } from "../ui/Connect";
import { trouble } from "../ui/state";
import { type Connections, Keyring, PROVIDERS } from "./keyring";
import type { Status } from "./link";

const KEY = "sk-ant-made-up-1234";
function store() {
  const all = new Map<string, string>();
  return { all, getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v), removeItem: (k: string) => void all.delete(k) };
}
function ring(tab = store(), device = store()) {
  const changed = vi.fn<(now: Connections) => void>();
  return { tab, device, changed, it: new Keyring({ tab, device }, changed) };
}
const texts = (s: ReturnType<typeof store>) => [...s.all.values()].join();

test("a key is kept in the tab only, and only once it isn't refused", () => {
  const { it, tab, device, changed } = ring();
  it.enter("anthropic", KEY);
  expect(changed.mock.lastCall![0].anthropic).toEqual({ state: "checking", said: "" });
  expect(texts(tab) + texts(device)).toBe("");
  it.answered("anthropic", "refused", "Anthropic doesn't accept this key");
  expect(it.connections.anthropic).toEqual({ state: "refused", said: "Anthropic doesn't accept this key" });
  expect(texts(tab)).toBe(""), expect(connected(it.connections)).toBe(false);
  it.enter("anthropic", KEY), it.answered("anthropic", "works", "");
  expect(it.connections.anthropic).toEqual({ state: "works", said: "", ends: "1234" });
  expect([connected(it.connections), settled(it.connections)]).toEqual([true, true]);
  it.enter("anthropic", KEY), it.answered("anthropic", "unsure", "It may not do everything");
  expect([connected(it.connections), settled(it.connections)]).toEqual([true, false]); // one should read that first
  expect(texts(tab)).toContain(KEY), expect(texts(device)).toBe("");
  expect(JSON.stringify(it.connections)).not.toContain(KEY); // the panel never sees it again
});

test("remembered it is in the browser instead of the tab, and forgotten it is nowhere", () => {
  const { it, tab, device } = ring();
  it.enter("openai", KEY), it.answered("openai", "unsure", "why");
  it.setRemember(true);
  expect([texts(tab), texts(device).includes(KEY)]).toEqual(["", true]);
  it.setRemember(false);
  expect([texts(tab).includes(KEY), texts(device)]).toEqual([true, ""]);
  it.setRemember(true);
  it.enter("openai", "");
  expect([texts(tab), texts(device), it.connections.openai]).toEqual(["", "", { state: "none", said: "" }]);
  it.answered("openai", "gone", "");
  expect(it.connections.openai.state).toBe("none");
});

test("one that is refused leaves the one before in its place", () => {
  const { it } = ring();
  it.enter("openai", KEY), it.answered("openai", "works", "");
  it.enter("openai", "sk-wrong-9999"), it.answered("openai", "refused", "no");
  expect(it.connections.openai).toEqual({ state: "refused", said: "no", ends: "1234" });
  expect(it.start.keys).toEqual({ openai: KEY });
});

test("after a reload the world begins with the keys, what they have spent and their limit", () => {
  const a = ring();
  a.it.spent(0.5);
  expect(texts(a.tab)).toBe(""); // nothing to count for
  a.it.enter("anthropic", KEY), a.it.answered("anthropic", "works", "");
  a.it.spent(0.25), a.it.limit(2);
  const b = ring(a.tab, a.device);
  expect(b.it.start).toEqual({ keys: { anthropic: KEY }, spent: 0.25, limit: 2 });
  expect(b.it.connections).toMatchObject({ anthropic: { state: "unsure", ends: "1234" }, remember: false });
  a.it.setRemember(true);
  expect(ring(store(), a.device).it.connections.remember).toBe(true); // in another tab
});

test("whatever stands in the storage, or if there is none, one can begin", () => {
  for (const text of ["", "nonsense", "null", "[]", '{"keys":5}', '{"keys":{"other":"x","openai":7}}']) {
    const tab = store();
    tab.setItem("connection", text);
    expect(ring(tab).it.start, text).toEqual({ keys: {}, spent: 0 });
  }
  const it = new Keyring({});
  it.enter("openai", KEY), it.answered("openai", "works", "");
  expect(it.start.keys.openai).toBe(KEY);
  const full = { ...store(), setItem: () => { throw new Error("full"); } };
  const at = new Keyring({ tab: full });
  at.enter("openai", KEY), at.answered("openai", "works", "");
  expect(at.connections.openai.state).toBe("works");
});

test("the finished page may reach itself and the providers that one can connect, and nobody else", () => {
  const reach = /connect-src ([^;]*)/.exec(ONLY)![1].split(" ");
  expect(reach).toEqual(["'self'", "https://api.anthropic.com", "https://api.openai.com"]);
  expect(reach).toHaveLength(PROVIDERS.length + 1);
  expect(ONLY).toMatch(/^default-src 'none'/), expect(ONLY).not.toMatch(/unsafe-eval'(?<!wasm-unsafe-eval')|\*|https?:(?!\/\/api\.)/);
  expect(/script-src ([^;]*)/.exec(ONLY)![1]).not.toContain("unsafe-inline");
});

test("what is promised is said in words, and the lock only where there is one", () => {
  const all = (locked: boolean) => promises(locked).flat().join(" ");
  for (const word of ["straight to Anthropic or OpenAI", "forgotten when you close this tab", "unencrypted", "No browser is perfectly safe"]) expect(all(true)).toContain(word);
  const handed = promises(true, true).flat().join(" ");
  for (const word of ["Your browser hands it to Tonglands", "when you stop Tonglands and close this tab", "unencrypted", "No browser is perfectly safe"]) expect(handed).toContain(word);
  expect(handed).not.toContain("no server");
  expect(all(true)).toContain("blocks connections"), expect(all(false)).not.toContain("blocks connections");
  expect(saidOf({ state: "unsure", said: "It was busy" })).toBe("It was busy."), expect(saidOf({ state: "none", said: "" })).toBe("");
  for (const p of PROVIDERS) for (const url of [WHO[p].keys, WHO[p].limits]) expect(url).toMatch(/^https:\/\/platform\.(claude|openai)\.com\//);
});

test("without anything to think with one is told to connect them, once", () => {
  const minds = (models: object[]) => ({ minds: { model: "not yet asked", models } }) as unknown as Status;
  const none = { name: "No model", state: "no provider", living: 6 }, luna = { name: "GPT-6 Luna", state: "no key", living: 0, wanted: true, usd: 0 };
  const local = { name: "Local", state: "unreachable", living: 6, wanted: true, ready: true };
  const told = ["The Tonglings can't think yet. You can connect them under Settings."];
  expect(trouble(minds([none, luna]))).toEqual(told);
  expect(trouble(minds([local, luna]))).toEqual(told); // no llama-server runs, and there is no key
  expect(trouble(minds([{ ...local, living: 0 }, { ...luna, living: 6 }]))).toEqual(told);
  expect(trouble(minds([{ ...local, state: "online" }, luna]))).toEqual([]);
  expect(trouble(minds([local, { ...luna, state: "online", ready: true }]))[0]).toMatch(/^6 Tonglings with Local can't think/);
});

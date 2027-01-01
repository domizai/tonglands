import { expect, test, vi } from "vitest";
import { connected, saidOf, settled } from "../ui/Connect";
import { BesideWorld } from "./beside";
import { type Connections, Keyring } from "./keyring";
import type { KeyNews, Listener } from "./link";

const [KEY, OTHER] = ["sk-ant-made-up-1234", "sk-made-up-too-9876"];
const store = () => {
  const all = new Map<string, string>();
  return { all, getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v), removeItem: (k: string) => void all.delete(k) };
};
function page(tab = store(), device = store()) {
  const connections = vi.fn<(now: Connections) => void>();
  const sent: object[] = [];
  let hear!: (news: KeyNews) => void;
  const it = new BesideWorld({ connections } as unknown as Listener, (to) => ((hear = (news) => to.keys!(news)), { send: (m) => void sent.push(m), close: () => {} }), (changed) => new Keyring({ tab, device }, changed));
  return { it, tab, device, sent, hear: (news: KeyNews) => hear(news), now: () => connections.mock.lastCall?.[0], connections };
}
const has = (there: object, greets = false): KeyNews => ({ type: "connections", there, ...(greets ? { greets } : {}) });

test("an older program says nothing of keys, and the page offers none", () => {
  const p = page();
  expect(p.connections).not.toHaveBeenCalled();
  p.hear(has({}, true));
  expect(p.now()).toMatchObject({ anthropic: { state: "none" }, openai: { state: "none" }, beside: true });
  expect(connected(p.now()!)).toBe(false);
});

test("a key goes to the program, and the panel shows what it says", () => {
  const p = page();
  p.hear(has({}, true));
  p.it.send({ type: "connect", provider: "anthropic", key: KEY });
  expect(p.sent).toEqual([{ type: "connect", provider: "anthropic", key: KEY }]);
  expect(p.now()!.anthropic.state).toBe("checking");
  p.hear(has({ anthropic: { ends: "1234" } }));
  p.hear({ type: "connected", provider: "anthropic", state: "works", said: "" });
  expect(p.now()!.anthropic).toEqual({ state: "works", said: "", ends: "1234" });
  expect([settled(p.now()!), JSON.stringify(p.now()).includes(KEY), [...p.tab.all.values()].join().includes(KEY)]).toEqual([true, false, true]);
});

test("one from .env is there without anything being entered, and can't be deleted here", () => {
  const p = page();
  p.hear(has({ openai: { ends: "9876", given: true }, anthropic: { ends: "", given: true } }, true));
  expect(settled(p.now()!)).toBe(true);
  expect(p.now()!.openai).toMatchObject({ ends: "9876", given: true });
  expect(saidOf(p.now()!.openai)).toContain(".env"), expect(saidOf(p.now()!.anthropic)).toContain("signed in");
  expect(p.now()!.kept).toBe(false);
});

test("a program that was started anew gets the key again, but only if it has none", () => {
  const first = page();
  first.hear(has({}, true));
  first.it.send({ type: "connect", provider: "anthropic", key: KEY });
  first.hear(has({ anthropic: { ends: "1234" } })), first.hear({ type: "connected", provider: "anthropic", state: "works", said: "" });
  first.sent.length = 0;
  first.hear(has({ anthropic: { ends: "1234" } }, true)); // only the connection was lost
  expect(first.sent).toEqual([]);
  first.hear(has({}, true));
  expect(first.sent).toEqual([{ type: "connect", provider: "anthropic", key: KEY }]);
  const again = page(first.tab);
  again.hear(has({ anthropic: { ends: "9876", given: true } }, true)); // it has another one by now
  expect(again.sent).toEqual([]), expect(again.now()!.anthropic).toMatchObject({ ends: "9876", given: true });
});

test("deleted in another page it is gone here, too", () => {
  const p = page();
  p.hear(has({}, true));
  p.it.send({ type: "connect", provider: "openai", key: OTHER });
  p.hear(has({ openai: { ends: "9876" } })), p.hear({ type: "connected", provider: "openai", state: "works", said: "" });
  p.sent.length = 0;
  p.hear(has({}));
  expect([p.now()!.openai.state, p.sent, [...p.tab.all.values()].join()]).toEqual(["none", [], ""]);
});

test("one that is refused is said so, and the one before stays", () => {
  const p = page();
  p.hear(has({ anthropic: { ends: "1234", given: true } }, true));
  p.it.send({ type: "connect", provider: "anthropic", key: "sk-wrong-0000" });
  p.hear({ type: "connected", provider: "anthropic", state: "refused", said: "Anthropic doesn't accept this key" });
  expect(p.now()!.anthropic).toEqual({ state: "refused", said: "Anthropic doesn't accept this key", ends: "1234", given: true });
  expect(saidOf(p.now()!.anthropic)).toBe("Anthropic doesn't accept this key.");
});

test("remembered it is in the browser, and the switch is for this page alone", () => {
  const p = page();
  p.hear(has({}, true));
  p.it.send({ type: "remember", on: true });
  expect([p.sent, p.now()!.remember, p.now()!.kept]).toEqual([[], true, false]);
  p.it.send({ type: "connect", provider: "openai", key: OTHER });
  p.hear(has({ openai: { ends: "9876" } })), p.hear({ type: "connected", provider: "openai", state: "works", said: "" });
  expect([[...p.device.all.values()].join().includes(OTHER), [...p.tab.all.values()].join()]).toEqual([true, ""]);
});

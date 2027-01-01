import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { type Action, ACTIONS, actionOf, altered, called, hint, KEYS, keyFor, keysFor, keysOf, recalled, resetKeys, setKey, usable, way } from "./shortcuts";

test("no key means two things, but for those that steer as long as one is in the world", () => {
  const all = (Object.keys(KEYS) as Action[]).filter((a) => a !== "steer").flatMap((a) => KEYS[a].keys.map((k) => k.toLowerCase()));
  expect(new Set(all).size).toBe(all.length);
  expect(new Set(KEYS.steer.keys).size).toBe(8);
});

// Whatever the usual keys are at the moment: these tests are about how they can be changed.
const usual = (a: Action, i = 0) => KEYS[a].keys[i] as string;
const free = [..."abcdefghijklmnopqrstuvwxyz0123456789"].filter((k) => !ACTIONS.some((a) => (KEYS[a].keys as readonly string[]).includes(k)));

test("they are called what is written on the keyboard", () => {
  expect([" ", "Escape", "t", "?", "Enter", "ArrowLeft", "Home"].map(called)).toEqual(["Space", "Esc", "T", "?", "Enter", "←", "Home"]);
  expect(keyFor("chat")).toBe(called(usual("chat")));
  expect(keysFor("steer").split(" ")).toHaveLength(8);
  expect(hint("Close", "world")).toBe(`Close (${called(usual("world"))})`);
});

test("one finds what a key does, however it is written", () => {
  for (const a of ACTIONS.filter((a) => a !== "steer")) for (const k of KEYS[a].keys) expect([actionOf(k), actionOf(k.toUpperCase())]).toEqual([a, a]);
  expect(actionOf(free[0])).toBeUndefined();
});

test("a key can be changed; if it is taken, the two swap, and nothing is ever without one", () => {
  expect(setKey("chat", 0, free[0])).toBe("");
  expect([actionOf(free[0]), actionOf(usual("chat")), hint("Close", "chat"), altered()]).toEqual(["chat", undefined, `Close (${called(free[0])})`, true]);
  expect(setKey("chat", 0, usual("status").toUpperCase())).toBe(`${called(usual("status"))} was taken: "${KEYS.status.does}" has ${called(free[0])} now.`);
  expect([actionOf(usual("status")), actionOf(free[0])]).toEqual(["chat", "status"]);
  resetKeys();
  expect([actionOf(usual("chat")), actionOf(usual("status")), altered()]).toEqual(["chat", "status", false]);
});

/** What one needs while one walks: it can't share its key. */
const needed = ["play", "escape", "you", "talk"];

test("one steers with arrows and letters, which do something else as long as one isn't in the world", () => {
  const ways = [[0, 1], [0, -1], [-1, 0], [1, 0]];
  expect(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "s", "a", "D", free[0]].map(way)).toEqual([...ways, ...ways, undefined]);
  expect(["w", "s", "a", "d"].map(actionOf)).toEqual(["world", "status", "left", "right"]);
  expect(setKey("steer", 0, usual("chat"))).toBe(""); // shared
  expect([way(usual("chat")), actionOf(usual("chat")), way("ArrowUp")]).toEqual([[0, 1], "chat", undefined]);
  resetKeys();
  expect(setKey("steer", 0, usual("talk"))).toContain("was taken"); // needed while one walks
  expect([way(usual("talk")), actionOf(usual("talk"))]).toEqual([[0, 1], undefined]);
  resetKeys();
});

test("who had four keys of their own to steer with keeps them", () => {
  const steer = (kept: object) => recalled(JSON.stringify(kept)).steer;
  expect(steer({ steer: ["w", "s", "a", "d"] })).toEqual(["w", "s", "a", "d", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
  expect(steer({ steer: ["i", "k", "j", "l"] })).toEqual(["i", "k", "j", "l", "w", "s", "a", "d"]);
  const now = recalled(JSON.stringify({ steer: ["i", "k", "j", "l"], you: ["w"], world: ["y"] }));
  expect([now.you, now.world, now.steer.slice(0, 4), now.steer.includes("w")]).toEqual([["w"], ["y"], ["i", "k", "j", "l"], false]);
});

test("some keys can't be used, and Escape stays", () => {
  expect(["Tab", "Shift", "F5", "Escape", "Dead"].map(usable)).toEqual([false, false, false, false, false]);
  expect(["Enter", " ", "ö", "+", "Backspace"].every(usable)).toBe(true);
  expect(setKey("chat", 0, "Tab")).toContain("can't be used");
  setKey("escape", 0, free[0]);
  expect([actionOf("Escape"), actionOf(free[0]), altered()]).toEqual(["escape", undefined, false]);
});

test("whatever one tries, each has its keys and none has two meanings", () => {
  const tries = ["a", "d", "s", "ArrowUp", "ArrowLeft", " ", "Enter", "?", "q", "1"];
  let n = 7;
  for (let i = 0; i < 400; i++) {
    n = (n * 1103515245 + 12345) % 2147483648;
    const a = ACTIONS[(n >> 8) % ACTIONS.length];
    setKey(a, (n >> 16) % KEYS[a].keys.length, tries[(n >> 4) % tries.length]);
    const all = ACTIONS.filter((x) => x !== "steer").flatMap((x) => keysOf(x).map((k) => k.toLowerCase()));
    expect(new Set(all).size).toBe(all.length);
    for (const k of keysOf("steer")) expect(needed).not.toContain(actionOf(k));
    expect(new Set(keysOf("steer").map((k) => k.toLowerCase())).size).toBe(8);
  }
  resetKeys();
});

test("what was remembered is only used as far as it makes sense", () => {
  expect(recalled(JSON.stringify({ chat: [free[0]] })).chat).toEqual([free[0]]);
  expect(recalled(JSON.stringify({ chat: [free[0]] })).status).toEqual([usual("status")]);
  for (const text of [null, "", "nonsense", "null", "[]", JSON.stringify({ chat: [usual("status")], tuning: [usual("status")] }), '{"chat":[]}', '{"chat":["Tab"]}', JSON.stringify({ gone: [free[0]], escape: [free[0]] })]) expect(recalled(text), String(text)).toEqual(recalled(null));
});

test("no key is written anywhere else", () => {
  for (const f of readdirSync("src/ui").filter((f) => f.endsWith(".tsx"))) expect(readFileSync(`src/ui/${f}`, "utf8"), f).not.toMatch(/title[:=].*\((?:[A-Z?]|Esc|Enter|Space)\)/);
});

test("a key of one's own is kept when a later version wants it for something new", () => {
  // Remembered from before there was a key for the whole world; `o` is one's own for the chat.
  const now = recalled(JSON.stringify({ chat: ["o"] }));
  expect(now.chat).toEqual(["o"]);
  expect(now.overview[0]).not.toBe("o");
  expect(ACTIONS.filter((a) => a !== "steer").flatMap((a) => now[a]).filter((k) => k === now.overview[0])).toHaveLength(1);
  expect(recalled(null).overview).toEqual(["o"]);
});

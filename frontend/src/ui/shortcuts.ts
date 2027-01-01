/** All keys, in one place: what each does is bound to them in LiveView.tsx, and the guide and the hints on the buttons are written from
 *  here. These are the usual ones; whoever plays can set others in the guide, which their browser remembers. Of several keys for the same, the first is the one that the hints name.
 *  A key is written as the browser calls it: "a", " ", "Escape", "ArrowLeft". */

import { createSignal } from "solid-js";

interface Shortcut {
  keys: readonly string[];
  /** As the guide says it. */
  does: string;
}

export const KEYS = {
  play: { keys: [" "], does: "Play or pause" },
  left: { keys: ["ArrowLeft", "a"], does: "Turn the world to the left" },
  right: { keys: ["ArrowRight", "d"], does: "Turn the world to the right" },
  escape: { keys: ["Escape"], does: "Close, stop or take back what you wanted to do, or see the whole world" },
  overview: { keys: ["o"], does: "See the whole world" },
  next: { keys: ["n"], does: "Go to a Tongling, then to the next" },
  status: { keys: ["s"], does: "Status" },
  chat: { keys: ["c"], does: "Chat" },
  chronicle: { keys: ["r"], does: "Chronicle" },
  tuning: { keys: ["t"], does: "Tuning" },
  debug: { keys: ["b"], does: "Debug" },
  world: { keys: ["w"], does: "Save, load, new world" },
  you: { keys: ["y"], does: "Step in yourself" },
  /** Up, down, left and right, and the same once more. While they steer, they do nothing else. */
  steer: { keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "s", "a", "d"], does: "Walk, while you are in the world, your panel is open and time passes. As long as it is open, these keys open no other" },
  talk: { keys: ["Enter"], does: "Say something, while you are in the world" },
  sound: { keys: ["m"], does: "Sound" },
  bars: { keys: ["e"], does: "Energy bars" },
  clouds: { keys: ["u"], does: "Clouds" },
  pixels: { keys: ["p"], does: "Pixels" },
  guide: { keys: ["h"], does: "This guide" },
  keys: { keys: ["k"], does: "These keys" },
} as const satisfies Record<string, Shortcut>;

export type Action = keyof typeof KEYS;

export const ACTIONS = Object.keys(KEYS) as Action[];

type Chosen = Record<Action, readonly string[]>;
const usual = (): Chosen => Object.fromEntries(ACTIONS.map((a) => [a, KEYS[a].keys])) as unknown as Chosen;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Escape is the way out of everything: it stays what it is. */
export const fixed = (action: Action): boolean => action === "escape";
/** Whether a key can be used at all: not those that only go with others, that move from field to field or that belong to the browser. */
export const usable = (key: string): boolean => !/^(Escape|Tab|Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn|FnLock|NumLock|ScrollLock|Dead|Process|Unidentified|ContextMenu|F\d+)$/.test(key) && key !== "";

/** What one needs while one walks. */
const NEEDED: readonly Action[] = ["play", "escape", "you", "talk"];
/** The keys that steer can do something else as long as one isn't in the world, but for what one needs there. Nothing else can share one. */
const share = (a: Action, b: Action) => a !== b && ((a === "steer" && !NEEDED.includes(b)) || (b === "steer" && !NEEDED.includes(a)));

/** The keys with one of them changed. If it was taken, the two swap, so that nothing is ever without one. `gives`: who had it. */
export function swapped(now: Chosen, action: Action, nth: number, key: string): { keys: Chosen; gives?: Action } {
  const old = now[action][nth];
  if (fixed(action) || !usable(key) || same(old, key)) return { keys: now };
  const keys = { ...now };
  let gives: Action | undefined;
  for (const a of ACTIONS) {
    if (a !== action && share(a, action)) continue;
    keys[a] = now[a].map((k, i) => {
      if (a === action && i === nth) return key;
      if (!same(k, key)) return k;
      if (a !== action) gives = a;
      return old;
    });
  }
  // What it leaves behind could be one that whoever gets it shares with nobody.
  return clash(keys) ? { keys: now, gives } : { keys, gives };
}

function clash(keys: Chosen): boolean {
  return ACTIONS.some((a, i) => new Set(keys[a].map((k) => k.toLowerCase())).size < keys[a].length || ACTIONS.slice(i + 1).some((b) => !share(a, b) && keys[a].some((k) => keys[b].some((l) => same(k, l)))));
}

const spare = (keys: Chosen): string => [..."ojkquvxzbnfgl0123456789"].find((k) => !ACTIONS.some((a) => keys[a].some((l) => same(k, l))))!;

/** The keys to steer with that were remembered. There was only one for each way once: the second is the usual one, if nothing else has it. */
function both(kept: Record<string, unknown> | null): unknown {
  const first = kept?.steer;
  if (!Array.isArray(first) || first.length !== 4) return first;
  const taken = [...first, ...NEEDED.flatMap((a) => kept?.[a] ?? KEYS[a].keys)].map((k) => String(k).toLowerCase());
  const second = first.map((_, i) => {
    const k = [KEYS.steer.keys[4 + i], KEYS.steer.keys[i], ..."ijklxqzvbnfu0123456789"].find((k) => !taken.includes(k.toLowerCase()))!;
    taken.push(k.toLowerCase());
    return k;
  });
  return [...first, ...second];
}

/** What was remembered, as far as it still fits: there may be other actions by now. */
export function recalled(text: string | null): Chosen {
  const keys = usual();
  try {
    const kept = JSON.parse(text ?? "{}") as Record<string, unknown>;
    for (const a of ACTIONS) {
      const k = a === "steer" ? both(kept) : kept?.[a];
      if (!fixed(a) && Array.isArray(k) && k.length === keys[a].length && k.every((one) => typeof one === "string" && usable(one))) keys[a] = k;
    }
    // An action that is newer than what was remembered must not take a key that somebody uses for something else.
    const theirs = ACTIONS.filter((a) => kept?.[a]);
    for (const a of ACTIONS.filter((a) => !kept?.[a])) keys[a] = keys[a].map((k) => (theirs.some((b) => !share(a, b) && keys[b].some((l) => same(k, l))) ? spare(keys) : k));
  } catch {
    return usual();
  }
  return clash(keys) ? usual() : keys;
}

const KEPT = "keys";
const store = typeof localStorage === "undefined" ? undefined : localStorage;
let chosen = recalled(store?.getItem(KEPT) ?? null);
const [changes, setChanges] = createSignal(0);
let count = 0;
/** The keys for something as they are now. Whatever is written with them is written anew when they change. */
export const keysOf = (action: Action): readonly string[] => (changes(), chosen[action]);

const others = (): Partial<Chosen> => Object.fromEntries(ACTIONS.filter((a) => chosen[a].some((k, i) => !same(k, KEYS[a].keys[i]))).map((a) => [a, chosen[a]]));
export const altered = (): boolean => (changes(), Object.keys(others()).length > 0);
function use(keys: Chosen): void {
  chosen = keys;
  if (altered()) store?.setItem(KEPT, JSON.stringify(others()));
  else store?.removeItem(KEPT);
  setChanges(++count);
}

/** Sets a key: the `nth` of those for an action. Returns what the change means for others, in words, or why there is none. */
export function setKey(action: Action, nth: number, key: string): string {
  if (!usable(key)) return `${called(key)} can't be used.`;
  const old = chosen[action][nth];
  if (same(old, key)) return "";
  const { keys, gives } = swapped(chosen, action, nth, key);
  if (keys === chosen) return `${called(key)} is taken.`;
  use(keys);
  return gives ? `${called(key)} was taken: "${KEYS[gives].does}" has ${called(old)} now.` : "";
}
export const resetKeys = (): void => use(usual());

const NAMES: Record<string, string> = { " ": "Space", escape: "Esc", enter: "Enter", backspace: "⌫", delete: "Del", arrowleft: "←", arrowright: "→", arrowup: "↑", arrowdown: "↓" };
export const called = (key: string): string => NAMES[key.toLowerCase()] ?? (key.length === 1 ? key.toUpperCase() : key);

/** The key for something, as one finds it on the keyboard. */
export const keyFor = (action: Action): string => called(keysOf(action)[0]);
/** All keys for it. */
export const keysFor = (action: Action): string => keysOf(action).map(called).join(" ");
/** What a button does, and the key for it. */
export const hint = (what: string, action: Action): string => `${what} (${keyFor(action)})`;

/** Whether a key steers one's own being, and which way: to the right and up. */
const WAYS = [[0, 1], [0, -1], [-1, 0], [1, 0]] as const;
export const way = (key: string): readonly [right: number, up: number] | undefined => WAYS[chosen.steer.findIndex((k) => same(k, key)) % WAYS.length];

/** What a key does, but for steering. */
export const actionOf = (key: string): Action | undefined => ACTIONS.find((a) => a !== "steer" && chosen[a].some((k) => same(k, key)));

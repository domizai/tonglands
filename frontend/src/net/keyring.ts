/** The keys that somebody has entered for the providers of models. They are kept for as long as the tab is open (sessionStorage) or, if one wants
 *  that, in this browser until they are deleted (localStorage), and are handed to whatever runs the world, which shows them to the provider with
 *  every thought: a worker in the page (inside.ts), or the program beside it (beside.ts). Nothing else gets them. */

export const PROVIDERS = ["anthropic", "openai"] as const;
export type Provider = (typeof PROVIDERS)[number];

/** How it stands with one of them. "unsure": it is used, but whether it works will only be seen. */
export interface Connection {
  state: "none" | "checking" | "works" | "unsure" | "refused";
  /** Why, if there is something to say. */
  said: string;
  /** The last letters of the key, to tell it from others. */
  ends?: string;
  /** It wasn't entered here, but comes from .env or a sign-in. */
  given?: boolean;
}
/** `kept`: this browser has one to remember. `beside`: they are handed to a program beside the page. */
export type Connections = Record<Provider, Connection> & { remember: boolean; kept?: boolean; beside?: boolean };

/** What is kept, all in one place. */
interface Kept {
  keys: Partial<Record<Provider, string>>;
  /** Dollars that have been spent with them, and how many may be. */
  spent: number;
  limit?: number;
}
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const NAME = "connection";
const nothing = (): Kept => ({ keys: {}, spent: 0 });
const stores = (): { tab?: Store; device?: Store } => {
  try {
    return { tab: sessionStorage, device: localStorage };
  } catch {
    return {}; // forbidden here: then they last as long as the page
  }
};

export class Keyring {
  private kept: Kept;
  private remember: boolean;
  private readonly now: Record<Provider, Connection>;
  /** Entered, and not yet known to work. */
  private readonly tried: Partial<Record<Provider, string>> = {};

  constructor(private readonly store = stores(), private readonly changed: (now: Connections) => void = () => {}) {
    const device = read(store.device);
    this.remember = device !== null;
    this.kept = device ?? read(store.tab) ?? nothing();
    this.now = Object.fromEntries(PROVIDERS.map((p) => [p, this.kept.keys[p] ? { state: "unsure", said: "", ends: this.kept.keys[p]!.slice(-4) } : { state: "none", said: "" }])) as Record<Provider, Connection>;
  }

  get connections(): Connections {
    return { ...this.now, remember: this.remember, kept: Object.keys(this.kept.keys).length > 0 };
  }

  /** What the world gets to begin with. */
  get start(): Kept {
    return { ...this.kept, keys: { ...this.kept.keys } };
  }

  /** Somebody has entered one, or "" to have it forgotten. */
  enter(p: Provider, key: string): void {
    this.tried[p] = key;
    this.set(p, key ? { state: "checking", said: "" } : { state: "none", said: "" });
    if (!key) this.forget(p); // whatever the world says: it is gone here at once
  }

  /** What came of it. */
  answered(p: Provider, state: string, said: string): void {
    const key = this.tried[p];
    delete this.tried[p];
    if (state === "gone" || !key) return;
    if (state === "refused") return this.set(p, { state: "refused", said, ...(this.kept.keys[p] ? { ends: this.kept.keys[p]!.slice(-4) } : {}) });
    this.kept.keys[p] = key;
    this.write();
    this.set(p, { state: state === "works" ? "works" : "unsure", said, ends: key.slice(-4) });
  }

  /** It has been deleted elsewhere. */
  drop(p: Provider): void {
    this.forget(p);
    this.set(p, { state: "none", said: "" });
  }

  /** Whether they are kept beyond this tab. */
  setRemember(on: boolean): void {
    this.remember = on;
    this.write();
    this.changed(this.connections);
  }

  spent(usd: number): void {
    if (usd === this.kept.spent || !Object.keys(this.kept.keys).length) return;
    this.kept.spent = usd;
    this.write();
  }
  limit(usd: number): void {
    this.kept.limit = usd;
    this.write();
  }

  private forget(p: Provider): void {
    delete this.kept.keys[p];
    this.write();
  }

  private set(p: Provider, c: Connection): void {
    this.now[p] = c;
    this.changed(this.connections);
  }

  /** In one of the two places, never in both; and in none if there is nothing to keep. */
  private write(): void {
    const { tab, device } = this.store;
    const [here, not] = this.remember ? [device, tab] : [tab, device];
    try {
      not?.removeItem(NAME);
      if (Object.keys(this.kept.keys).length) here?.setItem(NAME, JSON.stringify(this.kept));
      else here?.removeItem(NAME);
    } catch {
      // no room, or forbidden: they last as long as the page
    }
  }
}

function read(store?: Store): Kept | null {
  try {
    const { keys, spent, limit } = JSON.parse(store?.getItem(NAME) ?? "null") as Kept;
    const good = Object.fromEntries(PROVIDERS.filter((p) => typeof keys[p] === "string" && keys[p]).map((p) => [p, keys[p]]));
    return Object.keys(good).length ? { keys: good, spent: Number(spent) || 0, ...(typeof limit === "number" ? { limit } : {}) } : null;
  } catch {
    return null;
  }
}

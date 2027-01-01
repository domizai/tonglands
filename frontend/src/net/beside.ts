/** The world runs in a program beside the page, reached through a WebSocket. Keys that somebody enters are handed to that program, which keeps them
 *  in its memory and tells every page how they end; this browser keeps them as well (keyring.ts), so that the program gets them again after it was
 *  started anew. Those from .env it has by itself. */

import { type Connection, Keyring, type Provider, PROVIDERS } from "./keyring";
import { type KeyNews, type Listener, type Source, through, WorldLink } from "./link";

/** What the program has: how the key ends, and whether it was given along, by .env or a sign-in. */
type There = Partial<Record<Provider, { ends: string; given?: boolean }>>;

export class BesideWorld implements Source {
  private readonly link: Source;
  private readonly keys: Keyring;
  private there?: There;

  constructor(private readonly to: Listener, open: (to: Listener) => Source = (l) => new WorldLink(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`, l), keyring?: (changed: () => void) => Keyring) {
    const changed = () => this.tell();
    this.keys = keyring?.(changed) ?? new Keyring(undefined, changed);
    this.link = open(through(to, { keys: (news) => this.hear(news) }));
  }

  /** Nothing as long as the program hasn't said what it has: an older one doesn't take keys. */
  private tell(): void {
    if (!this.there) return;
    const { remember, kept, ...own } = this.keys.connections;
    const all = Object.fromEntries(PROVIDERS.map((p) => [p, this.both(own[p], this.there![p])])) as Record<Provider, Connection>;
    this.to.connections?.({ ...all, remember, kept, beside: true });
  }
  private both(own: Connection, there?: { ends: string; given?: boolean }): Connection {
    const has = there ? { ends: there.ends, ...(there.given ? { given: true } : {}) } : {};
    if (own.state === "checking" || own.state === "refused") return { state: own.state, said: own.said, ...has };
    if (!there) return { state: "none", said: "" };
    return { ...(own.ends === there.ends ? own : { state: "unsure" as const, said: "" }), ...has };
  }

  private hear(news: KeyNews): void {
    if (news.type === "connected") return this.keys.answered(news.provider, news.state, news.said);
    this.there = news.there;
    for (const p of PROVIDERS) {
      const mine = this.keys.start.keys[p];
      if (!mine || news.there[p]) continue;
      if (news.greets) this.send({ type: "connect", provider: p, key: mine }); // it was started anew
      else this.keys.drop(p); // deleted in another page
    }
    this.tell();
  }

  send(message: object): void {
    const m = message as { type: string; provider: Provider; key: string; on: boolean };
    if (m.type === "remember") return this.keys.setRemember(m.on);
    if (m.type === "connect") this.keys.enter(m.provider, m.key);
    this.link.send(message);
  }

  close(): void {
    this.link.close();
  }
}

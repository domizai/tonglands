/** The world runs in the page itself (inside.worker.ts), not in a program beside it. For everything else it looks the same: the worker
 *  takes the place of the WebSocket. */

import type { Start, Stage } from "./inside.worker";
import worker from "./inside.worker?worker&url";
import { Keyring, type Provider } from "./keyring";
import { type Listener, type Source, through, WorldLink } from "./link";
import { BrowserShelf, type Info, type Shelf } from "./shelf";

/** Whether this page was built that way: vite.config.ts. */
export const INSIDE = import.meta.env.MODE === "browser";

/** What of a Worker is needed. */
export type Runs = Pick<Worker, "postMessage" | "terminate"> & { onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: ErrorEvent) => void) | null };

/** Begun by way of a blob, the worker is bound to what the page may reach (tools/world.ts); from its own address it would be bound to nothing. */
function began(): Runs {
  const at = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL(worker, document.baseURI).href)};`], { type: "text/javascript" }));
  return new Worker(at, { type: "module" });
}

/** The world that was saved last, by oneself or by itself: with the page the world is gone, and whoever comes back wants to go on. */
export async function latest(shelf: Shelf): Promise<{ info: Info; file: ArrayBuffer } | undefined> {
  try {
    const [info] = await shelf.list();
    const file = info && (await shelf.get(info.name));
    return file && { info, file };
  } catch {
    return undefined; // a private window may keep nothing
  } finally {
    shelf.close();
  }
}

export class InsideWorld implements Source {
  private readonly link: WorldLink;
  private readonly runs: Runs;
  private readonly keys: Keyring;
  private closed = false;

  constructor(
    private readonly to: Listener,
    runs: () => Runs = began,
    shelf: () => Shelf = () => new BrowserShelf(),
    keyring?: Keyring,
  ) {
    this.keys = keyring ?? new Keyring(undefined, (now) => to.connections?.(now));
    to.connections?.(this.keys.connections);
    const socket = { readyState: 0, binaryType: "", onmessage: null as ((e: { data: unknown }) => void) | null, onclose: null, send: (text: string) => this.runs.postMessage(text), close: () => {} };
    let last: Info | undefined;
    const mine: Partial<Listener> = {
      tick: (beings, status, header) => {
        this.keys.spent(status.minds?.usd ?? 0);
        to.tick(beings, status, header);
        // As if one had loaded it oneself; unless it couldn't be read, and this is a new one.
        if (last?.tick === status.tick) to.saveState({ loaded: last.name, tick: last.tick });
        last = undefined;
      },
    };
    this.link = new WorldLink("", through(to, mine), () => socket as unknown as WebSocket);
    this.runs = runs();
    this.runs.onmessage = ({ data }: MessageEvent<string | ArrayBuffer | Stage>) => {
      if (typeof data === "object" && "stage" in data) return to.problem(data.stage);
      if (typeof data === "object" && "problem" in data) return this.fail(data.problem);
      if (typeof data === "string" && data.startsWith('{"type": "connected"')) {
        const { provider, state, said } = JSON.parse(data) as { provider: Provider; state: string; said: string };
        return this.keys.answered(provider, state, said);
      }
      socket.readyState = 1; // it has begun
      socket.onmessage?.({ data });
    };
    this.runs.onerror = (e) => this.fail(e.message);
    void latest(shelf()).then((found) => {
      const kept = found?.file;
      last = found?.info;
      const start: Start = { from: new URL("world/", document.baseURI).href, kept, local: import.meta.env.DEV, ...this.keys.start };
      if (!this.closed) this.runs.postMessage(start, kept ? [kept] : []);
    });
  }

  private fail(why: string): void {
    this.to.problem(`The world can't be started in this browser: ${why || "it doesn't say why"}. Load the page again to try once more.`);
  }

  send(message: object): void {
    const m = message as { type: string; provider: Provider; key: string; on: boolean; section?: string; value: number };
    if (m.type === "remember") return this.keys.setRemember(m.on);
    if (m.type === "connect") this.keys.enter(m.provider, m.key);
    if (m.type === "set_param" && m.section === "minds" && (message as { key: string }).key === "spend_limit") this.keys.limit(m.value);
    this.link.send(message);
  }

  close(): void {
    this.closed = true;
    this.link.close();
    this.runs.terminate();
  }
}

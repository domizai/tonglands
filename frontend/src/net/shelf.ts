/** Where a browser keeps worlds: in its own database (IndexedDB), as `localStorage` has room for a few only. */

import type { Save } from "./link";

/** What a saved world tells of itself: info in saves.py. */
export interface Info extends Save {
  tick: number;
}

export interface Shelf {
  /** The latest first. */
  list(): Promise<Info[]>;
  get(name: string): Promise<ArrayBuffer | undefined>;
  /** In place of the one of that name, if there is one. */
  put(info: Info, file: ArrayBuffer): Promise<void>;
  remove(name: string): Promise<void>;
  /** Another page has changed something. */
  changed?: () => void;
  close(): void;
}

const done = <T>(r: IDBRequest<T>) => new Promise<T>((yes, no) => ((r.onsuccess = () => yes(r.result)), (r.onerror = () => no(r.error))));

/** What a world tells of itself lies apart from the world, so that a list needn't read them all. */
/** A browser may let one wait for ever, if another page doesn't let go. */
const PATIENCE = 6000;
export const WAITS = "this browser doesn't open its store of worlds. Close all other pages of Tonglands, or the whole browser, and try again";
export function soon<T>(what: Promise<T>, ms = PATIENCE): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([what, new Promise<T>((_, no) => (timer = setTimeout(() => no(new Error(WAITS)), ms)))]).finally(() => clearTimeout(timer));
}

export class BrowserShelf implements Shelf {
  changed?: () => void;
  private db?: Promise<IDBDatabase>;
  private readonly others = new BroadcastChannel("tonglands worlds");

  constructor(private readonly name = "tonglands") {
    this.others.onmessage = () => this.changed?.();
  }

  private open(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    const r = indexedDB.open(this.name, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("infos", { keyPath: "name" });
      r.result.createObjectStore("files");
    };
    const db = done(r).then((it) => {
      // Somebody wants to delete it, or needs a newer one: whoever holds on to it would keep everybody waiting.
      it.onversionchange = () => (it.close(), (this.db = undefined));
      return it;
    });
    this.db = soon(db);
    this.db.catch(() => (this.db = undefined)); // it may work the next time
    return this.db;
  }

  async list(): Promise<Info[]> {
    const all = await done<(Info & { at: number })[]>((await this.open()).transaction("infos").objectStore("infos").getAll());
    return all.sort((a, b) => b.at - a.at);
  }

  async get(name: string): Promise<ArrayBuffer | undefined> {
    return done((await this.open()).transaction("files").objectStore("files").get(name));
  }

  async put(info: Info, file: ArrayBuffer): Promise<void> {
    void navigator.storage?.persist?.(); // asks the browser not to clear it away by itself
    await this.change((infos, files) => (infos.put({ ...info, at: Date.now() }), files.put(file, info.name)));
  }

  async remove(name: string): Promise<void> {
    await this.change((infos, files) => (infos.delete(name), files.delete(name)));
  }

  /** Both or neither. */
  private async change(what: (infos: IDBObjectStore, files: IDBObjectStore) => void): Promise<void> {
    const t = (await this.open()).transaction(["infos", "files"], "readwrite");
    await new Promise<void>((yes, no) => {
      t.oncomplete = () => yes();
      t.onabort = t.onerror = () => no(t.error);
      what(t.objectStore("infos"), t.objectStore("files"));
    });
    this.others.postMessage(0);
  }

  close(): void {
    this.others.close();
    void this.db?.then((db) => db.close());
  }
}

/** The conversation as whoever watches follows it: what somebody says stands in the chat from the moment its bubble shows it,
 *  not before (they take turns, inturn.ts) and not only at the tick (early.ts). In the world it is said at the tick, and then
 *  its line gets what is still missing. The lines stay in the order of the ticks, and within one as they were shown. */

import type { Happening } from "../net/link";
import type { Line } from "../ui/words";

export class Transcript {
  lines: Line[] = [];
  /** The last event of which there is a line, or will be as soon as its bubble has its turn. */
  private last = -1;
  private early = 0;
  /** Shown, but not said in the world yet. */
  private readonly open = new Map<Happening, Line>();
  /** Said in the world, but not shown yet. Null: there is a line of it already. */
  private readonly due = new WeakMap<Happening, Line | null>();
  private readonly shown = new WeakSet<Happening>();

  /** `line`: what it is in the chat; null for what doesn't belong there. `most`: so many lines are kept. */
  constructor(private readonly line: (e: Happening) => Line | null, private readonly most: number) {}

  /** What has been said so far, as it is told when one begins to watch. */
  reset(events: Happening[]): void {
    this.lines = events.map(this.line).filter((l) => l !== null);
    this.last = this.lines.at(-1)?.id ?? -1;
    this.early = 0;
    this.open.clear();
  }

  /** Something has happened that nobody has to wait for. */
  add(e: Happening): void {
    const l = this.fresh(e);
    if (l) this.put(l);
  }

  /** `w` is being said in the world, as the event `e`: the same one, unless it was told before. */
  said(w: Happening, e: Happening): void {
    const l = this.fresh(e);
    const before = this.open.get(w);
    this.open.delete(w);
    if (!this.shown.has(w)) return void this.due.set(w, l);
    if (!l) return;
    const at = before ? this.lines.indexOf(before) : -1;
    if (at < 0) return this.put(l);
    // It keeps its number: whoever has read it has read it.
    if (before!.text !== l.text || before!.to.join() !== l.to.join()) this.lines = this.lines.with(at, { ...l, id: before!.id });
  }

  /** Its bubble shows it now, or never will: either way it belongs in the chat from now on. */
  show(w: Happening): void {
    if (this.shown.has(w)) return;
    this.shown.add(w);
    const due = this.due.get(w);
    if (due) return this.put(due);
    if (due === null) return;
    const l = this.line(w);
    if (!l) return;
    const early = { ...l, id: this.last + ++this.early / 1e4 }; // the numbers of words told early are others than those of events
    this.open.set(w, early);
    this.put(early);
  }

  /** Everything before this tick has been told. What was meant to be said by then and wasn't, because it died for example, is taken out. */
  settle(tick: number): void {
    for (const [w, l] of this.open) {
      if (w.tick >= tick) continue;
      this.open.delete(w);
      this.lines = this.lines.filter((x) => x !== l);
    }
  }

  /** The highest number there is. */
  get newest(): number {
    return this.lines.reduce((most, l) => Math.max(most, l.id), 0);
  }

  /** Its line, if there is none yet. */
  private fresh(e: Happening): Line | null {
    if (e.id <= this.last) return null;
    const l = this.line(e);
    if (l) [this.last, this.early] = [e.id, 0];
    return l;
  }

  private put(l: Line): void {
    if (this.lines.some((x) => x.id === l.id)) return; // it was told again meanwhile, with all the others
    const at = this.lines.findLastIndex((x) => x.tick <= l.tick) + 1;
    this.lines = this.lines.toSpliced(at, 0, l).slice(-this.most);
  }
}

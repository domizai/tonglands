/** What a Tongling has decided to say is shown at once, while the world still waits for the others to think. When it is
 *  said in the world, at the tick, it must not be shown and heard a second time. */

import type { Happening } from "../net/link";

export type Word = Pick<Happening, "tick" | "kind" | "agent" | "text">;

export class Early<W extends Word = Happening> {
  private readonly shown = new Map<string, W>();
  private tick = -1;

  /** It is shown now. */
  add(w: W): void {
    this.at(w.tick);
    this.shown.set(this.key(w), w);
  }

  /** The same as it was told before, if it was. Only once: whoever says the same again is heard again. */
  had(e: Word): W | undefined {
    this.at(e.tick);
    const w = this.shown.get(this.key(e));
    this.shown.delete(this.key(e));
    return w;
  }

  clear(): void {
    this.shown.clear();
    this.tick = -1;
  }

  /** What wasn't said after all in its tick is forgotten with it. */
  private at(tick: number): void {
    if (tick > this.tick) {
      this.shown.clear();
      this.tick = tick;
    }
  }

  private key(w: Word): string {
    return `${w.tick} ${w.kind} ${w.agent} ${w.text}`;
  }
}

/** Those who speak at the same moment are shown and heard one after another, with a short gap between them. Only for whoever
 *  watches: in the world nothing waits for it. All times in seconds. */

/** A whole group is done after about so long: with many in the queue, the gaps get shorter. */
const PATIENCE = 3;
/** What has waited longer than this is old: the page wasn't looked at meanwhile. */
const STALE = 8;
/** So much of a slow picture is made up for. */
const LATE = 0.3;

export class InTurn {
  /** From one to the next; 0: all at once. */
  gap = 0;
  private waiting: { who: string; since: number; does: () => void; missed?: () => void }[] = [];
  private free = 0;
  /** The most that have waited at a time since the queue was empty. */
  private most = 0;

  /** `atOnce`: for whoever speaks out of turn, such as one who calls for help. What it still had to say is dropped, or it would come afterwards.
   *  `missed`: what to do instead if it is dropped. */
  add(who: string, now: number, does: () => void, atOnce = false, missed?: () => void): void {
    this.drop((w) => now - w.since > STALE || (atOnce && w.who === who));
    if (atOnce) return does();
    this.waiting.push({ who, since: now, does, missed });
    this.pass(now);
  }

  /** In every picture. */
  pass(now: number): void {
    this.drop((w) => now - w.since > STALE);
    this.most = this.waiting.length && Math.max(this.most, this.waiting.length);
    while (this.waiting.length && now >= this.free) {
      const next = this.waiting.shift()!;
      // From when it was due, or slow pictures would make the gaps longer; but after a long one they don't all come at once.
      this.free = Math.max(this.free, next.since, now - LATE) + Math.min(this.gap, PATIENCE / this.most);
      next.does();
    }
  }

  private drop(which: (w: { who: string; since: number }) => boolean): void {
    if (!this.waiting.some(which)) return;
    const gone = this.waiting.filter(which);
    this.waiting = this.waiting.filter((w) => !which(w));
    for (const w of gone) w.missed?.();
  }

  clear(): void {
    this.waiting = [];
    this.free = 0;
  }
}

/** What one hears when something in the interface goes on or off: three notes that rise, from a recording, and the same
 *  three falling, which were made out of it (public/sounds/SOURCES.md). And a click when the mouse comes over a button. */

import type { Look } from "../look";
import type { Ear } from "./ear";
import { fetched } from "./loop";

/** 0 to 1: 1 is as loud as they were recorded. */
export interface ButtonTuning {
  press: number;
  hover: number;
}
export const USUAL: ButtonTuning = { press: 0.0625, hover: 0.4 };
/** As the section [view] of the config says it. */
export const buttonsOf = (look: Pick<Look, "button_volume" | "hover_volume">): ButtonTuning => ({ press: look.button_volume, hover: look.hover_volume });

/** Times as fast as recorded, and so an octave higher. */
const SPEED = 2;
/** The recordings begin with a moment of silence, which would make a button feel slow. In seconds. */
const SILENT = 0.06;

/** What a change of several switches at once sounds like: whatever goes on counts more than what makes way for it.
 *  Null: nothing has changed. */
export function change(before: readonly boolean[], now: readonly boolean[]): boolean | null {
  if (now.some((v, i) => v && !before[i])) return true;
  return now.some((v, i) => !v && before[i]) ? false : null;
}

export class ButtonSound {
  tuning: ButtonTuning = { ...USUAL };
  private made?: { ctx: AudioContext; out: GainNode; on?: Promise<AudioBuffer>; off?: Promise<AudioBuffer>; click?: Promise<AudioBuffer> };
  private last?: GainNode;
  private count = 0;

  constructor(private readonly ear: Ear) {}

  async press(on: boolean): Promise<void> {
    const made = this.tuning.press > 0 && this.open();
    if (!made) return;
    const { ctx } = made;
    const mine = ++this.count;
    // Both at once, so that the other one is there when it is needed.
    made.on ??= fetched(ctx, "on.mp3");
    made.off ??= fetched(ctx, "off.mp3");
    try {
      const buffer = await (on ? made.on : made.off);
      if (this.made !== made || mine !== this.count) return; // pressed again in the meantime
      this.last?.gain.setTargetAtTime(0, ctx.currentTime, 0.015); // one after the other, never both
      this.last = new GainNode(ctx, { gain: this.tuning.press });
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: SPEED });
      source.connect(this.last).connect(made.out);
      source.start(0, SILENT);
    } catch (e) {
      made.on = made.off = undefined;
      console.warn("The buttons can't be heard:", e);
    }
  }

  /** The mouse comes over a button. */
  async hover(): Promise<void> {
    const made = this.tuning.hover > 0 && this.open();
    if (!made) return;
    const asked = performance.now();
    try {
      const buffer = await (made.click ??= fetched(made.ctx, "hover2.mp3"));
      if (this.made !== made || performance.now() - asked > 150) return; // it had to be fetched, and the mouse is elsewhere by now
      const source = new AudioBufferSourceNode(made.ctx, { buffer });
      source.connect(new GainNode(made.ctx, { gain: this.tuning.hover })).connect(made.out);
      source.start(); // this one begins at once
    } catch (e) {
      made.click = undefined;
      console.warn("The buttons can't be heard:", e);
    }
  }

  private open() {
    const ctx = this.ear.open();
    if (!ctx) return null;
    if (this.made?.ctx !== ctx) this.made = { ctx, out: this.ear.channel(ctx) };
    return this.made;
  }

  close(): void {
    this.made = this.last = undefined;
  }
}

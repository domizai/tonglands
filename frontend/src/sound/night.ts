/** Quiet nights: crickets, and now and then an owl from one of the trees. Both from recordings; in the rain they are
 *  silent, like the fireflies. */

import type { Look } from "../look";
import { Ear } from "./ear";
import { fetched, Loop, once, type Place } from "./loop";

export interface NightTuning {
  /** Volumes, 0 to 1. */
  crickets: number;
  owl: number;
}
export const USUAL: NightTuning = { crickets: 0.005, owl: 0.08 };
/** As the section [view] of the config says it. */
export const nightOf = (look: Pick<Look, "cricket_volume" | "owl_volume">): NightTuning => ({ crickets: look.cricket_volume, owl: look.owl_volume });

export interface Night {
  /** 0 by day to 1 at midnight. */
  dark: number;
  /** Share of the land in sight on which it rains. */
  rain: number;
  /** 0 from far above to 1 as close as one gets. */
  near: number;
}

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));

/** How far the night has begun, for what one hears of it: 0 until dusk, 1 when it is dark. */
export const nightfall = (dark: number): number => clamp((dark - 0.3) / 0.4);

/** How much of the crickets is heard, 0 to 1: they begin at dusk, one after the other. */
export const chirping = ({ dark, rain, near }: Night): number => nightfall(dark) * clamp(1 - rain * 2) * (0.6 + 0.4 * clamp(near));

/** Something that happens now and then: after so many seconds, never the same number. */
export class NowAndThen {
  private left: number;

  /** `soon`: how long at most until the first time. */
  constructor(private readonly from: number, private readonly to: number, soon = to, private readonly dice: () => number = Math.random) {
    this.left = soon * (0.3 + 0.7 * dice());
  }

  /** `seconds` have passed. Is it time? */
  due(seconds: number): boolean {
    this.left -= seconds;
    if (this.left > 0) return false;
    this.left = this.from + (this.to - this.from) * this.dice();
    return true;
  }
}

/** The owl in the recording is quiet: this brings it to where the other recordings are. */
const HOOT = 3;

export class NightSounds {
  tuning: NightTuning = { ...USUAL };
  private readonly crickets: Loop;
  private readonly owl = new NowAndThen(45, 130, 30);
  private last = 0;
  private made?: { ctx: AudioContext; out: GainNode; hoot?: AudioBuffer };

  constructor(private readonly ear = new Ear()) {
    // They pause and begin again: all of the recording is meant to be heard.
    this.crickets = new Loop(ear, "crickets.mp3", [0, Infinity]);
  }

  /** To be called a few times a second; null: silence. `tree`: where an owl might sit, or null if there is no tree. */
  falls(night: Night | null, tree: () => Place | null): void {
    this.crickets.play(night ? this.tuning.crickets * chirping(night) : 0);
    const now = performance.now() / 1000;
    const passed = Math.min(1, now - this.last);
    this.last = now;
    if (this.made) this.made.out.gain.setTargetAtTime(night ? 1 : 0, this.made.ctx.currentTime, 0.3);
    // Its time only passes at night.
    if (!night || night.dark < 0.6 || night.rain > 0.3 || !this.owl.due(passed)) return;
    const from = tree();
    if (from) void this.hoots(from);
  }

  async hoots({ far, pan }: Place): Promise<void> {
    const ctx = this.tuning.owl > 0 && this.ear.open();
    if (!ctx) return;
    if (this.made?.ctx !== ctx) this.made = { ctx, out: this.ear.channel(ctx) };
    const made = this.made;
    try {
      made.hoot ??= await fetched(ctx, "owl.mp3");
    } catch (e) {
      console.warn("The owl can't be heard:", e);
      return;
    }
    if (this.made !== made) return; // closed in the meantime
    once(ctx, made.out, made.hoot, { gain: HOOT * this.tuning.owl, far, pan, rate: 0.93 + Math.random() * 0.12 });
  }

  close(): void {
    this.crickets.close();
    this.made = undefined;
  }
}

/** The birds that fly by (scene/flocks.ts), from a recording: heard for as long as one sees them, and from where they are.
 *  It is taken apart into its songs, and those are heard one by one, in any order. */

import type { Look } from "../look";
import { Ear } from "./ear";
import { fetched, LEVEL, once, type Place } from "./loop";
import type { Night } from "./night";

export interface BirdTuning {
  /** 0 to 1. */
  volume: number;
  /** They are silent when it rains on more than this share of the land in sight. */
  rain: number;
}
export const USUAL: BirdTuning = { volume: 0.02, rain: 0.1 };
/** As the section [view] of the config says it. */
export const birdsOf = (look: Pick<Look, "bird_volume" | "bird_rain">): BirdTuning => ({ volume: look.bird_volume, rain: look.bird_rain });

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));

/** How much they sing, 0 to 1: by day, less in the dusk, and not at all when it rains on more than `most` of the land. */
export const singing = ({ dark, rain }: Pick<Night, "dark" | "rain">, most: number): number => (rain > most ? 0 : clamp(1 - dark / 0.35));

/** Where the songs of a recording are, in seconds, and how much louder they have to be played. */
export function songs(channel: Float32Array, rate: number): { each: { from: number; long: number }[]; gain: number } {
  const step = Math.floor(rate / 10);
  const levels = Array.from({ length: Math.floor(channel.length / step) }, (_, k) => {
    let sum = 0;
    for (let i = k * step; i < (k + 1) * step; i++) sum += channel[i] ** 2;
    return Math.sqrt(sum / step);
  });
  const quiet = Math.max(...levels) * 0.04;
  const loud = levels.filter((l) => l > quiet).sort((a, b) => a - b);
  const each: { from: number; long: number }[] = [];
  let [from, last] = [-1, -1];
  const end = () => from >= 0 && last - from >= 2 && each.push({ from: Math.max(0, from - 1) / 10, long: (last - from + 3) / 10 });
  levels.forEach((l, k) => {
    if (l <= quiet) return;
    // Half a second of silence and more: another song.
    if (from >= 0 && k - last > 5) end(), (from = k);
    else if (from < 0) from = k;
    last = k;
  });
  end();
  return { each, gain: loud.length ? Math.min(30, LEVEL / loud[Math.floor(loud.length / 2)]) : 1 };
}

export class Birds {
  tuning: BirdTuning = { ...USUAL };
  /** Seconds until the next song, as long as they are there. */
  private wait = 0;
  private there = false;
  private last = 0;
  private made?: { ctx: AudioContext; out: GainNode; side: StereoPannerNode; song?: AudioBuffer; songs?: ReturnType<typeof songs>; before?: number };

  constructor(private readonly ear = new Ear()) {}

  /** To be called a few times a second. `flock`: where birds fly by, or null if one sees none: then they aren't heard either. */
  sing(day: Pick<Night, "dark" | "rain"> | null, flock: Place | null): void {
    const now = performance.now() / 1000;
    const passed = Math.min(1, now - this.last);
    this.last = now;
    const much = day && flock && this.tuning.volume > 0 ? singing(day, this.tuning.rain) : 0;
    if (this.made) {
      // Whoever is singing goes with the flock, from one side to the other, and out of hearing.
      const { ctx, out, side } = this.made;
      out.gain.setTargetAtTime(much * (1 - 0.5 * (flock?.far ?? 0)), ctx.currentTime, much ? 0.3 : 0.5);
      if (flock) side.pan.setTargetAtTime(Math.max(-1, Math.min(1, flock.pan)) * 0.7, ctx.currentTime, 0.25);
    }
    if (much <= 0) return void (this.there = false);
    if (!this.there) [this.there, this.wait] = [true, 0.2 + Math.random() * 0.5];
    this.wait -= passed;
    if (this.wait > 0) return;
    this.wait = Infinity; // until it is known how long this song is
    void this.song();
  }

  private async song(): Promise<void> {
    const ctx = this.ear.open();
    if (!ctx) return void (this.wait = 1);
    if (this.made?.ctx !== ctx) {
      const side = new StereoPannerNode(ctx);
      const out = new GainNode(ctx, { gain: 0 });
      out.connect(side).connect(this.ear.channel(ctx));
      this.made = { ctx, out, side };
    }
    const made = this.made;
    try {
      made.song ??= await fetched(ctx, "birds.mp3");
    } catch (e) {
      console.warn("The birds can't be heard:", e);
      return;
    }
    made.songs ??= songs(made.song.getChannelData(0), made.song.sampleRate);
    const { each, gain } = made.songs;
    if (this.made !== made || !each.length) return;
    let n = Math.floor(Math.random() * each.length);
    if (n === made.before) n = (n + 1) % each.length; // never the same twice in a row
    made.before = n;
    const rate = 0.92 + Math.random() * 0.16;
    this.wait = each[n].long / rate + 0.4 + Math.random() * 1.6;
    if (this.there) once(ctx, made.out, made.song, { gain: gain * this.tuning.volume, far: 0, pan: 0, rate, ...each[n] });
  }

  close(): void {
    this.made = undefined;
    this.there = false;
  }
}

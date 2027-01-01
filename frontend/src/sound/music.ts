/** Music in the background, over and over (public/sounds/), but only by day: nights are left to the crickets and the owl. Winter has a track of its own. Each fades out by itself and has a moment of silence at
 *  its end, so nothing has to be blended. It is played while it loads: unpacked it would take some 60 MB. */

import type { Look } from "../look";
import { Ear } from "./ear";

export const TRACK = "song1.mp3";
export const WINTER_TRACK = "song2.mp3";
/** Which one belongs to this time of the year: 0 midwinter, 0.5 midsummer. Winter is a quarter of it, as the server counts, and begins and ends at midnight. */
export const trackOf = (year: number): string => (year >= 0.875 || year < 0.125 ? WINTER_TRACK : TRACK);
/** Volume, 0 to 1. */
export const USUAL = 0.05;
/** As the section [view] of the config says it. */
export const musicOf = (look: Pick<Look, "music_volume">): number => look.music_volume;

const FADE = 0.6; // seconds
/** How slowly it follows the light, in seconds: at high speeds, too, it must not stop at once. */
const SLOW = 5;

/** How much of it is heard, 1 by day to 0 at night. `dark`: 0 by day, 1 at midnight. It fades through the dusk and is
 *  gone when it is dark. */
export const daylight = (dark: number): number => 1 - Math.max(0, Math.min(1, (dark - 0.1) / 0.4));

export class Music {
  volume = USUAL;
  private made?: { ctx: AudioContext; file: string; track: HTMLAudioElement; loud: GainNode };
  private resting = 0;
  private day?: number;
  private last = 0;

  constructor(private readonly ear = new Ear()) {}

  /** To be called a few times a second. Switched off, or at night, it fades and rests, and later goes on where it was.
   *  When the season wants the other track, this one fades first; mostly that is at night, when none is heard. */
  plays(on: boolean, dark = 0, year = 0.5): void {
    const now = performance.now() / 1000;
    const wanted = daylight(dark);
    this.day = this.day === undefined ? wanted : this.day + (wanted - this.day) * (1 - Math.exp(-Math.min(1, now - this.last) / SLOW));
    this.last = now;
    const file = trackOf(year);
    if (this.made && this.made.file !== file && this.made.track.paused) this.close();
    const heard = on && this.volume > 0 && this.day > 0.01 && (!this.made || this.made.file === file);
    if (!this.made && !heard) return;
    const ctx = this.ear.open();
    if (!ctx) return;
    if (this.made?.ctx !== ctx) {
      this.close();
      const track = new Audio(`${import.meta.env.BASE_URL}sounds/${file}`);
      track.loop = true;
      track.addEventListener("error", () => track.error && this.made?.track === track && console.warn(`The music ${file} can't be played:`, track.error.message));
      const loud = new GainNode(ctx, { gain: 0 });
      ctx.createMediaElementSource(track).connect(loud).connect(this.ear.channel(ctx));
      this.made = { ctx, file, track, loud };
    }
    const { track, loud } = this.made!;
    loud.gain.setTargetAtTime(heard ? this.volume * this.day : 0, ctx.currentTime, FADE);
    if (heard) {
      this.resting = 0;
      if (track.paused && !track.error) track.play().catch(() => {}); // tried again at the next call
    } else if (!track.paused) {
      this.resting ||= ctx.currentTime + FADE * 6;
      if (ctx.currentTime > this.resting) track.pause();
    }
  }

  close(): void {
    this.made?.track.pause();
    this.made?.track.removeAttribute("src");
    this.made = undefined;
    this.resting = 0;
  }
}

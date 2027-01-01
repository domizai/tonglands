/** The wind, from a recording: when it blows harder than usual, and on winter nights, when no cricket sings. */

import type { Look } from "../look";
import { Ear } from "./ear";
import { Loop } from "./loop";
import { nightfall } from "./night";

export interface WindTuning {
  /** 0 to 1. */
  volume: number;
  /** Only wind stronger than this is heard; 0 is calm. */
  above: number;
  /** Volume on winter nights, however hard it blows, 0 to 1. */
  winter: number;
}
export const USUAL: WindTuning = { volume: 0.02, above: 0.85, winter: 0.015 };
/** As the section [view] of the config says it. */
export const windOf = (look: Pick<Look, "wind_volume" | "wind_above" | "winter_wind_volume">): WindTuning => ({ volume: look.wind_volume, above: look.wind_above, winter: look.winter_wind_volume });

/** So much more, and it is as loud as it gets. The wind of the world changes only little: mostly by less than this. */
const RISE = 0.15;

/** `dark`: 0 by day to 1 at midnight, on winter nights; 0 in the other seasons. The louder of the two is heard, not both on top of each other. */
export const howling = (strength: number, { volume, above, winter }: WindTuning, dark = 0): number => Math.max(volume * Math.max(0, Math.min(1, (strength - above) / RISE)), winter * nightfall(dark));

export class WindSound {
  tuning: WindTuning = { ...USUAL };
  private readonly loop: Loop;

  constructor(ear = new Ear()) {
    // Its gusts are part of it; only where it fades out at the end it is cut.
    this.loop = new Loop(ear, "wind.mp3", [0.3, 3]);
  }

  /** To be called a few times a second; null: silence. */
  blows(strength: number | null, dark = 0): void {
    this.loop.play(strength === null ? 0 : howling(strength, this.tuning, dark));
  }

  close(): void {
    this.loop.close();
  }
}

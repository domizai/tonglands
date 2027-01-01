/** Running water, from a recording. Only from close by, or every world would rush all the time. Lakes are silent. */

import type { Look } from "../look";
import { Ear } from "./ear";
import { Loop } from "./loop";

/** Volume, 0 to 1. */
export const USUAL = 0.0125;
/** As the section [view] of the config says it. */
export const streamOf = (look: Pick<Look, "stream_volume">): number => look.stream_volume;

/** The running water in sight. */
export interface Running {
  /** Share of the land one sees. */
  share: number;
  /** How fast it runs, 0 to 1. */
  speed: number;
  /** Where it is, -1 left to 1 right. */
  pan: number;
  /** 0 from far above to 1 as close as one gets. */
  near: number;
}

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));

/** From further away than this one hears nothing. */
export const AWAY = 0.2;

export const loudness = (r: Pick<Running, "share" | "speed" | "near">, volume: number): number =>
  r.share > 0 ? volume * (0.6 + 0.4 * clamp(r.speed)) * clamp((r.near - AWAY) / (1 - AWAY)) ** 1.5 * clamp(r.share * 10) ** 0.5 : 0;

export class Stream {
  volume = USUAL;
  private readonly loop: Loop;

  constructor(ear = new Ear()) {
    this.loop = new Loop(ear, "stream.mp3");
  }

  /** To be called a few times a second; null: silence. */
  runs(r: Running | null): void {
    this.loop.play(r ? loudness(r, this.volume) : 0, r?.pan);
  }

  close(): void {
    this.loop.close();
  }
}

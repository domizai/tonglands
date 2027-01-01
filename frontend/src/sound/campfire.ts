/** The crackle of campfires, from a recording: of those one sees, louder from close by and with more wood on them. */

import type { Look } from "../look";
import { Ear } from "./ear";
import { Loop } from "./loop";

/** Volume, 0 to 1. */
export const USUAL = 0.03;
/** As the section [view] of the config says it. */
export const campfireOf = (look: Pick<Look, "campfire_volume">): number => look.campfire_volume;

/** The burning fires in sight. */
export interface Fires {
  /** How strongly each burns, 0 to 1, and where it is, -1 left to 1 right. */
  each: { strong: number; pan: number }[];
  /** 0 from far above to 1 as close as one gets. */
  near: number;
}

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));

/** All of them together, for it is one recording: two fires are a little louder than one, ten not much more. */
export function crackle({ each, near }: Fires, volume: number): { loud: number; pan: number } {
  const all = each.reduce((s, f) => s + f.strong, 0);
  if (all <= 0) return { loud: 0, pan: 0 };
  const strong = Math.sqrt(each.reduce((s, f) => s + f.strong ** 2, 0));
  return { loud: volume * clamp((near - 0.08) / 0.92) * Math.min(1.5, strong), pan: each.reduce((s, f) => s + f.strong * f.pan, 0) / all };
}

export class Campfire {
  volume = USUAL;
  private readonly loop: Loop;

  constructor(ear = new Ear()) {
    this.loop = new Loop(ear, "campfire.mp3");
  }

  /** To be called a few times a second; null: silence. */
  burns(fires: Fires | null): void {
    const { loud, pan } = fires ? crackle(fires, this.volume) : { loud: 0, pan: 0 };
    this.loop.play(loud, pan);
  }

  close(): void {
    this.loop.close();
  }
}

/** The roar of a wildfire, from a recording: the more of it one sees, the louder, and from further away than a campfire. */

import type { Look } from "../look";
import { Ear } from "./ear";
import { Loop } from "./loop";

/** Volume, 0 to 1. */
export const USUAL = 0.3;
/** As the section [view] of the config says it. */
export const wildfireOf = (look: Pick<Look, "wildfire_volume">): number => look.wildfire_volume;

/** What burns in sight. */
export interface Blaze {
  /** Cells that burn; those just catching or dying down count less. */
  size: number;
  /** Where they are, -1 left to 1 right. */
  pan: number;
  /** 0 from far above to 1 as close as one gets. */
  near: number;
}

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));

/** So many burning cells are as loud as it gets. */
const LARGE = 25;

export const roar = ({ size, near }: Pick<Blaze, "size" | "near">, volume: number): number =>
  size > 0 ? volume * (0.35 + 0.65 * clamp(near)) * clamp(size / LARGE) ** 0.5 : 0;

export class WildfireSound {
  volume = USUAL;
  private readonly loop: Loop;

  constructor(ear = new Ear()) {
    this.loop = new Loop(ear, "wildfire.mp3");
  }

  /** To be called a few times a second; null: silence. */
  rages(blaze: Blaze | null): void {
    this.loop.play(blaze ? roar(blaze, this.volume) : 0, blaze?.pan);
  }

  close(): void {
    this.loop.close();
  }
}

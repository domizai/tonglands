/** How a new world comes into being: the land springs open from its middle and wobbles like jelly, plants pop up in a wave
 *  that runs outwards, then come those who live there, and clouds and fog last. All of it follows from one clock. */

import { MathUtils, Vector4 } from "three";
import { pop } from "./passages";

const smooth = MathUtils.smoothstep;

/** The moments that follow are those of a world that takes this many seconds. */
const TAKES = 2.5;
const PLANTS = 0.45;
/** So long the wave needs to the furthest corner. */
const WAVE = 0.85;
/** Those who live there: the first one, and one after the other. */
const LIFE = 1.6;
const GAP = 0.13;
const MANY = 6;
const AIR = [1.9, 2.9] as const;
const OVER = 3;
/** The recording begins with so many seconds of silence: its first note comes with the first of them. */
const SILENT = 0.1;
/** Seconds between two pictures. */
const IN_TIME = 0.05;

/** For the shaders: seconds since the plants began, how long the wave takes, how far it goes in cells, and nothing. */
export const rising = { rising: { value: new Vector4(1e3, 1, 1, 0) } };
/** How large a plant at a place is by now, counted from the middle of the block; the same curve as pop(). */
export const GROWN = `
  uniform vec4 rising;
  float grown(vec2 at) {
    if (rising.x > 100.0) return 1.0;
    float uneven = fract(sin(dot(floor(at * 2.0), vec2(12.99, 78.23))) * 437.58) * 0.14;
    float u = clamp((rising.x - rising.y * length(at) / rising.z - uneven) / 0.5, 0.0, 1.0) - 1.0;
    return max(0.0, 1.0 + 3.1 * u * u * u + 2.1 * u * u);
  }`;

/** What is to be known of it elsewhere: that the land begins to open, and that the first ones are about to pop up. */
export interface Told {
  opens?: () => void;
  lives?: () => void;
}

export class Arise {
  private s = Infinity;
  private pace = 1;
  private wiggle = 1;

  /** Pictures since it was asked for, and how many of the last ones came in time. */
  private seen = 0;
  private smooth = 0;
  private told: Told = {};

  /** `seconds`: how long it takes; `far`: from the middle to a corner, in cells. It waits at first: a world
   *  that was just made holds up the pictures for a moment, and nothing is to be missed. */
  begin(seconds: number, wiggle: number, far: number, told: Told = {}): void {
    [this.s, this.seen, this.smooth, this.told] = [0, 0, 0, { ...told }];
    this.pace = TAKES / Math.max(0.2, seconds);
    this.wiggle = wiggle;
    rising.rising.value.set(0, WAVE, Math.max(1, far), 0);
    this.tell();
  }

  get on(): boolean {
    // However fast it goes, each of them takes its time to pop up.
    return this.s < Math.max(OVER, LIFE + (MANY - 1) * GAP + 0.6 * this.pace);
  }

  /** Returns how much time has passed for those who live there: they keep in step with it. */
  pass(dt: number): number {
    if (!this.on) return dt;
    if (this.waits) {
      this.seen++;
      this.smooth = dt < IN_TIME ? this.smooth + 1 : 0;
      if (this.waits) return 0;
      this.told.opens?.();
    }
    const step = Math.min(dt, 1 / 30);
    this.s += step * this.pace;
    this.tell();
    if (this.told.lives && this.comes(0) <= SILENT) this.told.lives(), (this.told.lives = undefined);
    return step;
  }

  /** Not until three pictures in a row came in time; where they never do, after a few. */
  private get waits(): boolean {
    return this.s === 0 && this.smooth < 3 && this.seen < 25;
  }

  stop(): void {
    this.told = {};
    this.s = Infinity;
    this.tell();
  }

  private tell(): void {
    rising.rising.value.x = this.on ? this.s - PLANTS : 1e3;
  }

  /** The size of the land, 1 as it will be, and how far it is turned. Where it is too wide it is flat, and the other way round. */
  get land(): { wide: number; tall: number; twist: number } {
    if (!this.on) return { wide: 1, tall: 1, twist: 0 };
    const [s, w] = [this.s, this.wiggle];
    if (!s) return { wide: 0.001, tall: 0.001, twist: 0 };
    const wide = Math.max(0.02, 1 - Math.exp(-3.6 * s) * (1 + 0.7 * w * (Math.cos(8.5 * s) - 1)));
    const tall = Math.max(0.05, (1 - 0.85 * Math.exp(-6 * s)) * (1 - 1.5 * (wide - 1) * smooth(s, 0.2, 0.42)));
    return { wide, tall, twist: 0.12 * w * Math.exp(-3 * s) * Math.sin(8 * s) };
  }

  /** How much of the clouds and the fog there is, 0 to 1. */
  get air(): number {
    return smooth(this.s, ...AIR);
  }
  get shadows(): number {
    return smooth(this.s, 1.35, 1.95);
  }

  /** The `k`th of those who live there: in how many seconds it pops up, less than 0 if it has. */
  comes(k: number): number {
    return (LIFE + (k % MANY) * GAP - this.s) / this.pace;
  }

  /** How large it is by now, and how high it jumps. */
  popped(k: number): { size: number; up: number } {
    return this.on ? pop(-this.comes(k)) : { size: 1, up: 0 };
  }
}

/** The music of a birth, from a recording. It begins with the first sparks and has nearly died away when the child is
 *  there and is heard itself (scene/passages.ts). In a new world it comes with those who live there, and before it one
 *  hears a pop: the land springs open (scene/arise.ts). Whoever leaves the world in a whirl goes with that pop played
 *  backwards. */

import type { Look } from "../look";
import type { Ear } from "./ear";
import { fetched } from "./loop";

/** 0 to 1: 1 is as loud as they were recorded. */
export interface BirthTuning {
  music: number;
  pop: number;
  leave: number;
}
export const USUAL: BirthTuning = { music: 0.2, pop: 0.35, leave: 0.35 };
/** As the section [view] of the config says it. */
export const birthOf = (look: Pick<Look, "birth_volume" | "pop_volume" | "leave_volume">): BirthTuning => ({ music: look.birth_volume, pop: look.pop_volume, leave: look.leave_volume });

/** The files, how many seconds of silence they begin with that would be too late here, and after how many seconds they
 *  aren't played any more, if they had to be fetched first. */
const SOUNDS = {
  music: { file: "birth.mp3", silent: 0, late: 0.6 },
  pop: { file: "pop.mp3", silent: 0.125, late: 0.15 },
} as const;
type Name = keyof typeof SOUNDS;

/** Backwards, slower and deeper, the pop is drawn in instead of bursting open. */
const SLOWER = 0.5;
/** Of the recording, seconds: from where it begins to where hardly anything is left of it. */
const HEARD = [0.115, 0.4] as const;

/** The part from `from` to `to` (in samples) the other way round; its new beginning swells from nothing. */
export function backwards(samples: Float32Array, from: number, to: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.max(0, Math.min(samples.length, to) - from));
  const swell = out.length * 0.3;
  for (let i = 0; i < out.length; i++) out[i] = samples[from + out.length - 1 - i] * Math.min(1, i / swell);
  return out;
}

export class BirthSound {
  tuning: BirthTuning = { ...USUAL };
  private made?: { ctx: AudioContext; out: GainNode; music?: Promise<AudioBuffer>; pop?: Promise<AudioBuffer> };

  constructor(private readonly ear: Ear) {}

  /** A world is on its way: so that both are there in time. */
  prepare(): void {
    const made = this.open();
    if (made) for (const name of ["music", "pop"] as const) void this.fetch(made, name).catch(() => {});
  }

  /** `pan`: -1 left to 1 right, `near`: how loud, 0 to 1. */
  play(pan = 0, near = 1): Promise<void> {
    return this.sound("music", pan, near);
  }
  pop(): Promise<void> {
    return this.sound("pop", 0, 1);
  }

  /** Somebody is gone in so many seconds: the sound ends with them. */
  async leave(seconds: number, pan = 0, near = 1): Promise<void> {
    const made = this.tuning.leave > 0 && this.open();
    if (!made) return;
    const { ctx } = made;
    const asked = performance.now();
    try {
      const pop = await this.fetch(made, "pop");
      const [from, to] = HEARD.map((s) => Math.round(s * pop.sampleRate));
      const back = backwards(pop.getChannelData(0), from, to);
      const wait = seconds - (performance.now() - asked) / 1000 - back.length / pop.sampleRate / SLOWER;
      if (this.made !== made || wait < -0.1) return;
      const buffer = new AudioBuffer({ length: back.length, sampleRate: pop.sampleRate });
      buffer.copyToChannel(back, 0);
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: SLOWER });
      source.connect(new GainNode(ctx, { gain: this.tuning.leave * near })).connect(new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) })).connect(made.out);
      source.start(ctx.currentTime + Math.max(0, wait));
    } catch (e) {
      made.pop = undefined;
      console.warn("The sound of leaving can't be played:", e);
    }
  }

  private open() {
    const ctx = this.ear.open();
    if (!ctx) return null;
    if (this.made?.ctx !== ctx) this.made = { ctx, out: this.ear.channel(ctx) };
    return this.made;
  }

  private fetch(made: NonNullable<BirthSound["made"]>, name: Name): Promise<AudioBuffer> {
    return (made[name] ??= fetched(made.ctx, SOUNDS[name].file));
  }

  private async sound(name: Name, pan: number, near: number): Promise<void> {
    const made = this.tuning[name] > 0 && this.open();
    if (!made) return;
    const { ctx } = made;
    const asked = performance.now();
    try {
      const buffer = await this.fetch(made, name);
      if (this.made !== made || performance.now() - asked > SOUNDS[name].late * 1000) return;
      const source = new AudioBufferSourceNode(ctx, { buffer });
      source.connect(new GainNode(ctx, { gain: this.tuning[name] * near })).connect(new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) })).connect(made.out);
      source.start(0, SOUNDS[name].silent);
    } catch (e) {
      made[name] = undefined;
      console.warn(`The sound ${SOUNDS[name].file} can't be played:`, e);
    }
  }

  close(): void {
    this.made = undefined;
  }
}

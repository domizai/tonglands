/** The roar of the monster, from a recording: shortened, so that it is over when it shuts its mouth (public/sounds/SOURCES.md). */

import type { Look } from "../look";
import type { Ear } from "./ear";
import { fetched } from "./loop";
import { stretched } from "./stretch";

export interface RoarTuning {
  /** 0 to 1. */
  volume: number;
  /** How much higher than it was recorded, in semitones; lower with less than 0. It stays as long as it was. */
  pitch: number;
}
export const USUAL: RoarTuning = { volume: 0.35, pitch: 6 };
/** As the section [view] of the config says it. */
export const roarOf = (look: Pick<Look, "roar_volume" | "roar_pitch">): RoarTuning => ({ volume: look.roar_volume, pitch: look.roar_pitch });
/** How much faster it has to be played for that. */
export const faster = (semitones: number): number => 2 ** (semitones / 12);

/** If it had to be fetched first and is later than this, in seconds, it would no longer fit what one sees. */
const LATE = 0.4;
/** In so many seconds it falls silent when it is cut short. */
const HUSH = 0.12;

export class Roar {
  tuning: RoarTuning = { ...USUAL };
  private made?: { ctx: AudioContext; out: GainNode; roar?: Promise<AudioBuffer>; tuned?: { pitch: number; roar: AudioBuffer } };
  private now?: { source: AudioBufferSourceNode; loud: GainNode };
  /** Which of them is asked for: one that is cut short before it is there isn't played at all. */
  private turn = 0;

  constructor(private readonly ear: Ear) {}

  /** So that it is there in time. */
  prepare(): void {
    const made = this.open();
    if (made) void this.tuned(made).catch(() => {});
  }

  /** It roars. `pan`: -1 left to 1 right, `near`: how loud, 0 to 1. */
  async sounds(pan = 0, near = 1): Promise<void> {
    this.hush();
    const made = this.tuning.volume > 0 && near > 0 && this.open();
    if (!made) return;
    const { ctx } = made;
    const [turn, asked] = [this.turn, performance.now()];
    try {
      const { pitch, roar } = await this.tuned(made);
      if (this.made !== made || turn !== this.turn || performance.now() - asked > LATE * 1000) return;
      const source = new AudioBufferSourceNode(ctx, { buffer: roar, playbackRate: faster(pitch) });
      const loud = new GainNode(ctx, { gain: this.tuning.volume * near });
      source.connect(loud).connect(new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) })).connect(made.out);
      source.start();
      this.now = { source, loud };
    } catch (e) {
      made.roar = undefined;
      console.warn("The roar can't be played:", e);
    }
  }

  /** It does something else: the roar breaks off, but without a crack. */
  hush(): void {
    this.turn++;
    if (!this.now) return;
    const { source, loud } = this.now;
    const at = loud.context.currentTime;
    loud.gain.setTargetAtTime(0, at, HUSH / 3);
    source.stop(at + HUSH * 2);
    this.now = undefined;
  }

  private open() {
    const ctx = this.ear.open();
    if (!ctx) return null;
    if (this.made?.ctx !== ctx) this.made = { ctx, out: this.ear.channel(ctx) };
    return this.made;
  }

  private fetch(made: NonNullable<Roar["made"]>): Promise<AudioBuffer> {
    return (made.roar ??= fetched(made.ctx, "roar.mp3"));
  }

  /** Stretched by as much as it is played faster. That takes a moment, so it is kept until another pitch is wanted. */
  private async tuned(made: NonNullable<Roar["made"]>): Promise<{ pitch: number; roar: AudioBuffer }> {
    const raw = await this.fetch(made);
    const { pitch } = this.tuning;
    if (made.tuned?.pitch === pitch) return made.tuned;
    let roar = raw;
    if (pitch) {
      const channels = stretched(Array.from({ length: raw.numberOfChannels }, (_, k) => raw.getChannelData(k)), raw.sampleRate, faster(pitch));
      roar = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: raw.sampleRate });
      channels.forEach((c, k) => roar.copyToChannel(c, k));
    }
    return (made.tuned = { pitch, roar });
  }

  close(): void {
    this.hush();
    this.made = undefined;
  }
}

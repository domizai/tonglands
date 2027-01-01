/** A recording that plays without end (public/sounds/).
 *
 *  The files are used as they are. What makes a loop of them happens here: the longest stretch that is evenly loud is
 *  taken, without fades or a thunderclap in the distance, its end is blended into its beginning, and all are made equally
 *  loud. So another file will do as well. */

import type { Ear } from "./ear";

const BLEND = 1.5; // seconds
/** What all are brought to. */
export const LEVEL = 0.12;

/** `gain`: how much louder or quieter it has to be played. `from`: where in the recording it begins, in seconds.
 *  `within`: how loud each second has to be, in shares of the usual level. */
export function loopOf(channels: Float32Array[], rate: number, within: readonly [number, number] = [0.75, 1.25]): { channels: Float32Array[]; gain: number; from: number } {
  const second = Math.floor(rate);
  const n = Math.floor(channels[0].length / second);
  const levels = Array.from({ length: n }, (_, k) => {
    let sum = 0;
    for (const c of channels) for (let i = k * second; i < (k + 1) * second; i++) sum += c[i] * c[i];
    return Math.sqrt(sum / (second * channels.length));
  });
  const usual = [...levels].sort((a, b) => a - b)[Math.floor(n / 2)] || 1e-6;
  let [best, long, run] = [0, 0, 0];
  levels.forEach((l, k) => {
    run = l > usual * within[0] && l < usual * within[1] ? run + 1 : 0;
    if (run > long) [best, long] = [k + 1 - run, run];
  });
  if (long < 3) [best, long] = [0, n]; // nothing even about it: then all of it
  const [from, whole] = [best * second, long * second];
  const blend = Math.min(Math.floor(rate * BLEND), Math.floor(whole / 3));
  const rest = whole - blend;
  return {
    from: best,
    gain: Math.min(16, LEVEL / usual),
    channels: channels.map((c) => {
      const out = c.slice(from, from + rest);
      // The last piece fades out over the beginning, which fades in: evenly loud for sounds that have nothing in common.
      for (let i = 0; i < blend; i++) {
        const t = (i / blend) * (Math.PI / 2);
        out[i] = c[from + i] * Math.sin(t) + c[from + rest + i] * Math.cos(t);
      }
      return out;
    }),
  };
}

export async function fetched(ctx: BaseAudioContext, file: string): Promise<AudioBuffer> {
  const got = await fetch(`${import.meta.env.BASE_URL}sounds/${file}`);
  if (!got.ok) throw new Error(`${got.status} ${got.statusText}`);
  return ctx.decodeAudioData(await got.arrayBuffer());
}

/** Where something is heard from: 0 right here to 1 at the horizon, and -1 left to 1 right. */
export interface Place {
  far: number;
  pan: number;
}

/** Plays a recording, or a piece of it (in seconds), a single time. */
export function once(ctx: BaseAudioContext, to: AudioNode, buffer: AudioBuffer, { gain, far, pan, rate = 1, from = 0, long }: Place & { gain: number; rate?: number; from?: number; long?: number }): void {
  const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
  source
    .connect(new GainNode(ctx, { gain: gain * (1 - 0.5 * Math.max(0, Math.min(1, far))) }))
    .connect(new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) * 0.7 }))
    .connect(to);
  source.start(0, from, long);
}

export class Loop {
  private ctx?: AudioContext;
  private runs?: { loud: GainNode; side: StereoPannerNode };

  constructor(private readonly ear: Ear, private readonly file: string, private readonly within?: readonly [number, number]) {}

  private async load(ctx: AudioContext): Promise<void> {
    try {
      const whole = await fetched(ctx, this.file);
      const { channels, gain } = loopOf(Array.from({ length: whole.numberOfChannels }, (_, c) => whole.getChannelData(c)), whole.sampleRate, this.within);
      const buffer = ctx.createBuffer(channels.length, channels[0].length, whole.sampleRate);
      channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      if (this.ctx !== ctx) return; // closed in the meantime
      const source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
      const loud = new GainNode(ctx, { gain: 0 });
      const side = new StereoPannerNode(ctx);
      source.connect(new GainNode(ctx, { gain })).connect(loud).connect(side).connect(this.ear.channel(ctx));
      source.start(0, Math.random() * buffer.duration);
      this.runs = { loud, side };
    } catch (e) {
      if (this.ctx === ctx) console.warn(`The sound ${this.file} can't be played:`, e); // the world goes on without it
    }
  }

  /** To be called a few times a second: so loud, and more from this side (-1 to 1). The file is fetched when it is to be
   *  heard for the first time. */
  play(loud: number, pan = 0): void {
    if (!this.ctx && loud <= 0) return;
    const ctx = this.ear.open();
    if (!ctx) return;
    if (this.ctx !== ctx) {
      [this.ctx, this.runs] = [ctx, undefined];
      void this.load(ctx);
    }
    this.runs?.loud.gain.setTargetAtTime(loud, ctx.currentTime, 0.5);
    if (loud > 0) this.runs?.side.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)) * 0.6, ctx.currentTime, 0.5);
  }

  close(): void {
    this.ctx = this.runs = undefined;
  }
}

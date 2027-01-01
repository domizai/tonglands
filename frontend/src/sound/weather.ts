/** Rain, from a recording, and thunder, made of noise. What is heard follows what is seen: how much of the picture it rains on, and where
 *  lightning strikes. Here is what they consist of; whoever wants to hear them calls `Weather`. */

import type { Look } from "../look";
import { Ear } from "./ear";
import { Loop } from "./loop";

export interface WeatherTuning {
  /** 0 to 1 each. */
  rain: number;
  thunder: number;
  /** 0 a crackle to 1 a deep rumble. */
  deep: number;
  /** How much one hears of how far away it strikes: 0 always as if right here, 1 late and dull from the horizon. */
  distance: number;
}
export const USUAL: WeatherTuning = { rain: 0.2, thunder: 0.1, deep: 0.5, distance: 0 };

/** As the section [view] of the config says it. */
export const weatherOf = (look: Pick<Look, "rain_volume" | "thunder_volume" | "thunder_depth" | "thunder_distance">): WeatherTuning =>
  ({ rain: look.rain_volume, thunder: look.thunder_volume, deep: look.thunder_depth, distance: look.thunder_distance });

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));

/** How loud rain over such a share of the land in sight is. */
export function rainOf(share: number, near: number, volume: number): number {
  return share > 0.002 ? volume * (0.35 + 0.65 * clamp(near)) * 1.1 * (0.06 + 0.94 * clamp(share) ** 0.78) : 0;
}

/** One piece of a thunderclap. */
export interface Roll {
  /** Seconds after the flash. */
  at: number;
  /** How fast it comes, and how slowly it goes. */
  comes: number;
  goes: number;
  loud: number;
  /** Only tones up to here, in Hz, at the beginning and at the end. */
  from: number;
  to: number;
}

/** `far`: 0 beside the viewer to 1 at the horizon. From afar it comes late, fainter and duller.
 *  `dice`: numbers from 0 to 1, so that no two are alike. */
export function thunderOf(far: number, tuning: Pick<WeatherTuning, "thunder" | "deep">, dice: () => number = Math.random): Roll[] {
  const away = clamp(far);
  const loud = tuning.thunder * (1 - 0.72 * away);
  const late = 0.04 + away * 2.6;
  const out: Roll[] = [];
  // It rolls away in two or three waves, ever duller, without a crack; the first is never faint. Short: it comes often.
  const top = (1500 - 1000 * tuning.deep) * (1 - 0.55 * away);
  let at = late + 0.03;
  for (let i = 0, n = 2 + Math.floor(dice() * 2); i < n; i++) {
    const fades = 1 - i / (n + 1);
    out.push({
      at, comes: 0.04 + dice() * 0.06 + away * 0.1, goes: 0.24 + dice() * 0.18 + away * 0.12,
      loud: loud * 0.85 * fades * (i ? 0.55 + dice() * 0.45 : 0.8 + dice() * 0.2), from: top * (0.75 + dice() * 0.5) * (0.5 + 0.5 * fades), to: 90 + 60 * (1 - tuning.deep),
    });
    at += 0.16 + dice() * 0.18;
  }
  return out;
}

/** Deep noise that goes on without end, for thunder. */
export function noise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buffer = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let last = 0;
    for (let i = 0; i < data.length; i++) data[i] = (last = (last + 0.035 * (Math.random() * 2 - 1)) / 1.035) * 4.2;
    // The end runs into the beginning, or a loop would click.
    const over = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < over; i++) data[data.length - over + i] = data[data.length - over + i] * (1 - i / over) + data[i] * (i / over);
  }
  return buffer;
}

/** Puts a thunderclap into the timetable. Returns when it is over. */
export function strike(ctx: BaseAudioContext, to: AudioNode, brown: AudioBuffer, rolls: Roll[], from: number): number {
  let end = from;
  for (const r of rolls) {
    const at = from + r.at;
    const over = at + r.comes + r.goes * 4;
    const source = new AudioBufferSourceNode(ctx, { buffer: brown, loop: true });
    const low = new BiquadFilterNode(ctx, { type: "lowpass", frequency: r.from, Q: 0.3 });
    low.frequency.setValueAtTime(r.from, at);
    low.frequency.exponentialRampToValueAtTime(r.to, over);
    const high = new BiquadFilterNode(ctx, { type: "highpass", frequency: 35, Q: 0.3 });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(r.loud, at + r.comes);
    gain.gain.setTargetAtTime(0, at + r.comes, r.goes);
    source.connect(low).connect(high).connect(gain).connect(to);
    source.start(at, Math.random() * (source.buffer!.duration - 0.1));
    source.stop(over);
    end = Math.max(end, over);
  }
  return end;
}

export class Weather {
  tuning: WeatherTuning = { ...USUAL };
  private made?: { ctx: AudioContext; thunder: GainNode; brown: AudioBuffer };
  private readonly rain: Loop;

  constructor(private readonly ear = new Ear()) {
    this.rain = new Loop(ear, "rain.mp3");
  }

  private make() {
    const ctx = this.ear.open();
    if (!ctx) return null;
    if (this.made?.ctx !== ctx) this.made = { ctx, thunder: this.ear.channel(ctx), brown: noise(ctx, 5) };
    return this.made;
  }

  /** It rains on such a share of the picture, more on this side of it (-1 to 1), seen from so near (0 to 1). To be called
   *  a few times a second; with 0 it falls silent. */
  rains(share: number, pan = 0, near = 1): void {
    this.rain.play(rainOf(share, near, this.tuning.rain), pan);
  }

  /** Lightning has struck: `far` 0 right here to 1 at the horizon, `pan` -1 left to 1 right. `inside`: only within a cloud.
   *  That is a little fainter. */
  strikes(distance: number, pan = 0, inside = false): void {
    const m = this.make();
    if (!m || this.tuning.thunder <= 0) return;
    const far = distance * this.tuning.distance;
    // From further away it comes from a wider part of the sky.
    const side = new StereoPannerNode(m.ctx, { pan: clamp(pan, -1, 1) * (0.7 - 0.4 * clamp(far)) });
    side.connect(new GainNode(m.ctx, { gain: inside ? 0.8 : 1 })).connect(m.thunder);
    strike(m.ctx, side, m.brown, thunderOf(far, this.tuning), m.ctx.currentTime + 0.01);
  }

  close(): void {
    this.rain.close();
    this.made = undefined;
  }
}

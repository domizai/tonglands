/** Makes the voices heard, with nothing but what every browser has. */

import { Ear } from "./ear";
import { type Bleep, bleep, cry, farewell, hello, semitones, type Tuning, USUAL, type Voice } from "./voice";

/** At most so many talk at once. */
const TOGETHER = 3;
/** How loud a birth and a death are, compared with talking. */
const SOFTLY = 0.6;

/** What a throat that resonates makes of a tone at `hz`, as the browser's filter does it, about: times as strong. */
function resonance(voice: Voice, hz: number): number {
  const off = 1.6 * (hz / voice.throat - voice.throat / hz);
  return 1 + (10 ** (voice.nasal / 20) - 1) / (1 + off * off);
}

/** The strength of each tone, the first being the voice itself, so that all voices are about equally loud. */
export function tones(voice: Voice, tuning: Tuning): Float32Array {
  const sharp = 1 - tuning.soft;
  // A little softer or sharper, but its own colour stays.
  const raw = [1, ...voice.overtones.map((o, i) => o * (0.25 + 1.5 * sharp) * (i % 2 ? 0.6 + sharp * 0.6 : 1))];
  const hz = voice.pitch * semitones(tuning.pitch + 2);
  const power = Math.sqrt(raw.reduce((sum, a, i) => sum + (a * resonance(voice, hz * (i + 1))) ** 2, 0));
  return new Float32Array([0, ...raw.map((a) => a / power)]);
}

/** Puts a bleep into the timetable of `ctx`, at `at`. Returns when it is over. */
export function schedule(ctx: BaseAudioContext, to: AudioNode, b: Bleep, voice: Voice, tuning: Tuning, at: number): number {
  const sharp = 1 - tuning.soft;
  const imag = tones(voice, tuning);
  const wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag, { disableNormalization: true });
  const over = at + b.long;
  const hz = voice.pitch * semitones(tuning.pitch);
  const tone = new OscillatorNode(ctx, { periodicWave: wave, frequency: hz });
  // From point to point: evenly to the ear, so in ratios.
  tone.frequency.setValueAtTime(hz * semitones(b.bends[0]), at);
  b.bends.slice(1).forEach((bend, i) => tone.frequency.exponentialRampToValueAtTime(hz * semitones(bend), at + (b.long * (i + 1)) / (b.bends.length - 1)));
  if (voice.shake > 0.02) {
    const shake = new OscillatorNode(ctx, { frequency: voice.shakes });
    shake.connect(new GainNode(ctx, { gain: hz * (semitones(voice.shake) - 1) })).connect(tone.frequency);
    shake.start(at);
    shake.stop(over + 0.06);
  }
  if (tuning.vibrato > 0) {
    const sings = new OscillatorNode(ctx, { frequency: voice.sings });
    // It sets in softly, as with a singer. In cents, so that it is as strong at any height.
    const deep = new GainNode(ctx, { gain: 0 });
    deep.gain.setValueAtTime(0, at);
    deep.gain.linearRampToValueAtTime(tuning.vibrato * 100, at + b.long * 0.3);
    sings.connect(deep).connect(tone.detune);
    sings.start(at);
    sings.stop(over + 0.08);
  }
  // The mouth is never cut off, or it would crack.
  const loud = 0.42;
  const mouth = new GainNode(ctx, { gain: 0 });
  const opens = Math.min(voice.opens, b.long * 0.3);
  mouth.gain.setValueAtTime(0, at);
  mouth.gain.linearRampToValueAtTime(loud, at + opens);
  mouth.gain.setTargetAtTime(b.fades ? 0 : loud * 0.6, at + opens, b.long * (b.fades ? 0.32 : 0.4));
  mouth.gain.setTargetAtTime(0, over - Math.min(0.03, b.long * 0.25), 0.012);
  const vowel = new BiquadFilterNode(ctx, { type: "lowpass", frequency: Math.max(hz * 1.4, 1100 + 4200 * voice.bright ** 1.4), Q: 1.1 });
  const throat = new BiquadFilterNode(ctx, { type: "peaking", frequency: voice.throat, Q: 1.6, gain: voice.nasal });
  const dull = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 2600 + 6500 * sharp, Q: 0.4 });
  tone.connect(vowel).connect(mouth).connect(throat).connect(dull).connect(to);
  tone.start(at);
  tone.stop(over + 0.08);
  return over + 0.08;
}

/** Lets a few through at once, and then one every so many seconds: however fast the world runs, it never bleeps without end. */
export class Pace {
  private left: number;
  private last = 0;

  constructor(private readonly most: number, private readonly every: number) {
    this.left = most;
  }

  /** `now` in seconds. */
  allows(now: number): boolean {
    this.left = Math.min(this.most, this.left + (now - this.last) / this.every);
    this.last = now;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
}

export class Voices {
  tuning: Tuning = { ...USUAL };
  private out?: GainNode;
  /** When each of those who talk is done, in the time of the context. */
  private readonly until = new Map<string, number>();

  constructor(private readonly ear = new Ear()) {}

  /** Somebody says something. `pan`: -1 left to 1 right, `near`: how loud, 0 to 1. Returns for how many seconds, 0 if
   *  too many talk already or it is still talking itself. */
  say(who: string, text: string, voice: Voice, pan = 0, near = 1): number {
    const what = bleep(text, voice, this.tuning);
    return what ? this.utter(who, [what], voice, pan, near) : 0;
  }

  /** Somebody calls for help. */
  call(who: string, voice: Voice, pan = 0, near = 1): number {
    return this.utter(who, cry(voice, this.tuning), voice, pan, near);
  }

  /** Somebody is born, or dies: softly, whoever else talks. */
  passes(kind: "born" | "died", who: string, voice: Voice, pan = 0, near = 1): number {
    return this.utter(`${who} ${kind}`, (kind === "born" ? hello : farewell)(voice, this.tuning), voice, pan, near * SOFTLY);
  }

  private utter(who: string, what: Bleep[], voice: Voice, pan: number, near: number): number {
    const ctx = this.ear.open();
    if (!ctx) return 0;
    if (this.out?.context !== ctx) this.out = this.ear.channel(ctx);
    this.out.gain.value = this.tuning.volume;
    const now = ctx.currentTime;
    for (const [id, end] of this.until) if (end <= now) this.until.delete(id);
    if (this.until.has(who) || this.until.size >= TOGETHER || near <= 0) return 0;
    const place = new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) });
    const far = new GainNode(ctx, { gain: near });
    far.connect(place).connect(this.out);
    let end = now + 0.02;
    for (const b of what) end = schedule(ctx, far, b, voice, this.tuning, end);
    this.until.set(who, end);
    return end - now;
  }
}

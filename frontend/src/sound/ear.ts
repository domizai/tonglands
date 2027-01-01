/** Where all sounds go: voices, rain and thunder together never get too loud. */

export class Ear {
  private ctx?: AudioContext;
  private squeeze?: DynamicsCompressorNode;

  /** Null before the first click or key: until then a browser lets a page make no sound, and would play all that was
   *  asked for at once later. */
  open(): AudioContext | null {
    if (!navigator.userActivation?.hasBeenActive) return null;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.squeeze = new DynamicsCompressorNode(this.ctx, { threshold: -16, ratio: 5, attack: 0.004, release: 0.12 });
      this.squeeze.connect(this.ctx.destination);
    }
    void this.ctx.resume();
    return this.ctx;
  }

  /** A way in, with a volume of its own. */
  channel(ctx: AudioContext): GainNode {
    const gain = new GainNode(ctx);
    gain.connect(this.squeeze!);
    return gain;
  }

  close(): void {
    void this.ctx?.close();
    this.ctx = undefined;
  }
}

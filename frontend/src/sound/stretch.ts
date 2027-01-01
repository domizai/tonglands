/** Makes a sound longer or shorter without changing its pitch: it is cut into short pieces that overlap, and each is taken from where it
 *  fits best to the end of the one before. Played faster afterwards, it is higher, but as long as it was. */

/** A piece, and how far to look for a better fit, in seconds. Long enough for deep growls. */
const PIECE = 0.08;
const SEEK = 0.016;
/** Only every so many samples are compared: that is enough to find the fit. */
const COARSE = 8;

/** `channels`: all of one sound, equally long. `factor`: how many times as long it is to be. */
export function stretched(channels: readonly Float32Array[], rate: number, factor: number): Float32Array<ArrayBuffer>[] {
  const long = channels[0]?.length ?? 0;
  const half = Math.round((PIECE * rate) / 2);
  const seek = Math.round(SEEK * rate);
  if (Math.abs(factor - 1) < 1e-3 || long < half * 4) return channels.map((c) => Float32Array.from(c));
  const total = Math.round(long * factor);
  const out = channels.map(() => new Float32Array(total + half * 2));
  const last = long - half * 2; // the last place where a whole piece can begin
  /** How well what begins at `a` goes on as what begins at `b` does. */
  const fit = (a: number, b: number) => {
    let [both, own] = [0, 1e-9];
    for (const c of channels) for (let i = 0; i < half; i += COARSE) {
      both += c[a + i] * c[b + i];
      own += c[a + i] * c[a + i];
    }
    return both / Math.sqrt(own);
  };
  let from = 0;
  for (let at = 0; at < total; at += half) {
    if (at > 0) {
      const next = Math.min(last, from + half); // where the piece before would simply go on
      const wanted = Math.min(last, Math.round(at / factor));
      let best = -Infinity;
      for (let a = Math.max(0, wanted - seek); a <= Math.min(last, wanted + seek); a += COARSE / 2) {
        const good = fit(a, next);
        if (good > best) [best, from] = [good, a];
      }
    }
    out.forEach((to, k) => {
      for (let i = 0; i < half * 2; i++) {
        // Comes in as the one before goes; together they are always 1. The very first is there at once.
        const share = at === 0 && i < half ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * i) / half);
        to[at + i] += channels[k][from + i] * share;
      }
    });
  }
  return out.map((to) => to.slice(0, total));
}

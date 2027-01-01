/** Picks new colours for src/scene/palette.ts out of the picture itself. It isn't part of the page. With `npm run dev` running,
 *  open http://localhost:5173/#style and type into the console of the browser:
 *
 *    const { views, pick, wrong } = await import("/tools/colours.js");
 *    const seen = await views(demo);                    // looks at every landscape at many hours, close by and from afar
 *    const more = pick(seen, 1024);                     // as many colours as those of sets[1024] miss most
 *    wrong(await views(demo, true), more)               // how far off the picture is with and without them, at other hours
 */

import { sets, wintry } from "/src/scene/palette.ts";

const HOURS = [0, 2.5, 4.5, 5, 5.5, 6, 6.5, 7, 8, 10, 12, 15, 16.5, 17.5, 18, 18.5, 19, 19.5, 20, 21, 22.5];
const OTHERS = [1.5, 4.75, 5.75, 6.75, 9, 13, 17, 18.25, 19.25, 20.5, 23];
const PIECES = ["things", "valley", "hills", "world", "desert", "rock", "beasts", "family", "shapes", "monsters"];
const EACH = 700; // points taken from a view

// ---------- colours in Oklab, where distances are about as large as they look ----------

/** Light that every screen throws back: without it, tones next to black would count as very different, though nobody can tell them apart. */
const GLARE = 0.004;
const linear = Float32Array.from({ length: 256 }, (_, i) => GLARE + (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
function lab(r, g, b, to = [], at = 0) {
  const [x, y, z] = [linear[r], linear[g], linear[b]];
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  to[at] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  to[at + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  to[at + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return to;
}
const bytes = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const labs = (hexes) => Float32Array.from(hexes.flatMap((h) => lab(...bytes(h))));
function hex([L, a, b]) {
  const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((v) => v - GLARE).map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))).toString(16).padStart(2, "0")).join("")}`;
}
let seed = 20481;
const roll = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

// ---------- looking around ----------

/** Points from the picture with all its colours. `others`: at other hours, to judge by. */
export async function views(demo, others = false) {
  const { stage } = demo;
  const { pixels, renderer } = stage;
  const points = [];
  const from = []; // [hour, whether there is snow] of each view
  let t = performance.now() / 1000;
  const skies = {}; // the background has a colour of its own anyway: points like it don't count
  const look = (hour, snow, close) => {
    stage.setHour(hour);
    stage.zoom = stage.span;
    stage.target.copy(stage.aim);
    for (let i = 0; i < 2; i++) stage.draw((t += 0.05));
    const { width: w, height: h } = pixels.done;
    const all = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(pixels.done, 0, 0, w, h, all);
    if (!close) skies[hour] = lab(all[0], all[1], all[2]); // in the corner, with the whole piece in view
    const [x, y, z] = skies[hour];
    const view = new Float32Array(EACH * 3);
    for (let n = 0, tries = 0; n < EACH; tries++) {
      const i = Math.floor(roll() * w * h) * 4;
      lab(all[i], all[i + 1], all[i + 2], view, n * 3);
      if (tries > EACH * 20 || Math.hypot(view[3 * n] - x, view[3 * n + 1] - y, view[3 * n + 2] - z) > 0.015) n++;
    }
    points.push(view);
    from.push([hour, snow]);
  };
  renderer.setAnimationLoop(null);
  stage.pixelate(1.5, []);
  for (const piece of PIECES) {
    await demo.show(piece);
    for (const winter of ["valley", "hills"].includes(piece) ? [false, true] : [false]) {
      demo.winter({ much: winter ? 1 : 0, deep: 0.25, cling: 1, prints: 0.75, lasts: 0, glitter: 0.35, ice: winter ? 1 : 0 }, false, winter ? 0 : 1, false, winter ? 0 : 0.5);
      if (piece === "world" && !winter) for (let k = 0; k < 3; k++) demo.ignite();
      for (let i = 0; i < 60; i++) stage.draw((t += 0.1)); // grass is planted bit by bit, and the fire spreads
      for (const close of [false, true]) {
        if (close) demo.closeUp();
        else stage.whole();
        for (let i = 0; i < 40; i++) stage.draw((t += 0.05));
        for (const hour of others ? OTHERS : HOURS) look(hour, winter, close);
      }
      await new Promise((r) => setTimeout(r));
    }
  }
  demo.winter({ much: 0, deep: 0.25, cling: 1, prints: 0.75, lasts: 0, glitter: 0.35, ice: 0 }, false, 1, false, 0.5);
  renderer.setAnimationLoop((ms) => stage.frame(ms / 1000));
  return { points, from };
}

// ---------- choosing ----------

/** For every point the square of the distance to the nearest of `to`, if that is less than what it has. */
function nearer(points, far, to, which, first = 0) {
  for (let i = 0; i < far.length; i++) {
    const [x, y, z] = [points[3 * i], points[3 * i + 1], points[3 * i + 2]];
    let best = far[i];
    for (let c = first; c < to.length; c += 3) {
      const [a, b, d] = [to[c] - x, to[c + 1] - y, to[c + 2] - z];
      const away = a * a + b * b + d * d;
      if (away < best) (best = away), which && (which[i] = c / 3);
    }
    far[i] = best;
  }
  return far;
}
/** How far off every point is with the colours there are. The tones of snow count only where there is some. */
function off(view, snow, base) {
  const far = nearer(view, new Float32Array(EACH).fill(1e9), base);
  return snow ? nearer(view, far, labs(wintry)) : far;
}

/** `many` colours that make up for most of what those of sets[1024] miss. */
export function pick({ points, from }, many, base = sets[1024]) {
  const fixed = labs(base);
  const all = new Float32Array(points.length * EACH * 3);
  const start = new Float32Array(points.length * EACH);
  points.forEach((view, k) => {
    all.set(view, k * EACH * 3);
    start.set(off(view, from[k][1], fixed), k * EACH);
  });
  // One after the other wherever it is most wrong, by chance ...
  const far = start.slice();
  const some = Math.ceil(many * 1.06); // a few will turn out the same
  const chosen = new Float32Array(some * 3);
  for (let n = 0; n < some; ) {
    let sum = 0;
    for (const d of far) sum += d;
    for (let k = 0; k < 16 && n < some; k++, n++) {
      let at = roll() * sum;
      let i = 0;
      while (i < far.length - 1 && (at -= far[i]) > 0) i++;
      chosen.set(all.subarray(3 * i, 3 * i + 3), 3 * n);
      nearer(all, far, chosen.subarray(3 * n, 3 * n + 3));
    }
  }
  // ... and then each into the middle of the points it stands for.
  let times = new Float64Array(some);
  for (let turn = 0; turn < 3; turn++) {
    const which = new Int32Array(far.length).fill(-1);
    nearer(all, start.slice(), chosen, which);
    const sums = new Float64Array(some * 4);
    which.forEach((c, i) => {
      if (c < 0) return;
      for (let a = 0; a < 3; a++) sums[4 * c + a] += all[3 * i + a];
      sums[4 * c + 3]++;
    });
    times = times.map((_, c) => sums[4 * c + 3]);
    for (let c = 0; c < some; c++) if (sums[4 * c + 3]) for (let a = 0; a < 3; a++) chosen[3 * c + a] = sums[4 * c + a] / sums[4 * c + 3];
  }
  // Those that stand for the most, without any nearly like another.
  const out = [];
  const there = [fixed];
  for (const c of Array.from(times.keys()).sort((a, b) => times[b] - times[a])) {
    const h = hex(chosen.subarray(3 * c, 3 * c + 3));
    const at = labs([h]);
    if (there.some((set) => nearer(at, new Float32Array([1]), set)[0] < 0.003 ** 2)) continue;
    out.push(h);
    there.push(at);
    if (out.length === many) break;
  }
  return out.sort((a, b) => lab(...bytes(a))[0] - lab(...bytes(b))[0]);
}

/** How far off the picture is on average with sets[1024], and with `more` besides: by day, at dawn and dusk, and at night. */
export function wrong({ points, from }, more, base = sets[1024]) {
  const [before, after] = [labs(base), labs([...base, ...more])];
  const out = {};
  points.forEach((view, k) => {
    const [hour, snow] = from[k];
    const when = hour < 4.6 || hour > 20.2 ? "night" : hour < 7 || hour > 16.8 ? "dawn and dusk" : "day";
    const row = (out[when] ??= { views: 0, before: 0, after: 0, seen: 0, seenAfter: 0 });
    row.views++;
    for (const [set, mean, seen] of [[before, "before", "seen"], [after, "after", "seenAfter"]]) {
      const far = off(view, snow, set);
      row[mean] += far.reduce((s, d) => s + Math.sqrt(d), 0) / EACH;
      row[seen] += far.filter((d) => d > 0.0004).length / EACH;
    }
  });
  for (const row of Object.values(out)) for (const k of ["before", "after", "seen", "seenAfter"]) row[k] = +(row[k] / row.views).toFixed(4);
  return out;
}

// Draws a vertical slice through the world: underground layers, water, groundwater, trees.

const WATER = "rgba(46, 98, 150, 0.92)";
const GROUNDWATER = "#7fd0ff";
const MARKER = "#e0a84a";

// The world wraps, so the slice is a ring. It is rotated so the selected cell sits in the middle.
export function drawSection(canvas, section, meta, markIndex) {
  const s = markIndex == null ? section : rotate(section, markIndex - Math.floor(section.elev.length / 2));
  if (markIndex != null) markIndex = Math.floor(section.elev.length / 2);
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#101214";
  ctx.fillRect(0, 0, W, H);

  const n = s.elev.length;
  const D = meta.depth;
  const colors = meta.materials.map((m) => m.color);
  const bedrock = meta.materials.find((m) => m.name === "bedrock").color;

  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, s.elev[i] - (D - s.top[i]));
    hi = Math.max(hi, s.elev[i] + s.water[i]);
  }
  lo -= 1;
  hi += 3;
  const pad = 6;
  // Rounded to whole pixels so neighbouring layers don't leave hairline seams.
  const yOf = (v) => Math.round(pad + ((hi - v) / (hi - lo)) * (H - 2 * pad));

  for (let i = 0; i < n; i++) {
    const x0 = Math.floor((i / n) * W);
    const x1 = Math.floor(((i + 1) / n) * W);
    if (x1 === x0) continue; // more cells than pixels: skip the ones that share a pixel
    const w = x1 - x0;
    const e = s.elev[i];
    const t = s.top[i];
    const col = s.under[i];

    const bedTop = e - (D - t);
    ctx.fillStyle = bedrock;
    ctx.fillRect(x0, yOf(bedTop), w, yOf(lo) - yOf(bedTop));

    for (let k = t; k < D; k++) {
      const top = e - (k - t);
      ctx.fillStyle = colors[col[k]];
      ctx.fillRect(x0, yOf(top), w, yOf(top - 1) - yOf(top));
    }

    if (s.water[i] > 0) {
      ctx.fillStyle = WATER;
      ctx.fillRect(x0, yOf(e + s.water[i]), w, yOf(e) - yOf(e + s.water[i]));
    } else if (s.veg[i] > 0) {
      const height = [0, 0.4, 0.9, 2.0][s.veg[i]];
      ctx.fillStyle = meta.vegetation[s.veg[i]].color;
      ctx.fillRect(x0, yOf(e + height), w, yOf(e) - yOf(e + height));
    }
  }

  ctx.strokeStyle = GROUNDWATER;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * W;
    const y = yOf(s.groundwater[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  if (markIndex != null) {
    const x = Math.round(((markIndex + 0.5) / n) * W) + 0.5;
    ctx.strokeStyle = MARKER;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
}

function rotate(s, shift) {
  const n = s.elev.length;
  const r = (arr) => arr.map((_, i) => arr[(((i + shift) % n) + n) % n]);
  return { ...s, elev: r(s.elev), water: r(s.water), groundwater: r(s.groundwater), top: r(s.top), veg: r(s.veg), under: r(s.under) };
}

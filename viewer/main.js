import { drawSection } from "./section.js";

const $ = (id) => document.getElementById(id);
const canvas = $("map");
const ctx = canvas.getContext("2d");
const frameCanvas = document.createElement("canvas");
const frameCtx = frameCanvas.getContext("2d");

let ws = null;
let meta = null;
let frame = null; // last received frame header: which cells the frame canvas covers
let frameLayers = null;
let section = null;

const view = { cx: 0, cy: 0, zoom: 1 }; // zoom: CSS pixels per cell
const ui = {
  overlay: "",
  opacity: 0.75,
  shade: true,
  water: true,
  veg: true,
  springs: true,
  border: true,
  clouds: true,
  selected: null,
  tool: "inspect",
  selectedAgent: null,
  brush: 1,
};
const TOOL_KEYS = { 1: "inspect", 2: "fire", 3: "water", 4: "walk" };

let matRGB = [];
let vegRGB = [];
const WATER = [46, 98, 150];
const SPRING = [120, 220, 255];
const ASH = [52, 46, 42];
const flashes = []; // recent strikes drawn as fading rings: {x, y, until}
const RAMP = [
  [0, [68, 1, 84]],
  [0.25, [59, 82, 139]],
  [0.5, [33, 145, 140]],
  [0.75, [94, 201, 98]],
  [1, [253, 231, 37]],
];
const rampLUT = buildRamp();

// ---------- connection ----------

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => setConnection("connected");
  ws.onclose = () => {
    setConnection("disconnected, retrying…");
    if ($("save").disabled || $("load").disabled) saveNote("The connection was lost before an answer came.");
    $("save").disabled = $("load").disabled = false;
    setTimeout(connect, 1000);
  };
  ws.onmessage = (ev) => (typeof ev.data === "string" ? onJson(JSON.parse(ev.data)) : onFrame(ev.data));
}

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function onJson(msg) {
  if (msg.type === "meta") {
    const first = meta === null;
    const sizeChanged = !first && (meta.width !== msg.width || meta.height !== msg.height);
    meta = msg;
    matRGB = msg.materials.map((m) => hexToRGB(m.color));
    vegRGB = msg.vegetation.map((v) => hexToRGB(v.color));
    fillOverlayOptions();
    renderPlantLegend();
    $("seed").value = msg.seed;
    $("reset").disabled = false;
    $("new-world").disabled = false;
    if (!first) clearWorldState();
    if (first || sizeChanged) fit();
    sendView();
  } else if (msg.type === "params") {
    showParams(msg);
  } else if (msg.type === "saves") {
    showSaves(msg.saves);
  } else if (msg.type === "save_state") {
    showSaveState(msg);
  } else if (msg.type === "saved") {
    $("params-saved").textContent = `Saved to ${msg.path}`;
  } else if (msg.type === "chat") {
    chatLog.splice(0, chatLog.length, ...msg.lines);
    chatStale = true; // drawn with the next frame, which brings the beings' colours
  } else if (msg.type === "chronicle") {
    showChronicle(msg.reports);
    showChronicleStatus({ ...msg, reports: chronicleCount });
  } else if (msg.type === "avatar") {
    showAvatar(msg);
  } else if (msg.type === "agent") {
    showAgent(msg);
  } else if (msg.type === "inspect") {
    showInspect(msg);
  } else if (msg.type === "section") {
    section = msg;
    $("section-panel").hidden = false;
    $("section-title").textContent = `Cross-section, ${msg.axis} ${msg.index}`;
    renderSection();
    draw();
  }
}

function onFrame(buf) {
  const n = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const layers = {};
  for (const l of header.layers) layers[l.name] = new Uint8Array(buf, 4 + n + l.offset, l.length);
  showStatus(header.status);
  agentsNow = header.agents || [];
  sheltersNow = header.shelters || [];
  structuresNow = header.structures || [];
  campfiresNow = header.campfires || [];
  coldFiresNow = header.cold_fires || [];
  ditchesNow = header.ditches || [];
  cropsNow = header.crops || [];
  deerNow = header.deer || [];
  wolvesNow = header.wolves || [];
  spearsNow = header.spears || [];
  lyingNow = header.lying || [];
  followDeer();
  renderBeings();
  if (!me !== !agentsNow.some((a) => a.human)) send({ type: "avatar_state" }); // entered or left, here or in another window
  if (header.events.length) addEvents(header.events);
  if (chatStale) renderChat();
  frame = header;
  frameLayers = layers;
  compose();
  draw();
}

// ---------- composing and drawing ----------

function requestedLayers() {
  const layers = ["surface", "burning", "ash"];
  if (ui.veg) layers.push("veg", "growth");
  if (ui.water) layers.push("water");
  if (ui.shade) layers.push("shade");
  if (ui.springs) layers.push("springs");
  if (ui.clouds) layers.push("cloud", "rain");
  if (ui.overlay && !layers.includes(ui.overlay)) layers.push(ui.overlay);
  return layers;
}

function compose() {
  if (!frame) return;
  const { cols, rows } = frame;
  frameCanvas.width = cols;
  frameCanvas.height = rows;
  const img = frameCtx.createImageData(cols, rows);
  const px = img.data;
  const L = frameLayers;
  const surf = L.surface;
  const veg = ui.veg ? L.veg : null;
  const growthL = ui.veg ? L.growth : null;
  const water = ui.water ? L.water : null;
  const shade = ui.shade ? L.shade : null;
  const springs = ui.springs ? L.springs : null;
  const burning = L.burning;
  const ash = L.ash;
  const cloud = ui.clouds ? L.cloud : null;
  const rain = ui.clouds ? L.rain : null;
  const ov = ui.overlay ? L[ui.overlay] : null;
  const a = ui.opacity;

  for (let i = 0, n = cols * rows; i < n; i++) {
    const ground = matRGB[surf ? surf[i] : 0] || matRGB[0];
    let r = ground[0];
    let g = ground[1];
    let b = ground[2];
    if (veg && veg[i]) {
      // Young plants show more of the ground beneath them.
      const v = vegRGB[veg[i]];
      const t = 0.35 + 0.65 * (growthL ? growthL[i] / 255 : 1);
      r += (v[0] - r) * t;
      g += (v[1] - g) * t;
      b += (v[2] - b) * t;
    }
    if (ash && ash[i]) {
      const t = (ash[i] / 255) * 0.85;
      r += (ASH[0] - r) * t;
      g += (ASH[1] - g) * t;
      b += (ASH[2] - b) * t;
    }
    if (shade) {
      const s = 0.45 + (shade[i] / 255) * 0.85;
      r *= s;
      g *= s;
      b *= s;
    }
    if (water && water[i] > 0) {
      // Square-root scale: thin films stay faint, streams clear, deep water solid.
      // Water deeper than about 2 cm (q 18 on this scale) counts as standing water: clearly blue.
      const base = Math.min(1, 0.15 + (water[i] / 255) * 4);
      const t = water[i] >= 18 ? Math.max(0.75, base) : base;
      r += (WATER[0] - r) * t;
      g += (WATER[1] - g) * t;
      b += (WATER[2] - b) * t;
    }
    if (springs && springs[i]) [r, g, b] = SPRING;
    if (burning && burning[i]) {
      const f = 0.8 + Math.random() * 0.2; // flicker
      r = 255 * f;
      g = (70 + Math.random() * 110) * f;
      b = 20;
    }
    if (cloud && cloud[i]) {
      // White clouds, greyer where it rains.
      const t = Math.min(0.75, (cloud[i] / 255) * 2.2);
      const wet = rain && rain[i] ? Math.min(1, 0.4 + rain[i] / 255) : 0;
      const cr = 240 - 90 * wet;
      const cg = 242 - 80 * wet;
      const cb = 245 - 60 * wet;
      r += (cr - r) * t;
      g += (cg - g) * t;
      b += (cb - b) * t;
    }
    if (ov) {
      const k = ov[i] * 3;
      r += (rampLUT[k] - r) * a;
      g += (rampLUT[k + 1] - g) * a;
      b += (rampLUT[k + 2] - b) * a;
    }
    const o = i * 4;
    px[o] = r;
    px[o + 1] = g;
    px[o + 2] = b;
    px[o + 3] = 255;
  }
  frameCtx.putImageData(img, 0, 0);
}

// The world wraps around: everything is drawn at every copy that touches the screen.
function copies(pos, size, period, screen) {
  const out = [];
  for (let p = pos + (Math.floor((-pos - size) / period) + 1) * period; p < screen; p += period) out.push(p);
  return out;
}

function draw() {
  const [W, H] = screenSize();
  ctx.fillStyle = "#15171a";
  ctx.fillRect(0, 0, W, H);
  if (!meta) return;
  const periodX = meta.width * view.zoom;
  const periodY = meta.height * view.zoom;

  if (frame) {
    const [sx, sy] = cellToScreen(frame.x, frame.y);
    const fw = frame.w * view.zoom;
    const fh = frame.h * view.zoom;
    ctx.imageSmoothingEnabled = false;
    // Snap each copy outwards to whole pixels so neighbouring copies leave no hairline gap.
    for (const ox of copies(sx, fw, periodX, W)) {
      for (const oy of copies(sy, fh, periodY, H)) {
        const x0 = Math.floor(ox);
        const y0 = Math.floor(oy);
        ctx.drawImage(frameCanvas, x0, y0, Math.ceil(ox + fw) - x0, Math.ceil(oy + fh) - y0);
      }
    }
  }

  // Thin outline around every copy of the world, so you can see where one period ends.
  if (ui.border) {
    const [bx, by] = cellToScreen(0, 0);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = 1;
    for (const ox of copies(bx, periodX, periodX, W)) {
      for (const oy of copies(by, periodY, periodY, H)) {
        ctx.strokeRect(Math.round(ox) + 0.5, Math.round(oy) + 0.5, Math.round(periodX), Math.round(periodY));
      }
    }
  }

  drawStructures(W, H, periodX, periodY);
  drawCrops(W, H, periodX, periodY);
  drawDeer(W, H, periodX, periodY);
  drawWolves(W, H, periodX, periodY);
  drawSpears(W, H, periodX, periodY);
  drawCampfires(W, H, periodX, periodY);
  drawShelters(W, H, periodX, periodY);
  if (ui.selectedAgent) drawPlaces(W, H, periodX, periodY);
  drawAgents(W, H, periodX, periodY);

  const now = performance.now();
  for (const f of flashes) {
    const t = (f.until - now) / FLASH_MS;
    if (t <= 0) continue;
    const [fx, fy] = cellToScreen(f.x + 0.5, f.y + 0.5);
    ctx.strokeStyle = `rgba(255, 240, 150, ${t})`;
    ctx.lineWidth = 2;
    for (const ox of copies(fx - 30, 60, periodX, W)) {
      for (const oy of copies(fy - 30, 60, periodY, H)) {
        ctx.beginPath();
        ctx.arc(ox + 30, oy + 30, 8 + (1 - t) * 22, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  if (ui.selected) {
    const { x, y } = ui.selected;
    const [cx, cy] = cellToScreen(x, y);
    if (section && !$("section-panel").hidden) {
      ctx.strokeStyle = "rgba(224, 168, 74, 0.6)";
      ctx.lineWidth = 1;
      for (const oy of copies(cy, view.zoom, periodY, H)) {
        const ry = Math.round(oy + view.zoom / 2) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, ry);
        ctx.lineTo(W, ry);
        ctx.stroke();
      }
    }
    const size = Math.max(view.zoom, 6);
    ctx.strokeStyle = "#e0a84a";
    ctx.lineWidth = 2;
    for (const ox of copies(cx, view.zoom, periodX, W)) {
      for (const oy of copies(cy, view.zoom, periodY, H)) {
        ctx.strokeRect(ox + view.zoom / 2 - size / 2, oy + view.zoom / 2 - size / 2, size, size);
      }
    }
  }
}

function renderSection() {
  if (section && meta) drawSection($("section"), section, meta, ui.selected ? ui.selected.x : null);
}

// ---------- view ----------

function screenSize() {
  return [canvas.clientWidth, canvas.clientHeight];
}

function viewOrigin() {
  const [W, H] = screenSize();
  return [view.cx - W / (2 * view.zoom), view.cy - H / (2 * view.zoom)];
}

function cellToScreen(x, y) {
  const [l, t] = viewOrigin();
  return [(x - l) * view.zoom, (y - t) * view.zoom];
}

function screenToCell(sx, sy) {
  const [l, t] = viewOrigin();
  return [l + sx / view.zoom, t + sy / view.zoom];
}

function fit() {
  const [W, H] = screenSize();
  view.zoom = Math.min(W / meta.width, H / meta.height) * 0.95;
  view.cx = meta.width / 2;
  view.cy = meta.height / 2;
  draw();
  requestView();
}

let viewTimer = null;
function requestView() {
  if (viewTimer) return;
  viewTimer = setTimeout(() => {
    viewTimer = null;
    sendView();
  }, 40);
}

function sendView() {
  if (!meta) return;
  const [W, H] = screenSize();
  const dpr = window.devicePixelRatio || 1;
  const [l, t] = viewOrigin();
  // No clamping: the world wraps. At most one map period is requested; the
  // viewer repeats it if the screen shows more than one copy.
  send({
    type: "view",
    x: Math.floor(l) - 2,
    y: Math.floor(t) - 2,
    w: Math.min(meta.width, Math.ceil(W / view.zoom) + 4),
    h: Math.min(meta.height, Math.ceil(H / view.zoom) + 4),
    max_dim: Math.ceil(Math.max(W, H) * dpr),
    layers: requestedLayers(),
  });
}

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
  renderSection();
  requestView();
}

// ---------- input ----------

let drag = null;

// Left button: the active tool (Shift = fire, Alt = water). Inspect drags pan.
// Right or middle button: always pan.
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  const r = canvas.getBoundingClientRect();
  let tool = null;
  if (e.button === 0) tool = e.shiftKey ? "fire" : e.altKey ? "water" : ui.tool;
  if (meta && (tool === "fire" || tool === "water")) {
    drag = { paint: tool, last: null, first: true };
    paintAt(e.clientX - r.left, e.clientY - r.top);
    return;
  }
  drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, moved: false, button: e.button };
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

function paintAt(sx, sy) {
  const [x, y] = cellAt(sx, sy);
  const key = `${x},${y}`;
  if (key === drag.last) return;
  drag.last = key;
  if (drag.paint === "fire") send({ type: "ignite", x, y, log: drag.first });
  else send({ type: "pour", x, y, radius: ui.brush, amount: 0.5, log: drag.first });
  drag.first = false;
}

canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect();
  updateHover(e.clientX - r.left, e.clientY - r.top);
  if (!drag) return;
  if (drag.paint) {
    paintAt(e.clientX - r.left, e.clientY - r.top);
    return;
  }
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) {
    drag.moved = true;
    canvas.classList.add("dragging");
  }
  if (drag.moved) {
    view.cx = drag.cx - dx / view.zoom;
    view.cy = drag.cy - dy / view.zoom;
    draw();
    requestView();
  }
});

canvas.addEventListener("pointerup", (e) => {
  const d = drag;
  drag = null;
  canvas.classList.remove("dragging");
  wrapView();
  if (d && !d.paint && !d.moved && d.button === 0 && meta) {
    const r = canvas.getBoundingClientRect();
    const at = [e.clientX - r.left, e.clientY - r.top];
    if (ui.tool === "walk" && me && !agentAt(...at) && !(thingAt(...at)?.d < 0.75)) {
      const [x, y] = cellAt(e.clientX - r.left, e.clientY - r.top);
      send({ type: "avatar", do: "walk", x, y });
    } else selectCell(e.clientX - r.left, e.clientY - r.top);
  }
});

// After a reset: forget everything that belonged to the old world.
function clearWorldState() {
  ui.selected = null;
  ui.selectedAgent = null;
  $("being-panel").hidden = true;
  bubbles.length = 0;
  section = null;
  $("section-panel").hidden = true;
  $("inspect").hidden = true;
  $("thing").hidden = true;
  $("inspect-empty").hidden = false;
  eventLog.length = 0;
  chatLog.length = 0;
  renderChat();
  flashes.length = 0;
  $("events").replaceChildren(el("li", "none yet"));
  $("events").firstChild.className = "muted";
  draw();
}

function resetWorld(seed) {
  $("reset").disabled = true;
  $("new-world").disabled = true;
  send({ type: "control", action: "reset", seed });
}

$("reset").addEventListener("click", () => {
  const seed = Number.parseInt($("seed").value, 10);
  resetWorld(Number.isFinite(seed) && seed >= 0 ? seed : meta.seed);
});

$("new-world").addEventListener("click", () => {
  const seed = Math.floor(Math.random() * 1_000_000);
  $("seed").value = seed;
  resetWorld(seed);
});

// ---------- saves ----------

let armed = null; // the button that waits for a second click, because the first would overwrite something

function disarm() {
  if (!armed) return;
  clearTimeout(armed.timer);
  armed.button.textContent = armed.label;
  armed = null;
}

// The first click asks, the second within a few seconds does it.
function sure(button, question, what) {
  if (armed?.button === button && armed.what === what) {
    disarm();
    return true;
  }
  disarm();
  armed = { button, what, label: button.textContent, timer: setTimeout(disarm, 5000) };
  button.textContent = question;
  return false;
}

function saveNote(text) {
  $("save-state").hidden = !text;
  $("save-state").textContent = text;
}

function showSaves(saves) {
  const list = $("save-list");
  const before = list.value;
  $("save-form").hidden = false; // only now: a server without saves never sends a list
  $("load-row").hidden = !saves.length;
  list.replaceChildren(
    ...saves.map((s) => {
      const [date, time] = s.saved.split(" ");
      const [y, m, d] = date.split("-").map(Number);
      return new Option(`${s.name} · day ${s.day}, ${s.alive} alive · ${d}.${m}.${y} ${time.slice(0, 5)}`, s.name);
    }),
  );
  if (saves.some((s) => s.name === before)) list.value = before;
}

function askToSave(overwrite) {
  $("save").disabled = true;
  saveNote("Saving, as soon as all thoughts are finished…");
  send({ type: "save", name: $("save-name").value.trim(), overwrite });
}

function showSaveState(msg) {
  $("save").disabled = $("load").disabled = false;
  if (msg.exists) {
    $("save-name").value = msg.exists;
    sure($("save"), "Overwrite", msg.exists);
    saveNote(`There is already a save called “${msg.exists}”.`);
  } else if (msg.problem) saveNote(msg.problem[0].toUpperCase() + msg.problem.slice(1));
  else if (msg.saved) {
    $("save-list").value = msg.saved;
    saveNote(`Saved “${msg.saved}” at tick ${msg.tick.toLocaleString("en-GB")}.`);
  } else {
    $("save-name").value = msg.loaded;
    saveNote(`Loaded “${msg.loaded}”, tick ${msg.tick.toLocaleString("en-GB")}. Press Play to go on.`);
  }
}

$("save-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("save-name").value.trim();
  const again = armed?.button === $("save") && armed.what === name;
  disarm();
  askToSave(again);
});

$("load").addEventListener("click", () => {
  const name = $("save-list").value;
  if (!sure($("load"), "Replace", name)) return saveNote("This replaces the world you see now. Click again to load.");
  $("load").disabled = true;
  saveNote("Loading…");
  send({ type: "load", name });
});

function setTool(tool) {
  ui.tool = tool;
  for (const b of document.querySelectorAll(".tool")) b.classList.toggle("active", b.dataset.tool === tool);
  canvas.classList.toggle("paint-fire", tool === "fire");
  canvas.classList.toggle("paint-water", tool === "water");
  canvas.classList.toggle("walk", tool === "walk");
}

for (const b of document.querySelectorAll(".tool")) b.addEventListener("click", () => setTool(b.dataset.tool));
$("brush").addEventListener("input", (e) => (ui.brush = Number(e.target.value)));

canvas.addEventListener("pointerleave", () => ($("hover").textContent = ""));

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const [bx, by] = screenToCell(sx, sy);
    view.zoom = Math.min(48, Math.max(0.05, view.zoom * Math.exp(-e.deltaY * 0.0015)));
    const [ax, ay] = screenToCell(sx, sy);
    view.cx += bx - ax;
    view.cy += by - ay;
    if (!drag) wrapView();
    draw();
    requestView();
  },
  { passive: false },
);

function mod(a, n) {
  return ((a % n) + n) % n;
}

// Keep the view centre inside one map period so coordinates don't grow forever.
function wrapView() {
  if (!meta) return;
  view.cx = mod(view.cx, meta.width);
  view.cy = mod(view.cy, meta.height);
}

function cellAt(sx, sy) {
  const [x, y] = screenToCell(sx, sy).map(Math.floor);
  return [mod(x, meta.width), mod(y, meta.height)];
}

function updateHover(sx, sy) {
  if (!meta) return;
  const [x, y] = cellAt(sx, sy);
  $("hover").textContent = `x ${x}  y ${y}`;
}

// What agents made is drawn larger than its cell when zoomed out, so a click near it counts.
function thingAt(sx, sy) {
  const [cx, cy] = screenToCell(sx, sy);
  const all = [...[...deerNow, ...wolvesNow].map(([id, x, y]) => [x, y, id]), ...spearsNow, ...lyingNow.map(([x, y]) => [x, y]), ...campfiresNow, ...coldFiresNow, ...sheltersNow, ...structuresNow, ...ditchesNow, ...cropsNow];
  let best = null;
  let bestD = Math.max(0.75, 12 / view.zoom);
  for (const [x, y, id] of all) {
    const d = Math.hypot(wrapDelta(x + 0.5 - cx, meta.width), wrapDelta(y + 0.5 - cy, meta.height));
    if (d < bestD) {
      best = { x, y, d, animal: typeof id === "string" ? id : null };
      bestD = d;
    }
  }
  return best;
}

function wrapDelta(d, size) {
  return ((d % size) + size * 1.5) % size - size / 2;
}

function selectCell(sx, sy) {
  if (!meta) return;
  const hit = agentAt(sx, sy);
  const thing = thingAt(sx, sy);
  // A being sitting in its shelter covers it: the first click selects the being, the next the shelter.
  if (hit && (!thing || (hit.id !== ui.selectedAgent && agentDistance(hit, sx, sy) <= thing.d + 0.5))) return selectAgent(hit.id);
  const [x, y] = thing ? [thing.x, thing.y] : cellAt(sx, sy);
  ui.selected = { x, y, animal: thing?.animal };
  send({ type: "inspect", x, y });
  send({ type: "section", axis: "row", index: y });
  draw();
}

// A selected animal walks on; the selection goes with it.
function followDeer() {
  const d = ui.selected?.animal && [...deerNow, ...wolvesNow].find((o) => o[0] === ui.selected.animal);
  if (d) [ui.selected.x, ui.selected.y] = [d[1], d[2]];
}

document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (e.key === " ") {
    e.preventDefault();
    togglePlay();
  } else if (e.key === ".") {
    send({ type: "control", action: "step" });
  } else if (e.key === "f" && meta) {
    fit();
  } else if (e.key in TOOL_KEYS) {
    setTool(TOOL_KEYS[e.key]);
  }
});

let running = false;
function togglePlay() {
  send({ type: "control", action: running ? "pause" : "play" });
}

$("play").addEventListener("click", togglePlay);
$("step").addEventListener("click", () => send({ type: "control", action: "step" }));
$("speed").addEventListener("change", (e) => send({ type: "control", speed: Number(e.target.value) }));

for (const [id, key] of [
  ["show-shade", "shade"],
  ["show-water", "water"],
  ["show-veg", "veg"],
  ["show-springs", "springs"],
]) {
  $(id).addEventListener("change", (e) => {
    ui[key] = e.target.checked;
    requestView();
  });
}

$("show-clouds").addEventListener("change", (e) => {
  ui.clouds = e.target.checked;
  requestView();
});

$("show-border").addEventListener("change", (e) => {
  ui.border = e.target.checked;
  draw();
});

$("overlay").addEventListener("change", (e) => {
  ui.overlay = e.target.value;
  updateLegend();
  requestView();
});

$("opacity").addEventListener("input", (e) => {
  ui.opacity = Number(e.target.value);
  compose();
  draw();
});

$("section-close").addEventListener("click", () => {
  $("section-panel").hidden = true;
  draw();
});

window.addEventListener("resize", resize);

// ---------- panel ----------

function setConnection(text) {
  $("connection").textContent = text;
}

function showStatus(s) {
  running = s.running;
  $("play").textContent = s.running ? "Pause" : "Play";
  $("play").classList.toggle("running", s.running);
  $("tick").textContent = s.tick.toLocaleString("en-GB");
  const minutes = Math.floor(s.time_of_day * 24 * 60);
  $("clock").textContent = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  $("tick-ms").textContent = `${s.tick_ms.toFixed(2)} ms`;
  $("actual-speed").textContent = s.running
    ? `${s.actual_speed}×${s.waiting_for_minds ? " · waiting for minds" : ""}`
    : "paused";
  $("overruns").textContent = s.overruns;
  $("world-error").hidden = !s.errors;
  if (s.errors) $("world-error").textContent = `${s.errors} error${s.errors > 1 ? "s" : ""}, the world goes on. Last: ${s.error}. Details in runs/…/errors.log.`;
  $("wind").textContent = `${compass(s.wind_dir)}, ${s.wind_strength.toFixed(2)}`;
  $("wind-arrow").style.transform = `rotate(${s.wind_dir}rad)`;
  $("burning").textContent = s.burning.toLocaleString("en-GB");
  $("deer-count").textContent = s.deer;
  $("wolf-count").textContent = s.wolves;
  showMinds(s.minds);
  showChronicleStatus(s.chronicle);
  const c = s.climate;
  $("raining").textContent = `${c.raining}% of cells`;
  $("cloud-cover").textContent = `${c.clouds}%`;
  $("temp-range").textContent = `${c.temp_min} to ${c.temp_max} °C`;
  const n = (v) => v.toLocaleString("en-GB");
  $("b-surface").textContent = n(c.surface);
  $("b-soil").textContent = n(c.soil);
  $("b-vapour").textContent = n(c.vapour);
  $("b-cloud").textContent = n(c.cloud);
  $("b-total").textContent = n(c.surface + c.soil + c.vapour + c.cloud);
  const speed = $("speed");
  if (document.activeElement !== speed) speed.value = String(s.speed);
}

function fillOverlayOptions() {
  const select = $("overlay");
  select.length = 1;
  for (const f of meta.fields) select.add(new Option(f.label, f.name));
  select.value = ui.overlay;
}

function renderPlantLegend() {
  $("plant-legend").replaceChildren(
    ...meta.vegetation
      .filter((v) => v.name !== "none")
      .map((v) => {
        const li = el("li", "");
        const sw = el("span", "");
        sw.className = "swatch";
        sw.style.background = v.color;
        li.append(sw, v.name.replace("_", " "));
        return li;
      }),
  );
}

function updateLegend() {
  const f = meta && meta.fields.find((x) => x.name === ui.overlay);
  $("legend").hidden = !f;
  if (!f) return;
  const stops = RAMP.map(([t, c]) => `rgb(${c.join(",")}) ${t * 100}%`).join(", ");
  $("legend-bar").style.background = `linear-gradient(to right, ${stops})`;
  const unit = f.unit ? ` ${f.unit}` : "";
  $("legend-min").textContent = `${f.min}${unit}`;
  $("legend-max").textContent = `${f.max}${unit}`;
}

// The card on the map: what agents made here, kept up to date while it is open.
let thingPoll = null;
function showThing(m) {
  const animal = ui.selected?.animal;
  const found = animal && m.things.some((t) => t.title.startsWith(`${animal},`));
  if (animal && !found && [...deerNow, ...wolvesNow].some((o) => o[0] === animal)) return; // it has walked on since
  const here = found || ui.selected && ui.selected.x === m.x && ui.selected.y === m.y && m.things.length > 0;
  $("thing").hidden = !here;
  if (!here) {
    clearInterval(thingPoll);
    thingPoll = null;
    return;
  }
  $("thing-body").replaceChildren(
    ...m.things.flatMap((t) => {
      const ul = el("ul", "");
      ul.append(...t.facts.map((f) => el("li", f)));
      return [el("h3", t.title), ul];
    }),
  );
  thingPoll ??= setInterval(() => ui.selected && send({ type: "inspect", ...ui.selected }), 1000);
}

$("thing-close").addEventListener("click", () => {
  $("thing").hidden = true;
  clearInterval(thingPoll);
  thingPoll = null;
});

function showInspect(m) {
  showThing(m);
  $("inspect-empty").hidden = true;
  $("inspect").hidden = false;
  const v = m.values;
  const rows = [
    ["Cell", `${m.x}, ${m.y}`],
    ["Surface", m.surface],
    ["Plant", m.veg],
    ["Elevation", v.elev.toFixed(2)],
    ["Water depth", v.water.toFixed(2)],
    [
      "Groundwater",
      `${m.groundwater.toFixed(2)} (${Math.abs(v.gw_depth).toFixed(2)} ${v.gw_depth < 0 ? "above ground" : "below"})`,
    ],
    ["Fish", v.fish > 0 ? `${Math.round(v.fish * 100)}% full` : "none"],
    ["River", m.river ? "yes" : "no"],
    ["Spring", m.spring ? "yes" : "no"],
    ["Catchment", `${m.flow.toLocaleString("en-GB")} cells`],
    ["Moisture", v.moisture.toFixed(2)],
    ["Fertility", v.fertility.toFixed(2)],
    ["Fuel", v.fuel.toFixed(2)],
    ["Heat", v.heat.toFixed(2)],
    ["Burning", m.burning ? "yes" : "no"],
    ["Built here", m.structure || "nothing"],
    ["Shelter", m.shelter ? `${Math.round(m.shelter * 100)}% complete` : "none"],
    ...(m.veg !== "none"
      ? [
          ["Growth", v.growth.toFixed(2)],
          ["Food", v.food.toFixed(2)],
          ["Vigor", v.vigor.toFixed(2)],
          ["Age", `${m.plant.age_days} days`],
          ["Planted", m.plant.tended ? `by an agent (care ${m.plant.tended})` : "no, wild"],
          ["Genome", `yield ${m.plant.genome.yield}, drought ${m.plant.genome.drought}, speed ${m.plant.genome.speed}`],
        ]
      : []),
    ["Ash", v.ash.toFixed(2)],
  ];
  $("inspect-values").replaceChildren(
    ...rows.flatMap(([k, val]) => [el("dt", k), el("dd", val)]),
  );

  // Group runs of the same material: "stone ×9".
  const runs = [];
  for (const name of m.column) {
    const last = runs[runs.length - 1];
    if (last && last.name === name) last.count++;
    else runs.push({ name, count: 1 });
  }
  const colorOf = Object.fromEntries(meta.materials.map((x) => [x.name, x.color]));
  $("inspect-column").replaceChildren(
    ...runs.map(({ name, count }) => {
      const li = el("li", "");
      const sw = el("span", "");
      sw.className = "swatch";
      sw.style.background = colorOf[name];
      li.append(sw, `${name}${count > 1 ? ` ×${count}` : ""}`);
      return li;
    }),
  );
}

// ---------- agents ----------

let agentsNow = [];
let placesNow = []; // the selected being's places
let wolvesNow = []; // [id, x, y, doing, health 0..1]
let spearsNow = []; // [x, y] on the ground
let lyingNow = []; // [x, y, kind, amount]: what the dead have left, and metal
let deerNow = []; // [id, x, y, doing, size 0..1, health 0..1, meat on it once dead]
let cropsNow = []; // [x, y, species, growth, food, soil moisture]
let ditchesNow = []; // [x, y]
let campfiresNow = []; // [x, y, ticks left, how wet]
let coldFiresNow = []; // the same, gone out in the rain
let structuresNow = []; // [x, y, 1 wall or 2 bridge, how much is left 0..1]
let sheltersNow = []; // [x, y, how complete 0..1]
const bubbles = []; // speech shown above agents: {id, text, until}
const BUBBLE_MS = 7000;
const AGENT_COLORS = { dead: "#55585e", sleeping: "#8796b8", thinking: "#ffffff", moving: "#e0a84a", fishing: "#6fb7e8", teaching: "#b7e86f", learning: "#b7e86f", idle: "#f0d48a" };
let agentPoll = null;

// Planted crops. Close up, every plant; zoomed out, one icon per field with its average.
// The plant grows with the crop and bears its food once ripe. The ring around a field shows its
// state: green growing, the colour of its food when ripe, blue with a drop when the soil is dry.
const CROP_FOOD = { 4: "#f3c64b", 5: "#b06fc0", 6: "#e8703a", 7: "#e2b98a" }; // grain, berries, fruit, roots
const CROP_CLOSE = 22; // zoom from which single plants are drawn

function fields() {
  const left = cropsNow.map((c) => ({ c, used: false }));
  const out = [];
  for (const start of left) {
    if (start.used) continue;
    start.used = true;
    const field = [start.c];
    for (let i = 0; i < field.length; i++) {
      for (const other of left) {
        if (other.used || Math.abs(wrapDelta(other.c[0] - field[i][0], meta.width)) > 2 || Math.abs(wrapDelta(other.c[1] - field[i][1], meta.height)) > 2) continue;
        other.used = true;
        field.push(other.c);
      }
    }
    const mean = (k) => field.reduce((sum, c) => sum + c[k], 0) / field.length;
    const [x0, y0] = field[0];
    const x = x0 + field.reduce((sum, c) => sum + wrapDelta(c[0] - x0, meta.width), 0) / field.length;
    const y = y0 + field.reduce((sum, c) => sum + wrapDelta(c[1] - y0, meta.height), 0) / field.length;
    out.push([mod(x, meta.width), mod(y, meta.height), field[0][2], mean(3), mean(4), mean(5)]);
  }
  return out;
}

function drawCrops(W, H, periodX, periodY) {
  if (!cropsNow.length) return;
  const close = view.zoom >= CROP_CLOSE;
  const s = close ? Math.min(34, view.zoom * 0.95) : Math.max(12, Math.min(20, view.zoom * 2.4));
  for (const [x, y, species, growth, food, moisture] of close ? cropsNow : fields()) {
    const [sx, sy] = cellToScreen(x + 0.5, y + 0.5);
    for (const ox of copies(sx - s, 2 * s, periodX, W)) {
      for (const oy of copies(sy - s, 2 * s, periodY, H)) {
        if (!close) {
          // A plate, so the field stands out from the green around it.
          ctx.fillStyle = "rgba(21, 23, 26, 0.72)";
          ctx.beginPath();
          ctx.arc(ox + s, oy + s, s * 0.78, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = moisture < 0.2 ? "#5fb4f0" : food >= 0.05 ? CROP_FOOD[species] || "#f3c64b" : "#8fd45f";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        drawPlant(ox + s, oy + s * (close ? 1.45 : 1.46), close ? s : s * 0.92, growth, food, moisture < 0.2, CROP_FOOD[species] || "#f3c64b");
      }
    }
  }
}

function drawPlant(x, ground, s, growth, food, dry, color) {
  const h = s * (0.28 + 0.67 * growth);
  const green = dry ? "#b9ad62" : "#8fd45f";
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(21, 23, 26, 0.75)";
  ctx.lineWidth = Math.max(2.5, s * 0.2);
  for (const pass of [0, 1]) {
    // First a dark outline, then the plant itself.
    if (pass) {
      ctx.strokeStyle = green;
      ctx.lineWidth = Math.max(1.3, s * 0.1);
    }
    ctx.beginPath();
    ctx.moveTo(x, ground);
    ctx.lineTo(x, ground - h);
    const pairs = growth < 0.33 ? 1 : growth < 0.75 ? 2 : 3;
    for (let i = 1; i <= pairs; i++) {
      const at = ground - (h * i) / (pairs + 0.35);
      const reach = s * 0.26 * (1 - 0.18 * (i - 1));
      const lift = dry ? -s * 0.05 : s * 0.17; // dry leaves hang
      for (const side of [-1, 1]) {
        ctx.moveTo(x, at + s * 0.06);
        ctx.quadraticCurveTo(x + side * reach * 0.7, at, x + side * reach, at - lift);
      }
    }
    ctx.stroke();
  }
  if (food >= 0.05) {
    const r = Math.max(1.6, s * (0.09 + 0.06 * Math.min(1, food)));
    ctx.fillStyle = color;
    ctx.strokeStyle = "rgba(21, 23, 26, 0.75)";
    ctx.lineWidth = 1;
    for (const [dx, dy] of [[0, 0], [-0.24, 0.3], [0.24, 0.3], [-0.14, 0.62], [0.14, 0.62]].slice(0, food >= 0.5 ? 5 : 3)) {
      ctx.beginPath();
      ctx.arc(x + dx * s, ground - h + dy * h, r, 0, Math.PI * 2);
      ctx.fill();
      if (r > 3.5) ctx.stroke();
    }
  }
  if (dry) {
    const [cx, cy, r] = [x + s * 0.38, ground - s * 0.72, s * 0.13];
    ctx.fillStyle = "#5fb4f0";
    ctx.strokeStyle = "rgba(21, 23, 26, 0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 2);
    ctx.quadraticCurveTo(cx + r * 1.5, cy, cx, cy + r);
    ctx.quadraticCurveTo(cx - r * 1.5, cy, cx, cy - r * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// Deer as small animals: grazing with the head down, lying at night, stretched out when running.
// A dead one lies on its side until the meat is gone.
function drawDeer(W, H, periodX, periodY) {
  for (const [id, x, y, doing, size, health] of deerNow) {
    const s = Math.max(9, Math.min(24, view.zoom * 1.3)) * (0.6 + 0.4 * size);
    drawAnimal(id, x, y, s, deerLines(doing), doing === "dead" ? "#b5564a" : "#e2ab72", doing !== "dead" && health < 0.95, W, H, periodX, periodY);
  }
}

// Wolves: grey and lower than deer, with a tail; reddish while they are after prey.
function drawWolves(W, H, periodX, periodY) {
  for (const [id, x, y, doing, health] of wolvesNow) {
    const s = Math.max(9, Math.min(24, view.zoom * 1.3)) * 0.9;
    const color = doing === "dead" ? "#8a4a44" : doing === "coming closer" ? "#ff8f7a" : "#c3cad6";
    drawAnimal(id, x, y, s, wolfLines(doing), color, doing !== "dead" && health < 0.95, W, H, periodX, periodY);
  }
}

function drawAnimal(id, x, y, s, lines, bright, wounded, W, H, periodX, periodY) {
  const [sx, sy] = cellToScreen(x + 0.5, y + 0.5);
  for (const ox of copies(sx - s, 2 * s, periodX, W)) {
    for (const oy of copies(sy - s, 2 * s, periodY, H)) {
      const [cx, cy] = [ox + s, oy + s];
      ctx.lineCap = ctx.lineJoin = "round";
      for (const [color, extra] of [["rgba(21, 23, 26, 0.8)", 2], [bright, 0]]) {
        ctx.strokeStyle = color;
        for (const [width, ...line] of lines) {
          ctx.lineWidth = Math.max(1, width * s) + extra;
          ctx.beginPath();
          line.forEach(([dx, dy], i) => (i ? ctx.lineTo(cx + dx * s, cy + dy * s) : ctx.moveTo(cx + dx * s, cy + dy * s)));
          ctx.stroke();
        }
      }
      if (wounded) {
        ctx.fillStyle = "#e0483a";
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1.5, s * 0.13), 0, Math.PI * 2);
        ctx.fill();
      }
      if (ui.selected?.animal === id) {
        ctx.strokeStyle = "#e0a84a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, s + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}

function wolfLines(doing) {
  const leg = 0.11;
  if (doing === "dead") {
    return [[0.3, [-0.4, 0.35], [0.35, 0.35]], [0.18, [0.4, 0.35], [0.75, 0.45]], [leg, [-0.3, 0.25], [-0.45, -0.15]], [leg, [0.25, 0.25], [0.15, -0.15]], [0.12, [-0.45, 0.35], [-0.9, 0.5]]];
  }
  if (doing === "resting") {
    return [[0.3, [-0.4, 0.4], [0.3, 0.4]], [0.2, [0.35, 0.35], [0.7, 0.4]], [0.12, [-0.45, 0.4], [-0.75, 0.2], [-0.45, 0.1]]];
  }
  const low = doing === "eating" ? 0.45 : 0;
  const reach = doing === "coming closer" || doing === "running away" ? 0.35 : 0.05;
  return [
    [0.28, [-0.42, 0.12], [0.35, 0.05]],
    ...[[-0.45, -1], [-0.3, -0.3], [0.25, 0.3], [0.38, 1]].map(([x, lean]) => [leg, [x, 0.15], [x + lean * reach, 0.65]]),
    [0.2, [0.4, 0], [0.62, -0.12 + low], [0.95, 0 + low]], // neck and snout
    [leg, [0.6, -0.2 + low], [0.55, -0.42 + low]], // ear
    [0.13, [-0.48, 0.08], [-0.95, 0.32]], // tail
  ];
}

// Lines as [width, [x, y], [x, y] ...], for a deer about two units wide around 0, 0.
function deerLines(doing) {
  const leg = 0.1;
  if (doing === "dead") {
    return [[0.36, [-0.35, 0.3], [0.35, 0.3]], [0.15, [0.4, 0.3], [0.8, 0.45]], [leg, [-0.3, 0.2], [-0.5, -0.35]], [leg, [0.25, 0.2], [0.15, -0.35]]];
  }
  if (doing === "resting") {
    return [[0.34, [-0.4, 0.35], [0.3, 0.35]], [0.15, [0.35, 0.3], [0.55, -0.1], [0.8, -0.05]], [leg, [0.55, -0.12], [0.45, -0.35]]];
  }
  const reach = doing === "running" ? 0.35 : 0.04;
  const body = [
    [0.3, [-0.4, 0], [0.35, -0.02]],
    ...[[-0.45, -1], [-0.32, -0.3], [0.28, 0.3], [0.4, 1]].map(([x, lean]) => [leg, [x, 0.05], [x + lean * reach, 0.75]]),
  ];
  if (doing === "grazing") return [...body, [0.14, [0.42, 0], [0.75, 0.5], [0.92, 0.62]], [leg, [0.72, 0.42], [0.86, 0.3]]];
  return [...body, [0.14, [0.42, -0.05], [0.65, -0.55], [0.92, -0.48]], [leg, [0.65, -0.58], [0.5, -0.85]]];
}

// Spears on the ground, and one in the hand of whoever carries it (drawAgents).
function drawSpears(W, H, periodX, periodY) {
  for (const [x, y, kind] of lyingNow) { // a dot: grey for axes, pickaxes and stone, reddish for metal, brown for the rest
    const [px, py] = cellToScreen(x + 0.5, y + 0.5);
    const r = Math.max(2, Math.min(6, view.zoom * 0.25));
    ctx.fillStyle = { axe: "#c9d0e0", pickaxe: "#c9d0e0", stone: "#8c8c88", metal: "#c06a54" }[kind] ?? "#a9794c";
    for (const ox of copies(px - r, 2 * r, periodX, W)) for (const oy of copies(py - r, 2 * r, periodY, H)) {
      ctx.beginPath();
      ctx.arc(ox + r, oy + r, r, 0, 7);
      ctx.fill();
    }
  }
  const s = Math.max(6, Math.min(16, view.zoom * 0.8));
  for (const [x, y] of spearsNow) {
    const [sx, sy] = cellToScreen(x + 0.5, y + 0.5);
    for (const ox of copies(sx - s, 2 * s, periodX, W)) {
      for (const oy of copies(sy - s, 2 * s, periodY, H)) drawSpear(ox + s, oy + s, s, 0.35);
    }
  }
}

function drawSpear(cx, cy, s, angle) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const [color, extra] of [["rgba(21, 23, 26, 0.85)", 2.5], ["#f2e2c8", 0]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.2, s * 0.13) + extra;
    ctx.beginPath();
    ctx.moveTo(-s, 0);
    ctx.lineTo(s, 0);
    ctx.moveTo(s * 0.62, -s * 0.22);
    ctx.lineTo(s, 0);
    ctx.lineTo(s * 0.62, s * 0.22);
    ctx.stroke();
  }
  ctx.restore();
}

// A glow as far as the warmth reaches, and a flame that shrinks as the wood burns down.
function drawCampfires(W, H, periodX, periodY) {
  for (const [x, y] of coldFiresNow) { // only charred wood
    const [sx, sy] = cellToScreen(x + 0.5, y + 0.5);
    const s = Math.max(2, Math.min(8, view.zoom * 0.35));
    ctx.fillStyle = "#3a3433";
    for (const ox of copies(sx - s, 2 * s, periodX, W)) for (const oy of copies(sy - s, 2 * s, periodY, H)) {
      ctx.beginPath();
      ctx.arc(ox + s, oy + s, s, 0, 7);
      ctx.fill();
    }
  }
  for (const [x, y, left] of campfiresNow) {
    const [sx, sy] = cellToScreen(x + 0.5, y + 0.5);
    const reach = Math.max(14, view.zoom * 3.5);
    const s = Math.max(5, Math.min(18, view.zoom * 0.9)) * (0.55 + 0.45 * Math.min(1, left / 400));
    for (const ox of copies(sx - reach, 2 * reach, periodX, W)) {
      for (const oy of copies(sy - reach, 2 * reach, periodY, H)) {
        const cx = ox + reach;
        const cy = oy + reach;
        const flicker = 0.9 + 0.1 * Math.random();
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach * flicker);
        glow.addColorStop(0, "rgba(255, 176, 74, 0.55)");
        glow.addColorStop(1, "rgba(255, 140, 40, 0)");
        ctx.fillStyle = glow;
        ctx.fillRect(ox, oy, 2 * reach, 2 * reach);
        for (const [size, color] of [[1, "#e8622a"], [0.6, "#ffd45e"]]) {
          const h = s * size * flicker;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(cx, cy - h);
          ctx.quadraticCurveTo(cx + h * 0.75, cy, cx, cy + s * 0.45);
          ctx.quadraticCurveTo(cx - h * 0.75, cy, cx, cy - h);
          ctx.fill();
        }
      }
    }
  }
}

// Walls as solid blocks, bridges as planks; both fade as they fall apart.
function drawStructures(W, H, periodX, periodY) {
  const s = Math.max(3, view.zoom);
  for (const [x, y, kind, state] of structuresNow) {
    const [sx, sy] = cellToScreen(x + 0.5, y + 0.5);
    for (const ox of copies(sx - s / 2, s, periodX, W)) {
      for (const oy of copies(sy - s / 2, s, periodY, H)) {
        ctx.globalAlpha = 0.45 + 0.55 * state;
        ctx.fillStyle = kind === 1 ? "#5d3a1e" : "#c79a62";
        ctx.fillRect(ox, oy, s, s);
        if (s >= 6) {
          ctx.fillStyle = kind === 1 ? "#8a5a32" : "#8a6336";
          if (kind === 1) ctx.fillRect(ox + s * 0.18, oy + s * 0.18, s * 0.64, s * 0.64);
          else for (const f of [0.2, 0.5, 0.8]) ctx.fillRect(ox, oy + s * f - 0.5, s, 1);
        }
        ctx.globalAlpha = 1;
      }
    }
  }
}

// A little house: the walls fill up as the shelter is built, and empty as it falls apart.
function drawShelters(W, H, periodX, periodY) {
  const s = Math.max(9, Math.min(26, view.zoom * 1.5));
  for (const [x, y, state] of sheltersNow) {
    const [sx, sy] = cellToScreen(x + 0.5, y + 0.5);
    for (const ox of copies(sx - s, 2 * s, periodX, W)) {
      for (const oy of copies(sy - s, 2 * s, periodY, H)) {
        const cx = ox + s;
        const cy = oy + s;
        const house = () => {
          ctx.beginPath();
          ctx.moveTo(cx - s * 0.5, cy + s * 0.45);
          ctx.lineTo(cx - s * 0.5, cy - s * 0.1);
          ctx.lineTo(cx, cy - s * 0.6);
          ctx.lineTo(cx + s * 0.5, cy - s * 0.1);
          ctx.lineTo(cx + s * 0.5, cy + s * 0.45);
          ctx.closePath();
        };
        house();
        ctx.fillStyle = "rgba(21, 23, 26, 0.55)";
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.fillStyle = "#b9824a";
        ctx.fillRect(cx - s, cy + s * 0.45 - s * 1.05 * state, 2 * s, s * 1.05 * state);
        ctx.restore();
        house();
        ctx.strokeStyle = "#f2e2c8";
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }
  }
}

// The places the selected being knows, as small flags with their names.
function drawPlaces(W, H, periodX, periodY) {
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  for (const p of placesNow) {
    const [sx, sy] = cellToScreen(p.x + 0.5, p.y + 0.5);
    for (const x of copies(sx, 1, periodX, W)) {
      for (const y of copies(sy, 1, periodY, H)) {
        ctx.strokeStyle = "#f2e2c8";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - 22);
        ctx.stroke();
        const w = ctx.measureText(p.name).width + 10;
        ctx.fillStyle = "rgba(242, 226, 200, 0.92)";
        ctx.fillRect(x, y - 38, w, 17);
        ctx.fillStyle = "#15171a";
        ctx.fillText(p.name, x + 5, y - 25);
      }
    }
  }
}

function drawAgents(W, H, periodX, periodY) {
  if (!agentsNow.length) return;
  const r = Math.max(3.5, Math.min(10, view.zoom * 0.45));
  const now = performance.now();
  while (bubbles.length && bubbles[0].until < now) bubbles.shift();
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  for (const a of agentsNow) {
    const [sx, sy] = cellToScreen(a.x + 0.5, a.y + 0.5);
    const bubble = [...bubbles].reverse().find((b) => b.id === a.id);
    for (const ox of copies(sx - r, 2 * r, periodX, W)) {
      for (const oy of copies(sy - r, 2 * r, periodY, H)) {
        const cx = ox + r;
        const cy = oy + r;
        if (a.spear && a.alive) drawSpear(cx - r, cy - r * 0.3, r * 1.5, -Math.PI / 2);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        // Fill: the lineage (descendants share their founder's colour). Ring: what it is doing.
        ctx.fillStyle = a.alive ? lineageColor(a.lineage) : AGENT_COLORS.dead;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = a.alive ? AGENT_COLORS[a.state] || "#fff" : "#15171a";
        ctx.stroke();
        if (a.human) {
          // The avatar: a diamond around the dot, so you find yourself again.
          ctx.strokeStyle = "#f7f3ea";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy - r - 7);
          ctx.lineTo(cx + r + 7, cy);
          ctx.lineTo(cx, cy + r + 7);
          ctx.lineTo(cx - r - 7, cy);
          ctx.closePath();
          ctx.stroke();
        }
        if (a.id === ui.selectedAgent) {
          ctx.beginPath();
          ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
          ctx.strokeStyle = "#e0a84a";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        if (!a.alive) {
          ctx.strokeStyle = "#15171a";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cx - r * 0.6, cy - r * 0.6);
          ctx.lineTo(cx + r * 0.6, cy + r * 0.6);
          ctx.moveTo(cx + r * 0.6, cy - r * 0.6);
          ctx.lineTo(cx - r * 0.6, cy + r * 0.6);
          ctx.stroke();
        }
        if (view.zoom >= 3) {
          ctx.fillStyle = "#e4e2dc";
          ctx.fillText(a.id, cx + r + 3, cy + 4);
        }
        if (bubble) drawBubble(cx, cy - r - 6, bubble.text);
      }
    }
  }
}

function lineageColor(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${(h * 137) % 360}, 70%, 60%)`;
}

function drawBubble(x, y, text) {
  const t = text.length > 60 ? text.slice(0, 57) + "…" : text;
  const w = ctx.measureText(t).width + 12;
  const h = 20;
  ctx.fillStyle = "rgba(21, 23, 26, 0.9)";
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h, w, h, 5);
  ctx.fill();
  ctx.fillStyle = "#f2efe6";
  ctx.fillText(t, x - w / 2 + 6, y - 6);
}

function agentDistance(a, sx, sy) {
  const [cx, cy] = screenToCell(sx, sy);
  return Math.hypot(wrapDelta(a.x + 0.5 - cx, meta.width), wrapDelta(a.y + 0.5 - cy, meta.height));
}

function agentAt(sx, sy) {
  if (!meta) return null;
  const [cx, cy] = screenToCell(sx, sy);
  let best = null;
  let bestD = Math.max(1.5, 10 / view.zoom);
  for (const a of agentsNow) {
    const dx = ((a.x + 0.5 - cx) % meta.width + meta.width * 1.5) % meta.width - meta.width / 2;
    const dy = ((a.y + 0.5 - cy) % meta.height + meta.height * 1.5) % meta.height - meta.height / 2;
    const d = Math.hypot(dx, dy);
    if (d < bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

function selectAgent(id) {
  if (id !== ui.selectedAgent) placesNow = [];
  ui.selectedAgent = id;
  $("being-panel").hidden = false;
  send({ type: "agent", id });
  clearInterval(agentPoll);
  agentPoll = setInterval(() => ui.selectedAgent && send({ type: "agent", id: ui.selectedAgent }), 1000);
  renderBeings();
  draw();
}

function renderBeings() {
  const list = $("beings");
  if (!agentsNow.length) {
    list.replaceChildren(el("li", "no beings"));
    return;
  }
  list.replaceChildren(
    ...agentsNow.map((a) => {
      const li = document.createElement("li");
      if (a.id === ui.selectedAgent) li.className = "selected";
      const bar = el("span", "");
      bar.className = "bar";
      const fill = el("span", "");
      fill.style.width = `${Math.max(0, Math.min(100, a.energy / 30))}%`;
      bar.append(fill);
      const state = el("span", a.alive ? a.action ? `${a.state} · ${a.action}` : a.state : "dead");
      state.className = "state";
      const name = el("span", a.id);
      name.style.color = a.alive ? lineageColor(a.lineage) : "";
      if (a.generation) name.title = `generation ${a.generation}`;
      li.append(name, bar, state);
      li.title = `${a.energy} energy`;
      li.addEventListener("click", () => {
        view.cx = a.x + 0.5;
        view.cy = a.y + 0.5;
        selectAgent(a.id);
        requestView();
      });
      return li;
    }),
  );
}

function showAgent(m) {
  if (m.id !== ui.selectedAgent) return;
  if (m.missing) {
    $("being-panel").hidden = true;
    ui.selectedAgent = null;
    return;
  }
  $("being-id").textContent = m.id;
  const rows = [
    ["State", m.alive ? m.state : `dead (${m.cause})`],
    ["Energy", m.energy.toLocaleString("en-GB")],
    ["Carrying", m.carrying.length ? m.carrying.map((c) => `${c.food} ${c.kind}`).join(", ") : "nothing"],
    ["Doing", m.action ? `${m.action.action}${m.action.target ? " " + m.action.target : ""}${m.action.give ? `: ${m.action.give} for ${m.action.want}` : ""}${m.action.what ? `: ${m.action.what}` : ""}${m.action.text ? ` "${m.action.text}"` : ""}` : "–"],
    ["Position", `${m.x}, ${m.y}`],
    ["Age", `${m.age_ticks.toLocaleString("en-GB")} ticks (${m.looks})`],
    ["Looks", m.figure || "–"],
    ...(m.too_young_for?.length ? [["Too young to", m.too_young_for.join(", ")]] : []),
    ["Sight and speed now", `${Math.floor(m.now.sight)} steps, ${m.now.speed} per tick`],
    ["Thoughts", `${m.stats.calls} (${m.stats.tokens.toLocaleString("en-GB")} tokens)`],
    ["Generation", `${m.generation} (lineage ${m.lineage})`],
    ["Parents", m.parents.length ? m.parents.join(", ") : "none (founder)"],
    ["Children", m.children.length ? m.children.join(", ") : "none"],
    ["Genome", Object.entries(m.genome).map(([k, v]) => `${k} ${v}`).join(", ") || "–"],
    ["Skills", Object.entries(m.skills).map(([k, v]) => `${k} ${v}`).join(", ") || "none yet"],
    ["Wood", m.wood || "none"],
    ["Spears", m.spears || "none"],
    ["Axe", m.axe ? `good for ${m.axe} trees` : "none"],
    ["Pickaxe", m.pickaxe ? `good for ${m.pickaxe} strokes` : "none"],
    ["Metal", m.metal || "none"],
    ["Stone", m.stone || "none"],
    ["Water", m.water || "none"],
    ["Seeds", Object.entries(m.seeds).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ") || "none"],
    ["Food eaten", m.stats.food_eaten],
  ];
  $("being-stats").replaceChildren(...rows.flatMap(([k, v]) => [el("dt", k), el("dd", String(v))]));
  $("being-thought").textContent = m.thought || "–";
  placesNow = m.places;
  $("being-bonds").replaceChildren(...(m.bonds.length ? m.bonds.map(bondLine) : [el("li", "none yet")]));
  $("being-places").replaceChildren(...(m.places.length ? m.places.map(placeLine) : [el("li", "none yet")]));
  $("being-notes").replaceChildren(...(m.notebook.length ? m.notebook.slice().reverse().map((n) => `${n.text} (day ${n.day})`) : ["nothing written yet"]).map((t) => el("li", t)));
  $("being-memory").replaceChildren(...m.memory.slice().reverse().map((t) => el("li", t)));
  $("being-prompt").textContent = m.last_prompt ? `${m.last_prompt}\n\nreply: ${m.last_reply}` : "no thought yet";
}

function bondLine(b) {
  const li = el("li", "");
  const name = el("button", b.id);
  name.title = `Select ${b.id}`;
  name.addEventListener("click", () => selectAgent(b.id));
  li.append(name, ` ${b.history}`);
  return li;
}

function placeLine(p) {
  const li = el("li", "");
  const go = el("button", p.name);
  go.title = "Centre the map here";
  go.addEventListener("click", () => {
    view.cx = p.x + 0.5;
    view.cy = p.y + 0.5;
    draw();
    requestView();
  });
  li.append(go, p.from ? ` (told by ${p.from})` : "");
  return li;
}

function showMinds(m) {
  if (!m) return;
  $("m-model").textContent = m.model;
  $("m-thinking").textContent = m.thinking;
  $("m-calls").textContent = `${m.calls} (${m.tokens.toLocaleString("en-GB")} tokens)`;
  $("m-seconds").textContent = m.avg_seconds ? `${m.avg_seconds} s` : "–";
  $("m-error").textContent = m.model === "online" ? "" : m.last_error;
}

// ---------- you, in the world ----------

let me = null; // your avatar's state, or null
let happenedSeen = ""; // the last thing that happened to you, as already shown
let avatarPoll = null;
const talkLines = []; // {who, text} speech, or {event}

function showAvatar(m) {
  $("avatar-problem").textContent = m.problem ? m.problem[0].toUpperCase() + m.problem.slice(1) + "." : "";
  const was = me;
  me = m.here ? m : null;
  $("avatar-enter").hidden = !!me;
  $("avatar-in").hidden = !me;
  $("tool-walk").hidden = !me;
  $("talk").hidden = !me;
  if (!me) {
    clearInterval(avatarPoll);
    avatarPoll = null;
    talkLines.length = 0;
    happenedSeen = "";
    if (ui.tool === "walk") setTool("inspect");
    return;
  }
  if (!was) {
    setTool("walk");
    avatarPoll = setInterval(() => send({ type: "avatar_state" }), 700);
    happenedSeen = me.happened.join("|");
  }
  $("talk-title").textContent = me.near.length ? `${me.id} · ${me.near.join(", ")} can hear you` : `${me.id} · nobody is near enough to hear you`;
  showHappened();
  renderTalkActions();
}

// What happened to you that isn't speech: gifts, attacks, arriving, things you took.
function showHappened() {
  const now = me.happened.join("|");
  if (now === happenedSeen) return;
  const old = happenedSeen.split("|");
  const from = me.happened.lastIndexOf(old[old.length - 1]) + 1;
  for (const line of me.happened.slice(from)) {
    const text = line.replace(/^t\d+: /, "");
    if (/^you say "|says "|^you arrive at there/.test(text)) continue;
    talkLines.push({ event: text });
    if (/attacks you|gives you|offers you|steal|gone|wants to have/.test(text)) $("talk").classList.add("new");
  }
  happenedSeen = now;
  renderTalk();
}

function hearSomething(ev) {
  talkLines.push({ who: ev.agent, text: ev.text });
  $("talk").classList.add("new");
  if (ev.to.includes(me.id)) $("talk-body").hidden = false; // spoken to: open up
  renderTalk();
}

function renderTalk() {
  const list = $("talk-lines");
  talkLines.splice(0, talkLines.length - 60);
  list.replaceChildren(
    ...talkLines.map((l) => {
      const li = el("li", "");
      if (l.event) {
        li.className = "event";
        li.textContent = l.event;
      } else {
        const who = el("b", `${l.who}: `);
        const a = agentsNow.find((x) => x.id === l.who);
        if (a) who.style.color = lineageColor(a.lineage);
        if (l.mine) li.className = "mine";
        li.append(who, l.text);
      }
      return li;
    }),
  );
  list.scrollTop = list.scrollHeight;
}

function renderTalkActions() {
  const to = ui.selectedAgent && ui.selectedAgent !== me.id ? ui.selectedAgent : me.nearest;
  const buttons = me.offers.map((o) => [`Accept: ${o.give} for your ${o.want} (${o.from})`, { do: "accept", from: o.from }]);
  for (const what of ["food", "wood", "water"]) buttons.push([`Take ${what}`, { do: "take", what }]);
  if (me.carrying.includes("water")) buttons.push(["Pour water", { do: "pour" }]);
  if (to) for (const what of me.carrying) buttons.push([`Give ${what} to ${to}`, { do: "give", to, what }]);
  const key = JSON.stringify(buttons);
  if ($("talk-actions").dataset.key === key) return; // don't replace a button that is being clicked
  $("talk-actions").dataset.key = key;
  $("talk-actions").replaceChildren(
    ...buttons.map(([label, msg]) => {
      const b = el("button", label);
      b.addEventListener("click", () => send({ type: "avatar", ...msg }));
      return b;
    }),
  );
}

function enterWorld() {
  const name = $("avatar-name").value.trim();
  const near = agentsNow.find((a) => a.id === ui.selectedAgent);
  send({ type: "avatar", do: "enter", name, x: Math.floor(near ? near.x + 2 : view.cx), y: Math.floor(near ? near.y : view.cy) });
}

$("avatar-go").addEventListener("click", enterWorld);
$("avatar-name").addEventListener("keydown", (e) => e.key === "Enter" && enterWorld());
$("avatar-leave").addEventListener("click", () => send({ type: "avatar", do: "leave" }));
$("avatar-find").addEventListener("click", () => {
  const a = agentsNow.find((x) => x.human);
  if (!a) return;
  view.cx = a.x + 0.5;
  view.cy = a.y + 0.5;
  draw();
  requestView();
});
$("talk-fold").addEventListener("click", () => {
  $("talk-body").hidden = !$("talk-body").hidden;
  $("talk").classList.remove("new");
});
$("talk").addEventListener("pointerdown", () => $("talk").classList.remove("new"));
$("talk-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("talk-text").value.trim();
  if (!text || !me) return;
  send({ type: "avatar", do: "say", text });
  talkLines.push({ who: me.id, text, mine: true });
  $("talk-text").value = "";
  renderTalk();
});

// ---------- chat ----------

const CHAT_LINES = 100;
const chatLog = []; // "said" events, oldest first
let chatStale = false;

function renderChat() {
  chatStale = false;
  const list = $("chat");
  chatLog.splice(0, chatLog.length - CHAT_LINES);
  if (!chatLog.length) {
    list.replaceChildren(el("li", "nobody has spoken yet"));
    list.firstChild.className = "muted";
    return;
  }
  // Follow the newest line, unless the reader has scrolled up.
  const top = list.scrollTop;
  const follow = list.scrollHeight - top - list.clientHeight < 24;
  list.replaceChildren(...chatLog.map(chatLine));
  list.scrollTop = follow ? list.scrollHeight : top;
}

function chatLine(ev) {
  const li = el("li", "");
  const head = el("div", "");
  head.className = "who";
  head.append(beingName(ev.agent), " → ");
  if (ev.to.length) ev.to.forEach((id, i) => head.append(i ? ", " : "", beingName(id)));
  else head.append(ev.heard_by.length ? "everyone near" : "nobody near");
  const tick = el("span", `t ${ev.tick}`);
  tick.className = "tick";
  head.append(tick);

  const text = el("button", ev.text);
  text.className = "line";
  text.title = "Centre the map here";
  text.addEventListener("click", () => {
    view.cx = ev.x + 0.5;
    view.cy = ev.y + 0.5;
    draw();
    requestView();
  });
  li.append(head, text);

  const others = ev.heard_by.filter((id) => !ev.to.includes(id));
  const missed = ev.to.filter((id) => !ev.heard_by.includes(id));
  const notes = [];
  if (missed.length) notes.push(`${missed.join(", ")} didn't hear it`);
  if (others.length) notes.push(`${ev.to.length ? "also heard" : "heard"} by ${others.join(", ")}`);
  if (notes.length) {
    const note = el("div", notes.join(" · "));
    note.className = "heard";
    li.append(note);
  }
  return li;
}

function beingName(id) {
  const b = el("button", id);
  b.className = "name";
  b.title = `Select ${id}`;
  const a = agentsNow.find((x) => x.id === id);
  if (a?.alive) b.style.color = lineageColor(a.lineage);
  b.addEventListener("click", () => selectAgent(id));
  return b;
}

// ---------- chronicle ----------

let chronicleCount = -1;

function showChronicleStatus(c) {
  if (!c) return;
  $("chronicle-status").textContent = c.writing ? "writing a report…" : c.error || "written when you ask for one";
  if (c.reports !== chronicleCount) {
    chronicleCount = c.reports;
    send({ type: "chronicle" });
  }
}

function showChronicle(reports) {
  if (!reports.length) {
    $("chronicle").replaceChildren(el("p", "No report yet."));
    $("chronicle").firstChild.className = "muted small";
    return;
  }
  $("chronicle").replaceChildren(
    ...reports.slice().reverse().map((r, i) => {
      const d = document.createElement("details");
      d.open = i === 0;
      d.append(el("summary", `Day ${r.day} · ticks ${r.from_tick}–${r.to_tick}`));
      const pre = el("pre", r.text);
      pre.className = "report";
      d.append(pre);
      return d;
    }),
  );
}

$("chronicle-now").addEventListener("click", () => send({ type: "chronicle_now" }));

// ---------- tuning ----------

const SLIDER_STEPS = 1000;
const paramInputs = new Map(); // "section.key" -> {input, value, spec}

function sliderToValue(spec, pos) {
  const t = pos / SLIDER_STEPS;
  const v = spec.log ? spec.min * Math.pow(spec.max / spec.min, t) : spec.min + (spec.max - spec.min) * t;
  return spec.integer ? Math.round(v) : v;
}

function valueToSlider(spec, v) {
  const t = spec.log ? Math.log(v / spec.min) / Math.log(spec.max / spec.min) : (v - spec.min) / (spec.max - spec.min);
  return Math.round(Math.min(1, Math.max(0, t)) * SLIDER_STEPS);
}

function formatParam(v) {
  if (Number.isInteger(v)) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && a < 0.001) return v.toExponential(2);
  return String(Number(v.toPrecision(3)));
}

const pending = new Map();
let pendingTimer = null;
function sendParam(spec, value) {
  pending.set(`${spec.section}.${spec.key}`, { type: "set_param", section: spec.section, key: spec.key, value });
  if (pendingTimer) return;
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    for (const msg of pending.values()) send(msg);
    pending.clear();
  }, 80);
}

function showParams(msg) {
  if (!paramInputs.size) buildParams(msg);
  for (const spec of msg.params) {
    const entry = paramInputs.get(`${spec.section}.${spec.key}`);
    if (!entry) continue;
    if (spec.choices) {
      entry.input.value = spec.value;
      continue;
    }
    entry.value.textContent = formatParam(spec.value);
    if (document.activeElement !== entry.input) entry.input.value = valueToSlider(spec, spec.value);
  }
}

function buildParams(msg) {
  const root = $("tuning");
  root.replaceChildren();
  const groups = {};
  for (const [section, label] of Object.entries(msg.sections)) {
    const details = document.createElement("details");
    if (section === "climate") details.open = true;
    details.append(el("summary", label));
    groups[section] = details;
    root.append(details);
  }
  for (const spec of msg.params) {
    const row = document.createElement("div");
    row.className = "param";
    const head = document.createElement("div");
    head.className = "head";
    const value = el("span", formatParam(spec.value));
    value.className = "value";
    head.append(el("span", spec.label), value);
    if (spec.choices) {
      const select = document.createElement("select");
      select.append(...spec.choices.map((name, i) => new Option(name, i)));
      select.value = spec.value;
      select.addEventListener("change", () => sendParam(spec, Number(select.value)));
      row.append(el("div", spec.label), select);
      groups[spec.section].append(row);
      paramInputs.set(`${spec.section}.${spec.key}`, { input: select, spec });
      continue;
    }
    const input = document.createElement("input");
    input.type = "range";
    input.min = 0;
    input.max = SLIDER_STEPS;
    input.value = valueToSlider(spec, spec.value);
    input.addEventListener("input", () => {
      const v = sliderToValue(spec, Number(input.value));
      value.textContent = formatParam(v);
      sendParam(spec, v);
    });
    row.append(head, input);
    groups[spec.section].append(row);
    paramInputs.set(`${spec.section}.${spec.key}`, { input, value, spec });
  }
}

$("params-default").addEventListener("click", () => send({ type: "default_params" }));
$("params-save").addEventListener("click", () => send({ type: "save_params" }));

// ---------- events ----------

const FLASH_MS = 1500;
const EVENT_LABELS = {
  lightning: "Lightning", ignite: "Fire set", pour: "Water poured",
  said: "", died: "", attempt: "", ate: "", born: "", offered: "", struck: "", lightning_hit: "", caught_fire: "", fire_out: "", gave: "", offer: "", traded: "", stole: "", attack: "", planted: "", built: "", campfire: "", spark: "Spark from a campfire", raised: "", hunted: "", called: "", stalked: "", bitten: "", wolf_died: "", made: "", grazed: "", deer_died: "", took_down: "", dug: "", watered: "", fished: "", wrote: "", read: "", named: "", entered: "", left: "", looted: "", chronicle: "",
};
const FLASH_KINDS = new Set(["lightning", "ignite", "pour", "died", "born", "struck", "lightning_hit", "caught_fire", "attack", "stole", "traded", "spark", "hunted", "bitten"]);

function eventText(ev) {
  if (ev.kind === "said") return `${ev.agent}: "${ev.text}"`;
  if (ev.kind === "called") return `${ev.agent} calls for help: ${ev.text}`;
  if (ev.kind === "died") return `${ev.agent} died (${ev.cause}), lived ${ev.lived_days} days`;
  if (ev.kind === "attempt") return `${ev.agent} tried: ${ev.text}`;
  if (ev.kind === "ate") return `${ev.agent} ate ${ev.amount} ${ev.what}${ev.sick ? " and got sick" : ""}`;
  if (ev.kind === "born") return `${ev.agent} born to ${ev.parents.join(" and ")} (gen ${ev.generation})`;
  if (ev.kind === "offered") return `${ev.agent} wants a child with ${ev.partner}`;
  if (ev.kind === "struck") return `${ev.agent} struck from the sky`;
  if (ev.kind === "caught_fire") return `${ev.agent} caught fire from ${ev.why}${ev.screams ? " and runs around screaming" : ""}`;
  if (ev.kind === "fire_out") return `The fire on ${ev.agent} is out: ${ev.by}`;
  if (ev.kind === "lightning_hit") return `Lightning struck ${ev.agent}: ${ev.lost} energy lost`;
  if (ev.kind === "gave") return `${ev.agent} gave ${ev.amount} ${ev.what} to ${ev.to}`;
  if (ev.kind === "made") return `${ev.agent} made a ${ev.what}`;
  if (ev.kind === "attack" && ev.thrown) return `${ev.agent} threw a spear at ${ev.to} from ${ev.thrown} steps${ev.landed ? "" : " and missed"}`;
  if (ev.kind === "attack") return ev.landed ? `${ev.agent} attacked ${ev.to}` : `${ev.agent} attacked ${ev.to} and missed`;
  if (ev.kind === "planted") return `${ev.agent} planted ${ev.seeds} ${ev.what.replace("_", " ")} seeds, ${ev.came_up} came up`;
  if (ev.kind === "built") return `${ev.agent} ${ev.new ? "started" : "worked on"} a shelter (${Math.round(ev.state * 100)}%)`;
  if (ev.kind === "crossed_out") return `${ev.agent} crossed out: ${ev.text}`;
  if (ev.kind === "wrote") return `${ev.agent} wrote down: ${ev.text}`;
  if (ev.kind === "read") return `${ev.agent} read its notebook${ev.about ? ` about ${ev.about}` : ""}`;
  if (ev.kind === "named") return `${ev.agent}: ${ev.text}`;
  if (ev.kind === "offer") return `${ev.agent} offers ${ev.to} ${ev.give} for ${ev.want}`;
  if (ev.kind === "traded") return `${ev.agent} and ${ev.to} traded: ${ev.give} for ${ev.get}`;
  if (ev.kind === "stole") return ev.landed ? `${ev.agent} stole ${ev.what} from ${ev.of}` : `${ev.agent} was caught stealing from ${ev.of}`;
  if (ev.kind === "dug") return `${ev.agent} dug ${ev.cells} steps ${ev.dir} (${ev.depth} deep)`;
  if (ev.kind === "watered") return `${ev.agent} poured water${ev.crops ? ` on ${ev.crops} crops` : ""}${ev.fires ? ` and put out ${ev.fires} burning cells` : ""}`;
  if (ev.kind === "raised") return `${ev.agent} built a ${ev.what}, ${ev.cells} steps ${ev.dir}`;
  if (ev.kind === "took_down") return `${ev.agent} took apart a piece of a ${ev.what}`;
  if (ev.kind === "fished") return ev.amount ? `${ev.agent} caught ${ev.amount} fish` : `${ev.agent} fished and caught nothing`;
  if (ev.kind === "hunted" && ev.thrown && !ev.killed) return `${ev.agent} threw a spear at ${ev.animal} from ${ev.thrown} steps and ${ev.landed ? "hit" : "missed"}`;
  if (ev.kind === "hunted") return `${ev.agent} ${ev.killed ? "killed" : ev.landed ? "wounded" : "struck at"} ${ev.animal}${ev.landed ? "" : " and missed"}`;
  if (ev.kind === "stalked") return `${ev.wolves > 1 ? `${ev.wolves} Snarls are` : "A Snarl is"} after ${ev.agent}`;
  if (ev.kind === "bitten") return ev.landed ? `${ev.wolf} bit ${ev.agent}` : `${ev.wolf} snapped at ${ev.agent}`;
  if (ev.kind === "wolf_died") return `${ev.wolf} died (${ev.cause})`;
  if (ev.kind === "grazed") return `${ev.deer} is eating crops`;
  if (ev.kind === "deer_died") return `${ev.deer} died (${ev.cause})`;
  if (ev.kind === "campfire") return `${ev.agent} ${ev.again ? "lit a cold campfire again" : ev.new ? "lit a campfire" : "put wood on a campfire"}`;
  if (ev.kind === "rained_out") return "The rain put out a campfire";
  if (ev.kind === "entered") return `${ev.agent} (you) entered the world`;
  if (ev.kind === "left") return `${ev.agent} (you) left the world`;
  if (ev.kind === "looted") return `${ev.agent} took ${ev.amount} ${ev.what} from the body of ${ev.of}`;
  if (ev.kind === "chronicle") return `Chronicle report, ticks ${ev.from_tick}–${ev.to_tick}`;
  return `${EVENT_LABELS[ev.kind]} at ${ev.x}, ${ev.y}`;
}
const eventLog = [];

function addEvents(events) {
  const now = performance.now();
  for (const ev of events) {
    if (!(ev.kind in EVENT_LABELS)) continue;
    eventLog.unshift(ev);
    if (FLASH_KINDS.has(ev.kind)) flashes.push({ x: ev.x, y: ev.y, until: now + FLASH_MS });
    if (ev.kind === "said") {
      bubbles.push({ id: ev.agent, text: ev.text, until: now + BUBBLE_MS });
      chatLog.push(ev);
      chatStale = true;
      if (me && ev.agent !== me.id && ev.heard_by.includes(me.id)) hearSomething(ev);
    }
  }
  eventLog.length = Math.min(eventLog.length, 30);
  renderEvents();
  animateFlashes();
}

let flashLoop = false;
function animateFlashes() {
  if (flashLoop) return;
  flashLoop = true;
  const loop = () => {
    const now = performance.now();
    while (flashes.length && flashes[0].until < now) flashes.shift();
    draw();
    if (flashes.length) requestAnimationFrame(loop);
    else flashLoop = false;
  };
  requestAnimationFrame(loop);
}

function renderEvents() {
  if (!eventLog.length) return;
  $("events").replaceChildren(
    ...eventLog.map((ev) => {
      const li = el("li", "");
      const go = el("button", eventText(ev));
      go.title = "Centre the map here";
      go.addEventListener("click", () => {
        if (ev.x == null) return;
        view.cx = ev.x + 0.5;
        view.cy = ev.y + 0.5;
        draw();
        requestView();
      });
      li.append(go, el("span", `t ${ev.tick}`));
      li.lastChild.className = "tick";
      return li;
    }),
  );
}

// Wind direction: radians, 0 = blowing east, pi/2 = blowing south (y grows downwards).
function compass(rad) {
  const names = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
  return `towards ${names[Math.round(rad / (Math.PI / 4)) % 8]}`;
}

// ---------- helpers ----------

function el(tag, text) {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}

function hexToRGB(h) {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function buildRamp() {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let j = 0;
    while (j < RAMP.length - 2 && t > RAMP[j + 1][0]) j++;
    const [t0, c0] = RAMP[j];
    const [t1, c1] = RAMP[j + 1];
    const f = (t - t0) / (t1 - t0);
    for (let k = 0; k < 3; k++) lut[i * 3 + k] = Math.round(c0[k] + (c1[k] - c0[k]) * f);
  }
  return lut;
}

resize();
connect();

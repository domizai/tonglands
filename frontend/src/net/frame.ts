/** Decodes what the server sends: see src/tonglands/protocol.py. */

import type { Being, Happening, Status } from "./link";

export interface Layer {
  name: string;
  offset: number;
  length: number;
  bits?: number;
  max?: number;
}

export interface Header {
  x: number;
  y: number;
  w: number;
  h: number;
  cols: number;
  rows: number;
  layers: Layer[];
  agents?: Being[];
  status?: Status;
  events?: Happening[];
  /** What will be said at the next tick, while the world still waits for others to think; not from older versions. */
  words?: Happening[];
  // What was made, everywhere in the world: x, y, and then
  /** How wet: 0 dry to 1 soaked, when it goes out. */
  campfires?: [number, number, ticks: number, ...wet: number[]][];
  /** Put out by the rain, with wood left. */
  cold_fires?: [number, number, ticks: number, ...wet: number[]][];
  shelters?: [number, number, state: number][];
  /** How much of it is to be seen, 0 to 1, and what it looks like: round or rect, stone or clay, straw, wood or stone, and what it is painted in. */
  houses?: [number, number, state: number, form: "round" | "rect", walls: "stone" | "clay", roof: "straw" | "wood" | "stone", paint: [hue: number, light: number] | null][];
  structures?: [number, number, kind: number, state: number][];
  spears?: [number, number][];
  /** Rowboats on the water, and who sits in each. Not from older versions. */
  boats?: [id: string, x: number, y: number, state: number, rower: string | null][];
  /** What the dead have left, and metal: "axe", "berries", "grain seeds" and so on, and how much. */
  lying?: [number, number, kind: string, amount: number][];
  // The animals, the dead ones too, with what they died of and what is left of them
  deer?: [id: string, x: number, y: number, doing: string, size: number, health: number, food: number, remains?: string[]][];
  /** `bit`: its last bite, for the living, and where its prey was then; not from older versions. */
  wolves?: [id: string, x: number, y: number, doing: string, health: number, remains?: string[], bit?: [tick: number, landed: boolean, x: number, y: number]][];
  /** Something huge on its way through, or what is left of it. `strike`, `roared`: the last time, in ticks. */
  monsters?: { id: string; x: number; y: number; doing: string; health: number; strike?: { how: "slam" | "fists" | "claws"; tick: number; at: [number, number] }; roared?: number; dead?: boolean; remains?: string[] }[];
  crops?: [number, number, species: number, growth: number, food: number, moisture: number][];
}

export interface Frame {
  header: Header;
  /** Bytes as sent; the 16-bit layers as real numbers. */
  layers: Record<string, Uint8Array | Float32Array>;
}

export function decodeFrame(buffer: ArrayBuffer): Frame {
  const length = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as Header;
  const layers: Frame["layers"] = {};
  for (const l of header.layers) {
    const start = 4 + length + l.offset;
    if (l.bits === 16) {
      // Copied, because 16-bit numbers may not start at an odd byte.
      const raw = new Uint16Array(buffer.slice(start, start + l.length));
      const scale = (l.max ?? 1) / 65535;
      layers[l.name] = Float32Array.from(raw, (v) => v * scale);
    } else {
      layers[l.name] = new Uint8Array(buffer, start, l.length);
    }
  }
  return { header, layers };
}

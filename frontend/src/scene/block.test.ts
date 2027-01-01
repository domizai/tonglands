import { expect, test } from "vitest";
import type { Frame } from "../net/frame";
import { Block, type Sides } from "./block";

const N = 16;
const frame = (change: (l: Record<string, Uint8Array | Float32Array>) => void = () => {}): Frame => {
  const layers: Frame["layers"] = {};
  for (const k of ["surface", "veg", "growth", "food", "moisture"]) layers[k] = new Uint8Array(N * N).fill(1);
  layers.elev16 = new Float32Array(N * N).fill(30);
  layers.water16 = new Float32Array(N * N);
  change(layers);
  return { header: { x: 0, y: 0, w: N, h: N, cols: N, rows: N, layers: [] }, layers };
};
const block = (change?: Parameters<typeof frame>[0], before?: Block) => new Block(frame(change), {} as Sides, before);

test("only what looks different is drawn anew", () => {
  const old = block();
  expect(block(undefined, old).changes(old)).toEqual({ land: false, plants: false });
  expect(block((l) => void (l.growth[5] = 10), old).changes(old)).toEqual({ land: false, plants: false });
  expect(block((l) => void (l.growth[5] = 40), old).changes(old)).toEqual({ land: false, plants: true });
  expect(block((l) => void (l.water16[5] = 0.5), old).changes(old)).toEqual({ land: true, plants: true });
  expect(block((l) => void (l.elev16[5] = 29), old).changes(old).land).toBe(true);
});

test("a shore doesn't flicker, and a ditch doesn't lift the world", () => {
  const dry = block((l) => void (l.water16[0] = 0.05));
  const wet = block((l) => void (l.water16[0] = 0.07), dry);
  const less = block((l) => void (l.water16[0] = 0.05), wet);
  expect([dry.wet(0, 0), wet.wet(0, 0), less.wet(0, 0)]).toEqual([false, true, true]);
  const dug = block((l) => void (l.elev16[0] = 28), dry);
  expect(dug.ground(5, 5)).toBe(dry.ground(5, 5));
});

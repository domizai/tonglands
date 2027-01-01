import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { decodeFrame } from "./frame";

const sample = () => {
  const b = readFileSync("public/samples/valley.bin");
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

test("a frame from the server is read with fine heights", () => {
  const { header, layers } = decodeFrame(sample());
  expect([header.cols, header.rows]).toEqual([40, 40]);
  expect(layers.veg).toBeInstanceOf(Uint8Array);
  expect(layers.elev16).toBeInstanceOf(Float32Array);
  for (const l of Object.values(layers)) expect(l.length).toBe(1600);
  expect(new Set(layers.elev16).size).toBeGreaterThan(1000); // no steps
  expect(Math.max(...layers.elev16)).toBeLessThan(64);
});

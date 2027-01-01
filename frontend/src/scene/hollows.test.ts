import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { decodeFrame } from "../net/frame";
import { Block, type Sides, Veg } from "./block";
import { finely, skies } from "./hollows";
import { finish } from "./work";

const read = (name: string) => readFileSync(`public/samples/${name}`);
const valley = () => {
  const file = read("valley.bin");
  return new Block(decodeFrame(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), JSON.parse(read("valley.json").toString()) as Sides);
};
/** The same piece, but flat and bare, with some cells of a height of their own and some trees. */
const made = (high: (x: number, y: number) => number, trees: [number, number][] = [], leaves = 255) => {
  const b = valley();
  const n = b.w * b.h;
  const cells = <T extends Float32Array | Uint8Array>(out: T, of: (x: number, y: number) => number): T => (out.forEach((_, k) => (out[k] = of(k % b.w, Math.floor(k / b.w)))), out);
  const tree = (x: number, y: number) => trees.some(([i, j]) => i === x && j === y);
  return b.with({
    water16: new Float32Array(n), elev16: cells(new Float32Array(n), high), veg: cells(new Uint8Array(n), (x, y) => (tree(x, y) ? Veg.TREE : Veg.NONE)),
    growth: new Uint8Array(n).fill(255), leaves: new Uint8Array(n).fill(leaves),
  } as never);
};
const seen = (b: Block) => {
  const data = finish(skies(b, (x, y) => b.ground(Math.floor(x), Math.floor(y)), 1));
  return (x: number, y: number) => ({ land: data[(y * b.w + x) * 4], trees: data[(y * b.w + x) * 4 + 1] });
};

test("flat land sees the whole sky, the foot of a cliff much less, and its top all of it", () => {
  const flat = seen(made(() => 10));
  expect(flat(12, 12)).toEqual({ land: 1, trees: 1 });
  const cliff = seen(made((x) => (x < 15 ? 20 : 10)));
  expect(cliff(15, 12).land).toBeLessThan(0.65);
  expect(cliff(18, 12).land).toBeGreaterThan(cliff(15, 12).land);
  expect(cliff(14, 12).land).toBe(1);
  expect(cliff(25, 12).land).toBe(1); // too far away to matter
  const gorge = seen(made((x) => (x === 15 ? 10 : 20)));
  expect(gorge(15, 12).land).toBeLessThan(cliff(15, 12).land);
});

test("it is dark under trees, darker in a wood, and lighter once the leaves have fallen", () => {
  const wood: [number, number][] = [[12, 12], [13, 12], [12, 13], [13, 13], [11, 12], [12, 11]];
  const [one, many, bare] = [seen(made(() => 10, [[12, 12]])), seen(made(() => 10, wood)), seen(made(() => 10, [[12, 12]], 0))];
  expect(one(12, 12).trees).toBeCloseTo(0.4);
  expect(many(12, 12).trees).toBeLessThan(0.25);
  expect(bare(12, 12).trees).toBeGreaterThan(0.7);
  expect(one(15, 12).trees).toBe(1);
});

test("at the edge the world goes on at the other side, and a piece of it ends", () => {
  const b = made((x) => (x === 0 ? 20 : 10));
  const last = b.w - 1;
  expect(seen(b)(last, 12).land).toBe(1);
  b.round = true;
  expect(seen(b)(last, 12).land).toBeLessThan(0.65);
});

test("it is done in small portions, and finer where there is time for it", () => {
  const b = valley();
  expect(finely(b)).toBe(2);
  let portions = 0;
  for (const work = skies(b, () => 0, 1); !work.next().done; ) portions++;
  expect(portions).toBeGreaterThan(b.h / 2);
});

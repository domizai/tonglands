import { expect, test } from "vitest";
import type { Happening } from "../net/link";
import { line } from "../ui/words";
import { InTurn } from "./inturn";
import { Transcript } from "./transcript";

const said = (id: number, tick: number, agent: string, text: string, to: string[] = []): Happening => ({ id, tick, kind: "said", agent, text, to });
const texts = (t: Transcript) => t.lines.map((l) => l.text);
const chat = (most = 300) => new Transcript(line, most);

test("a line stands there from when its bubble shows it, not before and not only at the tick", () => {
  const t = chat();
  t.reset([said(1, 3, "Momo", "Hello")]);
  const w = said(1, 5, "Pip", "@Momo hi", ["Momo"]); // words have numbers of their own
  expect(texts(t)).toEqual(["Hello"]);
  t.show(w);
  expect(t.lines[1]).toMatchObject({ who: "Pip", to: ["Momo"], text: "hi", tick: 5 });
  const shown = t.lines;
  t.said(w, said(2, 5, "Pip", "@Momo hi", ["Momo"]));
  expect(t.lines).toBe(shown); // nothing jumps, and nothing is drawn anew
  t.settle(6);
  expect(texts(t)).toEqual(["Hello", "hi"]);
});

test("if the tick comes before the bubble has its turn, the line waits for the bubble", () => {
  const t = chat();
  const [a, b] = [said(1, 5, "Momo", "One"), said(2, 5, "Pip", "Two")];
  t.show(a), t.said(a, said(7, 5, "Momo", "One")), t.said(b, said(8, 5, "Pip", "Two"));
  expect(texts(t)).toEqual(["One"]);
  t.settle(6), t.show(b), t.show(b);
  expect(texts(t)).toEqual(["One", "Two"]);
  const e = said(9, 6, "Zuzu", "Three"); // one that wasn't told early
  t.said(e, e);
  expect(texts(t)).toHaveLength(2);
  t.show(e);
  expect(texts(t)).toEqual(["One", "Two", "Three"]);
});

test("the lines stay in the order of the ticks, and within one as they were shown", () => {
  const t = chat();
  const late = said(4, 5, "Pip", "Late");
  t.said(late, late);
  t.add({ id: 5, tick: 5, kind: "gave", agent: "Momo", to: ["Pip"], what: "berries" } as Happening);
  t.add({ id: 6, tick: 7, kind: "died", agent: "Bolbo" } as Happening);
  t.show(late);
  expect(texts(t)).toEqual(["Momo gives Pip berries", "Late", "Bolbo dies"]);
  expect(t.newest).toBe(6);
});

test("what wasn't said after all is taken out again, and what is only told is told once", () => {
  const t = chat();
  t.show(said(1, 5, "Momo", "I am"));
  t.settle(5);
  expect(texts(t)).toEqual(["I am"]); // its tick isn't over
  t.settle(6);
  expect(texts(t)).toEqual([]);
  const e = said(3, 6, "Pip", "Hello");
  t.said(e, e), t.reset([e]), t.show(e); // the connection was gone in between
  t.said({ ...e }, e), t.add(e);
  expect(texts(t)).toEqual(["Hello"]);
});

test("words of which there are more in the end than at first get them, and keep their number", () => {
  const t = chat();
  const w = { ...said(1, 5, "Pip", "@Momo hi"), to: undefined }; // an older version doesn't say to whom
  t.show(w);
  const id = t.lines[0].id;
  t.said(w, said(2, 5, "Pip", "@Momo hi", ["Momo"]));
  expect(t.lines).toMatchObject([{ id, to: ["Momo"], text: "hi" }]);
});

test("many are kept, but not without end; each has a number of its own, higher than those before", () => {
  const t = chat(5);
  for (let i = 1; i <= 9; i++) t.show(said(i, 5, "Pip", `${i}`));
  expect(texts(t)).toEqual(["5", "6", "7", "8", "9"]);
  const ids = t.lines.map((l) => l.id);
  expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
});

test("whoever's turn never comes is written down all the same", () => {
  const [t, q] = [chat(), new InTurn()];
  q.gap = 0.4;
  const all = ["A", "B", "C"].map((who, i) => said(i + 1, 5, who, `I am ${who}`));
  for (const e of all) t.said(e, e), q.add(e.agent!, 1, () => t.show(e), false, () => t.show(e));
  expect(texts(t)).toEqual(["I am A"]);
  q.pass(60); // nobody has looked
  expect(texts(t)).toEqual(["I am A", "I am B", "I am C"]);
});

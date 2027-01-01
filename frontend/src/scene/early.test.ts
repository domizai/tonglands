import { expect, test } from "vitest";
import { Early, type Word } from "./early";

const word = (tick: number, agent: string, text: string, kind = "said") => ({ tick, kind, agent, text });

test("what was shown early isn't shown again when it is said, but whatever else is", () => {
  const early = new Early<Word>();
  early.add(word(5, "Momo", "Hello"));
  early.add(word(5, "Pip", "food", "called"));
  expect(early.had(word(5, "Zuzu", "Hello"))).toBeUndefined();
  expect(early.had(word(5, "Momo", "Hello"))).toBeDefined();
  expect(early.had(word(5, "Momo", "Hello"))).toBeUndefined(); // twice in one tick
  expect(early.had(word(5, "Pip", "food"))).toBeUndefined(); // that was a call
  expect(early.had(word(5, "Pip", "food", "called"))).toBeDefined();
});

test("what was not said after all doesn't swallow the same words later", () => {
  const early = new Early<Word>();
  early.add(word(5, "Momo", "Hello"));
  expect(early.had(word(6, "Momo", "Hello"))).toBeUndefined();
  early.add(word(7, "Momo", "Hello"));
  early.clear();
  expect(early.had(word(7, "Momo", "Hello"))).toBeUndefined();
});

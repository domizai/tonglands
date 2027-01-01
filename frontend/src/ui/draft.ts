import { createEffect, createMemo, createSignal, untrack } from "solid-js";

/** The text in a field for a value that the world has. What somebody types stays until the value really becomes another one: the world
 *  tells it again and again, and a field bound to it directly would be written over each time. */
export function draft(theirs: () => string): { text: () => string; setText: (text: string) => void } {
  const now = createMemo(theirs);
  const [text, setText] = createSignal(untrack(now));
  createEffect(now, (value) => void setText(value));
  return { text, setText };
}

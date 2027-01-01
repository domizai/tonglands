import { createRoot, createSignal, flush } from "solid-js";
import { expect, test } from "vitest";
import { draft } from "./draft";

test("what is typed stays until the world has another value", () => {
  const [status, setStatus] = createSignal({ limit: 1 });
  const [field, dispose] = createRoot((dispose) => [draft(() => String(status().limit)), dispose] as const);
  flush();
  const told = (limit: number) => (setStatus({ limit }), flush(), field.text());
  const typed = (text: string) => (field.setText(text), flush(), field.text());
  expect(field.text()).toBe("1");
  expect(typed("5")).toBe("5");
  expect(told(1)).toBe("5"); // the same once more: it is still being typed, or on its way
  expect(told(5)).toBe("5");
  expect(told(7)).toBe("7"); // set elsewhere, such as under Tuning
  dispose();
});

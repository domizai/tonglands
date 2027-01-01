import { expect, test } from "vitest";
import { hovering } from "./hover";

/** Something within a button, or beside all of them. */
const inside = (button: object | null) => ({ closest: () => button });

test("a button is heard once as the mouse comes over it, not a finger, not a disabled one, not one that appears under it", () => {
  let [heard, listener] = [0, undefined as ((e: Event) => void) | undefined];
  const page = { addEventListener: (_: string, f: (e: Event) => void) => void (listener = f), removeEventListener: () => void (listener = undefined) };
  const release = hovering(() => heard++, page as never);
  const over = (button: object | null, x: number, pointerType = "mouse") => (listener!({ target: inside(button), pointerType, clientX: x, clientY: 0 } as never), heard);
  const [a, b] = [{}, {}];
  expect(over(a, 1)).toBe(1);
  expect(over(a, 2)).toBe(1); // from its text to its edge
  expect(over(b, 3)).toBe(2);
  expect(over(null, 4)).toBe(2);
  expect(over(b, 5)).toBe(3);
  expect(over({}, 5)).toBe(3); // drawn anew under a mouse that rests
  expect(over({ disabled: true }, 6)).toBe(3);
  expect(over(a, 7, "touch")).toBe(3);
  release();
  expect(listener).toBeUndefined();
});

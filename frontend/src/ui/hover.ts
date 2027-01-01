/** Tells when the mouse comes over a button that can be pressed, wherever on the page it is. */

/** Which button is meant by what is under the mouse; null: none, or one that can't be pressed. */
export function buttonAt(target: EventTarget | null): Element | null {
  const button = (target as Element | null)?.closest?.("button") ?? null;
  return button && !(button as HTMLButtonElement).disabled ? button : null;
}

/** Returns what ends it. */
export function hovering(tell: () => void, page: Pick<Document, "addEventListener" | "removeEventListener"> = document): () => void {
  let over: Element | null = null;
  let [x, y] = [NaN, NaN];
  const moved = (e: Event) => {
    const { target, pointerType, clientX, clientY } = e as PointerEvent;
    if (pointerType !== "mouse") return; // a finger doesn't hover
    const now = buttonAt(target);
    // The mouse has to have moved: a panel that opens under it, or is drawn anew, is no pointing.
    const still = clientX === x && clientY === y;
    [x, y] = [clientX, clientY];
    if (now && now !== over && !still) tell();
    over = now;
  };
  page.addEventListener("pointerover", moved);
  return () => page.removeEventListener("pointerover", moved);
}

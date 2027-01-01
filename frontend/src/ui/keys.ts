import { type Action, actionOf, way } from "./shortcuts";

/** Single keys that do something (shortcuts.ts), unless one is typing or moving a slider, or the key is `held` for something else at
 *  the moment. Returns how to take them away again. */
export function keys(does: Partial<Record<Action, (key: string) => void>>, held: (key: string) => boolean = () => false): () => void {
  const press = (e: KeyboardEvent) => {
    const action = actionOf(e.key);
    const it = action && does[action];
    if (!it || e.metaKey || e.ctrlKey || e.altKey || e.repeat || held(e.key)) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === " " && e.target instanceof HTMLButtonElement) return; // presses the button
    if (e.key === "Enter" && e.target instanceof HTMLButtonElement && e.target.matches(":focus-visible")) return; // the same, unless it was only clicked before
    e.preventDefault();
    it(e.key);
  };
  window.addEventListener("keydown", press);
  return () => window.removeEventListener("keydown", press);
}

/** Goes on for as long as the keys to steer with are held, two of them for a way in between. Returns how to take it away again. */
export function holding(go: (right: number, up: number) => void, when: () => boolean): () => void {
  const held = new Set<string>();
  let timer = 0;
  const step = () => {
    const [right, up] = [...held].reduce(([x, y], k) => [x + (way(k)?.[0] ?? 0), y + (way(k)?.[1] ?? 0)], [0, 0]);
    if (when() && (right || up)) go(Math.sign(right), Math.sign(up)); // two keys for the same way are no faster
  };
  const down = (e: KeyboardEvent) => {
    if (!way(e.key) || !when() || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    e.preventDefault();
    if (held.has(e.key.toLowerCase())) return;
    held.add(e.key.toLowerCase());
    step();
    timer ||= window.setInterval(step, 150);
  };
  const stop = () => {
    held.clear();
    clearInterval(timer);
    timer = 0;
  };
  const up = (e: KeyboardEvent) => {
    held.delete(e.key.toLowerCase());
    if (!held.size) stop();
  };
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", stop);
  return () => {
    stop();
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", stop);
  };
}

/** The next key that is pressed is meant for `use`, and does nothing else; Escape or a click leaves it at that (null). Returns how to stop waiting. */
export function listening(use: (key: string | null) => void): () => void {
  const stop = () => {
    window.removeEventListener("keydown", press, true);
    window.removeEventListener("pointerdown", none, true);
  };
  const none = () => (stop(), use(null));
  const press = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat || /^(Shift|Control|Alt|AltGraph|Meta|CapsLock)$/.test(e.key)) return; // it may go with the one that is meant, as for "?"
    stop();
    use(e.key === "Escape" ? null : e.key);
  };
  window.addEventListener("keydown", press, true);
  window.addEventListener("pointerdown", none, true);
  return stop;
}

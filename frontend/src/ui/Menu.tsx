/** What one can do with the thing one has clicked on, beside it. The simulation says what is possible (agents/choices.py). */

import { createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { Choice, Choices } from "../net/link";

export function Menu(props: { menu: Choices; /** Why one can't do anything yet; "" if one can. */ wait: string; asleep: boolean; hold: (e: HTMLElement) => void; choose: (choice: Choice, words?: string, label?: string) => void; look: () => void; close: () => void }) {
  /** The choices one has gone into, one inside the other. */
  const [path, setPath] = createSignal<Choice[]>([]);
  const inside = createMemo(() => path().at(-1) ?? null);
  const shown = createMemo(() => inside()?.options ?? (inside() ? [] : props.menu.options));
  const [words, setWords] = createSignal("");
  let box!: HTMLDivElement;
  let field: HTMLInputElement | undefined;
  onSettled(() => void props.hold(box)); // what it returned would be taken for its way to clean up
  /** What is chosen, in full: "Give 2 wood". */
  const named = (c: Choice) => [...untrack(path).filter((p) => p !== c).map((p) => p.label), c.label].join(" ");
  /** Looking one always can, and setting out unless one is asleep. */
  const barred = (c: Choice) => !!c.why || props.asleep || (!!props.wait && !c.walk && !c.talk);
  const take = (c: Choice) => {
    if (barred(c)) return;
    if (!c.options && !c.ask) return props.choose(c, undefined, named(c));
    setWords("");
    setPath([...untrack(path), c]);
    if (c.ask) setTimeout(() => field?.focus());
  };
  const send = () => {
    const c = inside();
    if (c?.ask && words().trim() && !props.wait) props.choose(c, words().trim(), named(c));
  };
  return (
    <div class="menu" ref={box} role="menu" aria-label={props.menu.title} onContextMenu={(e) => e.preventDefault()}>
      <header>
        <Show when={inside()} fallback={<b>{props.menu.title}</b>}>
          {(c) => <button type="button" class="back" onClick={() => setPath(path().slice(0, -1))} aria-label="Back" title="Back">‹ <b>{c().label}</b></button>}
        </Show>
      </header>
      <Show when={props.wait}><p class="wait">{props.wait}</p></Show>
      <Show when={inside()?.ask}>
        {(ask) => (
          <form onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input ref={field} type="text" aria-label={ask().hint} placeholder={ask().hint} maxlength={ask().field === "child" ? 12 : 120} autocomplete="off" value={words()} onInput={(e) => setWords(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Escape") props.close(); }} />
            <button type="submit" class="strong" disabled={!!props.wait}>OK</button>
          </form>
        )}
      </Show>
      <For each={shown()} keyed={false}>
        {(c) => (
          <button type="button" role="menuitem" class="choice" aria-disabled={barred(c()) ? "true" : "false"} aria-haspopup={c().options ? "menu" : undefined} onClick={() => take(c())}>
            <span>{c().label}</span>
            <Show when={c().options}><i>›</i></Show>
            <Show when={c().why}>{(why) => <small>{why()}</small>}</Show>
          </button>
        )}
      </For>
      <Show when={!inside()}><button type="button" role="menuitem" class="choice look" onClick={props.look}>Look closer</button></Show>
    </div>
  );
}

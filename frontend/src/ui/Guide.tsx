/** What there is to know about this world, on the right: chapters one can open, the first one is. */

import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { guide, type GuideFacts } from "./chapters";
import { GITHUB } from "./Connect";
import { listening } from "./keys";
import { type Action, ACTIONS, altered, called, fixed, hint, KEYS, keysOf, resetKeys, setKey } from "./shortcuts";

/** "Spear, 1 wood: hits harder": what it is about stands out. */
const NAMED = /^((?:Shelter|Campfire|Wall|Spear|Bow|Rowboat|Axe|Clay pot|Ditch)(?=[,:]))(.*)$/s;

export function Guide(props: { facts: GuideFacts; /** There is a panel for debugging. */ debug: boolean; /** One has come for the keys. */ keys?: boolean; close: () => void }) {
  const chapters = createMemo(() => guide(props.facts));
  let list!: HTMLDetailsElement;
  createEffect(() => props.keys, (on) => void (on && queueMicrotask(() => list.scrollIntoView())));
  return (
    <section class="panel details guide" aria-label="Guide">
      <header>
        <h2>Guide</h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "guide")}>×</button>
      </header>
      <div class="inside">
        <For each={chapters()} keyed={(c) => c.title}>
          {(c, i) => (
            <details open={i() === 0 && !props.keys}>
              <summary>{c().title}</summary>
              <For each={c().text}>{(t) => { const [, name, rest] = NAMED.exec(t) ?? [undefined, "", t]; return <p><b>{name}</b>{rest}</p>; }}</For>
            </details>
          )}
        </For>
        <details open={props.keys} ref={list}>
          <summary>Keys</summary>
          <Keys debug={props.debug} />
        </details>
        <p class="source">Tonglands is open source and hosted on <a href={GITHUB} target="_blank" rel="noopener noreferrer">GitHub</a>.</p>
      </div>
    </section>
  );
}

/** Every key, to be changed by a click on it and then the new one. */
function Keys(props: { debug: boolean }) {
  const [waits, setWaits] = createSignal("");
  const [said, setSaid] = createSignal("");
  let stop: (() => void) | undefined;
  onCleanup(() => stop?.());
  const change = (action: Action, nth: number) => {
    stop?.();
    setSaid("");
    setWaits(`${action} ${nth}`);
    stop = listening((key) => {
      stop = undefined;
      setWaits("");
      if (key !== null) setSaid(setKey(action, nth, key));
    });
  };
  return (
    <>
      <p class="said" role="status">
        {waits() ? "Press the new key, or Esc to leave it as it is." : said() || "Click a key and press the one you want instead. If that is taken, the two swap. Your browser remembers them."}
      </p>
      <dl class="keys">
        <For each={ACTIONS.filter((a) => a !== "debug" || props.debug)}>
          {(a) => (
            <>
              <dt>
                <For each={keysOf(a).map((_, i) => i)}>
                  {(i) => (
                    <Show when={!fixed(a)} fallback={<span>{called(keysOf(a)[i])}</span>}>
                      <button type="button" aria-pressed={waits() === `${a} ${i}` ? "true" : "false"} aria-label={`${KEYS[a].does}: ${called(keysOf(a)[i])}, change`} onClick={() => change(a, i)}>
                        {waits() === `${a} ${i}` ? "…" : called(keysOf(a)[i])}
                      </button>
                    </Show>
                  )}
                </For>
              </dt>
              <dd>{KEYS[a].does}</dd>
            </>
          )}
        </For>
      </dl>
      <Show when={altered()}><button type="button" onClick={() => (resetKeys(), setSaid(""))}>Back to the usual keys</button></Show>
    </>
  );
}

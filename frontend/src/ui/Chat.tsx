/** What is said and what happens between them, on the left. */

import { createEffect, createSignal, For, Show } from "solid-js";
import { byDay, called, type Line, when } from "./words";
import { Who } from "./Who";
import { hint } from "./shortcuts";

export function Chat(props: { lines: Line[]; dayTicks: number; with: string | null; colour: (id: string) => string; go: (id: string) => void; close: () => void }) {
  let list!: HTMLDivElement;
  const [only, setOnly] = createSignal(false);
  const shown = () => (only() && props.with ? props.lines.filter((l) => l.about.includes(props.with!)) : props.lines);
  // It follows along, unless one has scrolled up to read.
  let atEnd = true;
  createEffect(
    shown, // a line can also come before the last one, if its bubble had to wait
    () => void (atEnd && list && (list.scrollTop = list.scrollHeight)),
  );
  return (
    <section class="panel chat" aria-label="Chat">
      <header>
        <h2>Chat</h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "chat")}>×</button>
      </header>
      <Show when={props.with}>
        {(id) => (
          <div class="which">
            <button type="button" aria-pressed={only() ? "false" : "true"} onClick={() => setOnly(false)}>Everyone</button>
            <button type="button" aria-pressed={only() ? "true" : "false"} onClick={() => setOnly(true)}>Only {called(id())}</button>
          </div>
        )}
      </Show>
      <div class="inside" ref={list} onScroll={() => (atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40)}>
        <Show when={shown().length} fallback={<p class="empty">{only() ? `Nothing yet from or about ${called(props.with!)}.` : "Nobody has spoken yet."}</p>}>
          <ol>
            <For each={byDay(shown(), props.dayTicks)}>
              {(l) =>
                l.day !== undefined ? (
                  <li class="day">Day {l.day}</li>
                ) : l.who ? (
                  <li>
                    <Who id={l.who} colour={props.colour} go={props.go} />
                    <Show when={l.to.length}> <span class="to">to <For each={l.to}>{(id, i) => <>{i() ? ", " : ""}<Who id={id} colour={props.colour} go={props.go} /></>}</For></span></Show>
                    <time>{when(l.tick, props.dayTicks, false)}</time>
                    <p>{l.text}</p>
                  </li>
                ) : (
                  <li class="news"><span>{l.text}</span><time>{when(l.tick, props.dayTicks, false)}</time></li>
                )
              }
            </For>
          </ol>
        </Show>
      </div>
    </section>
  );
}

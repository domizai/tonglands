/** A part of a panel that can get long: it scrolls by itself, and says how much there is. News comes all the time;
 *  what stays the same stays in place, or one could neither click a name nor select anything. */

import { For, Show, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";

export function Long<T>(props: { title: string; kind?: string; items: T[]; children: (item: T) => JSX.Element }) {
  return (
    <Show when={props.items.length}>
      <h3>{props.title} <small>{props.items.length}</small></h3>
      <ul class={`long ${props.kind ?? ""}`} tabindex="0" aria-label={props.title}><For each={props.items} keyed={(item) => JSON.stringify(item)}>{(item) => <li>{untrack(() => props.children(item()))}</li>}</For></ul>
    </Show>
  );
}

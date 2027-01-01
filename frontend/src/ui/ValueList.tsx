/** Names and values, in groups. They change all the time; only what has changed is written anew. */

import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Values } from "../net/link";

/** `drawn`: a picture that goes with a value, by its name. */
export function ValueList(props: { groups: Values[]; drawn?: (name: string) => JSX.Element }) {
  return (
    <div class="value-list">
      <For each={props.groups} keyed={(g) => g.of}>
        {(g) => <><h3>{g().of}</h3><dl><For each={g().rows} keyed={(r) => r[0]}>{(r) => <><dt>{r()[0]}</dt><dd>{props.drawn?.(r()[0])}{r()[1]}</dd></>}</For></dl></>}
      </For>
    </div>
  );
}

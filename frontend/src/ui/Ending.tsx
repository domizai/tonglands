/** Nobody is left: the world has stopped, and one can begin again. */

import { createSignal, Show } from "solid-js";
import type { Ended } from "../net/link";
import { dayOf } from "./words";
import { hint } from "./shortcuts";

export interface EndingDoes {
  /** The same world from its first day, or another one. */
  begin(another: boolean): void;
  /** The world goes on without them. */
  watch(): void;
  close(): void;
}

export function Ending(props: { now: Ended; dayTicks: number; does: EndingDoes }) {
  const [busy, setBusy] = createSignal(false);
  const begin = (another: boolean) => {
    setBusy(true);
    props.does.begin(another);
  };
  return (
    <section class="panel ending" role="alertdialog" aria-labelledby="ending" aria-describedby="ending-how">
      <header>
        <h2 id="ending">All Tonglings are dead</h2>
        <button type="button" class="close" onClick={props.does.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
      </header>
      <div class="inside">
        <p id="ending-how">
          <Show when={props.now.last}>{(last) => <>The last one was {last().agent}, on day {dayOf(last().tick, props.dayTicks)}: {last().cause}. </>}</Show>
          {props.now.lived === 1 ? "Nobody else has lived in this world." : `${props.now.lived} Tonglings have lived in this world.`}
        </p>
        <div class="ways">
          <button type="button" class="strong" disabled={busy()} onClick={() => begin(false)} title="The same world again, from its first day">Restart</button>
          <button type="button" disabled={busy()} onClick={() => begin(true)} title="Another world of the same size">New world</button>
          <button type="button" disabled={busy()} onClick={props.does.watch} title="The world goes on without them">Keep watching</button>
        </div>
      </div>
    </section>
  );
}

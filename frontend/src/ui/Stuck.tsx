/** Nobody can think, so the world stands still: why, and where one can do something about it. */

import { Show } from "solid-js";
import type { Stuck as Why } from "../net/link";
import { hint } from "./shortcuts";
import { dollars } from "./state";

/** What has happened, and what helps; `does`: what one can do about it, if it doesn't pass by itself. `limit`: dollars that may be spent. */
export function whyStuck({ why, said }: Why, limit: number): { title: string; what: string; helps: string; does?: string } {
  const title = "Nobody can think any more";
  const stopped = "The world has stopped, so that no Tongling starves.";
  const words = said && `${said.replace(/^\w+: /, "").replace(/\.$/, "")}.`;
  if (why === "waits") return { title: "Nobody can think right now", what: words || "Their model doesn't answer.", helps: "The world waits, so that no Tongling starves, and goes on by itself as soon as there is an answer." };
  if (why === "spent") return { title, what: `This world has reached its spending limit of ${dollars(limit)}.`, helps: `${stopped} Raise it and press Play to go on.`, does: "Raise the limit" };
  return { title, what: why === "refused" ? words || "The provider of their model has turned them away." : "The model they think with isn't connected.", helps: `${stopped} Connect a model and press Play to go on.`, does: "Connect" };
}

export function Stuck(props: { now: Why; limit: number; does: { /** To where it can be changed. */ change(): void; /** The world goes on all the same. */ without(): void; close(): void } }) {
  const it = () => whyStuck(props.now, props.limit);
  return (
    <section class="panel ending stuck" role="alertdialog" aria-labelledby="stuck" aria-describedby="stuck-why">
      <header>
        <h2 id="stuck">{it().title}</h2>
        <button type="button" class="close" onClick={props.does.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
      </header>
      <div class="inside">
        <p id="stuck-why">{it().what} {it().helps}</p>
        <div class="ways">
          <Show when={it().does}>{(does) => <button type="button" class="strong" onClick={props.does.change}>{does()}</button>}</Show>
          <button type="button" onClick={props.does.without} title="They only stand around, until they die">Go on without thoughts</button>
        </div>
      </div>
    </section>
  );
}

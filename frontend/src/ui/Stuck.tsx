/** Nobody can think any more, so the world has stopped: why, and where one can do something about it. */

import type { Stuck as Why } from "../net/link";
import { hint } from "./shortcuts";
import { dollars } from "./state";

/** What has happened, and what helps. `limit`: dollars that may be spent. */
export function whyStuck({ why, said }: Why, limit: number): { what: string; helps: string; does: string } {
  if (why === "spent") return { what: `The spending limit of ${dollars(limit)} is reached.`, helps: "Raise it and press Play to go on.", does: "Raise the limit" };
  const connect = { helps: "Connect a model and press Play to go on.", does: "Connect" };
  if (why === "refused") return { what: said ? `${said.replace(/^\w+: /, "").replace(/\.$/, "")}.` : "The provider of their model has turned them away.", ...connect };
  return { what: "The model they think with isn't connected.", ...connect };
}

export function Stuck(props: { now: Why; limit: number; does: { /** To where it can be changed. */ change(): void; /** The world goes on all the same. */ without(): void; close(): void } }) {
  const it = () => whyStuck(props.now, props.limit);
  return (
    <section class="panel ending stuck" role="alertdialog" aria-labelledby="stuck" aria-describedby="stuck-why">
      <header>
        <h2 id="stuck">Nobody can think any more</h2>
        <button type="button" class="close" onClick={props.does.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
      </header>
      <div class="inside">
        <p id="stuck-why">{it().what} The world has stopped, so that no Tongling starves. {it().helps}</p>
        <div class="ways">
          <button type="button" class="strong" onClick={props.does.change}>{it().does}</button>
          <button type="button" onClick={props.does.without} title="They only stand around, until they die">Go on without thoughts</button>
        </div>
      </div>
    </section>
  );
}

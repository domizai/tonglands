/** What one sees while a world is made: what is being done, and on top of that somebody who can't wait either. */

import hop from "./hop.gif";
import still from "./hop-still.png";

/** Whether a message says that something is being done, and not that something is wrong: then it ends with three dots. */
export const underWay = (text: string | null): boolean => !!text?.endsWith("…");

/** The Tongling that hops is a recording: drawn live, it changed its light as soon as the world behind it was there. */
export function Waiting(props: { text: string }) {
  return (
    <div class="problem">
      <picture>
        <source media="(prefers-reduced-motion: reduce)" srcset={still} />
        <img src={hop} class="hops" alt="" draggable="false" />
      </picture>
      <p role="status">{props.text}</p>
    </div>
  );
}

/** What one sees while a world is made: what is being done, and on top of that somebody who can't wait either. */

import { onSettled } from "solid-js";
import { Hopper } from "../scene/hopper";

/** Whether a message says that something is being done, and not that something is wrong: then it ends with three dots. */
export const underWay = (text: string | null): boolean => !!text?.endsWith("…");

export function Waiting(props: { text: string }) {
  let canvas!: HTMLCanvasElement;
  onSettled(() => {
    const hopper = new Hopper(canvas, matchMedia("(prefers-reduced-motion: reduce)").matches);
    return () => hopper.close();
  });
  return (
    <div class="problem">
      <canvas ref={canvas} class="hops" aria-hidden="true" />
      <p role="status">{props.text}</p>
    </div>
  );
}

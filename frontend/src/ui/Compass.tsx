/** Directions on the ground as they run over the screen: along the edges of the land, however the world is turned. */

import { For } from "solid-js";
import { onGround } from "./state";

/** Where a direction points on the screen. Everything is drawn equally long, whichever way it points. */
const pointing = (angle: number, yaw: number) => {
  const [right, down] = onGround(angle, yaw);
  return Math.atan2(down, right);
};

/** A small cross with the four letters around it. `yaw`: how far the world is turned. */
export function Compass(props: { yaw: number }) {
  const at = (quarters: number, far: number) => {
    const a = pointing((quarters * Math.PI) / 2, props.yaw);
    return [Math.cos(a) * far, Math.sin(a) * far];
  };
  return (
    <svg class="compass" viewBox="-26 -25 52 50" width="52" height="50" role="img" aria-label="Compass">
      <path d={[0, 1, 2, 3].map((q) => `M0 0L${at(q, 8).map((v) => v.toFixed(1)).join(" ")}`).join("")} />
      <For each={["E", "S", "W", "N"]}>{(name, i) => <text class={name === "N" ? "north" : ""} x={at(i(), 19)[0]} y={at(i(), 19)[1]}>{name}</text>}</For>
    </svg>
  );
}

/** A small arrow that points the way something moves over the ground. `angle`: 0 is east, a quarter turn is south. */
export function Arrow(props: { angle: number; yaw: number }) {
  return (
    <svg class="arrow" viewBox="-9 -9 18 18" width="18" height="18" aria-hidden="true">
      <path d="M-8 0H3M-1 -5L4 0L-1 5" transform={`rotate(${((pointing(props.angle, props.yaw) * 180) / Math.PI).toFixed(1)}) translate(2 0)`} />
    </svg>
  );
}

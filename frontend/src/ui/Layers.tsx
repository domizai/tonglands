/** What a cell is made of, as if one had cut it open: the layers in the colours of the cut sides of the block, what
 *  stands or lies on top, and how high the groundwater reaches. */

import { For, Show } from "solid-js";
import type { Ground } from "../net/link";
import { layerColour } from "../scene/palette";
import { capital, runs } from "./words";

/** Height of a layer, in CSS pixels. */
const HIGH = 18;
/** Water deeper than this isn't drawn higher. */
const DEEPEST = 3;

export function Layers(props: { ground: Ground }) {
  const g = () => props.ground;
  // The rock below everything belongs to it, too.
  const all = () => [...g().layers, "bedrock"];
  const lake = () => Math.min(DEEPEST, g().water);
  const wet = () => g().groundwater < all().length;
  return (
    <figure class="layers" aria-label={`Layers from the top: ${runs(all()).map((r) => r.name).join(", ")}`}>
      <Show when={lake() > 0.05}><div class="on-top" style={{ height: `${Math.max(3, lake() * HIGH)}px` }} /></Show>
      <div class="cut" style={{ height: `${all().length * HIGH}px` }}>
        <For each={runs(all())}>
          {(r) => (
            <div style={{ height: `${r.count * HIGH}px` }}>
              <i style={{ background: layerColour(r.name) }} />
              <span>{capital(r.name)}{r.count > 1 && r.name !== "bedrock" ? ` × ${r.count}` : ""}</span>
            </div>
          )}
        </For>
        <Show when={g().green}><div class="turf" /></Show>
        <Show when={wet()}><div class="ground-water" style={{ top: `${Math.max(0, g().groundwater) * HIGH}px` }}><span>Groundwater</span></div></Show>
      </div>
      <Show when={!wet()}><figcaption>Groundwater lies {Math.round(g().groundwater)} layers down.</figcaption></Show>
    </figure>
  );
}

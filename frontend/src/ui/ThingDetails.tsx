/** A cell, on the right: the plant, the water or whatever they have made there, and below that its ground. */

import { For, Show } from "solid-js";
import type { Place, Thing } from "../net/link";
import { Layers } from "./Layers";
import { ValueList } from "./ValueList";
import { Named } from "./Who";
import { hint } from "./shortcuts";

/** Whether all values were open last time: the next cell begins the same way. */
let unfolded = true;

export function ThingDetails(props: { place: Place; colour: (id: string) => string; go: (id: string) => void; close: () => void }) {
  const things = () => props.place.things;
  const ground = () => props.place.ground;
  const title = () => things()[0]?.title ?? ground().title;
  const Body = (p: { thing: Thing }) => (
    <>
      <Show when={p.thing.bars?.length}>
        <ul class="skills">
          <For each={p.thing.bars}>{(b) => <li><span>{b.name}</span><div class="bar-of"><i style={{ width: `${Math.max(0, Math.min(1, b.share)) * 100}%` }} /></div></li>}</For>
        </ul>
      </Show>
      <ul class="facts-of"><For each={p.thing.facts}>{(f) => <li><Named text={f} beings={props.place.beings} colour={props.colour} go={props.go} /></li>}</For></ul>
    </>
  );
  return (
    <section class="panel details" aria-label={`About: ${title()}`}>
      <header>
        <h2>{title()}</h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "escape")}>×</button>
      </header>
      <div class="inside">
        <Show when={things()[0]}>{(t) => <Body thing={t()} />}</Show>
        <For each={things().slice(1)}>{(t) => <><h3 class="also">{t.title}</h3><Body thing={t} /></>}</For>
        <Show when={things().length}><h3 class="also">{ground().title}</h3></Show>
        {/* Under water these would say nothing. */}
        <Show when={!ground().water}><ul class="skills">
          <For each={[["Moisture", ground().moisture], ["Fertility", ground().fertility]] as [string, number][]}>{([name, share]) => <li><span>{name}</span><div class="bar-of"><i style={{ width: `${share * 100}%` }} /></div></li>}</For>
        </ul></Show>
        <dl>
          <dt>Weather</dt>
          <dd>{Math.round(ground().temperature)} °C{ground().raining ? ", raining" : ""}</dd>
          <Show when={!ground().water && ground().slope}>{(slope) => <><dt>Slope</dt><dd>{slope()}</dd></>}</Show>
          <Show when={!ground().water}><dt>Fire</dt><dd>{ground().fire}</dd></Show>
          <Show when={ground().ash}><dt>Ash</dt><dd>From a fire; it makes the ground more fertile</dd></Show>
          <Show when={ground().spring}><dt>Spring</dt><dd>Water rises here</dd></Show>
        </dl>
        <Layers ground={ground()} />
        <details class="values" open={unfolded} onToggle={(e) => void (unfolded = e.currentTarget.open)}>
          <summary>All values</summary>
          <ValueList groups={props.place.values} />
        </details>
      </div>
    </section>
  );
}

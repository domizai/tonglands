/** What helps to find out why something doesn't run as it should: how many pictures are drawn in a second, what of all that costs
 *  time is in them right now, and the same to be set by hand, also against the optimisation (scene/pace.ts). */

import { createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { Mind } from "../net/link";
import type { Look, Spared } from "../look";
import type { Drawn } from "../scene/stage";
import { type Knob, KNOBS, longest, type Now, present, spared, type Tried } from "./effort";
import { rate } from "./rate";
import { hint } from "./shortcuts";

export interface DebugOf {
  /** How many pictures have been drawn so far, and what is in them. */
  pictures(): number;
  drawn(): Drawn | null;
  /** Whether pixel art is on at all, how it should look, and how according to the config. */
  pixels(): boolean;
  look(): Look;
  usual(): Look;
  /** The models that think. */
  minds(): Mind[];
  forced(what: Spared): boolean;
  set(key: Tried, value: number): void;
  force(what: Spared, on: boolean): void;
  reset(): void;
  close(): void;
}

/** Whether what one can set was open last time. */
const kept = { open: false };

export function Debug(props: { of: DebugOf }) {
  const of = untrack(() => props.of);
  const [fps, setFps] = createSignal<number | null>(null);
  const [now, setNow] = createSignal<Now[]>([]);
  const look = () => {
    const d = of.drawn();
    if (d) setNow(present(d, of.look(), of.pixels()));
  };
  /** Counts what has been set, as the stage doesn't tell. */
  const [turn, setTurn] = createSignal(0);
  const did = (what: () => void) => {
    what();
    setTurn((t) => t + 1);
    look();
  };
  onSettled(() => {
    const measure = rate(of.pictures(), performance.now());
    look();
    const timer = window.setInterval(() => {
      setFps(measure(of.pictures(), performance.now()));
      look();
    }, 500);
    return () => clearInterval(timer);
  });
  const touched = createMemo(() => (turn(), KNOBS.some((k) => of.look()[k.key] !== of.usual()[k.key] || (spared(k.key) && of.forced(k.key)))));
  return (
    <section class="panel debug" aria-label="Debug">
      <header>
        <h2>Debug</h2>
        <button type="button" class="close" onClick={() => of.close()} aria-label="Close" title={hint("Close", "debug")}>×</button>
      </header>
      <div class="inside">
        <dl>
          <dt>FPS</dt><dd title="Pictures drawn in a second">{fps() ?? "…"}</dd>
          <For each={now()} keyed={(r) => r.name}>{(r) => <><dt>{r().name}</dt><dd class={r().less ? "less" : ""} title={r().less ? "What is wanted, and what there is now, as pictures come too slowly" : r().title}>{r().value}</dd></>}</For>
          <For each={longest(of.minds())} keyed={(r) => r.name}>{(r) => <><dt>{r().name}</dt><dd class={r().less ? "less" : ""} title={r().less ? "The longest thought in tokens, and how many fit. This one didn't: somebody has reasoned for less long or forgotten something. A larger -c gives the model more room" : "The longest thought since Tonglands was started, in tokens: what it read, its answer and its reasoning"}>{r().value}</dd></>}</For>
        </dl>
        <details open={kept.open} onToggle={(e) => void (kept.open = e.currentTarget.open)}>
          <summary>Set by hand</summary>
          <For each={KNOBS}>{(k) => <Row knob={k} of={of} turn={turn()} did={did} />}</For>
          <p>“Force” keeps a value as it is, however slowly pictures come. All this holds until you reload the page; for good, set it under <code>[view]</code> in the config.</p>
          <Show when={touched()}><button type="button" onClick={() => did(() => of.reset())}>Reset all</button></Show>
        </details>
      </div>
    </section>
  );
}

function Row(props: { knob: Knob; of: DebugOf; turn: number; did: (what: () => void) => void }) {
  const [k, of] = untrack(() => [props.knob, props.of] as const);
  const value = createMemo(() => (props.turn, of.look()[k.key]));
  const changed = createMemo(() => (props.turn, value() !== of.usual()[k.key]));
  const forced = createMemo(() => (props.turn, spared(k.key) && of.forced(k.key)));
  const set = (v: string) => props.did(() => of.set(k.key, Number(v)));
  return (
    <div class={changed() ? "param changed" : "param"} title={k.title}>
      <span>{k.name}</span>
      <Show when={!k.choices} fallback={
        <select aria-label={k.name} value={String(value())} onChange={(e) => set(e.currentTarget.value)}>
          <For each={k.choices}>{(c) => <option value={String(c)}>{k.say(c)}</option>}</For>
        </select>
      }>
        <output>{k.say(value())}</output>
      </Show>
      <Show when={spared(k.key)}>
        <button type="button" class="force" aria-pressed={forced() ? "true" : "false"} aria-label={`Force ${k.name}`} title={forced() ? "It stays like this; click to let the optimisation change it" : "Keep it like this, whatever the optimisation says"} onClick={() => props.did(() => spared(k.key) && of.force(k.key, !of.forced(k.key)))}>Force</button>
      </Show>
      <Show when={!k.choices}><input type="range" min="0" max={k.most} step={k.step} aria-label={k.name} value={value()} onInput={(e) => set(e.currentTarget.value)} /></Show>
    </div>
  );
}

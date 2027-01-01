/** What has happened, told by the model, on the left. It writes only when somebody asks for a report. */

import { createMemo, createSignal, For, Show, untrack } from "solid-js";
import type { Chronicle as Now, Length } from "../net/link";
import { Named } from "./Who";
import { stretch, told, when } from "./words";
import { hint } from "./shortcuts";

const LENGTHS: Record<Length, { name: string; is: string }> = {
  highlights: { name: "Highlights", is: "The three most important things" },
  short: { name: "Short", is: "Up to eight sentences" },
  detailed: { name: "Detailed", is: "Up to five stories, a paragraph each" },
};
const KEPT = "report";
const WRITER = "reporter";

export function Chronicle(props: { now: Now | null; tick: number; dayTicks: number; beings: string[]; colour: (id: string) => string; go: (id: string) => void; create: (length: Length, model?: string) => void; close: () => void }) {
  const before = localStorage.getItem(KEPT) as Length;
  const [length, setLength] = createSignal<Length>(before in LENGTHS ? before : "short");
  const pick = (l: Length) => {
    setLength(l);
    localStorage.setItem(KEPT, l);
  };
  // News of the world comes many times a second, but reports seldom.
  const now = createMemo(() => props.now);
  const [wish, setWish] = createSignal(localStorage.getItem(WRITER) ?? "");
  const models = createMemo(() => now()?.models ?? []);
  /** Whom one has chosen, if they are there, or else who does it usually. */
  const writer = () => (models().some((m) => m.name === wish()) ? wish() : now()?.model);
  const choose = (name: string) => {
    setWish(name);
    localStorage.setItem(WRITER, name);
  };
  const reports = createMemo(() => now()?.reports.slice().reverse() ?? []);
  const newest = createMemo(() => reports()[0]?.id);
  const names = createMemo(() => props.beings.join());
  const about = createMemo(() => {
    const n = now();
    if (!n) return "Restart Tonglands to be able to create reports.";
    if (n.writing) return `${n.writer || "The model"} is reading what happened. The world goes on meanwhile.`;
    if (props.tick > n.since) return `Covers what happened from ${when(n.since, props.dayTicks).replace("Day", "day")} until now.`;
    return n.again === null ? "Nothing has happened yet." : "Nothing new since the last report, so it covers the same time again.";
  });
  const able = createMemo(() => !!now() && !now()!.writing && (props.tick > now()!.since || now()!.again !== null));
  return (
    <section class="panel chronicle" aria-label="Chronicle">
      <header>
        <h2>Chronicle</h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "chronicle")}>×</button>
      </header>
      <form onSubmit={(e) => { e.preventDefault(); if (able()) props.create(length(), writer()); }}>
        <div class="lengths" role="group" aria-label="Length of the report">
          <For each={Object.keys(LENGTHS) as Length[]}>{(l) => <button type="button" aria-pressed={length() === l ? "true" : "false"} title={LENGTHS[l].is} onClick={() => pick(l)}>{LENGTHS[l].name}</button>}</For>
        </div>
        <Show when={models().length > 1}>
          <div class="lengths" role="group" aria-label="Who writes the report">
            <For each={models()} keyed={(m) => m.name}>{(m) => <button type="button" aria-pressed={writer() === m().name ? "true" : "false"} title={m().paid ? "A paid model: it reads more of what happened" : "A model on your own computer"} onClick={() => choose(m().name)}>{m().name}</button>}</For>
          </div>
        </Show>
        <p>{LENGTHS[length()].is}. {about()}</p>
        <button type="submit" class="strong" disabled={!able()}>{now()?.writing ? "Writing…" : "Create report"}</button>
        <Show when={now()?.error}>{(text) => <p class="note" role="alert">{text()}</p>}</Show>
      </form>
      <div class="inside">
        <For each={reports()} keyed={(r) => r.id}>
          {(r) => (
            <details open={newest() === untrack(r).id}>
              <summary>{stretch(r().from_tick, r().to_tick, props.dayTicks)}<Show when={r().length}>{(l) => <small>{LENGTHS[l()].name}{r().model ? `, ${r().model}` : ""}</small>}</Show></summary>
              <For each={told(r().text)}>
                {(t) => {
                  const text = () => <Named text={t.text} beings={names() ? names().split(",") : []} colour={props.colour} go={props.go} />;
                  return t.kind === "title" ? <h3>{t.text}</h3> : <p class={t.kind}><Show when={t.of}><b>{t.of}</b> </Show>{text()}</p>;
                }}
              </For>
            </details>
          )}
        </For>
      </div>
    </section>
  );
}

/** What comes of a deed that one has chosen for one's Tongling from outside, without stepping into the world: that it still has to wait, and
 *  then how it went. It goes away by itself. */

import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import type { Me } from "../net/link";
import { news, since, waitingFor } from "./person";

/** So long it stays after the last news, in ms. */
const LINGERS = 7000;

export function Echo(props: { me: Me; paused: boolean; late: boolean; problem: string | null; forget: () => void; done: () => void }) {
  const happened = createMemo(() => (props.me.happened ?? []).join("\n"));
  const seen = untrack(() => since(props.me.happened ?? [], null).at(-1) ?? null);
  const lines = createMemo(() => news(since(happened().split("\n"), seen)).slice(-2).join("\n"));
  const problem = createMemo(() => props.problem);
  const paused = createMemo(() => props.paused);
  const next = createMemo(() => props.me.next ?? "");
  const walks = createMemo(() => !!props.me.walks);
  const late = createMemo(() => props.late && !props.paused);
  const waits = createMemo(() => waitingFor(props.me.awaited ?? [], props.me.walks, props.me.asleep));
  const busy = createMemo(() => !!next() || walks() || late());
  let end: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => [busy(), lines(), problem()] as const, ([on]) => {
    clearTimeout(end);
    if (!on) end = setTimeout(props.done, LINGERS);
  });
  /** The buttons below may need more than one row. */
  const [lift, setLift] = createSignal(0);
  onSettled(() => {
    const bar = document.querySelector(".bar");
    const watch = new ResizeObserver(() => bar && setLift(window.innerHeight - bar.getBoundingClientRect().top + 8));
    if (bar) watch.observe(bar);
    return () => (watch.disconnect(), clearTimeout(end));
  });
  return (
    <div class="slim echo" style={{ bottom: `${lift()}px` }} role="status">
      <div class="above">
        <For each={lines().split("\n").filter(Boolean)} keyed>{(l) => <p class="flash">{l}</p>}</For>
        <Show when={problem()}><p class="flash wrong">{problem()}</p></Show>
        <Show when={late() || (paused() && next())}>
          <div class="waits">
            <span>{paused() ? "When the world goes on:" : waits()}</span>
            <Show when={next()}><span class="next">{paused() ? "" : walks() ? "Then: " : "Next: "}{next()}</span></Show>
            <Show when={next() || walks()}><button type="button" onClick={props.forget} aria-label={walks() && !next() ? "Stop" : "Don't do that"} title={walks() && !next() ? "Stop" : "Don't do that"}>×</button></Show>
          </div>
        </Show>
      </div>
    </div>
  );
}

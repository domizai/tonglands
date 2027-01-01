/** How the world is doing as a whole, on the right, as long as nothing in it is being looked at. */

import { For, Show } from "solid-js";
import type { Being, Status as Now } from "../net/link";
import { Arrow, Compass } from "./Compass";
import { filled } from "./meters";
import { type About, dealt, statusOf, trouble } from "./state";
import { ValueList } from "./ValueList";
import { Who } from "./Who";
import { dayOf, type Event, when } from "./words";
import { Long } from "./Long";
import { hint } from "./shortcuts";

export function Status(props: { now: Now; beings: Being[]; events: Event[]; about: About; yaw: number; colour: (id: string) => string; go: (id: string) => void; visit: (x: number, y: number) => void; close: () => void }) {
  const alive = () => props.beings.filter((b) => b.alive);
  /** With the day wherever another one begins. */
  const events = () => props.events.map((e, i, all) => {
    const day = dayOf(e.tick, props.about.dayTicks);
    return { ...e, day: i && dayOf(all[i - 1].tick, props.about.dayTicks) === day ? undefined : day };
  });
  const groups = () => statusOf(props.now, props.beings, props.about);
  return (
    <section class="panel details status" aria-label="Status of the world">
      <header>
        <h2>Status</h2>
        <button type="button" class="close" onClick={props.close} aria-label="Close" title={hint("Close", "status")}>×</button>
      </header>
      <div class="inside">
        <For each={trouble(props.now)}>{(text) => <p class="note" role="alert">{text}</p>}</For>
        <Show when={dealt(props.now, props.about.dayTicks)}>{(text) => <p class="done" role="status">{text()}</p>}</Show>
        <div class="directions"><h3>Compass</h3><Compass yaw={props.yaw} /></div>
        <ValueList groups={groups().slice(0, 2)} />
        <Show when={alive().length}>
          <ul class="long all-of-them" tabindex="0" aria-label="Everybody alive">
            <For each={alive()} keyed={(b) => b.id}>
              {(b) => (
                <li>
                  <Who id={b().id} colour={props.colour} go={props.go} />
                  <small>{b().human ? "you" : b().state}</small>
                  <div class={`bar-of ${filled(b().energy, b().starving).level}`} title={`${Math.round(b().energy).toLocaleString("en-GB")} energy`}><i style={{ width: `${filled(b().energy, b().starving).share * 100}%` }} /></div>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <ValueList groups={groups().slice(2)} drawn={(name) => (name === "Wind" ? <Arrow angle={props.now.wind_dir} yaw={props.yaw} /> : null)} />
        <Long title="Events" kind="events" items={events()}>
          {(e) => (
            <>
              <Show when={e.day}>{(day) => <strong>Day {day()}</strong>}</Show>
              <Show when={e.x !== undefined && e.y !== undefined} fallback={<span>{e.text}</span>}>
                <button type="button" title="Go there" onClick={() => props.visit(e.x!, e.y!)}>{e.text}</button>
              </Show>
              <time>{when(e.tick, props.about.dayTicks, false)}</time>
            </>
          )}
        </Long>
      </div>
    </section>
  );
}

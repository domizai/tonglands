/** What one sets once and then leaves alone: a small panel above the buttons, with a switch for each. Below them are buttons
 *  for what has a panel of its own. */

import { For, onSettled } from "solid-js";

export interface Setting {
  name: string;
  on: boolean;
  /** Said when one points at it. */
  title: string;
  /** Beside the name, if there is something to say. */
  note?: string;
  /** This is where one has to go first. */
  calls?: boolean;
  turn(on: boolean): void;
}

export function Settings(props: { all: Setting[]; /** `on`: its panel is open. */ panels: Setting[]; close: () => void }) {
  onSettled(() => {
    const away = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest(".settings, .opens-settings"))) props.close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  });
  return (
    <section class="settings" aria-label="Settings">
      <h2>Settings</h2>
      <For each={props.all} keyed={(s) => s.name}>
        {(s) => (
          <label title={s().title}>
            <span>{s().name}<small>{s().note}</small></span>
            <button type="button" class="switch" role="switch" aria-checked={s().on ? "true" : "false"} aria-label={s().name} onClick={() => s().turn(!s().on)}><i /></button>
          </label>
        )}
      </For>
      <div class="opens">
        <For each={props.panels} keyed={(p) => p.name}>
          {(p) => <button type="button" class={p().calls ? "calls" : ""} aria-pressed={p().on ? "true" : "false"} title={p().title} onClick={() => { p().turn(!p().on); props.close(); }}>{p().name}</button>}
        </For>
      </div>
    </section>
  );
}

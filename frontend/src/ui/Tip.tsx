import { Show } from "solid-js";

/** A bubble above a button, like what a Tongling says: for something one should find the first time. `aside`: above the last button of the
 *  bar, so it reaches to the left. Without `close` it stays until what it says is done. */
export function Tip(props: { title: string; text: string; aside?: boolean; open: () => void; close?: () => void }) {
  return (
    <div class={["tip", { aside: !!props.aside }]} role="note">
      {/* Like the button itself: a press beside the settings would close them again. */}
      <button type="button" class="says opens-settings" onClick={props.open}><b>{props.title}</b>{props.text}</button>
      <Show when={props.close}>{(close) => <button type="button" class="close" onClick={() => close()()} aria-label="Close" title="Close">×</button>}</Show>
    </div>
  );
}

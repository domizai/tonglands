import { type Element, onSettled, Show } from "solid-js";

const EDGE = 10; // px that stay free beside it

/** A bubble above a button, like what a Tongling says: for something one should find the first time. `press`: what stands on that button, which
 *  is shown small in it, or nobody would know which one is meant. `aside`: above the last button of the bar, so it reaches to the left. Without
 *  `close` it stays until what it says is done. */
export function Tip(props: { title: string; text: string; press: Element; aside?: boolean; open: () => void; close?: () => void }) {
  const touch = matchMedia("(pointer: coarse)").matches;
  let it!: HTMLDivElement;
  /** On a narrow screen it moves aside as far as it must to be seen as a whole; its arrow stays on the button. */
  const fit = () => {
    it.style.setProperty("--aside", "0px");
    const { left, right } = it.getBoundingClientRect();
    it.style.setProperty("--aside", `${Math.round(Math.max(EDGE - left, Math.min(0, innerWidth - EDGE - right)))}px`);
  };
  onSettled(() => {
    if (props.aside) return;
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  });
  return (
    <div ref={it} class={["tip", { aside: !!props.aside }]} role="note">
      {/* Like the button itself: a press beside the settings would close them again. */}
      <button type="button" class="says opens-settings" onClick={props.open}>
        <b>{props.title}</b>{props.text}
        <span class="press">{touch ? "Tap" : "Click"} on <i class="mini">{props.press}</i></span>
      </button>
      <Show when={props.close}>{(close) => <button type="button" class="close" onClick={() => close()()} aria-label="Close" title="Close">×</button>}</Show>
    </div>
  );
}

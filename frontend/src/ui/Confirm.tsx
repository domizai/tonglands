/** A question in the middle of the page that has to be answered first: before something that can't be undone. */

import type { JSX } from "@solidjs/web";
import { onSettled } from "solid-js";

export function Confirm(props: { title: string; yes: string; does: () => void; close: () => void; children: JSX.Element }) {
  let box!: HTMLDialogElement;
  onSettled(() => void box.showModal());
  return (
    <dialog
      class="confirm" ref={box} role="alertdialog" aria-labelledby="confirm" aria-describedby="confirm-what"
      onCancel={(e) => { e.preventDefault(); props.close(); }}
      onKeyDown={(e) => e.stopPropagation() /* Escape is for this alone, not for the panel behind it */}
      onClick={(e) => { if (e.target === box) props.close(); } /* beside it */}
    >
      <div>
        <h2 id="confirm">{props.title}</h2>
        <div id="confirm-what">{props.children}</div>
        <div class="ways">
          <button type="button" autofocus onClick={props.close}>Cancel</button>
          <button type="button" class="danger" onClick={() => { props.close(); props.does(); }}>{props.yes}</button>
        </div>
      </div>
    </dialog>
  );
}

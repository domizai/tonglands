import { For } from "solid-js";
import { named } from "./words";

/** A creature's name with its colour. A click goes there. */
export function Who(props: { id: string; colour: (id: string) => string; go?: (id: string) => void }) {
  return (
    <button type="button" class="who" title={`Go to ${props.id}`} onClick={() => props.go?.(props.id)}>
      <i style={{ background: props.colour(props.id) }} />
      {props.id}
    </button>
  );
}

/** Sentences in which the names of creatures can be clicked. */
export function Named(props: { text: string; beings: string[]; colour: (id: string) => string; go: (id: string) => void }) {
  return <For each={named(props.text, props.beings)}>{(part) => (part.id ? <Who id={part.text} colour={props.colour} go={props.go} /> : <>{part.text}</>)}</For>;
}

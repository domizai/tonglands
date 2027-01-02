/** Icons that more than one panel has. */

/** An arrow down onto a line. */
export const Down = () => (
  <svg viewBox="0 0 12 12" width="18" height="18" aria-hidden="true">
    <path d="M5 1h2v4h2v1h-1v1h-1v1h-2v-1h-1v-1h-1v-1h2zM2 10h8v1h-8z" />
  </svg>
);

/** Two sliders: the settings. */
export const Sliders = (props: { size?: number; /** Said where nothing else says what it is. */ label?: string }) => (
  <svg viewBox="0 0 12 12" width={props.size ?? 18} height={props.size ?? 18} role={props.label ? "img" : undefined} aria-label={props.label} aria-hidden={props.label ? undefined : "true"}><path d="M0 3h7v-1h3v1h2v1h-2v1h-3v-1h-7zM0 8h2v-1h3v1h7v1h-7v1h-3v-1h-2z" /></svg>
);

/** A bin with its lid, of square pixels as the other icons. */
export const Trash = () => (
  <svg viewBox="0 0 12 12" width="18" height="18" aria-hidden="true">
    <path fill-rule="evenodd" d="M4 0h4v1h3v2h-10v-2h3zM2 4h8v8h-8zM4 5v5h1v-5zM7 5v5h1v-5z" />
  </svg>
);

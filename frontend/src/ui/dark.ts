/** The interface is dark while it is night in the world, as told by the light in the picture: from about a quarter to eight in the
 *  evening until about six in the morning. The colours are in style.css. */

/** How far into the night it has to be (Stage.nighttime, 0 to 1) to turn dark, and to stay dark. */
const [FALLS, LIFTS] = [0.5, 0.4];
/** If a whole day is over in fewer seconds, it stays as it is: it would only flicker. */
export const HASTE = 20;

/** Whether it should be dark now. `was`: whether it is; `day`: how many seconds a day of the world takes at the moment. */
export function dims(was: boolean, night: number, day = Infinity): boolean {
  if (day < HASTE) return was;
  return night > (was ? LIFTS : FALLS);
}

export const isDark = () => document.documentElement.classList.contains("dark");

/** Follows the light, whenever it is told of it. */
export function dim(night: number, day?: number): void {
  document.documentElement.classList.toggle("dark", dims(isDark(), night, day));
}

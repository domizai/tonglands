/** What a person can do in the world, and what happens to them, in words. */

import type { Outside } from "../net/link";

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export const hearers = (near: string[]) => (near.length ? `${listed(near)} can hear you` : "Nobody is near enough to hear you");

/** How far the present tick has got: how many of all are ready for the next one. Those who have nothing to decide are from the beginning. */
export const ready = (left: number, all: number): string => `${Math.max(0, all - left)} of ${all} ${all === 1 ? "Tongling" : "Tonglings"} ready`;
export const stillThinking = (left: string[]): string => `Still thinking: ${listed(left)}`;

/** Why one can't do anything yet. A few names say more than all of them. */
export function waitingFor(names: string[], walks = false, asleep = 0): string {
  if (asleep) return `Asleep for about ${asleep} more ${asleep === 1 ? "hour" : "hours"}`;
  if (walks) return `On the way, ${waitingFor(names).replace("W", "w")}`;
  const [first, others] = names.length > 3 ? [names.slice(0, 2), names.length - 2] : [names, 0];
  return names.length ? `Waiting for ${listed(others ? [...first, `${others} others`] : first)} to think` : "Waiting for the next tick";
}

/** Speech is in the chat, and that one has arrived one sees. */
const SEEN_ANYWAY = /^t\d+: (?:$|you say "|.*says "|you arrive at |you are already next to |you get within )/;
/** One line of what happened, as it is shown. */
export const told = (line: string) => line.replace(/^t\d+: /, "").replace(/^./, (c) => c.toUpperCase());

/** The last things that happened, without what one sees anyway. */
export const news = (happened: string[], most = 3): string[] => happened.filter((l) => l && !SEEN_ANYWAY.test(l)).slice(-most).map(told);

/** The lines that came after `seen`, as they were sent, each once: all, if that one is so old that it isn't among them any more. */
export function since(happened: string[], seen: string | null, most = 3): string[] {
  const lines = happened.filter((l) => l && !SEEN_ANYWAY.test(l));
  return [...new Set(lines.slice(seen === null ? 0 : lines.lastIndexOf(seen) + 1))].slice(-most);
}

/** Who is meant by an "@" at the end of what has been typed so far: the first of `names` that begins like that. */
export function proposal(text: string, names: string[]): string | null {
  const m = /(?:^|\s)@([^\s@]*)$/.exec(text);
  if (!m) return null;
  const typed = m[1].toLowerCase();
  const name = names.find((n) => n.toLowerCase().startsWith(typed));
  return name && name.toLowerCase() !== typed ? name : null;
}

/** The text with the name written out. */
export const completed = (text: string, name: string) => text.replace(/@[^\s@]*$/, `@${name} `);

/** Whom a text speaks to, the first one, if it is one of `names`. */
export function mentioned(text: string, names: string[]): string | null {
  for (const [, word] of text.matchAll(/@([A-Za-zÀ-ÿ0-9]+)/g)) {
    const name = names.find((n) => n.toLowerCase() === word.toLowerCase());
    if (name) return name;
  }
  return null;
}

/** How one's last being ended, and who is left of it. */
export function epitaph({ id, cause, days, children }: NonNullable<Outside["died"]>): string {
  const how = cause === "old age" ? "died of old age" : cause === "starved" ? "starved" : `was ${cause}`;
  return `${id} ${how} after ${days} ${days === 1 ? "day" : "days"}.${children.length ? ` ${listed(children)} ${children.length === 1 ? "lives" : "live"} on.` : ""}`;
}

/** Which of the eight ways over the cells is meant by a direction on the screen. `yaw`: how far the world is turned. */
export function wayOf(right: number, up: number, yaw: number): [x: number, y: number] {
  const [x, y] = [right * Math.cos(yaw) - up * Math.sin(yaw), -right * Math.sin(yaw) - up * Math.cos(yaw)];
  if (!right && !up) return [0, 0];
  const eighth = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4);
  return [Math.round(Math.cos(eighth)) + 0, Math.round(Math.sin(eighth)) + 0];
}

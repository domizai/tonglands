/** What a creature's face shows. It only follows what the creature itself knows: whoever hasn't noticed
 *  a theft doesn't look angry. */

import type { Happening } from "../net/link";
import type { Mood } from "./creature";

const LASTS = 4; // seconds on the screen, at any speed of the simulation

/** Who feels what about something that happened. */
export function feelings(e: Happening): [id: string, mood: Mood][] {
  const all = (mood: Mood, ...ids: (string | undefined)[]) => ids.filter((i) => i !== undefined).map((i): [string, Mood] => [i, mood]);
  const to = typeof e.to === "string" ? e.to : undefined;
  switch (e.kind) {
    case "attack":
      return [...all("angry", e.agent), ...all("scared", to)];
    case "caught_fire":
    case "lightning_hit":
    case "bitten":
    case "stalked":
    case "monster_struck":
      return all("scared", e.agent);
    case "stole": // if it worked, the other one knows nothing of it
      return e.landed ? [] : all("angry", e.of);
    case "died":
      return all("surprised", ...(e.seen_by ?? []));
    case "born":
      return all("happy", e.agent, ...(e.parents ?? []));
    case "called":
      return all("surprised", ...(e.heard_by ?? []));
    case "gave":
      return all("happy", to);
    case "traded":
      return all("happy", e.agent, to);
    case "ate":
      return e.sick ? all("scared", e.agent) : all("happy", e.agent);
    case "fished":
      return e.amount ? all("happy", e.agent) : [];
    case "hunted":
      return e.killed ? all("happy", e.agent) : [];
    default:
      return [];
  }
}

const strong = (m: Mood) => m === "scared" || m === "angry";

export class Temper {
  /** Told that it will starve soon; warned of a wildfire close by. */
  starving = false;
  fire = false;
  /** What it feels for longer: "angry", "scared", "happy", "sad", "lonely" or "". */
  mind = "";
  private felt: Mood = "calm";
  private left = 0;
  private speaking = 0;

  feel(mood: Mood): void {
    if (this.left > 0 && strong(this.felt) && !strong(mood)) return; // a bite of food doesn't end a fright
    [this.felt, this.left] = [mood, LASTS];
  }

  speak(seconds: number): void {
    this.speaking = seconds;
  }

  pass(dt: number): void {
    this.left = Math.max(0, this.left - dt);
    this.speaking = Math.max(0, this.speaking - dt);
  }

  get mood(): Mood {
    if (this.speaking > 0) return "talking";
    if (this.left > 0 && strong(this.felt)) return this.felt;
    if (this.fire) return "scared";
    if (this.left > 0) return this.felt;
    if (this.mind === "angry" || this.mind === "scared") return this.mind;
    if (this.starving) return "hungry";
    return this.mind === "happy" || this.mind === "sad" || this.mind === "lonely" ? this.mind : "calm";
  }
}

/** Sunrise and sunset, on top of the usual light over the day: the sun gets low and deep in colour, the sky opposite
 *  turns violet, and the background and the haze take on some of it. With no strength, nothing of it is there. */

import { Color, type ColorRepresentation, MathUtils } from "three";

export interface Twilight {
  /** 0: none, 1: as strong as it gets. */
  strength: number;
  /** How long one lasts, in hours, counted where it is at least half as strong as at its best. */
  hours: number;
  /** How far the sun goes down towards the horizon, 0 to 1: the lower, the longer the shadows. */
  low: number;
}

/** When they are at their best. */
export const SUNRISE = 6.4;
export const SUNSET = 19.1;

/** Degrees above the ground: any lower, and there would be nothing but shadow. */
export const LOWEST = 11;

const color = (c: ColorRepresentation) => new Color(c);
/** Mornings are rosy and clear, evenings orange and violet. */
const DAWN = { sun: color("#ffa678"), air: color("#b9a0ea"), ground: color("#a5747e"), tint: color("#ffd9cf") };
const DUSK = { sun: color("#ff9440"), air: color("#9c7cdc"), ground: color("#a05c58"), tint: color("#ffc7a6") };

/** How much of a sunrise or a sunset there is at this hour, 0 to 1. Comes and goes gently. */
export function glowing(hour: number, hours: number): number {
  const away = Math.min(Math.abs(hour - SUNRISE), Math.abs(hour - SUNSET)) / Math.max(0.1, hours);
  return away < 1 ? (Math.cos(away * Math.PI) + 1) / 2 : 0;
}

/** How high the sun stands, in degrees, if it usually stands at `high`. */
export const height = (hour: number, high: number, t: Twilight) => MathUtils.lerp(high, Math.min(high, LOWEST), glowing(hour, t.hours) * t.strength ** 0.5 * t.low);

/** How many times as strong the sun is: it has to gild the grass, which would only get darker from orange light. */
export const stronger = (hour: number, t: Twilight) => 1 + 0.9 * glowing(hour, t.hours) * t.strength;

export interface Light {
  sun: Color;
  air: Color;
  ground: Color;
}

/** Colours the light of this hour, in place. Returns what background and haze are multiplied with. */
export function colour(light: Light, hour: number, t: Twilight): Color {
  const s = glowing(hour, t.hours) * t.strength;
  const to = hour < 12 ? DAWN : DUSK;
  light.sun.lerp(to.sun, s);
  light.air.lerp(to.air, s);
  light.ground.lerp(to.ground, s);
  // In a few steps, as every new tone means a new background.
  return new Color(1, 1, 1).lerp(to.tint, Math.round(s * 40) / 40);
}

/** Aerial perspective: the further away something is, the more it fades into one muted slate blue, as in a
 *  landscape painting. The colour is the paint "Distance" (SW 6243) by Sherwin-Williams. */

import { Color } from "three";
import * as palette from "./palette";

export const haze = {
  /** 0: none, 1: what is furthest away is all but gone. */
  hazeStrength: { value: 0 },
  hazeColor: { value: new Color() },
  /** Distance from the camera to the middle of the world, and from there to its far corner. */
  hazeMiddle: { value: 200 },
  hazeReach: { value: 50 },
};

/** `bright`: 1 by day, less at night: haze is only as bright as the light in it, and has its `tint`. */
export function setHaze(middle: number, reach: number, bright: number, tint?: Color): void {
  haze.hazeMiddle.value = middle;
  haze.hazeReach.value = Math.max(1, reach);
  haze.hazeColor.value.copy(palette.distance).multiplyScalar(bright);
  if (tint) haze.hazeColor.value.multiply(tint);
}

/** For shaders: hazy(color, how far from the camera). */
export const HAZE = `
  uniform float hazeStrength, hazeMiddle, hazeReach;
  uniform vec3 hazeColor;
  vec3 hazy(vec3 color, float far) {
    // It begins a little in front of the middle and gathers towards the back.
    float s = clamp((far - hazeMiddle) / hazeReach * 0.72 + 0.4, 0.0, 1.0);
    return mix(color, hazeColor, hazeStrength * 0.96 * pow(s, 1.25));
  }`;

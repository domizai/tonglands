/** What everything else has to know of a wildfire: a map with one point for every cell. Red: how much light falls there,
 *  green: how scorched it is, blue: how high the ground lies, alpha: how strongly it burns. */

import { type DataTexture, Vector2 } from "three";
import * as palette from "./palette";

const { flame, heart } = palette.made;

export const fire = {
  fireMap: { value: null as DataTexture | null },
  fireSize: { value: new Vector2(1, 1) },
  /** 0 as long as nothing burns and no ash lies anywhere. */
  fireThere: { value: 0 },
  fireLight: { value: 0 },
  /** The pattern of charcoal and ash: how clear it is, 0 one even tone, and how coarse, 1 as it was made. */
  fireMottled: { value: 1 },
  fireCoarse: { value: 1 },
  fireTime: { value: 0 },
  fireGlow: { value: palette.wildfire.glow },
  fireBody: { value: flame },
  fireHeart: { value: heart },
  fireTip: { value: palette.wildfire.tip },
  fireSoot: { value: palette.wildfire.black },
  fireAsh: { value: palette.wildfire.ash },
  /** How much of burnt ground is brown soil with the same pixels in it as grass, 0 to 1; the rest is charcoal and ash. */
  fireSoil: { value: 0 },
  fireSinged: { value: palette.wildfire.singed },
};

/** For fragment shaders: fireAt(place) reads the map, blaze(place) is how much light of a fire arrives at a place. */
export const FIRE = `
  uniform sampler2D fireMap;
  uniform vec2 fireSize;
  uniform float fireThere, fireLight, fireTime, fireMottled, fireCoarse, fireSoil;
  uniform vec3 fireGlow, fireBody, fireSoot, fireAsh, fireSinged;
  vec4 fireAt(vec2 p) { return texture2D(fireMap, p / fireSize + 0.5); }
  float fireHash(vec2 i) {
    vec3 q = fract(vec3(i.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float fireGrit(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(fireHash(i), fireHash(i + vec2(1.0, 0.0)), f.x), mix(fireHash(i + vec2(0.0, 1.0)), fireHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float blaze(vec3 p) {
    vec4 there = fireAt(p.xz);
    float flicker = 1.0 + 0.13 * sin(fireTime * 9.0 + p.x * 1.3) + 0.1 * sin(fireTime * 13.7 - p.z * 1.7);
    // Less further up, and none inside the ground, on the cut sides of the block.
    return there.r * exp(-max(0.0, p.y - there.b - 1.2) * 0.4 - max(0.0, there.b - p.y - 0.25) * 3.5) * flicker * fireLight;
  }`;

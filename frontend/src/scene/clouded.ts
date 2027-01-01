/** For shaders: the outline of whoever is below a cloud (outlines.ts). `cloud`: how solid the cloud is there, 0 to 1. The colour, and in
 *  `a` how much of it shows: through the thin edge of a cloud one sees the creature itself, and only further in its outline. */
export const CLOUDED = `
  uniform sampler2D bodies;
  uniform bool anyone;
  vec4 clouded(ivec2 at, float cloud) {
    if (!anyone || cloud < 0.2) return vec4(0.0);
    vec4 body = texelFetch(bodies, at, 0);
    return vec4(body.rgb, body.a == 0.0 ? 0.0 : smoothstep(0.2, 0.55, cloud));
  }`;

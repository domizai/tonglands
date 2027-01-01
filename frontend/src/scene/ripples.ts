/** The waves as light on the water: how they tilt its surface at every place. Two waves alone lie over each other as a grid that repeats
 *  every three or four cells, and on a lake it shows like the pattern of a wallpaper. So there are several, of many lengths and from many
 *  sides, none of them a multiple of another, bent a little out of line, and stronger in some places than in others, as where wind
 *  touches the water. The bed is bent by the same ones (bed.ts). */

/** How they look; the same for all water, and for the shader of its bed as well. */
export const ripples = {
  /** 0: the two regular waves alone, 1: all of it. */
  waterVariety: { value: 1 },
  /** How far they tilt the water: 1 is usual, 0 a mirror. */
  waterRough: { value: 1 },
  /** How long they are, 1 is usual. */
  waterSize: { value: 1 },
  /** How much calm places and ruffled ones differ, 1 is usual, 0 not at all. */
  waterGusts: { value: 1 },
};

export interface Ripples {
  variety: number;
  rough: number;
  size: number;
  gusts: number;
}

export function setRipples({ variety, rough, size, gusts }: Ripples): void {
  ripples.waterVariety.value = variety;
  ripples.waterRough.value = rough;
  ripples.waterSize.value = Math.max(0.1, size);
  ripples.waterGusts.value = gusts;
}

export interface Wave {
  /** Which way it runs, in degrees, and how long it is in cells. */
  way: number;
  long: number;
  /** How far it tilts the water. */
  steep: number;
}

/** They run with the wind, more or less. */
export const WAVES: Wave[] = [
  { way: 128, long: 5.9, steep: 0.05 },
  { way: 71, long: 4.3, steep: 0.058 },
  { way: 188, long: 3.7, steep: 0.06 },
  { way: 103, long: 2.9, steep: 0.052 },
  { way: 222, long: 7.3, steep: 0.042 },
  { way: 157, long: 2.3, steep: 0.043 },
];
/** Finer ones. */
export const FINE: Wave[] = [
  { way: 24, long: 1.37, steep: 0.036 },
  { way: 109, long: 1.19, steep: 0.036 },
  { way: 171, long: 1.61, steep: 0.034 },
];

const parts = ({ way, long, steep }: Wave) => {
  const [a, k] = [(way * Math.PI) / 180, (2 * Math.PI) / long];
  const [x, y] = [Math.cos(a), Math.sin(a)];
  // Long waves are the faster ones, as on real water.
  return { kx: x * k, ky: y * k, runs: 0.95 * Math.sqrt(k), sx: x * steep, sy: y * steep };
};

const f = (v: number) => v.toFixed(4);
const sum = (waves: Wave[], to: string) =>
  waves.map(parts).map((w, i) => `${to} += vec2(${f(w.sx)}, ${f(w.sy)}) * cos(q.x * ${f(w.kx)} + q.y * ${f(w.ky)} - t * ${f(w.runs)} + ${f(i * 2.4)});`).join("\n    ");

/** For a fragment shader: `waterSlope(place, seconds)`, the slope of the waves in xy and that of the finer ones in zw. */
export const RIPPLES = `
  uniform float waterVariety, waterRough, waterSize, waterGusts;
  float rippleHash(vec2 i) {
    vec3 q = fract(vec3(i.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float rippleNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(rippleHash(i), rippleHash(i + vec2(1.0, 0.0)), f.x), mix(rippleHash(i + vec2(0.0, 1.0)), rippleHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  vec4 waterSlope(vec2 place, float t) {
    vec2 p = place / waterSize;
    // The two that move the corners of the water.
    float c = cos(p.y * 2.1 - t * 1.1 + p.x * 0.6);
    vec2 bend = p + 0.35 * sin(p.yx * 0.9 + t * 0.3);
    vec4 plain = vec4(0.085 * cos(p.x * 1.7 + t * 1.3) + 0.027 * c, 0.0945 * c, 0.05 * cos(bend.x * 4.3 + bend.y * 1.9 - t * 1.9), 0.05 * cos(bend.y * 4.9 - bend.x * 1.4 + t * 1.6));
    if (waterVariety <= 0.0) return plain * waterRough;
    vec2 q = p + 1.6 * (vec2(rippleNoise(p * 0.21 + 3.7), rippleNoise(p.yx * 0.19 + 41.3)) - 0.5);
    vec2 wide = vec2(0.0), fine = vec2(0.0);
    ${sum(WAVES, "wide")}
    ${sum(FINE, "fine")}
    // Gusts wander over it: calm here, ruffled there.
    float gust = 0.62 * rippleNoise(place * 0.085 + vec2(t * 0.021, -t * 0.024)) + 0.38 * rippleNoise(place * 0.23 + vec2(t * 0.05, -t * 0.045) + 17.0);
    float strong = max(0.0, 1.05 + waterGusts * 1.2 * (smoothstep(0.2, 0.8, gust) - 0.5));
    return mix(plain, vec4(wide, fine) * strong, waterVariety) * waterRough;
  }
`;

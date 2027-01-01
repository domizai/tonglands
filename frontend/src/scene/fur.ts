/** Short fur: hairs that aren't there. The skin stays as smooth as it is; a small height map of combed hairs, repeated all over
 *  it, tells the light which way each spot faces (normal mapping). With parallax occlusion mapping the line of sight is followed
 *  down into that map besides, so that hairs in front hide what lies behind them, and seen from the side the coat has depth.
 *
 *  A surface can't stick out further than it does, so at the edge of a body hairs can only be made by leaving out what lies
 *  between them (`frayed`). */

import { BufferAttribute, type BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from "three";

export const COATS = ["none", "normal", "parallax"] as const;
export type Coat = (typeof COATS)[number];
export interface Fur {
  coat: Coat;
  /** How long the hairs lie on the skin, 1 being about eight times as long as they are thick. */
  long: number;
  /** How thick the coat is: how deep one sees into it, in units in which a body is 1.37 high. */
  deep: number;
  /** How thick they are, 1 being as they were made. */
  thick: number;
  /** How strongly they catch the light. */
  relief: number;
  /** How dark it is between them, 0 to 1. */
  shade: number;
  /** How far in from its edge a body is frayed, 0 to 1. */
  frayed: number;
}
export const FUR: Fur = { coat: "none", long: 0.45, deep: 0.045, thick: 1.8, relief: 0.6, shade: 0.5, frayed: 0.35 };

/** How often the map goes around a body of average width, if hairs are as thick as they were made; and that way around, in its units. */
const AROUND = 6;
const GIRTH = 2 * Math.PI * 0.55;

export const coatValues = () => ({ hairMap: { value: null as DataTexture | null }, hairCoat: { value: 0 }, hairLong: { value: 1 }, hairDeep: { value: 0 }, hairMany: { value: AROUND }, hairRelief: { value: 0 }, hairShade: { value: 0 }, hairFrayed: { value: 0 } });
export type CoatValues = ReturnType<typeof coatValues>;
const tonglings = coatValues();
let map: DataTexture | undefined;

/** Gives all Tonglings such a coat, or all others that share these values. */
export function groom(f: Fur, uniforms: CoatValues = tonglings): void {
  uniforms.hairCoat.value = COATS.indexOf(f.coat);
  uniforms.hairLong.value = Math.max(0.1, f.long);
  uniforms.hairDeep.value = f.deep;
  uniforms.hairMany.value = AROUND / Math.max(0.2, f.thick);
  uniforms.hairRelief.value = f.relief;
  uniforms.hairShade.value = f.shade;
  uniforms.hairFrayed.value = f.frayed;
  if (f.coat !== "none") uniforms.hairMap.value = map ??= hairs();
}

/** Where every corner lies in the coat: how far around the upright axis, 0 to 1, how far up along the skin, and how wide the
 *  part is compared with a body. `along`: the way up along the skin; `size`: how much smaller than drawn the part
 *  is shown; `axis`: where its middle is at a height, if it is crooked. */
export function comb(g: BufferGeometry, radius: number, along: (r: number, y: number) => number = (_, y) => y, size = 1, axis: (y: number) => number = () => 0): BufferGeometry {
  const p = g.getAttribute("position");
  const out = new Float32Array(p.count * 3);
  for (let f = 0; f < p.count; f += 3) {
    const corners = [0, 1, 2].map((k) => ({ x: p.getX(f + k) - axis(p.getY(f + k)), y: p.getY(f + k), z: p.getZ(f + k) }));
    const at = corners.map(({ x, z }) => (Math.hypot(x, z) < 1e-5 ? NaN : Math.atan2(x, z) / (2 * Math.PI) + 0.5));
    // A facet across the seam goes on beyond it, and one at a pole points to the middle of its other corners.
    const first = at.find((u) => !Number.isNaN(u)) ?? 0;
    const whole = at.map((u) => (u - first > 0.5 ? u - 1 : u - first < -0.5 ? u + 1 : u));
    const known = whole.filter((u) => !Number.isNaN(u));
    const middle = known.reduce((a, b) => a + b, 0) / Math.max(1, known.length);
    corners.forEach(({ x, y, z }, k) => out.set([Number.isNaN(whole[k]) ? middle : whole[k], along(Math.hypot(x, z), y) * size, (radius * size) / 0.55], (f + k) * 3));
  }
  g.setAttribute("fuzz", new BufferAttribute(out, 3));
  return g;
}

/** The way up along a turned outline, for any point on it. */
export function alongside(rings: [r: number, y: number][]): (r: number, y: number) => number {
  const ways = [0];
  rings.slice(1).forEach(([r, y], i) => ways.push(ways[i] + Math.hypot(r - rings[i][0], y - rings[i][1])));
  return (_, y) => {
    let i = rings.findIndex(([, h]) => h >= y - 1e-6);
    if (i < 0) i = rings.length - 1;
    if (i === 0) return ways[rings.findIndex(([, h], k) => Math.abs(h - y) > 1e-6 || k === rings.length - 1) - 1] ?? 0;
    const [a, b] = [rings[i - 1][1], rings[i][1]];
    return ways[i - 1] + (ways[i] - ways[i - 1]) * (b > a ? Math.min(1, (y - a) / (b - a)) : 1);
  };
}

const SIZE = 256;
/** Hairs, lying one over the other like shingles: each rises from its root to its tip, which hangs over the next one. It goes on
 *  at every edge. Red: how high it is; green: something of its own for each hair, for its colour. */
export function hairs(size = SIZE, across = 26, rows = 7): DataTexture {
  const height = new Float32Array(size * size);
  const own = new Float32Array(size * size);
  let seed = 7;
  const roll = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff), seed / 0x7fffffff);
  const wide = size / across;
  const long = (size / rows) * 2.1;
  for (let row = 0; row < rows; row++) for (let i = 0; i < across; i++) {
    const [x, y] = [(i + (row % 2) * 0.5 + (roll() - 0.5) * 0.9) * wide, (row + (roll() - 0.5) * 0.9) * (size / rows)];
    const [l, w, lean, curl, tone, lift] = [long * (0.7 + 0.5 * roll()), wide * (0.75 + 0.4 * roll()), (roll() - 0.5) * 0.35, (roll() - 0.5) * 0.3, roll(), 0.82 + 0.18 * roll()];
    // From the root at the top down to the tip.
    for (let dy = 0; dy <= l; dy++) {
      const t = dy / l;
      const half = w * Math.min(1, 0.55 + t * 1.6) * (1 - t ** 3) ** 0.6;
      const middle = x + (lean * t + curl * t * t) * l;
      for (let px = Math.floor(middle - half); px <= Math.ceil(middle + half); px++) {
        const off = Math.abs(px - middle) / Math.max(0.5, half);
        if (off >= 1) continue;
        const h = lift * (0.12 + 0.88 * t ** 0.8) * Math.sqrt(1 - off * off);
        const k = ((((Math.round(y) - dy) % size) + size) % size) * size + (((px % size) + size) % size);
        if (h > height[k]) (height[k] = h), (own[k] = tone);
      }
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < height.length; k++) data.set([height[k] * 255, own[k] * 255, 0, 255], k * 4);
  const map = new DataTexture(data, size, size, RGBAFormat);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter; // from afar the hairs run into one even tone instead of flickering
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** For the material of a creature. `hairy`: for the shader, whether there is hair on what has this colour. */
export function furry(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }, hairy: string, values: CoatValues = tonglings): void {
  Object.assign(shader.uniforms, values);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec3 fuzz;\nvarying vec3 vFuzz;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFuzz = fuzz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>
      uniform sampler2D hairMap;
      uniform float hairCoat, hairLong, hairDeep, hairMany, hairRelief, hairShade, hairFrayed;
      varying vec3 vFuzz;
      vec3 hairTilt = vec3(0.0);`)
    // After it has got its own colour, which is darker between hairs; the light comes later.
    .replace("#include <alphamap_fragment>", `#include <alphamap_fragment>
      if (hairCoat > 0.5 && vFuzz.z > 0.0) {
        // It goes around a whole number of times, or there would be a seam at the back.
        float times = max(1.0, floor(hairMany * vFuzz.z + 0.5));
        float up = times / (vFuzz.z * ${GIRTH.toFixed(4)} * hairLong);
        vec2 uv = vec2(vFuzz.x * times, vFuzz.y * up);
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        if (${hairy}) {
          vec3 n = normalize(dot(vSoft, vSoft) > 0.01 ? vSoft : cross(dFdx(-vViewPosition), dFdy(-vViewPosition)));
          vec3 look = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
          float facing = max(0.0, dot(n, look));
          // How the map changes as one moves over the skin, whatever size and shape the skin has here.
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          vec3 rx = cross(py, n), ry = cross(n, px);
          float area = dot(px, rx);
          area = abs(area) < 1e-9 ? 1e-9 : area;
          vec3 ofU = (rx * dx.x + ry * dy.x) / area, ofV = (rx * dx.y + ry * dy.y) / area;
          float deep = hairDeep * up / max(1e-6, length(ofV)); // as large as it is on the screen

          if (hairFrayed > 0.0) {
            float edge = facing / (hairFrayed * 0.9);
            if (edge < 1.0 && textureGrad(hairMap, uv, dx, dy).r < (1.0 - edge) * 0.75) discard;
          }
          if (hairCoat > 1.5) {
            // Down along the line of sight until it meets a hair, then back to where exactly it did.
            const float STEPS = 18.0;
            vec3 aside = -(look - n * dot(n, look)) / max(0.25, facing) * deep;
            vec2 way = vec2(dot(ofU, aside), dot(ofV, aside)) / STEPS;
            float was = 1.0, level = 1.0, h = textureGrad(hairMap, uv, dx, dy).r, before = h;
            for (float i = 0.0; i < STEPS && h < level; i++) {
              was = level; before = h;
              level -= 1.0 / STEPS;
              uv += way;
              h = textureGrad(hairMap, uv, dx, dy).r;
            }
            float over = h - level, under = was - before;
            uv -= way * clamp(over / max(1e-4, over + under), 0.0, 1.0);
          }
          vec2 here = textureGrad(hairMap, uv, dx, dy).rg;
          float next = 1.0 / ${SIZE.toFixed(1)};
          float du = textureGrad(hairMap, uv + vec2(next, 0.0), dx, dy).r - textureGrad(hairMap, uv - vec2(next, 0.0), dx, dy).r;
          float dv = textureGrad(hairMap, uv + vec2(0.0, next), dx, dy).r - textureGrad(hairMap, uv - vec2(0.0, next), dx, dy).r;
          hairTilt = (du * ofU + dv * ofV) / (2.0 * next) * deep * hairRelief;
          diffuseColor.rgb *= mix(1.0, 0.42 + 0.72 * here.r, hairShade) * (1.0 + (here.g - 0.5) * 0.22 * hairShade);
        }
      }`)
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nif (dot(hairTilt, hairTilt) > 0.0) normal = normalize(normal - hairTilt / (1.0 + 0.35 * length(hairTilt)));");
}

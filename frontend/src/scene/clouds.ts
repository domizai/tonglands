/** Clouds one can look into. Above the block lies a layer of air; for every pixel a ray goes through it
 *  and gathers what cloud it meets, and at each step looks towards the sun to see how much light still
 *  arrives. There are clouds only where it rains; 3D noise gives them their billows. The same map casts
 *  their shadows. */

import { GROWN, rising } from "./arise";
import { BoxGeometry, ClampToEdgeWrapping, Color, CustomBlending, Data3DTexture, DataTexture, FloatType, LinearFilter, type Material, Mesh, OneFactor, OneMinusSrcAlphaFactor, RedFormat, RepeatWrapping, RGBAFormat, ShaderMaterial, Vector2, Vector3, type Vector4, ZeroFactor } from "three";
import { Glide } from "./glide";
import { FIRE, fire } from "./firelight";
import { HAZE, haze } from "./haze";
import { HOLLOWS, hollows, IN_HOLLOWS } from "./hollows";
import { FADED, paleness } from "./night";
import { FLASHES, Lightning, storms } from "./lightning";

const FINE = 64; // points of the noise along each edge
const TILE = 9; // cells until the noise repeats
/** Cells the map reaches beyond the block on every side: what the wind brings must already be there. */
export const MARGIN = 3;

/** Billows: round lumps of three sizes, as distances to scattered points. Without seams at its edges. */
export function billows(n = FINE): Uint8Array<ArrayBuffer> {
  const out = new Float32Array(n ** 3);
  let seed = 7;
  const roll = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const [cells, share] of [[4, 0.62], [8, 0.26], [16, 0.12]]) {
    const points = Float32Array.from({ length: cells ** 3 * 3 }, roll);
    const size = cells / n;
    let k = 0;
    for (let z = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++, k++) {
          const [px, py, pz] = [x * size, y * size, z * size];
          const [cx, cy, cz] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
          let near = 9;
          for (let dz = -1; dz <= 1; dz++) {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const [i, j, l] = [cx + dx, cy + dy, cz + dz];
                const at = ((((l + cells) % cells) * cells + ((j + cells) % cells)) * cells + ((i + cells) % cells)) * 3;
                const [ax, ay, az] = [i + points[at] - px, j + points[at + 1] - py, l + points[at + 2] - pz];
                near = Math.min(near, ax * ax + ay * ay + az * az);
              }
            }
          }
          out[k] += Math.max(0, 1 - Math.sqrt(near)) * share;
        }
      }
    }
  }
  let [low, high] = [Infinity, -Infinity];
  for (const v of out) [low, high] = [Math.min(low, v), Math.max(high, v)];
  return Uint8Array.from(out, (v) => ((v - low) / (high - low)) * 255);
}

/** What clouds and all they shade share. */
const shared = {
  /** Red: how much cloud, green: rain, one point per cell and the margin around the block. Blue and alpha: the
   *  same in the state that comes next. */
  map: { value: null as DataTexture | null },
  noise: { value: null as Data3DTexture | null },
  size: { value: new Vector2(1, 1) },
  /** How far the wind has carried the map since it was made; the same for the next state; and how much of that
   *  shows already. */
  shift: { value: new Vector2() },
  shiftNext: { value: new Vector2() },
  next: { value: 0 },
  margin: { value: MARGIN },
  /** Heights of the lower and upper side of the layer. */
  layer: { value: new Vector2(8, 12) },
  sun: { value: new Vector3(0, 1, 0) },
  drift: { value: new Vector3() },
  /** How far clouds fade towards the edge of the block, in cells; 0 cuts them off. */
  edge: { value: 2 },
  /** How dark their shadows are; 0 without clouds. */
  shadow: { value: 0 },
};

/** The noise, made when it is first needed. */
export function billowy(): Data3DTexture {
  if (shared.noise.value) return shared.noise.value;
  const noise = new Data3DTexture(billows(), FINE, FINE, FINE);
  noise.format = RedFormat;
  noise.minFilter = noise.magFilter = LinearFilter;
  noise.wrapS = noise.wrapT = noise.wrapR = RepeatWrapping;
  noise.unpackAlignment = 1;
  noise.needsUpdate = true;
  return (shared.noise.value = noise);
}

/** With this much cover a cloud has no holes, whatever its billows do. */
const GAPLESS = 0.6;

/** For shaders that have the map. */
export const WHERE = `
  /** Cloud and rain over a place, counted from the middle of the block. */
  vec2 sky(vec2 p) {
    vec2 now = texture2D(map, (p - shift) / (size + margin * 2.0) + 0.5).rg;
    if (next <= 0.0) return now;
    return mix(now, texture2D(map, (p - shiftNext) / (size + margin * 2.0) + 0.5).ba, next);
  }
  /** How much of the rain there is falls: only where the cover is close enough for a cloud without gaps. */
  float falls(float cover) { return smoothstep(${GAPLESS.toFixed(2)}, ${(0.85).toFixed(2)}, cover); }
  /** Fades towards the edge of the block, if it should. */
  float rim(vec2 p) {
    vec2 away = size * 0.5 - abs(p);
    return edge > 0.0 ? smoothstep(0.0, edge, min(away.x, away.y)) : 1.0;
  }`;

const density = `
  uniform sampler2D map;
  uniform highp sampler3D noise;
  uniform vec2 size;
  uniform vec2 shift, shiftNext;
  uniform float next, margin;
  uniform vec2 layer;
  uniform vec3 drift;
  uniform float edge;

  ${WHERE}

  /** How much of the sky is covered over a place. */
  float cover(vec2 p) {
    vec2 uv = p / size + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
    return smoothstep(0.08, 0.7, sky(p).r) * rim(p);
  }`;

const cloudMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms: {
      ...shared,
      look: { value: new Vector3(0, -1, 0) },
      sunlight: { value: new Color() },
      skylight: { value: new Color() },
      seen: { value: 1 },
      flashes: { value: [] as Vector4[] },
      flashing: { value: false },
      ...haze,
      paleness,
      bands: { value: 0.6 },
    },
    vertexShader: `
      varying vec3 at;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        at = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 at;
      uniform vec3 look, sun, sunlight, skylight;
      uniform float seen, bands;
      uniform vec4 flashes[${FLASHES}];
      uniform bool flashing;
      ${HAZE}
      ${FADED}
      ${density}

      float cloud(vec3 p, bool fine) {
        float up = (p.y - layer.x) / (layer.y - layer.x);
        if (up < 0.0 || up > 1.0) return 0.0;
        float c = cover(p.xz);
        if (c < 0.02) return 0.0;
        // Flat below, a dome above, and the more cloud the higher it towers.
        vec3 q = (p + drift) / ${TILE.toFixed(1)};
        float n = texture(noise, q).r;
        float hill = texture(noise, vec3(q.x, 0.3, q.z) * 0.7).r;
        float top = (0.28 + 0.72 * c) * (0.62 + 0.53 * hill);
        float dome = smoothstep(0.0, 0.12, up) * (1.0 - smoothstep(top * 0.4, top, up));
        if (fine) n = n * 0.78 + texture(noise, q * 2.7 + 0.37).r * 0.22;
        // Where it rains, the bottom stays closed. Above and around it the billows have their way.
        float core = smoothstep(0.4, ${GAPLESS.toFixed(2)}, c) * smoothstep(0.02, 0.1, up) * (1.0 - smoothstep(0.16, 0.34, up)) * 0.6;
        float billow = (n - 0.5) * 1.75 * min(1.0, c * 2.5); // no wisps of their own where it doesn't rain
        billow -= 0.7 * smoothstep(0.4, 1.4, (up - top) * (layer.y - layer.x)); // nor crumbs far above it, where the layer is thick
        return clamp((c * dome * 1.12 + billow - 0.42 + core) * 2.8, 0.0, 1.0);
      }

      const int STEPS = 74;
      void main() {
        // From where the ray enters the layer to where it leaves it.
        vec3 low = vec3(-size.x * 0.5, layer.x, -size.y * 0.5);
        vec3 high = vec3(size.x * 0.5, layer.y, size.y * 0.5);
        vec3 out3 = (mix(low, high, step(0.0, look)) - at) / look;
        float far = max(0.0, min(out3.x, min(out3.y, out3.z)));
        // The thicker the layer, the more steps it takes, or one would see them.
        int count = int(clamp(34.0 + (layer.y - layer.x - 4.0) * 4.0, 34.0, float(STEPS)));
        float stride = far / float(count);
        // Every pixel begins a little further on than its neighbour, or the steps would show as layers.
        float t = stride * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        float through = 1.0;
        float lit = 0.0;
        float height = 0.0;
        float glow = 0.0;
        for (int i = 0; i < count && through > 0.03; i++, t += stride) {
          vec3 p = at + look * t;
          float d = cloud(p, true);
          if (d <= 0.0) continue;
          float shade = 0.0;
          for (int k = 1; k <= 4; k++) shade += cloud(p + sun * (0.22 * float(k * k) + 0.1), false) * (0.3 + 0.16 * float(k));
          float light = exp(-shade * 1.9) * 0.88 + 0.12 * exp(-shade * 0.35);
          float taken = 1.0 - exp(-d * stride * 2.1);
          lit += through * taken * light;
          if (flashing) {
            for (int k = 0; k < ${FLASHES}; k++) {
              vec3 away = p - flashes[k].xyz;
              glow += through * taken * flashes[k].w * exp(-dot(away, away) / 11.0);
            }
          }
          height += through * taken * (p.y - layer.x) / (layer.y - layer.x);
          through *= 1.0 - taken;
        }
        float solid = 1.0 - through;
        if (solid < 0.01) discard;
        lit /= solid;
        height /= solid;
        glow /= solid;
        // A few broad tones instead of endless ones.
        float steps = 5.0;
        float tone = (floor(lit * steps) + smoothstep(0.3, 0.7, fract(lit * steps))) / steps;
        lit = mix(lit, tone, bands);
        vec3 color = sunlight * lit + skylight * (0.42 + 0.58 * smoothstep(0.0, 0.8, height));
        color += glow * vec3(0.92, 0.98, 1.25) * 1.5; // lit from within
        color = faded(hazy(color, dot(at - cameraPosition, look)), glow * 6.0);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        solid = smoothstep(0.0, 0.92, solid) * seen;
        gl_FragColor = vec4(gl_FragColor.rgb * solid, solid);
      }`,
  });

const names = density.replace(/\bmap\b/g, "skyMap").replace(/\bsize\b/g, "skySize");
/** For shaders: cloudShade(where) is how much of the sunlight clouds take there, 0 to 1. */
export const CLOUD_SHADE = `
  uniform vec3 sunWay;
  uniform float cloudShadow;
  ${names}
  float cloudShade(vec3 here) {
    if (cloudShadow <= 0.0) return 0.0;
    // Up towards the sun, to where the layer is thickest.
    float rise = mix(layer.x, layer.y, 0.3) - here.y;
    vec3 there = here + sunWay * (rise / max(0.2, sunWay.y));
    float c = cover(there.xz);
    float lump = texture(noise, (there + drift) / ${TILE.toFixed(1)}).r;
    return cloudShadow * smoothstep(0.0, 0.6, c * 1.75 + lump * 0.9 - 0.9);
  }`;
const { map: skyMap, noise, size: skySize, shift, shiftNext, next, margin, layer, drift, edge, sun: sunWay, shadow: cloudShadow } = shared;
/** What it needs. */
export const cloudShades = { skyMap, noise, skySize, shift, shiftNext, next, margin, layer, drift, edge, sunWay, cloudShadow };

/** Lets clouds throw their shadow on whatever is made of this material, distance take its colour, and
 *  the night all colours, except near a light. In hollows and under trees it is darker. */
export function clouded<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    // Whatever stands there many times comes up one after the other in a new world.
    Object.assign(shader.uniforms, rising);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${GROWN}`)
      .replace("#include <project_vertex>", "#ifdef USE_INSTANCING\n  transformed *= grown(instanceMatrix[3].xz);\n#endif\n#include <project_vertex>");
    Object.assign(shader.uniforms, { ...cloudShades, ...haze, paleness, ...fire, ...hollows });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${HAZE}\n${FADED}\n${FIRE}\n${HOLLOWS}\n${CLOUD_SHADE}`)
      .replace("#include <aomap_fragment>", IN_HOLLOWS)
      .replace(
        "#include <opaque_fragment>",
        `vec3 here = transpose(mat3(viewMatrix)) * -vViewPosition + cameraPosition;
         outgoingLight *= 1.0 - cloudShade(here);
         float wild = fireThere > 0.0 ? blaze(here) : 0.0;
         outgoingLight += diffuseColor.rgb * fireGlow * wild * 1.5;
         if (hazeStrength > 0.0) outgoingLight = hazy(outgoingLight, vViewPosition.z);
         if (paleness > 0.0) {
           float lamp = wild * 5.0;
           #if NUM_POINT_LIGHTS > 0
             for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
               float away = length(pointLights[i].position + vViewPosition);
               lamp += dot(pointLights[i].color, vec3(0.3333)) * getDistanceAttenuation(away, pointLights[i].distance, pointLights[i].decay);
             }
           #endif
           outgoingLight = faded(outgoingLight, lamp);
         }
         #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `${key} clouded`;
  return material;
}

/** One number for every cell, with the margin around the block: how hard it rains, 0 to 1, or how dense the
 *  clouds are, 1 where they begin to rain. */
export type Weather = ArrayLike<number>;
interface Sky {
  rain: Weather;
  density: Weather;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Goes on beyond the block with what is at its edge. */
export function padded(rain: Weather, w: number, h: number): Float32Array {
  const wide = w + MARGIN * 2;
  const inside = (v: number, n: number) => Math.max(0, Math.min(n - 1, v - MARGIN));
  return Float32Array.from({ length: wide * (h + MARGIN * 2) }, (_, k) => rain[inside(Math.floor(k / wide), h) * w + inside(k % wide, w)]);
}

/** The clouds over the rain: 1 in the midst of a shower, half as much at its edge, nothing two cells away.
 *  `round`: the map goes on at the other side. */
export function over(rain: Weather, w: number, h: number, round = false): Float32Array {
  let from = Float32Array.from(rain, (r) => smooth(Math.min(1, r * 5)));
  const at = (v: number, size: number) => (round ? (v + size) % size : Math.max(0, Math.min(size - 1, v)));
  for (let pass = 0; pass < 2; pass++) {
    const to = new Float32Array(from.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += from[at(y + j, h) * w + at(x + i, w)];
        to[y * w + x] = sum / 9;
      }
    }
    from = to;
  }
  return from;
}

/** Clouds that bring no rain, by how dense they are (1: it begins to rain): loose ones with gaps, and never as closed as
 *  those of a shower. Thin haze isn't shown. */
export function fair(density: number): number {
  return 0.6 * smooth(Math.max(0, Math.min(1, (density - 0.28) / 0.4)));
}

export class Clouds {
  readonly mesh = new Mesh(new BoxGeometry(1, 1, 1), cloudMaterial());
  /** Cells above the highest ground, and from bottom to top at most. */
  height = 7;
  thick = 8;
  readonly lightning = new Lightning();
  /** Off: one sees no clouds, only their shadows on the land. The weather goes on: rain, snow and lightning come out of a clear sky. */
  shown = true;
  /** How much of them there is, 0 to 1: a new world has none at first. */
  share = 1;
  private data = new Float32Array(4);
  private round = false;
  private glide?: Glide<Sky>;
  private wide = 0;
  private high = 0;
  private on = false;

  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5; // after water and rain
    this.mesh.visible = false;
    (this.mesh.material as ShaderMaterial).uniforms.flashes.value = this.lightning.flashes;
    // A storm belongs to the state that is passing away, and moves with it.
    this.lightning.place = ([x, y]) => {
      const { size, shift, margin } = shared;
      const inside = (v: number, n: number) => (this.round ? ((v % n) + n) % n : v);
      return [inside(x + 0.5 - margin.value + shift.value.x, size.value.x) - size.value.x / 2, inside(y + 0.5 - margin.value + shift.value.y, size.value.y) - size.value.y / 2];
    };
  }

  get base(): number {
    return shared.layer.value.x;
  }
  /** Whether anything may fall. */
  get raining(): boolean {
    return this.on;
  }
  get top(): number {
    return this.on ? shared.layer.value.y : 0;
  }
  /** For the rain, which falls out of the same map. */
  static get map(): Pick<typeof shared, "map" | "size" | "shift" | "shiftNext" | "next" | "margin" | "edge"> {
    const { map, size, shift, shiftNext, next, margin, edge } = shared;
    return { map, size, shift, shiftNext, next, margin, edge };
  }

  /** On: clouds leave in the alpha of the picture how much of what is below them still shows. */
  set marking(on: boolean) {
    const m = this.mesh.material as ShaderMaterial;
    [m.blendSrcAlpha, m.blendDstAlpha] = on ? [ZeroFactor, OneMinusSrcAlphaFactor] : [null, null];
  }

  /** With a few broad tones, for pixels, or with all there are. */
  set banded(on: boolean) {
    (this.mesh.material as ShaderMaterial).uniforms.bands.value = on ? 0.6 : 0;
  }

  set edge(cells: number) {
    shared.edge.value = cells;
  }

  /** `high`: the highest ground of the block. `round`: it is the whole world, which runs into itself, and
   *  the map needs no margin. */
  fit(w: number, h: number, high: number, round = false): void {
    this.high = high;
    shared.size.value.set(w, h);
    const margin = round ? 0 : MARGIN;
    shared.margin.value = margin;
    [w, h] = [w + margin * 2, h + margin * 2];
    if (this.wide === w && this.data.length === w * h * 4 && this.round === round) return;
    [this.wide, this.round] = [w, round];
    this.data = new Float32Array(w * h * 4);
    shared.map.value?.dispose();
    const map = new DataTexture(this.data, w, h, RGBAFormat, FloatType);
    map.minFilter = map.magFilter = LinearFilter;
    map.wrapS = map.wrapT = round ? RepeatWrapping : ClampToEdgeWrapping;
    shared.map.value = map;
  }

  /** The weather as it is, without any before or after. */
  set(weather: Weather | null, density = weather): void {
    this.glide = undefined;
    shared.next.value = 0;
    const state = weather && density ? { rain: weather, density } : null;
    this.draw(state, state);
  }

  /** The weather as the simulation has it at a tick; the clouds glide there from where they were. */
  follow(weather: Weather, density: Weather, tick: number, perTick: [number, number]): void {
    const state = { rain: weather, density };
    (this.glide ??= new Glide()).add(state, tick, perTick);
    if (this.glide.from === this.glide.to) this.draw(state, state);
  }

  private draw(now: Sky | null, next: Sky | null): void {
    const any = (s: Sky | null) => s !== null && (Array.prototype.some.call(s.rain, (r: number) => r > 0.02) || (s.density !== s.rain && Array.prototype.some.call(s.density, (d: number) => fair(d) > 0.1)));
    this.on = any(now) || any(next);
    this.mesh.visible = this.on;
    this.lightning.storms = [];
    if (!this.on || !now || !next) return void (shared.shadow.value = 0);
    billowy();
    [now, next].forEach(({ rain: weather, density }, n) => {
      const high = weather.length / this.wide;
      const cloud = over(weather, this.wide, high, this.round);
      if (!n) this.lightning.storms = storms(density, cloud, this.wide, high, this.round);
      const dry = density !== weather; // the style test only knows of rain
      for (let i = 0; i < cloud.length; i++) [this.data[i * 4 + n * 2], this.data[i * 4 + n * 2 + 1]] = [dry ? Math.max(cloud[i], fair(density[i])) : cloud[i], weather[i]];
    });
    shared.map.value!.needsUpdate = true;
  }

  /** How far the map has moved since it was made, in cells. */
  carry(x: number, y: number): void {
    shared.shift.value.set(x, y);
  }

  /** How hard it rains at a place of the block, in cells from its corner: nothing where there is no cloud. */
  rainAt(x: number, y: number): number {
    const { size, shift, shiftNext, next, margin, edge } = shared;
    const [w, h] = [size.value.x, size.value.y];
    if (!this.on || x < 0 || y < 0 || x > w || y > h) return 0;
    // As the shaders do it.
    const high = this.data.length / 4 / this.wide;
    const inside = (a: number, n: number) => (this.round ? ((a % n) + n) % n : Math.max(0, Math.min(n - 1, a)));
    const one = (n: number, by: Vector2) => {
      const [u, v] = [x - by.x + margin.value - 0.5, y - by.y + margin.value - 0.5];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [fx, fy] = [u - i, v - j];
      const at = (a: number, b: number) => this.data[(inside(b, high) * this.wide + inside(a, this.wide)) * 4 + n];
      return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
    };
    const read = (n: number) => one(n, shift.value) * (1 - next.value) + one(n + 2, shiftNext.value) * next.value;
    const rise = (from: number, to: number, t: number) => smooth(Math.max(0, Math.min(1, (t - from) / (to - from))));
    const away = Math.min(x, y, w - x, h - y);
    const cover = rise(0.08, 0.7, read(0)) * (edge.value > 0 ? rise(0, edge.value, away) : 1);
    return read(1) * rise(GAPLESS, 0.85, cover);
  }

  /** `look`: the direction one looks in. `sun`: towards it. `near`: 1 from afar, 0 close up, where clouds would be in the way. */
  update(dt: number, look: Vector3, sun: Vector3, sunlight: Color, skylight: Color, day: number, near: number, wind: Vector2): void {
    const g = this.glide;
    let [vx, vy] = [wind.x, wind.y];
    if (g?.to) {
      if (g.pass(dt)) this.draw(g.from!.what, g.to.what);
      const { from, to } = g.shifts;
      shared.shift.value.set(...from);
      shared.shiftNext.value.set(...to);
      shared.next.value = g.share;
      [vx, vy] = g.speed; // the billows go with the clouds
    }
    if (!this.on) {
      this.mesh.visible = false;
      shared.shadow.value = 0;
      this.lightning.update(dt, this.high + this.height, 1 - day);
      return;
    }
    const { layer, drift, size, shadow } = shared;
    layer.value.set(this.high + this.height, this.high + this.height + this.thick);
    // With the wind, and slowly rising through the noise: that changes their shapes.
    drift.value.x -= vx * dt;
    drift.value.z -= vy * dt;
    drift.value.y -= dt * 0.09;
    shared.sun.value.copy(sun).normalize();
    shadow.value = (0.2 + 0.24 * day) * this.share;
    this.mesh.position.set(0, (layer.value.x + layer.value.y) / 2, 0);
    this.mesh.scale.set(size.value.x, this.thick, size.value.y);
    const u = (this.mesh.material as ShaderMaterial).uniforms;
    u.look.value.copy(look);
    u.sunlight.value.copy(sunlight);
    u.skylight.value.copy(skylight);
    u.seen.value = near * this.share;
    this.lightning.update(dt, layer.value.x, 1 - day);
    u.flashing.value = this.lightning.flashing;
    this.mesh.visible = this.shown && near * this.share > 0.01;
  }
}

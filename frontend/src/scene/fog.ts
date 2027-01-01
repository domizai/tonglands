/** Ground fog: it gathers over water and in hollows, as much as the air is damp there, lies on the ground up to a
 *  certain height and drifts. It is drawn once the world is, before its colours are reduced (or, for comparison, softly
 *  over the finished pixel picture), and knows how far away everything is: what is taller than the fog looks out of it.
 *
 *  It is not everywhere at once: a large, slow field of noise passes over the land and lets it rise here and sink
 *  there. */

import { ClampToEdgeWrapping, Color, type Data3DTexture, DataTexture, FloatType, HalfFloatType, LinearFilter, Matrix4, type Mesh, type OrthographicCamera, type PointLight, RGFormat, ShaderMaterial, type Texture, Vector2, Vector3, Vector4, type WebGLRenderer, WebGLRenderTarget } from "three";
import type { Block } from "./block";
import { FIRE, fire } from "./firelight";
import { FADED, paleness } from "./night";

const LAMPS = 8;
const STEPS = 14;

type Ground = Pick<Block, "w" | "h" | "wet" | "level">;

/** The mean over a square around every cell, `times` over: soft hills instead of steps. */
export function spread(from: Float32Array, w: number, h: number, reach: number, times: number): Float32Array {
  const line = (a: Float32Array, n: number, m: number, at: (i: number, j: number) => number) => {
    const out = new Float32Array(a.length);
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let d = -reach; d <= reach; d++) sum += a[at(Math.max(0, Math.min(n - 1, i + d)), j)];
        out[at(i, j)] = sum / (reach * 2 + 1);
      }
    }
    return out;
  };
  for (let k = 0; k < times; k++) from = line(line(from, w, h, (i, j) => j * w + i), h, w, (i, j) => i * w + j);
  return from;
}

const rise = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** How readily damp air turns to fog: hardly at noon (in the simulation about 0.8), well at night (1 and more). */
export const damp = (humidity: number) => (Number.isFinite(humidity) ? rise(0.6, 1.1, humidity) : 0); // unknown: none

/** What the land does. For every cell, in turn: how much fog gathers there in damp air, 0 to 1, and the height it
 *  lies on. */
export function gather(b: Ground): Float32Array<ArrayBuffer> {
  const { w, h } = b;
  const each = (f: (x: number, y: number) => number) => Float32Array.from({ length: w * h }, (_, k) => f(k % w, Math.floor(k / w)));
  const level = each((x, y) => b.level(x, y));
  const water = spread(each((x, y) => Number(b.wet(x, y))), w, h, 1, 3);
  const around = spread(level, w, h, 5, 2);
  const lies = spread(level, w, h, 1, 2);
  const out = new Float32Array(w * h * 2);
  for (let k = 0; k < w * h; k++) {
    const hollow = rise(0.05, 1.3, around[k] - level[k]);
    out[k * 2] = Math.min(1, Math.min(1, water[k] * 2.3) * 0.8 + hollow * 0.65);
    out[k * 2 + 1] = lies[k];
  }
  return out;
}

/** Half the width of the border of a bank of fog, in values of the noise. */
const SOFT = 0.09;

/** Between which two values of the field fog rises from nothing to all there is, so that banks cover this share of
 *  the land. `noise`: the values of the 3D noise; the field is the mean of two places in it. */
export function gate(noise: ArrayLike<number>, share: number): [from: number, to: number] {
  if (share >= 1) return [-2, -1];
  if (share <= 0) return [2, 3];
  const n = 4001;
  // Two places far apart, all over the noise.
  const at = (i: number, step: number) => noise[Math.floor(((i * step) % 1) * noise.length)] / 255;
  const values = Float32Array.from({ length: n }, (_, i) => (at(i + 1, 0.618034) + at(i + 1, 0.754878)) / 2).sort();
  const middle = values[Math.min(n - 1, Math.floor((1 - share) * n))];
  return [middle - SOFT, middle + SOFT];
}

export class Fog {
  /** 0: none, 1: thick; as thick as it gets in the middle of a bank. */
  strength = 0;
  /** How much of it there is by now, 0 to 1: a new world has none at first. */
  yet = 1;
  /** The share of the land that banks of fog pass over at any time, 1: all of it. */
  share = 1;
  /** How large a bank is, in cells. */
  bank = 14;
  /** Up to where it reaches above the ground, in cells, in the middle of a bank. */
  height = 1.2;
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private readonly material = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      picture: { value: null as Texture | null },
      depth: { value: null as Texture | null },
      map: { value: null as DataTexture | null },
      noise: { value: null as Data3DTexture | null },
      toWorld: { value: new Matrix4() },
      back: { value: new Vector3() },
      size: { value: new Vector2(1, 1) },
      drift: { value: new Vector3() },
      gate: { value: new Vector2(-2, -1) },
      bank: { value: 14 },
      passing: { value: new Vector3() },
      strength: { value: 0 },
      height: { value: 1 },
      light: { value: new Color() },
      lampAt: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
      lampColor: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
      lampCount: { value: 0 },
      paleness,
      ...fire,
    },
    vertexShader: `void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D picture; // its alpha: how little of a cloud is in front
      uniform highp sampler2D depth;
      uniform sampler2D map;
      uniform highp sampler3D noise;
      uniform mat4 toWorld;
      uniform vec3 back; // towards the viewer
      uniform vec2 size;
      uniform vec3 drift;
      uniform float strength, height, bank;
      uniform vec2 gate;
      uniform vec3 passing;
      uniform vec3 light;
      uniform vec4 lampAt[${LAMPS}], lampColor[${LAMPS}];
      uniform int lampCount;
      ${FADED}
      ${FIRE}

      /** 0 between the banks, 1 within one. Two fields that pass each other, so that banks form and dissolve. */
      float banks(vec2 p) {
        if (gate.y < 0.0) return 1.0;
        float a = texture(noise, vec3(p.x + passing.x, passing.y, p.y + passing.z) / (bank * 4.0)).r;
        float b = texture(noise, vec3(p.y - passing.z * 0.4, 0.37 * bank - passing.y, p.x - passing.x * 0.4 + bank) / (bank * 4.0)).r;
        return smoothstep(gate.x, gate.y, (a + b) * 0.5);
      }

      float thick(vec3 p) {
        vec2 away = size * 0.5 - abs(p.xz);
        float rim = smoothstep(0.0, 1.5, min(away.x, away.y));
        if (rim <= 0.0) return 0.0;
        vec2 here = texture2D(map, p.xz / size + 0.5).rg;
        if (here.r <= 0.002) return 0.0;
        float much = banks(p.xz);
        float up = 1.0 - smoothstep(0.0, 1.0, (p.y - here.g) / max(0.05, height * much));
        if (up * much <= 0.002) return 0.0;
        // Two layers of billows that pass each other: wisps form and dissolve.
        float a = texture(noise, (p * vec3(1.0, 1.6, 1.0) + drift) / 17.0).r;
        float b = texture(noise, (p.zxy * vec3(1.0, 1.0, 1.6) - drift.zxy * 0.6) / 9.0).r;
        float wisps = smoothstep(0.25, 0.8, a * 0.65 + b * 0.45);
        return here.r * much * up * rim * mix(0.25, 1.35, wisps);
      }

      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy);
        vec4 p = toWorld * vec4(gl_FragCoord.xy / vec2(textureSize(depth, 0)) * 2.0 - 1.0, texelFetch(depth, at, 0).r * 2.0 - 1.0, 1.0);
        vec3 from = p.xyz / p.w;
        // From what one sees, back towards the viewer, until it is surely above the fog.
        float far = (height + 1.5) / back.y / float(${STEPS});
        vec3 sum = vec3(0.0);
        float clear = 1.0;
        for (int i = 0; i < ${STEPS}; i++) {
          vec3 q = from + back * far * (float(i) + 0.5);
          float taken = 1.0 - exp(-thick(q) * strength * far * 1.6);
          if (taken <= 0.0) continue;
          vec3 lamp = vec3(0.0);
          for (int k = 0; k < lampCount; k++) {
            float away = length(lampAt[k].xyz - q);
            float ends = clamp(1.0 - pow(away / lampAt[k].w, 4.0), 0.0, 1.0);
            lamp += lampColor[k].rgb * ends * ends / max(pow(away, lampColor[k].w), 0.6);
          }
          if (fireThere > 0.0) lamp += fireGlow * blaze(q) * 9.0;
          vec3 color = faded(light, 0.0) + (1.0 - exp(-lamp * 0.035)) * 0.8;
          // What lies nearer to the viewer covers what is behind it.
          sum = sum * (1.0 - taken) + color * taken;
          clear *= 1.0 - taken;
        }
        gl_FragColor = vec4(sum, 1.0 - clear) * texelFetch(picture, at, 0).a;
      }`,
  });
  private land = new Float32Array(0);
  /** What the picture shows, and what it glides to: news of the air come only once in a while. */
  private data = new Float32Array(0);
  private wanted = new Float32Array(0);
  private gliding = false;

  set(b: Ground, humidity: (x: number, y: number) => number): void {
    this.land = gather(b);
    const { size, map } = this.material.uniforms;
    if (!map.value || size.value.x !== b.w || size.value.y !== b.h) {
      size.value.set(b.w, b.h);
      map.value?.dispose();
      this.data = new Float32Array(this.land.length);
      const texture = new DataTexture(this.data, b.w, b.h, RGFormat, FloatType);
      texture.minFilter = texture.magFilter = LinearFilter;
      texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
      map.value = texture;
      this.moisten(humidity);
      this.data.set(this.wanted);
      texture.needsUpdate = true;
    } else this.moisten(humidity);
  }

  /** The air has changed, the land hasn't. */
  moisten(humidity: (x: number, y: number) => number): void {
    const w = this.material.uniforms.size.value.x;
    this.wanted = this.land.slice();
    for (let k = 0; k < this.wanted.length; k += 2) this.wanted[k] *= damp(humidity((k / 2) % w, Math.floor(k / 2 / w)));
    this.gliding = true;
  }

  private glide(dt: number): void {
    if (!this.gliding) return;
    const ease = 1 - Math.exp(-dt * 1.5);
    let far = 0;
    for (let k = 0; k < this.data.length; k++) {
      const way = this.wanted[k] - this.data[k];
      this.data[k] += way * ease;
      far = Math.max(far, Math.abs(way));
    }
    this.gliding = far > 0.003;
    this.material.uniforms.map.value.needsUpdate = true;
  }

  /** For every cell how high the ground is, in green, and how large the block is: also for shafts.ts. */
  get ground(): { map: Texture | null; size: Vector2 } {
    const { map, size } = this.material.uniforms;
    return { map: map.value, size: size.value };
  }

  get shown(): boolean {
    return this.strength * this.yet > 0 && this.material.uniforms.map.value !== null;
  }

  update(dt: number, noise: Data3DTexture, light: Color, wind: Vector2, lamps: readonly PointLight[]): void {
    const u = this.material.uniforms;
    this.glide(dt);
    u.noise.value = noise;
    u.light.value.copy(light);
    // Close to the ground the wind is weak; even without any, fog is never quite still.
    u.drift.value.x -= (wind.x * 0.35 + 0.05) * dt;
    u.drift.value.z -= (wind.y * 0.35 + 0.03) * dt;
    u.drift.value.y -= dt * 0.07;
    u.passing.value.x -= (wind.x * 0.5 + 0.12) * dt;
    u.passing.value.z -= (wind.y * 0.5 + 0.08) * dt;
    u.passing.value.y += dt * 0.012 * this.bank;
    if (this.share !== this.gated) u.gate.value.set(...gate(noise.image.data as Uint8Array, (this.gated = this.share)));
    u.bank.value = this.bank;
    const lit = lamps.filter((l) => l.intensity > 0).slice(0, LAMPS);
    u.lampCount.value = lit.length;
    lit.forEach((l, i) => {
      l.getWorldPosition(this.spot);
      u.lampAt.value[i].set(this.spot.x, this.spot.y, this.spot.z, l.distance);
      u.lampColor.value[i].set(l.color.r * l.intensity, l.color.g * l.intensity, l.color.b * l.intensity, l.decay);
    });
  }
  private gated = 1;
  private readonly spot = new Vector3();

  /** The fog in front of a picture, its colour already multiplied by how much there is. */
  render(renderer: WebGLRenderer, quad: Mesh, flat: OrthographicCamera, picture: WebGLRenderTarget, camera: OrthographicCamera): Texture {
    const u = this.material.uniforms;
    this.target.setSize(picture.width, picture.height);
    u.picture.value = picture.texture;
    u.depth.value = picture.depthTexture;
    u.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    camera.getWorldDirection(u.back.value).negate();
    u.strength.value = this.strength * this.yet;
    u.height.value = this.height;
    quad.material = this.material;
    renderer.setRenderTarget(this.target);
    renderer.render(quad, flat);
    return this.target.texture;
  }

  dispose(): void {
    this.material.uniforms.map.value?.dispose();
    this.target.dispose();
    this.material.dispose();
  }
}

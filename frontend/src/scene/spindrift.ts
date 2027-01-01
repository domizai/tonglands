/** What the wind blows off the ground: snow here, sand in sanddust.ts. Of snow no flakes, but a thin veil that streams over it in long, winding ribbons, rises a
 *  little in a gust and tears off over edges. A few skins, one above the other, follow the ground; the further up, the less
 *  there is on them. It moves with the same gusts as grass and trees (wind.ts), but not in each of
 *  them: only where a squall passes, a much larger patch that comes over the land now and then. */

import { BufferAttribute, BufferGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D, Vector2 } from "three";
import type { Look } from "../look";
import type { Block } from "./block";
import { clouded } from "./clouds";
import * as palette from "./palette";
import { evened, SNOW, snow } from "./snow";
import { WIND, wind } from "./wind";

export interface Drifting {
  /** How dense it is, 0 (none) to 1. */
  strong: number;
  /** How high it reaches in a gust, in cells. */
  high: number;
  /** How long its ribbons are, in cells. */
  long: number;
  /** How fast it streams: 1 as the wind has it. */
  fast: number;
  /** How dark the shadow is that it throws on the snow, 0 to 1. */
  shade: number;
  /** On how much of the land it blows at a time, on average, and so how much of the time at a place: 0 never, 1 always. */
  share: number;
  /** How large a squall is, in cells: the larger, the longer it takes to pass, and the longer it is calm afterwards. */
  squall: number;
}
export const USUAL: Drifting = { strong: 1, high: 0.25, long: 5, fast: 0.6, shade: 0.5, share: 0.1, squall: 10 };
/** As the section [view] of the config says it. */
export const driftingOf = (look: Pick<Look, "blown_snow" | "blown_snow_height" | "blown_snow_length" | "blown_snow_speed" | "blown_snow_shadow" | "blown_snow_often" | "blown_snow_squall">): Drifting => ({
  strong: look.blown_snow, high: look.blown_snow_height, long: look.blown_snow_length, fast: look.blown_snow_speed, shade: look.blown_snow_shadow, share: look.blown_snow_often, squall: look.blown_snow_squall,
});

/** Skins above each other. The lowest is its shadow. */
const SKINS = 6;
/** After so many the noise repeats (wind.ts). */
const ROUND = 256;

/** Below a light breeze everything stays where it is. */
export const lifts = (force: number): number => {
  const t = Math.max(0, Math.min(1, (force - 0.25) / 0.6));
  return t * t * (3 - 2 * t);
};

/** Half the width of the border of a squall, in values of the noise. */
const SOFT = 0.07;
/** As in the shader (wind.ts), to find out how its values are spread. */
function noise(x: number, y: number): number {
  const dice = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [f, g] = [x - i, y - j].map((v) => v * v * (3 - 2 * v));
  return (dice(i, j) * (1 - f) + dice(i + 1, j) * f) * (1 - g) + (dice(i, j + 1) * (1 - f) + dice(i + 1, j + 1) * f) * g;
}
let spread: Float32Array | undefined;
/** Between which two values of the field it begins to blow, so that it does on this share of the land. */
export function gate(share: number): [from: number, to: number] {
  if (share >= 1) return [-2, -1];
  if (share <= 0) return [2, 3];
  spread ??= Float32Array.from({ length: 20000 }, (_, k) => (noise(k * 0.754877, k * 0.56984) + noise(k * 0.618034 + 500, k * 0.414214 + 90)) / 2).sort();
  const middle = spread[Math.min(spread.length - 1, Math.floor((1 - share) * spread.length))];
  return [middle - SOFT, middle + SOFT];
}

/** The skin it streams over, `per` points to a cell: the ground, but over a step or a hollow it goes on straight for a while. */
export function skin(ground: ArrayLike<number>, w: number, h: number, per: number): Float32Array {
  const [cols, rows] = [w * per + 1, h * per + 1];
  const flat = evened(Float32Array.from(ground), cols, rows, Math.max(1, Math.round(per * 0.8)));
  return Float32Array.from(flat, (v, k) => Math.max(v, ground[k]));
}

const driftUniforms = () => ({
  driftStrong: { value: 0 },
  driftHigh: { value: 0.5 },
  driftLong: { value: 5 },
  driftShade: { value: 0.4 },
  /** How far the wide ribbons, the fine ones, their bends and the two fields that make squalls have come, each in its own measure. */
  driftFar: { value: [0, 0, 0, 0, 0] },
  driftSquall: { value: 10 },
  driftGate: { value: new Vector2(-2, -1) },
});

/** What it is that blows. */
export interface Dust {
  name: string;
  /** Its colours in the light and in its own shade. */
  light: Color;
  shade: Color;
  /** For the shader: what it has to declare, and `lies`, how much of it there is to blow away at vFlat, 0 to 1. */
  declares: string;
  lies: string;
  uniforms: Record<string, { value: unknown }>;
}
const SNOWY: Dust = {
  name: "spindrift",
  light: new Color(1, 1, 1),
  shade: snow.snowShade.value,
  declares: "uniform float driftIce;",
  lies: `
          // On open water there is nothing to blow away; on ice there is.
          float lies = smoothstep(0.15, 0.6, snowMuch * cell.r) * mix(1.0, smoothstep(0.5, 0.9, driftIce * cell.g), vWet);
          vec4 kept = texture2D(snowMap, vFlat / snowSize + 0.5);
          lies *= (1.0 - smoothstep(0.0, 0.5, kept.b)) * (1.0 - 0.8 * kept.a);`,
  uniforms: { driftIce: snow.iceMuch },
};

function material(dust: Dust, uniforms: ReturnType<typeof driftUniforms>): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: palette.snow.white, roughness: 1, metalness: 0, transparent: true, depthWrite: false });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, snow, wind, uniforms, dust.uniforms, { dustLight: { value: dust.light }, dustShade: { value: dust.shade } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float skin, wet;
        uniform float driftHigh, driftSquall;
        uniform float driftFar[5];
        uniform vec2 driftGate;
        varying float vSkin, vWet, vGust, vSquall;
        varying vec2 vFlat;
        ${SNOW}
        ${WIND}`)
      .replace("#include <begin_vertex>", `
        vSkin = skin;
        vWet = wet;
        vFlat = position.xz;
        // Two large fields that overtake each other: squalls form, pass and dissolve. Wider across the wind than along it.
        vec2 far = vec2(dot(position.xz, windWay), dot(position.xz, vec2(-windWay.y, windWay.x)) * 0.7) / driftSquall;
        vSquall = smoothstep(driftGate.x, driftGate.y, (windNoise(vec2(far.x - driftFar[3], far.y + 5.0)) + windNoise(vec2(far.x - driftFar[4] + 40.0, far.y + 60.0))) * 0.5);
        // In the middle of one it blows without a break, and gusts only make it stronger.
        vGust = mix(gust(position.xz), 1.0, 0.55 * vSquall);
        float up = max(0.0, skin);
        // In a gust it rises, and it is never quite even.
        float swell = 0.35 + 0.65 * vGust + 0.35 * (windNoise(position.xz * 0.5 - windTravel * 2.0) - 0.5);
        vec3 transformed = vec3(position.x, position.y + snowDeep * snowMuch * snowHere(position.xz).r + 0.04 + up * driftHigh * swell, position.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float driftStrong, driftHigh, driftLong, driftShade;
        uniform float driftFar[5];
        uniform vec3 dustLight, dustShade;
        float driftLit = 1.0;
        varying float vSkin, vWet, vGust, vSquall;
        varying vec2 vFlat;
        ${SNOW}
        ${WIND}
        ${dust.declares}
        /** How much of it there is at a place, 0 to 1. */
        float ribbons(vec2 p, float up) {
          vec2 q = vec2(dot(p, windWay), dot(p, vec2(-windWay.y, windWay.x)));
          q.x -= up * driftHigh * 1.4; // further up it is ahead
          float wide = driftLong * 0.2;
          // They wind like snakes, and slowly change their way.
          q.y += (windNoise(vec2(q.x / driftLong * 0.8 - driftFar[2], q.y / driftLong * 0.5)) - 0.5) * wide * 2.2;
          float broad = windNoise(vec2(q.x / driftLong - driftFar[0], q.y / wide));
          float fine = windNoise(vec2(q.x / (driftLong * 0.4) - driftFar[1], q.y / (wide * 0.36) + 31.0));
          float d = broad * 0.6 + fine * 0.4;
          float from = mix(0.52, 0.22, vGust) + up * 0.16;
          // Frayed: thin threads of it, and lumps like in smoke, that tear and close again.
          float threads = windNoise(vec2(q.x / (driftLong * 0.24) - driftFar[1] * 2.0, q.y / (wide * 0.13) + 77.0));
          float lumps = windNoise(vec2(q.x / (driftLong * 0.16) - driftFar[0] * 6.0, q.y / (wide * 0.6) + 11.0));
          return smoothstep(from, from + 0.5, d) * mix(0.35, 1.0, threads * 0.55 + lumps * 0.45) * (0.2 + 0.8 * vGust);
        }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          vec2 away = snowSize * 0.5 - abs(vFlat);
          float rim = smoothstep(0.0, 1.2, min(away.x, away.y));
          vec4 cell = snowHere(vFlat);
          ${dust.lies}
          float much = driftStrong * rim * lies * vSquall;
          if (much < 0.004) discard;
          // It has the colour of what it lies on: what makes it visible is the light, which gives it a bright and a dull side, as it does with clouds.
          vec2 sunny = vec2(0.7);
          #if NUM_DIR_LIGHTS > 0
            sunny = (transpose(mat3(viewMatrix)) * directionalLights[0].direction).xz;
            sunny /= max(0.2, length(sunny));
          #endif
          float here = ribbons(vFlat, max(0.0, vSkin));
          float reach = driftLong * 0.09;
          float before = ribbons(vFlat + sunny * reach, max(0.0, vSkin));
          if (vSkin < 0.0) {
            // Its shadow lies on the side away from the sun.
            diffuseColor.rgb = dustShade * 0.62;
            diffuseColor.a = much * driftShade * before * (1.0 - 0.6 * here);
          } else {
            driftLit = clamp(0.66 + (here - before) * 0.9 + 0.3 * vSkin, 0.0, 1.0);
            diffuseColor.rgb = mix(dustShade, dustLight, mix(1.0, driftLit, driftShade));
            diffuseColor.a = much * here * mix(0.7, 0.28, vSkin);
          }
          if (diffuseColor.a < 0.004) discard;
        }`)
      .replace("#include <opaque_fragment>", `
        // Light goes through it from all sides: it is brighter than the ground below.
        if (vSkin >= 0.0) outgoingLight *= 1.0 + 0.3 * driftLit;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => dust.name;
  return clouded(m);
}

/** The veil itself, whatever it is made of. */
export class Veil {
  readonly mesh: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  how: Drifting = { ...USUAL, strong: 0 };
  private readonly uniforms = driftUniforms();

  constructor(dust: Dust) {
    this.mesh = new InstancedMesh(new BufferGeometry(), material(dust, this.uniforms), SKINS);
    const still = new Object3D();
    still.updateMatrix();
    for (let k = 0; k < SKINS; k++) this.mesh.setMatrixAt(k, still.matrix);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2.5; // after water and foam, before rain and clouds
    this.mesh.visible = false;
  }

  /** How dense it is in this wind. */
  protected get much(): number {
    return this.how.share > 0 ? this.how.strong * lifts(wind.windForce.value) : 0;
  }

  /** `at`: the points it streams over, `faces`: between which of them. */
  protected dress(at: Float32Array, wets: Float32Array, faces: number[]): void {
    const ups = new Float32Array(at.length);
    for (let k = 1; k < ups.length; k += 3) ups[k] = 1;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(at, 3));
    g.setAttribute("normal", new BufferAttribute(ups, 3));
    g.setAttribute("wet", new BufferAttribute(wets, 1));
    g.setAttribute("skin", new InstancedBufferAttribute(Float32Array.from({ length: SKINS }, (_, k) => (k ? (k - 1) / (SKINS - 2) : -1)), 1));
    g.setIndex(faces);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  /** It streams on, with the wind. */
  protected stream(dt: number): void {
    const { uniforms: u, how } = this;
    const { high, long, fast, shade, share, squall } = how;
    [u.driftStrong.value, u.driftHigh.value, u.driftLong.value, u.driftShade.value] = [this.much, high, long, shade];
    const cells = dt * fast * (2 + 5 * wind.windForce.value);
    const far = u.driftFar.value;
    far[0] = (far[0] + cells / long) % ROUND;
    far[1] = (far[1] + (cells * 1.25) / (long * 0.4)) % ROUND;
    far[2] = (far[2] + (cells * 0.45) / long) % ROUND;
    far[3] = (far[3] + cells / squall) % ROUND;
    far[4] = (far[4] + (cells * 0.55) / squall) % ROUND;
    u.driftSquall.value = squall;
    u.driftGate.value.set(...gate(share));
  }
}

export class Spindrift extends Veil {
  private made?: BufferGeometry;

  constructor() {
    super(SNOWY);
  }

  /** `blanket`: the snow as it lies on the land, `per` points to a cell. */
  private over(block: Block, blanket: BufferGeometry, per: number): void {
    this.made = blanket;
    const { w, h } = block;
    const step = per % 2 ? per : per / 2;
    const [fine, coarse] = [w * per + 1, per / step];
    const [cols, rows] = [w * coarse + 1, h * coarse + 1];
    const from = blanket.getAttribute("position").array;
    const ground = Float32Array.from({ length: cols * rows }, (_, k) => {
      // The highest close by, or it would dip into the snow between two points.
      let top = -Infinity;
      const [i, j] = [(k % cols) * step, Math.floor(k / cols) * step];
      for (let v = Math.max(0, j - step / 2); v <= Math.min(h * per, j + step / 2); v++) for (let u = Math.max(0, i - step / 2); u <= Math.min(w * per, i + step / 2); u++) top = Math.max(top, from[(Math.floor(v) * fine + Math.floor(u)) * 3 + 1]);
      return top;
    });
    const over = skin(ground, w, h, coarse);
    const [at, wets, faces] = [new Float32Array(cols * rows * 3), new Float32Array(cols * rows), [] as number[]];
    for (let k = 0; k < cols * rows; k++) {
      const [x, y] = [(k % cols) / coarse, Math.floor(k / cols) / coarse];
      at.set([x - w / 2, over[k], y - h / 2], k * 3);
      wets[k] = Number(block.wet(Math.min(w - 1, Math.floor(x)), Math.min(h - 1, Math.floor(y))));
      if (x < w && y < h) faces.push(k, k + cols, k + cols + 1, k, k + cols + 1, k + 1);
    }
    this.dress(at, wets, faces);
  }

  update(dt: number, block: Block, blanket: { visible: boolean; geometry: BufferGeometry }, per: number, busy = false): void {
    this.mesh.visible = blanket.visible && this.much > 0.004;
    if (!this.mesh.visible) return;
    // `busy`: something else is being made in this picture; its skin can wait for one of the next.
    if (this.made !== blanket.geometry && !busy) this.over(block, blanket.geometry, per);
    this.stream(dt);
  }
}

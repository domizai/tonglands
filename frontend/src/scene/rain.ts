/** Rain: thin streaks that fall out of the clouds, rings where they meet water and specks where they
 *  meet the ground. Where it rains, and how hard, is in the map of the clouds. */

import { BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Object3D, RingGeometry, ShaderMaterial, TetrahedronGeometry, UniformsLib, UniformsUtils, Vector2, Vector3 } from "three";
import { Clouds, WHERE } from "./clouds";
import { FADED, LAMPS, paleness } from "./night";
import * as palette from "./palette";
import { snow } from "./snow";

const DROPS = 5200;
const RINGS = 160;
const SPECKS = 160;
const FALL = 15; // cells per second
const DRIFTS = 1.5; // and flakes of snow
const SLANT = 0.16; // how far a drop is carried per cell it falls, for each cell per second of wind

/** Water in the air has no colour of its own: it shows the light of the hour, and of a fire or lightning nearby. */
const GLINT = `
  uniform vec3 color, white;
  uniform float light;
  varying vec3 vTint;
  ${LAMPS}
  ${FADED}
  void glint(vec3 place, vec3 color) { // in the view of the camera
    vec3 lamp = lamps(place);
    vTint = faded(color * (light + 1.0 - exp(-lamp * 0.12)), dot(lamp, vec3(0.3333)));
  }`;
const paint = (opacity: number) => `
  varying vec3 vTint;
  void main() {
    gl_FragColor = vec4(vTint, ${opacity.toFixed(2)});
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export interface Glint {
  material: ShaderMaterial;
  /** That of the hour. */
  light: { value: number };
  /** The colour of an instance that is to be seen only so much. */
  fade(much: number): Color;
}

/** Water in the air for others (splashes.ts): instances in the light of the hour and of fires, each as clear as its colour says. */
export function glinting(opacity: number): Glint {
  const light = { value: 1 };
  const shade = new Color();
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    lights: true,
    uniforms: { ...UniformsUtils.clone(UniformsLib.lights), paleness, light, white: { value: palette.snow.white }, color: { value: palette.water.foam } },
    vertexShader: `
      ${GLINT}
      varying float vClear;
      void main() {
        vClear = 1.0;
        #ifdef USE_INSTANCING_COLOR
          vClear = instanceColor.r;
        #endif
        vec4 seen = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        glint(seen.xyz, color);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      varying vec3 vTint;
      varying float vClear;
      void main() {
        gl_FragColor = vec4(vTint, ${opacity.toFixed(2)} * vClear);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { material, light, fade: (much) => shade.setRGB(much, much, much) };
}

interface Mark {
  x: number;
  y: number;
  t: number;
}

export interface Below {
  w: number;
  h: number;
  wet(x: number, y: number): boolean;
  /** Whether it is snow that falls there. */
  snows(x: number, y: number): boolean;
  /** How hard it rains there, 0 to 1. */
  rain(x: number, y: number): number;
  heightAt(x: number, y: number): number;
  waterAt(x: number, y: number, t: number): number | null;
}

export class Rain {
  readonly group = new Group();
  private readonly streaks: InstancedMesh;
  private readonly rings: InstancedMesh;
  private readonly specks: InstancedMesh;
  private readonly ringMarks: Mark[] = Array.from({ length: RINGS }, () => ({ x: 0, y: 0, t: Math.random() }));
  private readonly speckMarks: Mark[] = Array.from({ length: SPECKS }, () => ({ x: 0, y: 0, t: Math.random() }));
  private readonly u = {
    ...UniformsUtils.clone(UniformsLib.lights), paleness, ...Clouds.map, time: { value: 0 }, from: { value: 10 }, to: { value: -2 }, slant: { value: new Vector2() },
    right: { value: new Vector3(1, 0, 0) }, white: { value: palette.snow.white }, snowField: snow.snowField, wide: { value: 0.05 }, light: { value: 1 }, color: { value: palette.water.drop },
  };
  private readonly pose = new Object3D();
  below?: Below;

  constructor() {
    const strip = new BufferGeometry();
    strip.setAttribute("position", new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    const seeds = new Float32Array(DROPS * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    strip.setAttribute("seed", new InstancedBufferAttribute(seeds, 4));
    const water = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      lights: true,
      uniforms: this.u,
      vertexShader: `
        attribute vec4 seed;
        uniform sampler2D map;
        uniform vec2 size, shift, shiftNext, slant;
        uniform float edge, next, margin;
        ${WHERE}
        uniform vec3 right;
        uniform float time, from, to, wide;
        uniform sampler2D snowField;
        ${GLINT}
        void main() {
          float deep = from - to;
          // Where it is cold enough, snow; each keeps to what it is from the cloud to the ground, for it falls straight down.
          float flakes = step(0.5, texture2D(snowField, seed.xy).a);
          float turn = time * mix(${FALL.toFixed(1)}, ${DRIFTS.toFixed(1)}, flakes) * (0.85 + seed.z * 0.3) / deep + seed.w;
          float fallen = fract(turn);
          // Every time it falls somewhere else.
          vec2 spot = fract(seed.xy + floor(turn) * vec2(0.754877, 0.569840));
          if (abs(step(0.5, texture2D(snowField, spot).a) - flakes) > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec2 over = (spot - 0.5) * size;
          vec2 above = sky(over);
          float rain = above.g * falls(smoothstep(0.08, 0.7, above.r) * rim(over));
          float strong = step(0.02, rain) * step(seed.z, 0.25 + rain);
          vec3 p = vec3((spot.x - 0.5) * size.x, from - fallen * deep, (spot.y - 0.5) * size.y);
          p.xz -= slant * (p.y - from); // it leaves the cloud right here, and the wind carries it along
          // Flakes sway on their way down.
          p.xz += flakes * 0.35 * vec2(sin(time * 1.3 + seed.w * 40.0), cos(time * 1.1 + seed.z * 50.0));
          vec3 along = vec3(-slant.x, 1.0, -slant.y) * (0.42 + seed.z * 0.35);
          if (abs(p.x) > size.x * 0.5 || abs(p.z) > size.y * 0.5) strong = 0.0; // not beside the block
          p += right * position.x * wide * mix(1.0, 1.3 + seed.z, flakes) + mix(along, vec3(0.0, wide * (1.3 + seed.z) * 1.22, 0.0), flakes) * position.y;
          vec4 seen = viewMatrix * vec4(p, 1.0);
          glint(seen.xyz, mix(color, white, flakes));
          gl_Position = strong > 0.0 ? projectionMatrix * seen : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: paint(0.62),
    });
    this.streaks = new InstancedMesh(strip, water, DROPS);
    const ink = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      lights: true,
      uniforms: this.u,
      vertexShader: `
        ${GLINT}
        void main() {
          vec4 seen = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          glint(seen.xyz, color);
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: paint(0.7),
    });
    this.rings = new InstancedMesh(new RingGeometry(0.8, 1, 8).rotateX(-Math.PI / 2), ink, RINGS);
    this.specks = new InstancedMesh(new TetrahedronGeometry(0.05), ink, SPECKS);
    this.rings.renderOrder = this.specks.renderOrder = 3;
    this.streaks.renderOrder = 4;
    for (const m of [this.streaks, this.rings, this.specks]) m.frustumCulled = false;
    this.group.add(this.streaks, this.rings, this.specks);
    this.group.visible = false;
  }

  /** `from`: height of the clouds. `right`: across the picture. `pixel`: how wide a pixel is, in cells. */
  update(t: number, dt: number, from: number, right: Vector3, pixel: number, wind: Vector2, light: number): void {
    const b = this.below;
    if (!b || !this.group.visible) return;
    const { u } = this;
    u.time.value = t;
    u.from.value = from + 0.5;
    u.slant.value.copy(wind).multiplyScalar(SLANT);
    u.right.value.copy(right);
    u.wide.value = pixel;
    u.light.value = light;
    const place = (mesh: InstancedMesh, marks: Mark[], seconds: number, onWater: boolean) =>
      marks.forEach((m, i) => {
        m.t += dt / seconds;
        if (m.t >= 1) {
          m.t = -1; // nothing to see until it finds a place where it rains
          const [x, y] = [Math.random() * b.w, Math.random() * b.h];
          const [i, j] = [Math.floor(x), Math.floor(y)];
          // What comes down here left the cloud further upwind.
          const fall = from - b.heightAt(x, y);
          if (b.wet(i, j) === onWater && !b.snows(x, y) && Math.random() < b.rain(x - wind.x * SLANT * fall, y - wind.y * SLANT * fall) * 1.4) [m.x, m.y, m.t] = [x, y, 0];
        } else if (m.t < 0) m.t = 1;
        const { position, scale } = this.pose;
        const shown = m.t >= 0 && m.t < 1;
        const level = shown ? (onWater ? b.waterAt(m.x, m.y, t) : b.heightAt(m.x, m.y)) : null;
        position.set(m.x - b.w / 2, (level ?? 0) + (onWater ? 0.03 : 0.05 + Math.sin(m.t * Math.PI) * 0.16), m.y - b.h / 2);
        if (level === null) scale.setScalar(0);
        else if (onWater) scale.setScalar(0.06 + m.t * 0.24);
        else scale.setScalar(1 - m.t * 0.6);
        this.pose.updateMatrix();
        mesh.setMatrixAt(i, this.pose.matrix);
      });
    place(this.rings, this.ringMarks, 0.55, true);
    place(this.specks, this.speckMarks, 0.28, false);
    this.rings.instanceMatrix.needsUpdate = this.specks.instanceMatrix.needsUpdate = true;
  }
}

/** Where lightning hits the ground, white and blue sparks spray off: some fly up, fall and bounce, others shoot along the
 *  ground and glitter there for a moment. Like those of a fire each draws a short trail. The shader moves them; what is written
 *  down is only where and when they began. */

import { AdditiveBlending, BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, LineSegments, PointLight, Points, ShaderMaterial, type Vector3 } from "three";
import * as palette from "./palette";

/** Of one strike, if there are as many as they were made for. */
const EACH = 170;
const MOST = 2400;
const PIECES = 5;
/** Seconds until the last of them is out; the first ones need about a quarter of that. */
export const glitters = { value: 1 };
/** How strongly they glow, and the ground around them: 1 as they were made, 0 not at all. */
export const gleams = { value: 0.1 };

const FLIGHT = `
  attribute float back; // 0 at the head of the trail, 1 at its end
  attribute vec3 spot;
  attribute vec4 way; // which way, how fast outwards and upwards, and its own number
  attribute float born;
  uniform float time, glitters, glow;
  varying float vOld, vShine, vWhite;
  const float FALLS = 5.0;
  void main() {
    float own = way.w;
    float lives = glitters * (0.27 + 0.73 * own);
    float now = time - born;
    float t = max(0.0, now - back * 0.055);
    float out_ = way.y * (1.0 - exp(-3.0 * t)) / 3.0;
    // Up and down, and once more, lower.
    float lands = way.z / FALLS;
    float again = t - lands;
    float up = t < lands ? way.z * t - FALLS * t * t : max(0.0, way.z * 0.45 * again - FALLS * again * again);
    vec2 to = vec2(cos(way.x), sin(way.x));
    // Those along the ground don't go straight. The bends lie on their way: once they have stopped, they stay where they are.
    float crooked = (1.0 - smoothstep(0.4, 1.2, way.z)) * (sin(out_ * 13.0 + own * 60.0) - sin(own * 60.0)) * 0.06;
    vec3 at = spot + vec3(to.x * out_ - to.y * crooked, up + 0.05 + (1.0 - back) * 0.035 /* or one at rest would be a line of no length */, to.y * out_ + to.x * crooked);
    vOld = clamp(now / lives, 0.0, 1.0);
    float glitter = 0.6 + 0.4 * sin(time * (28.0 + 30.0 * own) + own * 90.0);
    bool there = now >= 0.0 && now <= lives;
    // Some stay white, the others flash white as they glitter.
    vWhite = max(step(0.68, fract(own * 7.3)) * 0.85, smoothstep(0.82, 1.0, glitter)) * (1.0 - vOld);
    gl_PointSize = 3.0 + 2.0 * sqrt(glow);
    vShine = (1.0 - back) * mix(1.0, glitter, smoothstep(0.1, 0.35, vOld)) * (1.0 - smoothstep(0.75, 1.0, vOld));
    gl_Position = there ? projectionMatrix * viewMatrix * vec4(at, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const TONE = `
  uniform vec3 core, spark, ember;
  varying float vOld, vShine, vWhite;
  vec3 tone() { return mix(mix(mix(core, spark, smoothstep(0.03, 0.22, vOld)), ember, smoothstep(0.4, 0.95, vOld)), core, vWhite); }`;
const STREAK = `${TONE}
  void main() {
    gl_FragColor = vec4(tone() * 1.9, min(1.0, vShine * 1.8));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
/** Soft light around each of them. */
const HALO = `${TONE}
  uniform float glow;
  void main() {
    float away = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(mix(tone(), spark, 0.7), min(1.0, max(0.0, 1.0 - away) * 0.4 * glow * vShine));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Impact {
  readonly group = new Group();
  readonly mesh: LineSegments;
  private readonly halos: Points;
  /** It lights up the ground for a moment. */
  private readonly light = new PointLight(palette.bolt.spark, 0, 7, 1.4);
  /** How many sparks: 1 as they were made, 0 none. */
  strength = 1;
  private readonly spot = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  private readonly way = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly born = new InstancedBufferAttribute(new Float32Array(MOST).fill(-99), 1);
  private readonly time = { value: 0 };
  private next = 0;
  private last = -99;

  constructor() {
    const shape = (back: number[]) => {
      const g = new InstancedBufferGeometry();
      g.setAttribute("back", new BufferAttribute(new Float32Array(back), 1));
      g.setAttribute("position", new BufferAttribute(new Float32Array(back.length * 3), 3)); // the shader has better ones
      g.setAttribute("spot", this.spot);
      g.setAttribute("way", this.way);
      g.setAttribute("born", this.born);
      g.instanceCount = MOST;
      return g;
    };
    const uniforms = { time: this.time, glitters, glow: gleams, core: { value: palette.bolt.core }, spark: { value: palette.bolt.spark }, ember: { value: palette.bolt.ember } };
    const paint = (halo: boolean) => new ShaderMaterial({ transparent: true, depthWrite: false, uniforms, vertexShader: FLIGHT, fragmentShader: halo ? HALO : STREAK, ...(halo ? { blending: AdditiveBlending } : {}) });
    this.mesh = new LineSegments(shape(Array.from({ length: PIECES }, (_, i) => [i / PIECES, (i + 1) / PIECES]).flat()), paint(false));
    this.halos = new Points(shape([0]), paint(true));
    this.halos.frustumCulled = false;
    this.mesh.add(this.halos);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.group.add(this.mesh, this.light);
  }

  /** Lightning hits the ground here. Returns how many sparks fly. */
  hit(at: Vector3): number {
    const many = Math.min(MOST, Math.round(EACH * this.strength));
    for (let i = 0; i < many; i++) {
      const k = this.next;
      this.next = (k + 1) % MOST;
      const low = i % 5 < 2; // along the ground
      this.spot.setXYZ(k, at.x + (Math.random() - 0.5) * 0.12, at.y, at.z + (Math.random() - 0.5) * 0.12);
      this.way.setXYZW(k, Math.random() * Math.PI * 2, low ? 2.5 + Math.random() * 3.5 : 0.6 + Math.random() * 2.4, low ? Math.random() * 0.4 : 1.6 + Math.random() * 3.6, Math.random() ** 1.6);
      this.born.setX(k, this.time.value);
    }
    if (many) this.last = this.time.value, this.light.position.copy(at).setY(at.y + 0.7);
    this.spot.needsUpdate = this.way.needsUpdate = this.born.needsUpdate = true;
    return many;
  }

  /** `dark`: 0 by day. */
  update(t: number, dark = 0): void {
    this.time.value = t;
    const s = t - this.last;
    this.mesh.visible = s < glitters.value;
    this.halos.visible = gleams.value > 0;
    this.light.intensity = s < 1.5 ? (9 + 13 * dark) * Math.min(1.5, this.strength) * gleams.value * Math.exp(-s * 4) * (0.75 + 0.25 * Math.sin(s * 70)) : 0;
  }

  clear(): void {
    this.last = -99;
    this.born.array.fill(-99);
    this.born.needsUpdate = true;
  }
}

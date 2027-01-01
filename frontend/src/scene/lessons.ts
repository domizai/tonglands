/** What one sees of a lesson: above the teacher floats a small model of what it is about (topics.ts). Now and then a copy of it wanders over to
 *  the one who learns, and above that one the same model fills up from below, as far as the lesson has got. Only for show. */

import { Group, MathUtils, Mesh, MeshStandardMaterial, OctahedronGeometry, Vector3 } from "three";
import { pop } from "./passages";
import { modelOf } from "./topics";

/** Edge of a model in cells, and of the one that fills up. */
export const SIZES = { teacher: 0.56, learner: 0.52 };
/** Above the heads, clear of the leaves. */
const HIGH = 0.62;
/** How it looks in the world: the size of the models, and whether the teacher talks all the while. Chosen on the style page. */
export const LESSON = { size: 0.75, talk: true };
/** From far away they are larger than they would be, or one couldn't tell a fish from a boat. `cell`: how many pixels a cell has on the screen. */
export const legible = (cell: number): number => MathUtils.clamp(LEAST / (cell * SIZES.teacher), 1, 2.2);
const LEAST = 26;
/** Seconds from one copy to the next, and for how long it is on its way. */
export const WANDERS = { every: 5.5, for: 2.1 };
/** Seconds in which it appears, and in which it goes: broken off, or learned. */
const [COMES, BREAKS, LEARNED] = [0.55, 0.8, 1.6];
const TURNS = 0.55; // radians a second
const SPARKS = 9;

const shining = { night: { value: 0 } };
/** How dark it is, 0 to 1: they glow by night, or one wouldn't see them. */
export const glowing = (dark: number): void => void (shining.night.value = dark);

/** `there`: how much of it is there at all, in dots; `filled`: up to where it is more than a pale outline of itself. */
function ghostly(): MeshStandardMaterial & { there: { value: number }; filled: { value: number } } {
  const own = { there: { value: 1 }, filled: { value: 1 } };
  const m = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, side: 2 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own, { night: shining.night });
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying float up;").replace("#include <begin_vertex>", "#include <begin_vertex>\nup = position.y + 0.5;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float up;\nuniform float there, filled, night;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        if (dots >= there) discard;
        if (up > filled) {
          if (dots > 0.6) discard;
          diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), vec3(1.0), 0.55);
        }`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.16 + 0.6 * night);");
  };
  m.customProgramCacheKey = () => "lesson";
  return Object.assign(m, own);
}

/** One model that floats. */
export class Floating {
  readonly material = ghostly();
  readonly mesh = new Mesh(undefined, this.material);
  constructor(topic: string) {
    this.topic = topic;
    this.mesh.renderOrder = 3;
  }
  set topic(topic: string) {
    this.mesh.geometry = modelOf(topic);
  }
  dispose(): void {
    this.material.dispose();
  }
}

const smooth = (k: number) => MathUtils.smoothstep(k, 0, 1);

/** Where a copy is on its way, 0 to 1: in an arc, and smaller and smaller. */
export function wandering(k: number, from: Vector3, to: Vector3, out: Vector3): { at: Vector3; size: number; there: number } {
  const e = smooth(k);
  out.lerpVectors(from, to, e).y += Math.sin(Math.PI * e) * (0.28 + from.distanceTo(to) * 0.12);
  return { at: out, size: MathUtils.lerp(0.72, 0.3, e), there: Math.min(1, k / 0.14, (1 - k) / 0.12) };
}

export type Ending = "learned" | "broken";

export class Lesson {
  readonly group = new Group();
  private readonly teacher: Floating;
  private readonly copy: Floating;
  private readonly learner: Floating;
  private readonly sparks: Mesh[] = [];
  private s = 0;
  private ends?: { how: Ending; s: number };
  /** Larger or smaller than usual. */
  size = 1;

  /** `filled`: what the other one knows of it already. */
  constructor(readonly topic: string, private filled = 0) {
    [this.teacher, this.copy, this.learner] = [0, 1, 2].map(() => new Floating(topic));
    this.group.add(this.teacher.mesh, this.copy.mesh, this.learner.mesh);
    const shape = new OctahedronGeometry(1, 0);
    for (let i = 0; i < SPARKS; i++) {
      const m = new Mesh(shape, SPARK);
      m.visible = false;
      this.sparks.push(m);
      this.group.add(m);
    }
  }

  /** Whoever hears only a moment after it stopped that it was learned, takes that instead. */
  end(how: Ending): void {
    if (!this.ends || (how === "learned" && this.ends.how === "broken")) this.ends = { how, s: 0 };
  }
  get ended(): boolean {
    return !!this.ends;
  }
  get over(): boolean {
    return !!this.ends && this.ends.s >= (this.ends.how === "learned" ? LEARNED : BREAKS);
  }

  /** How far the copy is on its way, 0 to 1, or null. */
  get wanders(): number | null {
    const k = ((this.s - 1.2) % WANDERS.every) / WANDERS.for;
    return this.ends || this.s < 1.2 || k > 1 ? null : k;
  }
  /** What their bodies do: the teacher raises an arm as it lets go, and the other nods once it has arrived. */
  get gestures(): { teaches: number; nods: number } {
    if (this.ends) return { teaches: 0, nods: 0 };
    const at = this.s < 1.2 ? -1 : (this.s - 1.2) % WANDERS.every;
    const bump = (from: number, long: number) => (at > from && at < from + long ? Math.sin((Math.PI * (at - from)) / long) : 0);
    return { teaches: bump(0, 1.5), nods: Math.max(bump(WANDERS.for, 0.45), bump(WANDERS.for + 0.45, 0.45) * 0.7) };
  }

  /** `teacher`, `learner`: the tops of their heads. `done`: how far the lesson has got, 0 to 1. */
  update(dt: number, teacher: Vector3, learner: Vector3, done: number, viewer: number): void {
    this.s += dt;
    if (this.ends) this.ends.s += dt;
    this.filled += ((this.ends?.how === "learned" ? 1 : done) - this.filled) * (1 - Math.exp(-dt * 4));
    const come = pop(this.s / (COMES / 0.55)).size;
    const gone = this.ends ? Math.min(1, this.ends.s / (this.ends.how === "learned" ? 0.6 : BREAKS)) : 0;
    const bob = (own: number) => Math.sin(this.s * 1.5 + own) * 0.025;
    const put = ({ mesh, material }: Floating, at: Vector3, size: number, there: number, filled: number) => {
      mesh.position.copy(at);
      // Never edge on for long: it swings to and fro around the side one sees best.
      mesh.rotation.y = viewer + Math.sin(this.s * TURNS) * 0.75;
      mesh.scale.setScalar(Math.max(0.001, size * this.size));
      [mesh.visible, material.there.value, material.filled.value] = [there > 0.01, there, filled];
    };
    const [a, b] = [teacher.clone(), learner.clone()];
    // What it gains in size must not reach down into the head.
    const high = HIGH + (this.size - 1) * SIZES.teacher * 0.5;
    a.y += high + bob(0);
    b.y += high + bob(2);
    put(this.teacher, a, SIZES.teacher * come, (1 - gone), 1);
    const k = this.wanders;
    if (k === null) this.copy.mesh.visible = false;
    else {
      const { at, size, there } = wandering(k, a, learner.clone().setY(learner.y - 0.1), new Vector3());
      put(this.copy, at, SIZES.teacher * size, there, 1);
    }
    const learned = this.ends?.how === "learned" ? this.ends.s : null;
    if (learned === null) put(this.learner, b, SIZES.learner * come, (1 - gone), this.filled);
    else {
      // It is whole: up a little, a jump in size, and then into the head it goes.
      const [up, into] = [Math.min(1, learned / 0.5), MathUtils.clamp((learned - 0.85) / 0.55, 0, 1)];
      b.y += Math.sin(up * Math.PI * 0.5) * 0.1 - smooth(into) * (high + 0.2);
      put(this.learner, b, SIZES.learner * (1 + 0.45 * Math.sin(up * Math.PI)) * (1 - 0.75 * smooth(into)), 1 - Math.max(0, into - 0.7) / 0.3, 1);
    }
    this.sparks.forEach((m, i) => {
      const t = learned === null ? -1 : (learned - 0.12) / 0.75;
      m.visible = t > 0 && t < 1;
      if (!m.visible) return;
      const way = (i / SPARKS) * Math.PI * 2 + 0.3;
      const far = 0.2 + 0.4 * (1 - (1 - t) ** 2);
      m.position.set(learner.x + Math.cos(way) * far, learner.y + high + 0.12 + Math.sin(i * 2.4) * 0.14 + t * 0.12, learner.z + Math.sin(way) * far);
      m.scale.setScalar(0.034 * (1 - t));
    });
  }

  dispose(): void {
    for (const f of [this.teacher, this.copy, this.learner]) f.dispose();
    this.sparks[0].geometry.dispose();
  }
}
const SPARK = new MeshStandardMaterial({ color: "#ffd76a", emissive: "#ffc53d", emissiveIntensity: 0.9, flatShading: true });

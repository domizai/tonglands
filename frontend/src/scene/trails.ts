/** Trails of light behind glowing eyes: each eye draws a thin ribbon along the way it has just come, as if it left a little of its glow
 *  hanging in the air. While it holds still, the glow drifts away from it, outwards and up, and wavers.
 *
 *  Where an eye was is written down in every picture; the ribbon is laid through these places anew and always faces the viewer. */

import { BufferAttribute, BufferGeometry, type Color, DoubleSide, type Group, Matrix4, Mesh, ShaderMaterial, Vector3 } from "three";

export interface Trailing {
  /** For how many seconds the light stays: so long is what one sees of the way of an eye. */
  long: number;
  /** How wide it is where it begins, 1 being as wide as the eye. */
  wide: number;
  /** How solid it is there, 0 to 1. */
  bright: number;
  /** How fast it drifts away, in cells per second. */
  drift: number;
  /** How far it wavers to the sides, in cells for every second of its age. */
  waver: number;
}
/** The same for all. */
export const trailing: Trailing = { long: 0.2, wide: 0.9, bright: 0.75, drift: 1, waver: 0.12 };

/** Pieces of a ribbon: enough for it to bend smoothly. */
const PIECES = 48;
/** An eye that is suddenly this far away, in cells, hasn't flown there. */
const JUMP = 3;

/** Where an eye was, and which way its glow drifted off from there. */
export interface Glimpse {
  at: number;
  spot: Vector3;
  way: Vector3;
}

const [side, other] = [new Vector3(), new Vector3()];
const UP = new Vector3(0, 1, 0);
/** Where the light is that left the eye `age` seconds ago. `seen`: from the oldest to the newest. */
export function lingering(seen: Glimpse[], now: number, age: number, how: Trailing, size = 1, own = 0): Vector3 {
  const then = now - age;
  const i = Math.max(1, seen.findIndex((g) => g.at >= then));
  const [a, b] = [seen[i - 1], seen[i] ?? seen[i - 1]];
  const t = b.at > a.at ? Math.min(1, Math.max(0, (then - a.at) / (b.at - a.at))) : 0;
  const way = a.way.clone().lerp(b.way, t);
  const spot = a.spot.clone().lerp(b.spot, t).addScaledVector(way, how.drift * age * size);
  side.crossVectors(way, UP);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0); // straight up
  side.normalize();
  other.crossVectors(way, side).normalize();
  // It wavers by when it left, not by where it is: so the waves run along the ribbon.
  const far = how.waver * age * size;
  return spot.addScaledVector(side, Math.sin(then * 8.3 + own * 2.1) * far).addScaledVector(other, Math.sin(then * 11.9 + own * 4.7) * far);
}

export class Trails {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly seen: Glimpse[][];
  private now = 0;
  private readonly back = new Matrix4();
  private readonly at: BufferAttribute;
  private readonly along: BufferAttribute;
  private readonly out: BufferAttribute;

  /** `eye`: how large an eye is, in cells. */
  constructor(eyes: number, private readonly eye: number, from: Color, to: Color) {
    this.seen = Array.from({ length: eyes }, () => []);
    const corners = eyes * (PIECES + 1) * 2;
    const g = new BufferGeometry();
    g.setAttribute("position", (this.at = new BufferAttribute(new Float32Array(corners * 3), 3)));
    g.setAttribute("along", (this.along = new BufferAttribute(new Float32Array(corners * 3), 3)));
    g.setAttribute("outward", (this.out = new BufferAttribute(new Float32Array(corners * 3), 3)));
    // Which edge of the ribbon, and how old the light there is, 0 to 1.
    g.setAttribute("form", new BufferAttribute(Float32Array.from({ length: corners * 2 }, (_, i) => (i % 2 ? Math.floor((i >> 2) % (PIECES + 1)) / PIECES : (i >> 1) % 2 ? 1 : -1)), 2));
    const pieces = Array.from({ length: eyes * PIECES }, (_, k) => (k + Math.floor(k / PIECES)) * 2);
    g.setIndex(pieces.flatMap((k) => [k, k + 1, k + 2, k + 2, k + 1, k + 3]));
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { wide: { value: 0 }, bright: { value: 0 }, size: { value: 1 }, from: { value: from }, to: { value: to } },
      vertexShader: `
        attribute vec3 along, outward;
        attribute vec2 form;
        uniform float wide, size;
        varying float vAge;
        void main() {
          vAge = form.y;
          vec4 at = modelViewMatrix * vec4(position, 1.0);
          vec2 way = (modelViewMatrix * vec4(along, 0.0)).xy;
          float far = length(way);
          if (far > 1e-6) at.xy += vec2(-way.y, way.x) / far * form.x * wide * pow(1.0 - vAge, 0.8);
          // As if it were a little closer: the bone right beside the eye doesn't hide it. On the side one looks at, the fur that
          // follows the eye doesn't either; on the other side the head does.
          float facing = smoothstep(0.1, 0.6, (modelViewMatrix * vec4(outward, 0.0)).z);
          at.z += size * mix(0.3, 1.4, facing * smoothstep(0.0, 0.3, vAge));
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: `
        uniform vec3 from, to;
        uniform float bright;
        varying float vAge;
        void main() {
          gl_FragColor = vec4(mix(from, to, smoothstep(0.0, 0.8, vAge)), bright * (1.0 - smoothstep(0.25, 1.0, vAge)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2.6; // after water, before rain and clouds
  }

  /** `spots`: where the eyes are now, which way their glow drifts, and to which side of the head they are, all in the world; `left`: how much of the light; `within`: what the ribbons are part of. */
  update(dt: number, within: Group, spots: { spot: Vector3; way: Vector3; out: Vector3 }[], size: number, left = 1): void {
    const how = trailing;
    this.now += dt;
    const u = this.mesh.material.uniforms;
    [u.wide.value, u.bright.value, u.size.value] = [this.eye * how.wide * size, how.bright * left, size];
    this.mesh.visible = how.long > 0.02 && how.bright * left > 0.02;
    spots.forEach(({ spot, way, out }, k) => {
      const seen = this.seen[k];
      const last = seen.at(-1);
      if (last && last.spot.distanceTo(spot) > JUMP) seen.length = 0;
      if (last?.at === this.now) seen.pop();
      seen.push({ at: this.now, spot: spot.clone(), way: way.clone() });
      while (seen.length > 2 && seen[1].at < this.now - how.long) seen.shift();
      // At first there is less of it.
      const long = Math.min(how.long, this.now - seen[0].at);
      const line = Array.from({ length: PIECES + 1 }, (_, i) => within.worldToLocal(lingering(seen, this.now, (long * i) / PIECES, how, size, k)));
      const to = out.clone().transformDirection(this.back.copy(within.matrixWorld).invert());
      line.forEach((p, i) => {
        const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(PIECES, i + 1)]];
        for (const edge of [0, 1]) {
          const n = (k * (PIECES + 1) + i) * 2 + edge;
          this.at.setXYZ(n, p.x, p.y, p.z);
          this.along.setXYZ(n, a.x - b.x, a.y - b.y, a.z - b.z);
          this.out.setXYZ(n, to.x, to.y, to.z);
        }
      });
    });
    this.at.needsUpdate = this.along.needsUpdate = this.out.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

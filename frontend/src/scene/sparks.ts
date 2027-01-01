/** Glowing sparks over a fire, as a long exposure would show them: each draws a thin trail along the way it has just flown. They
 *  whirl up, go with the wind, cool from yellow to red and go out. The shader moves them, so that thousands cost hardly
 *  anything; what is written down is only where they begin. */

import { AdditiveBlending, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, LineSegments, ShaderMaterial } from "three";
import { fire } from "./firelight";
import { wind } from "./wind";

/** Pieces of a trail: enough for it to bend. */
const PIECES = 6;
/** For how many seconds the picture is exposed: so long is what one sees of a spark's way. The same for all fires. */
export const exposed = { value: 0.07 };
/** For how many seconds a spark glows, on average; some a third shorter, some a third longer. They fly as fast as ever: the
 *  longer one lives, the higher it gets. */
export const life = { value: 1 };

const material = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { ...wind, ...fire, life, exposed },
    vertexShader: `
      attribute float back; // 0 at the head of the trail, 1 at its end
      attribute vec3 spot;
      attribute vec4 form; // its own number, how strongly it burns there, how high they rise and how far they wander
      uniform vec2 windWay;
      uniform float windForce, fireTime, exposed, life;
      varying float vOld, vShine;
      void main() {
        float speed = 1.0 / (life * (0.67 + form.x * 0.66));
        float far = life / 2.4;
        float turn = fireTime * speed + form.x * 17.0;
        float now = fract(turn);
        float other = fract(sin(floor(turn) * 12.9898 + form.x * 78.233) * 43758.5453); // another way each time
        float fine = fract(other * 7.13);
        float p = max(0.0, now - back * exposed * speed); // where it was a moment ago
        vec3 at = spot;
        // Fast at first, where the heat lifts them, then slower and slower.
        at.y += far * form.z * (0.35 + 0.65 * other) * (1.0 - pow(1.0 - p, 1.7));
        float whirl = p * far * (7.0 + 6.0 * fine) + other * 20.0;
        at.xz += windWay * windForce * p * p * far * form.z * (0.35 + 0.5 * fine) + vec2(sin(whirl), cos(whirl * 0.83 + fine * 9.0)) * form.w * (0.3 + 0.9 * p);
        vOld = p;
        // Bright at the head, and nothing at the end; they flare up and fade as they turn, and go out at last.
        float flare = 0.8 + 0.4 * sin(fireTime * (9.0 + 14.0 * fine) + other * 60.0);
        vShine = pow(1.0 - back, 1.3) * flare * smoothstep(0.2, 0.5, form.y) * (1.0 - smoothstep(0.7, 1.0, now)) * smoothstep(0.0, 0.04, now);
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 fireTip, fireBody, fireHeart;
      varying float vOld, vShine;
      void main() {
        vec3 color = mix(mix(fireHeart, fireBody, smoothstep(0.2, 0.6, vOld)), fireTip, smoothstep(0.6, 1.0, vOld));
        gl_FragColor = vec4(color * 1.5, vShine);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

export class Sparks {
  readonly mesh: LineSegments;
  private readonly spot: InstancedBufferAttribute;
  private readonly form: InstancedBufferAttribute;
  private n = 0;

  constructor(readonly most: number) {
    const g = new InstancedBufferGeometry();
    const back = Array.from({ length: PIECES }, (_, i) => [i / PIECES, (i + 1) / PIECES]).flat();
    g.setAttribute("back", new BufferAttribute(new Float32Array(back), 1));
    g.setAttribute("position", new BufferAttribute(new Float32Array(back.length * 3), 3)); // the shader has better ones
    g.setAttribute("spot", (this.spot = new InstancedBufferAttribute(new Float32Array(most * 3), 3)));
    g.setAttribute("form", (this.form = new InstancedBufferAttribute(new Float32Array(most * 4), 4)));
    g.instanceCount = 0;
    this.mesh = new LineSegments(g, material());
    this.mesh.frustumCulled = false;
  }

  get count(): number {
    return this.n;
  }

  /** From here on they are told anew. */
  begin(): void {
    this.n = 0;
  }
  /** One of them: where it rises, its own number (0 to 1), how strongly it burns there, how high and how far it goes. */
  put(x: number, y: number, z: number, own: number, strong: number, high: number, wide: number): void {
    if (this.n >= this.most) return;
    this.spot.setXYZ(this.n, x, y, z);
    this.form.setXYZW(this.n++, own, strong, high, wide);
  }
  end(): void {
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    this.spot.needsUpdate = this.form.needsUpdate = true;
  }
}

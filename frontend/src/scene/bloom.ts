/** Bloom: whatever is bright spreads a soft glow over what is around it. It is taken from the finished pixel picture,
 *  dithered and with its few colours, and laid over it without pixels of its own.
 *
 *  The bright parts are made smaller step by step and then larger again, each step adding its own, wider blur. */

import { HalfFloatType, LinearFilter, type Mesh, type OrthographicCamera, ShaderMaterial, type Texture, Vector2, type WebGLRenderer, WebGLRenderTarget } from "three";
import { CLOUDED } from "./clouded";

/** How often the picture is halved: the widest glow reaches about 2 to the power of this many pixels. */
const STEPS = 6;
/** Around the threshold it comes on gradually, or a flickering pixel would switch it on and off. */
const KNEE = 0.08;

const whole = `void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`;
const pass = (uniforms: Record<string, { value: unknown }>, fragmentShader: string) =>
  new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms, vertexShader: whole, fragmentShader });
const target = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });

/** Between what is stored for the screen and amounts of light, which alone can be added up. */
export const LIGHT = `
  vec3 toLight(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045)))); }
  vec3 toScreen(vec3 c) { return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }`;

/** Khronos' neutral tone mapping, as three.js does it when it draws straight to the screen. */
export const TONED = `
  vec3 toned(vec3 c) {
    float x = min(c.r, min(c.g, c.b));
    c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < 0.76) return c;
    float d = 0.24;
    float low = 1.0 - d * d / (peak + d - 0.76);
    c *= low / peak;
    return mix(c, vec3(low), 1.0 - 1.0 / (0.15 * (peak - low) + 1.0));
  }`;

/** Lays what is above everything, such as clouds, over a colour of the `picture`; it comes as light, multiplied by how solid it is. Where a
 *  creature is below it, its outline shows. */
export const VEILED = `
  uniform sampler2D veil;
  uniform bool veiled;
  ${CLOUDED}
  vec3 behind(vec3 light, vec2 at) {
    if (!veiled) return light;
    vec4 v = texture2D(veil, at);
    if (v.a < 0.004) return light;
    vec4 body = clouded(ivec2(at * vec2(textureSize(picture, 0))), v.a);
    return mix(light * (1.0 - v.a) + toned(v.rgb / v.a) * v.a, body.rgb, body.a);
  }`;

export class Bloom {
  /** 0: none, 1: plenty. */
  strength = 0;
  /** How bright a pixel has to be on the screen to glow, 0 to 1. */
  threshold = 0.85;
  private readonly down = Array.from({ length: STEPS + 1 }, target);
  private readonly up = Array.from({ length: STEPS }, target);

  readonly bright = pass({ picture: { value: null }, threshold: { value: 0 }, veil: { value: null }, veiled: { value: false }, bodies: { value: null }, anyone: { value: false } }, `
    uniform sampler2D picture;
    uniform float threshold;
    ${LIGHT}
    ${TONED}
    ${VEILED}
    void main() {
      vec3 light = behind(toLight(texelFetch(picture, ivec2(gl_FragCoord.xy), 0).rgb), gl_FragCoord.xy / vec2(textureSize(picture, 0)));
      vec3 c = toScreen(light);
      float most = max(c.r, max(c.g, c.b)); // so that a fire counts as bright, though it is orange
      gl_FragColor = vec4(light * smoothstep(threshold - ${KNEE}, threshold + ${KNEE}, most), 1.0);
    }`);
  private readonly smaller = pass({ picture: { value: null }, size: { value: new Vector2() } }, `
    uniform sampler2D picture;
    uniform vec2 size; // of what is drawn
    void main() {
      vec2 at = gl_FragCoord.xy / size;
      vec2 d = 0.5 / size;
      vec3 sum = texture2D(picture, at).rgb * 4.0;
      for (int i = 0; i < 4; i++) sum += texture2D(picture, at + d * vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0)).rgb;
      gl_FragColor = vec4(sum / 8.0, 1.0);
    }`);
  private readonly larger = pass({ picture: { value: null }, wide: { value: null }, size: { value: new Vector2() }, share: { value: 1 } }, `
    uniform sampler2D picture, wide;
    uniform vec2 size;
    uniform float share;
    void main() {
      vec2 at = gl_FragCoord.xy / size;
      vec2 d = 1.0 / size;
      vec3 sum = vec3(0.0);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) sum += texture2D(wide, at + d * vec2(x, y)).rgb * float((2 - abs(x)) * (2 - abs(y)));
      gl_FragColor = vec4(mix(texture2D(picture, at).rgb, sum / 16.0, share), 1.0);
    }`);

  fit(w: number, h: number): void {
    const half = (n: number, k: number) => Math.max(1, Math.ceil(n / 2 ** k));
    this.down.forEach((t, k) => t.setSize(half(w, k), half(h, k)));
    this.up.forEach((t, k) => t.setSize(half(w, k), half(h, k)));
  }

  /** The glow of a finished picture. */
  render(renderer: WebGLRenderer, quad: Mesh, flat: OrthographicCamera, picture: Texture): Texture {
    const draw = (material: ShaderMaterial, to: WebGLRenderTarget, values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) material.uniforms[key].value = value;
      material.uniforms.size?.value.set(to.width, to.height);
      quad.material = material;
      renderer.setRenderTarget(to);
      renderer.render(quad, flat);
    };
    const { down, up } = this;
    draw(this.bright, down[0], { picture, threshold: this.threshold });
    for (let k = 1; k <= STEPS; k++) draw(this.smaller, down[k], { picture: down[k - 1].texture });
    for (let k = STEPS - 1; k >= 0; k--) {
      // Every step passes on more of the wider glow than it adds of its own: a soft halo, not a blurred outline.
      draw(this.larger, up[k], { picture: down[k].texture, wide: (k === STEPS - 1 ? down[STEPS] : up[k + 1]).texture, share: k ? 0.6 : 0.85 });
    }
    return up[0].texture;
  }

  dispose(): void {
    for (const t of [...this.down, ...this.up, this.bright, this.smaller, this.larger]) t.dispose();
  }
}

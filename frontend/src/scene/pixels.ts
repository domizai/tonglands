/** The picture as pixel art: drawn small, with a fixed set of colours, and enlarged with hard edges.
 *  A tone that is not in the set is mixed from two that are, in a regular pattern (ordered dithering).
 *
 *  Which two those are is looked up in a table: to compare every pixel with a thousand colours took half the time of a picture.
 *  The table holds the answer for 64 steps of red, green and blue each. It is worked out by the graphics card, and only when
 *  there are other colours. Those that change with the hour, the background and the haze, are not in it but looked at one by one. */

import { Color, DataTexture, DepthTexture, FloatType, HalfFloatType, LinearFilter, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, RGBAFormat, type Scene, ShaderMaterial, type Texture, UnsignedByteType, Vector2, Vector3, type WebGLRenderer, WebGLRenderTarget } from "three";
import { Bloom, LIGHT, TONED, VEILED } from "./bloom";
import { Fog } from "./fog";
import { HIDDEN, Outlines } from "./outlines";
import { Shafts } from "./shafts";

export const MOST = 2176; // colours: the largest set, the tones of snow, the background and the haze
/** So many of them lie side by side in a texture: not every graphics card can take all of them in one row. */
const ROW = 64;

/** Width of the pattern in pixels: more gives finer steps between two colours, but coarser figures. */
export type Dither = 0 | 2 | 4 | 8;

/** Oklab: distances in it are about as large as they look. From three's linear colours. */
export function oklab(c: Color): Vector3 {
  const l = Math.cbrt(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b);
  const m = Math.cbrt(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b);
  const s = Math.cbrt(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b);
  return new Vector3(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s);
}

/** What becomes of a colour of middling brightness on its way to the screen, as in toned() below. */
export function toned(c: Color): Color {
  const x = Math.min(c.r, c.g, c.b);
  const off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  return new Color(c.r - off, c.g - off, c.b - off);
}

/** The edge of a pixel in CSS pixels, so that it covers whole pixels of the screen, of which `ratio` lie side by side in one of
 *  those: otherwise some would be wider than others. 0 stays 0, for the smooth picture. */
export const even = (size: number, ratio: number): number => (size > 0 ? Math.max(1, Math.round(size * ratio)) / ratio : 0);

/** Steps of the table for each of red, green and blue, and how many slices of it lie side by side in its texture. */
const STEPS = 64;
const BESIDE = 8;
/** The background and the haze: colours that change with the hour. */
export const PASSING = 3;
/** A glow weaker than this changes no tone by even one step. */
const FAINT = 0.004;

const COLOURS = `
  vec3 toLab(vec3 c) {
    vec3 l = pow(max(vec3(0.0), vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)), dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)))), vec3(1.0 / 3.0));
    return vec3(dot(l, vec3(0.2104542553, 0.7936177850, -0.0040720468)), dot(l, vec3(1.9779984951, -2.4285922050, 0.4505937099)), dot(l, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
  }
  vec3 fromLab(vec3 c) {
    vec3 l = vec3(c.x + 0.3963377774 * c.y + 0.2158037573 * c.z, c.x - 0.1055613458 * c.y - 0.0638541728 * c.z, c.x - 0.0894841775 * c.y - 1.2914855480 * c.z);
    l = l * l * l;
    return vec3(dot(l, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(l, vec3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(l, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
  }
  vec3 screen(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
  }
  /** How wrong a colour looks in place of another. A wrong hue is worse than a wrong brightness:
   *  else a grey shadow turns blue as soon as there are few greys. */
  float wrong(vec3 d) { return d.x * d.x + 2.0 * dot(d.yz, d.yz); }
  vec3 lab(int i) { return texelFetch(labs, ivec2(i % ${ROW}, i / ${ROW}), 0).xyz; }`;

const whole = `void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`;

export class Pixels {
  /** Edge of a pixel on the screen, in CSS pixels; 0 draws the smooth picture. */
  size = 0;
  private readonly small = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthTexture: new DepthTexture(1, 1, FloatType) });
  private readonly done = new WebGLRenderTarget(1, 1, { minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  private readonly quad = new Mesh(new PlaneGeometry(1, 1));
  private readonly flat = new OrthographicCamera();

  /** The colours in Oklab, a point for each: as many as this don't fit into the uniforms of a shader. */
  private readonly labs = new DataTexture(new Float32Array(MOST * 4), ROW, MOST / ROW, RGBAFormat, FloatType);

  /** The numbers of two colours for each tone, each in two bytes: half a float is only exact up to 2048. */
  private readonly table = new WebGLRenderTarget(STEPS * BESIDE, (STEPS * STEPS) / BESIDE, { type: UnsignedByteType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
  /** Whether there are other colours than those the table was made for. */
  private stale = false;

  /** For every tone of the table: the nearest colour, and the one that brings a mixture of the two closest. */
  private readonly charting = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { labs: { value: this.labs }, count: { value: 0 } },
    vertexShader: whole,
    fragmentShader: `
      uniform highp sampler2D labs;
      uniform int count;
      ${COLOURS}
      vec3 light(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045)))); }
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy);
        vec3 c = toLab(light(vec3(at % ${STEPS}, at.x / ${STEPS} + (at.y / ${STEPS}) * ${BESIDE}) / ${(STEPS - 1).toFixed(1)}));
        int a = 0;
        float nearest = 1e9;
        for (int i = 0; i < count; i++) {
          float far = wrong(c - lab(i));
          if (far < nearest) { nearest = far; a = i; }
        }
        vec3 first = lab(a);
        int other = a;
        nearest = 1e9;
        // Two colours far apart make a coarse pattern, and two hues far apart make coloured specks: rather a little off than that.
        for (int i = 0; i < count; i++) {
          if (i == a) continue;
          vec3 way = lab(i) - first;
          float t = clamp(dot(c - first, way) / dot(way, way), 0.0, 0.5);
          float miss = wrong(c - first - way * t) + t * (0.12 * way.x * way.x + 0.6 * dot(way.yz, way.yz));
          if (miss < nearest) { nearest = miss; other = i; }
        }
        gl_FragColor = vec4(a % 256, a / 256, other % 256, other / 256) / 255.0;
      }`,
  });

  readonly outlines = new Outlines();
  private readonly choosing = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      picture: { value: this.small.texture },
      labs: { value: this.labs },
      chart: { value: this.table.texture },
      count: { value: 0 },
      passing: { value: Array.from({ length: PASSING }, () => new Vector3()) },
      passes: { value: 0 },
      dither: { value: 4 },
      shift: { value: new Vector2() },
      fog: { value: null as Texture | null },
      foggy: { value: false },
      ...this.outlines.uniforms,
    },
    vertexShader: whole,
    fragmentShader: `
      uniform sampler2D picture;
      uniform highp sampler2D labs;
      uniform highp sampler2D chart;
      uniform int count;
      uniform vec3 passing[${PASSING}];
      uniform int passes;
      uniform int dither;
      uniform vec2 shift;
      uniform sampler2D fog;
      uniform bool foggy;

      ${TONED}
      ${COLOURS}
      ${HIDDEN}
      float two(vec2 a) { a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }
      /** Bayer's pattern: every value from 0 to 1 once, spread as evenly as possible. */
      float pattern(vec2 a) {
        if (dither == 2) return two(a) + 0.125;
        if (dither == 4) return two(a * 0.5) * 0.25 + two(a) + 0.03125;
        return (two(a * 0.25) * 0.25 + two(a * 0.5)) * 0.25 + two(a) + 0.0078125;
      }

      void main() {
        vec3 seen = toned(texelFetch(picture, ivec2(gl_FragCoord.xy), 0).rgb);
        if (foggy) {
          vec4 mist = texelFetch(fog, ivec2(gl_FragCoord.xy), 0);
          seen = min(vec3(1.0), seen * (1.0 - mist.a) + mist.rgb);
        }
        // Whoever is behind something: one flat colour, with neither light nor fog nor a pattern.
        bool flatly = false;
        if (anyone) {
          vec4 body = hidden();
          // Clouds have left in the picture how much still shows through them.
          if (body.a == 0.0) body = clouded(ivec2(gl_FragCoord.xy), 1.0 - texelFetch(picture, ivec2(gl_FragCoord.xy), 0).a);
          seen = mix(seen, body.rgb, body.a);
          flatly = body.a > 0.99;
        }
        if (count == 0) { gl_FragColor = vec4(screen(seen), 1.0); return; }
        vec3 c = toLab(seen);
        // The two that fit best to a tone hardly different from this one.
        ivec3 at = ivec3(screen(seen) * ${(STEPS - 1).toFixed(1)} + 0.5);
        ivec4 pair = ivec4(255.0 * texelFetch(chart, ivec2(at.x + (at.z % ${BESIDE}) * ${STEPS}, at.y + (at.z / ${BESIDE}) * ${STEPS}), 0) + 0.5);
        vec3 first = lab(pair.x + pair.y * 256), other = lab(pair.z + pair.w * 256);
        if (flatly) { gl_FragColor = vec4(screen(fromLab(first)), 1.0); return; }
        float nearest = wrong(c - first);
        for (int i = 0; i < passes; i++) {
          float far = wrong(c - passing[i]);
          if (far < nearest) { nearest = far; other = first; first = passing[i]; }
        }
        vec3 way = other - first;
        if (dither > 0 && nearest > 0.0004 && dot(way, way) > 1e-7) { // closer than that nobody sees the difference, only the dots
          float t = clamp(dot(c - first, way) / dot(way, way), 0.0, 1.0);
          float miss = wrong(c - first - way * t) + min(t, 1.0 - t) * (0.12 * way.x * way.x + 0.6 * dot(way.yz, way.yz));
          float share = miss < nearest ? t : 0.0;
          // Always count from the same one of the two, or the pattern would turn over halfway.
          bool turned = dot(way, vec3(1.0, 0.37, 0.73)) < 0.0;
          float dot8 = pattern(mod(floor(gl_FragCoord.xy) + shift, 8.0));
          if (turned ? dot8 >= 1.0 - share : dot8 < share) first = other;
        }
        gl_FragColor = vec4(screen(fromLab(first)), 1.0);
      }`,
  });

  private readonly enlarging = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { picture: { value: this.done.texture }, size: { value: 1 }, glow: { value: null as Texture | null }, strength: { value: 0 }, fog: { value: null as Texture | null }, foggy: { value: false }, veil: { value: null as Texture | null }, veiled: { value: false }, bodies: this.outlines.uniforms.bodies, anyone: this.outlines.uniforms.anyone },
    vertexShader: whole,
    fragmentShader: `
      uniform sampler2D picture;
      uniform float size, strength;
      uniform sampler2D glow, fog;
      uniform bool foggy;
      ${LIGHT}
      ${TONED}
      ${VEILED}
      void main() {
        gl_FragColor = texelFetch(picture, ivec2(gl_FragCoord.xy / size), 0);
        if (strength == 0.0 && !foggy && !veiled) return;
        vec2 at = gl_FragCoord.xy / size / vec2(textureSize(picture, 0));
        vec3 lit = toLight(gl_FragColor.rgb);
        if (foggy) {
          vec4 mist = texture2D(fog, at);
          lit = min(vec3(1.0), lit * (1.0 - mist.a) + mist.rgb);
        }
        lit = behind(lit, at);
        if (strength > 0.0) {
          // Laid over like a second slide in a projector: it never gets brighter than white.
          lit = 1.0 - (1.0 - lit) * (1.0 - min(vec3(1.0), texture2D(glow, at).rgb * strength));
        }
        // A trace of noise, or the glow would show steps in the dark.
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        gl_FragColor.rgb = toScreen(lit) + grain / 255.0;
      }`,
  });

  readonly bloom = new Bloom();
  /** Whether it is strong enough right now to be seen. */
  get glows(): boolean {
    return this.bloom.strength * 3 > FAINT;
  }
  readonly fog = new Fog();
  readonly shafts = new Shafts();
  /** Whether fog is made of pixels like everything else, or laid softly over the finished picture. */
  coarseFog = true;
  /** Something above everything else, such as clouds, that is laid over the finished picture without pixels of its own. */
  veil: Mesh | null = null;
  private readonly smooth = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });

  constructor() {
    Object.assign(this.bloom.bright.uniforms, { bodies: this.outlines.uniforms.bodies, anyone: this.outlines.uniforms.anyone });
    this.quad.frustumCulled = false;
  }

  /** The only colours there are; none means all. */
  set colours(hex: readonly (string | Color)[]) {
    hex.slice(0, MOST).forEach((h, i) => oklab(new Color(h)).toArray(this.labs.image.data as Float32Array, i * 4));
    this.labs.needsUpdate = this.stale = true;
    this.choosing.uniforms.count.value = this.charting.uniforms.count.value = Math.min(MOST, hex.length);
  }

  /** And those that change with the hour. */
  set passing(colours: readonly Color[]) {
    const u = this.choosing.uniforms;
    u.passes.value = Math.min(PASSING, colours.length);
    colours.slice(0, PASSING).forEach((c, i) => u.passing.value[i].copy(oklab(c)));
  }

  set dither(width: Dither) {
    this.choosing.uniforms.dither.value = width;
  }

  /** How many pixels the picture has. It may stand out over the edge of the screen a little. */
  fit(width: number, height: number): [number, number] {
    const [w, h] = [Math.ceil(width / this.size), Math.ceil(height / this.size)];
    this.small.setSize(w, h);
    this.done.setSize(w, h);
    return [w, h];
  }

  /** `x`, `y`: how many pixels the view has moved over the world. The pattern stays with the world. */
  render(renderer: WebGLRenderer, scene: Scene, camera: OrthographicCamera, x: number, y: number): void {
    const turn = (v: number) => ((v % 8) + 8) % 8;
    this.choosing.uniforms.shift.value.set(turn(x), turn(y));
    this.enlarging.uniforms.size.value = this.size * renderer.getPixelRatio();
    const veil = this.veil?.visible ? this.veil : null;
    if (veil) veil.visible = false;
    renderer.setRenderTarget(this.small);
    renderer.render(scene, camera);
    if (veil) {
      veil.visible = true;
      this.smooth.setSize(Math.round(this.small.width * this.size), Math.round(this.small.height * this.size));
      const alpha = renderer.getClearAlpha();
      renderer.setClearAlpha(0);
      renderer.setRenderTarget(this.smooth);
      renderer.render(veil, camera);
      renderer.setClearAlpha(alpha);
    }
    for (const m of [this.enlarging, this.bloom.bright]) {
      m.uniforms.veiled.value = veil !== null;
      m.uniforms.veil.value = this.smooth.texture;
    }
    let mist = this.fog.shown ? this.fog.render(renderer, this.quad, this.flat, this.small, camera) : null;
    if (this.shafts.shown) mist = this.shafts.render(renderer, this.quad, this.flat, this.small, camera, mist, this.choosing.uniforms.shift.value);
    const foggy = mist !== null;
    for (const m of [this.choosing, this.enlarging]) {
      m.uniforms.foggy.value = foggy && this.coarseFog === (m === this.choosing);
      m.uniforms.fog.value = mist;
    }
    this.outlines.render(renderer, camera, this.small.width, this.small.height);
    if (this.stale && this.choosing.uniforms.count.value) {
      this.stale = false;
      this.quad.material = this.charting;
      renderer.setRenderTarget(this.table);
      renderer.render(this.quad, this.flat);
    }
    this.quad.material = this.choosing;
    renderer.setRenderTarget(this.done);
    renderer.render(this.quad, this.flat);
    // By day there is a glow only in name: then it needn't be worked out.
    const strength = this.glows ? this.bloom.strength * 3 : 0;
    this.enlarging.uniforms.strength.value = strength;
    if (strength) {
      this.bloom.fit(this.done.width, this.done.height);
      this.enlarging.uniforms.glow.value = this.bloom.render(renderer, this.quad, this.flat, this.done.texture);
    }
    this.quad.material = this.enlarging;
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.flat);
  }

  /** The picture without pixels: only who is hidden is added to it. */
  plain(renderer: WebGLRenderer, scene: Scene, camera: OrthographicCamera): void {
    renderer.render(scene, camera);
    this.outlines.lay(renderer, camera, this.quad, this.flat);
  }

  dispose(): void {
    for (const t of [this.outlines, this.labs, this.table, this.charting, this.bloom, this.fog, this.shafts, this.smooth, this.small, this.done, this.choosing, this.enlarging, this.quad.geometry]) t.dispose();
  }
}

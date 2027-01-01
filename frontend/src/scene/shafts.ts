/** A thin layer of haze in which one sees the light itself: it glows where the sun gets through and stays dark in the shadow of trees, cliffs and
 *  clouds (volumetric light, "god rays"). It is densest at the ground and thins out upwards, so that the land looks out of it. Meant for sunrise
 *  and sunset, when the sun is low and shadows are long.
 *
 *  Like the fog (fog.ts) it is drawn once the world is, before its colours are reduced: for every pixel one goes from what is seen there back
 *  towards the viewer, until above the layer, and asks at each step in the shadow map of the sun whether its light arrives. */

import { Color, type Data3DTexture, type DirectionalLight, HalfFloatType, LinearFilter, Matrix4, type Mesh, type OrthographicCamera, ShaderMaterial, type Texture, Vector2, Vector3, type WebGLRenderer, WebGLRenderTarget } from "three";
import { CLOUD_SHADE, cloudShades } from "./clouds";
import { glowing } from "./twilight";

const STEPS = 20;
/** With so few it still looks like something; with less time than that it fades away altogether. */
const FEWEST = 7;
/** So many times its height above the ground there is hardly any left. */
const THIN = 3.2;

/** How much of it there is at an hour: all of it when the sun is lowest, and by day only the share `day`. At night there is no sun to show it. */
export function hazy(hour: number, hours: number, day: number): number {
  const low = glowing(hour, hours);
  const up = hour > 6.4 && hour < 19.1 ? 1 : 0;
  return Math.max(low, day * up);
}

export class Shafts {
  /** 0: none. */
  strength = 0;
  /** In cells above the ground: there it is about a third as dense as on it. */
  height = 0.7;
  /** How much of it there is by day as well, 0 to 1. */
  day = 0;
  /** How much brighter it is towards the sun, 0: the same from all sides. */
  ahead = 0.5;
  /** How dense it is right now, with the hour. */
  now = 0;
  /** How much time there is for it, 0 to 1: with less it takes fewer steps, and with hardly any there is none. */
  spared = 1;
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private readonly material = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      picture: { value: null as Texture | null },
      depth: { value: null as Texture | null },
      mist: { value: null as Texture | null },
      misty: { value: false },
      land: { value: null as Texture | null },
      size: { value: new Vector2(1, 1) },
      dust: { value: null as Data3DTexture | null },
      wafts: { value: new Vector3() },
      toWorld: { value: new Matrix4() },
      back: { value: new Vector3() },
      shadows: { value: null as Texture | null },
      toShadow: { value: new Matrix4() },
      deep: { value: 0 },
      dense: { value: 0 },
      steps: { value: STEPS },
      height: { value: 1 },
      sunlight: { value: new Color() },
      skylight: { value: new Color() },
      moved: { value: new Vector2() },
      ...cloudShades,
    },
    vertexShader: `void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D picture; // its alpha: how little of a cloud is in front
      uniform highp sampler2D depth;
      uniform sampler2D mist, land;
      uniform bool misty;
      uniform int steps;
      uniform vec2 size, moved;
      uniform highp sampler3D dust;
      uniform vec3 wafts;
      uniform mat4 toWorld, toShadow;
      uniform vec3 back; // towards the viewer
      uniform sampler2DShadow shadows;
      uniform float deep, dense, height;
      uniform vec3 sunlight, skylight;
      ${CLOUD_SHADE}

      /** Another number for every pixel, evenly spread: where its steps begin. So no layers are seen. */
      float begins(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy);
        vec4 before = misty ? texelFetch(mist, at, 0) : vec4(0.0);
        vec4 p = toWorld * vec4(gl_FragCoord.xy / vec2(textureSize(depth, 0)) * 2.0 - 1.0, texelFetch(depth, at, 0).r * 2.0 - 1.0, 1.0);
        vec3 from = p.xyz / p.w;
        vec2 off = abs(from.xz) - size * 0.5;
        if (max(off.x, off.y) > 0.4) { gl_FragColor = before; return; } // the background
        float ground = texture2D(land, clamp(from.xz / size + 0.5, 0.0, 1.0)).g;
        // Up to where it is surely above it. On the cut sides of the block that begins far below.
        float way = (max(0.0, ground - from.y) + height * ${THIN.toFixed(1)}) / back.y;
        float stride = way / float(steps);
        vec3 sum = vec3(0.0);
        float clear = 1.0;
        float start = begins(mod(gl_FragCoord.xy + moved, 512.0));
        for (int i = 0; i < steps; i++) {
          vec3 q = from + back * stride * (float(i) + start);
          vec2 away = size * 0.5 - abs(q.xz);
          float rim = smoothstep(0.0, 0.35, min(away.x, away.y));
          if (rim <= 0.0) continue;
          float above = q.y - texture2D(land, q.xz / size + 0.5).g;
          float much = rim * smoothstep(-0.6, 0.0, above) * exp(-max(0.0, above) / height);
          if (much < 0.01) continue;
          much *= 0.55 + 0.9 * texture(dust, (q * vec3(1.0, 1.4, 1.0) + wafts) / 11.0).r;
          float taken = 1.0 - exp(-much * dense * stride);
          vec4 s = toShadow * vec4(q, 1.0);
          float lit = deep > 0.0 ? mix(1.0, texture(shadows, vec3(s.xy, s.z - 0.0004)), deep) : 1.0;
          // What lies nearer to the viewer covers what is behind it.
          sum = sum * (1.0 - taken) + (sunlight * lit + skylight) * taken;
          clear *= 1.0 - taken;
        }
        // Clouds are large: once for the whole way is enough.
        sum *= 1.0 - 0.8 * cloudShade(from);
        // It adds light more than it covers, or the colours of the land would be lost in it.
        vec4 own = vec4(sum * 0.85, (1.0 - clear) * 0.6) * texelFetch(picture, at, 0).a;
        gl_FragColor = vec4(before.rgb * (1.0 - own.a) + own.rgb, 1.0 - (1.0 - before.a) * (1.0 - own.a));
      }`,
  });

  private get fades(): number {
    return Math.min(1, this.spared / 0.3);
  }
  get shown(): boolean {
    return this.strength * this.now * this.fades > 0.01 && this.material.uniforms.land.value !== null;
  }

  /** `sky`: the light from all around. `land`: as the fog has it, with the height of the ground in green. */
  update(dt: number, dust: Data3DTexture, sun: DirectionalLight, sky: Color, land: { map: Texture | null; size: Vector2 }, wind: Vector2): void {
    const u = this.material.uniforms;
    u.dust.value = dust;
    u.land.value = land.map;
    u.size.value.copy(land.size);
    u.wafts.value.x -= (wind.x * 0.3 + 0.04) * dt;
    u.wafts.value.z -= (wind.y * 0.3 + 0.03) * dt;
    u.wafts.value.y -= 0.03 * dt;
    u.sunlight.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
    u.skylight.value.copy(sky);
    this.sun = sun;
  }
  private sun?: DirectionalLight;
  private readonly way = new Vector3();

  /** In front of a picture, and of the `mist` there is already; its colour already multiplied by how much there is. */
  render(renderer: WebGLRenderer, quad: Mesh, flat: OrthographicCamera, picture: WebGLRenderTarget, camera: OrthographicCamera, mist: Texture | null, shift: Vector2): Texture {
    const [u, { sun }] = [this.material.uniforms, this];
    this.target.setSize(picture.width, picture.height);
    u.picture.value = picture.texture;
    u.depth.value = picture.depthTexture;
    [u.mist.value, u.misty.value] = [mist, mist !== null];
    u.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    camera.getWorldDirection(u.back.value).negate();
    u.dense.value = this.strength * this.now * this.fades * 0.13;
    u.steps.value = Math.max(FEWEST, Math.round(STEPS * this.spared));
    u.height.value = this.height;
    u.moved.value.copy(shift);
    if (sun) {
      // Dust throws most of the light on in the direction it comes from: it is brightest when one looks towards the sun.
      const towards = -this.way.copy(sun.position).normalize().dot(u.back.value);
      u.sunlight.value.multiplyScalar(1 + this.ahead * towards);
      const map = sun.shadow.map?.depthTexture ?? null;
      [u.shadows.value, u.deep.value] = [map, map ? sun.shadow.intensity : 0];
      u.toShadow.value.copy(sun.shadow.matrix);
    }
    quad.material = this.material;
    renderer.setRenderTarget(this.target);
    renderer.render(quad, flat);
    return this.target.texture;
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}

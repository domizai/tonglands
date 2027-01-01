/** The ground the block stands on. It has no colour of its own, only the shadow on it. That is worked
 *  out once each time the sun has moved: every point looks towards many places on a large, soft sun and
 *  asks how many of them the block and its trees hide. So it is sharp where the block touches the
 *  ground and softer the further away it falls. */

import { ClampToEdgeWrapping, Color, DataTexture, FloatType, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RedFormat, Scene, ShaderMaterial, Vector2, Vector3, type WebGLRenderer, WebGLRenderTarget } from "three";
import { type Block, Veg } from "./block";
import type { Land } from "./land";

const FINE = 2; // points per cell in the map of heights
const EDGE = 2; // empty points around the block
const REACH = 3.4; // the shadow map covers this many times the block
const SUNS = 28; // places on the sun

/** How much wider than the block the ground around it is drawn. */
const WIDE = 9;

export class Floor {
  /** Works out the shadow, seen from above. */
  private readonly baking = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { heights: { value: null }, size: { value: new Vector2(1, 1) }, sun: { value: new Vector3(1, 1, 0) }, top: { value: 1 }, soft: { value: 1 } },
    vertexShader: `
      uniform vec2 size;
      varying vec2 at;
      void main() {
        at = position.xy * size * ${REACH.toFixed(2)};
        gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D heights;
      uniform vec2 size;
      uniform vec3 sun;
      uniform float top, soft;
      varying vec2 at;

      float heightAt(vec2 p) {
        vec2 uv = ((p + size * 0.5) * ${FINE.toFixed(1)} + ${EDGE.toFixed(1)}) / (size * ${FINE.toFixed(1)} + ${(EDGE * 2).toFixed(1)});
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
        return texture2D(heights, uv).r;
      }

      void main() {
        float turn = atan(sun.z, sun.x);
        float up = atan(sun.y, length(sun.xz));
        float lit = 0.0;
        float blur = 0.08 + 0.27 * soft;
        for (int n = 0; n < ${SUNS}; n++) {
          // Spread evenly over a disc (a sunflower).
          float r = sqrt((float(n) + 0.5) / float(${SUNS}));
          float a = float(n) * 2.39996;
          float around = turn + r * cos(a) * 0.26 * soft;
          float rise = tan(max(0.12, up + r * sin(a) * 0.16 * soft));
          vec2 way = vec2(cos(around), sin(around));
          float far = top / rise + 1.0;
          float free = 1.0;
          for (int i = 0; i < 40; i++) {
            float s = far * (float(i) + 0.5) / 40.0;
            float h = heightAt(at + way * s);
            if (h > 0.0) free = min(free, smoothstep(-blur, blur, rise * s - h)); // open ground hides nothing
          }
          lit += free;
        }
        gl_FragColor = vec4(1.0 - lit / float(${SUNS}));
      }`,
  });
  private readonly map = new WebGLRenderTarget(768, 768, { type: HalfFloatType, format: RedFormat, depthBuffer: false });
  private readonly darkroom = new Scene();
  private readonly eye = new OrthographicCamera();
  private stale = true;

  private readonly material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { map: { value: this.map.texture }, size: { value: new Vector2(1, 1) }, shade: { value: new Color() }, strength: { value: 0.5 }, soft: { value: 1 } },
    vertexShader: `
      uniform vec2 size;
      varying vec2 at;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        at = position.xz * size * ${WIDE.toFixed(1)}; // it grows with a new world
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform vec2 size;
      uniform vec3 shade;
      uniform float strength, soft;
      varying vec2 at;
      void main() {
        vec2 uv = at / (size * ${REACH.toFixed(2)}) + 0.5;
        float shadow = uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ? 0.0 : texture2D(map, uv).r;
        // Close to the block, less of the sky is seen as well: a halo as wide as the shadow is soft.
        float gap = length(max(abs(at) - size * 0.5, 0.0));
        float corner = 0.5 * exp(-gap / (0.9 * max(0.05, soft))) + 0.5 * exp(-gap / (5.0 * max(0.05, soft)));
        float dark = 1.0 - (1.0 - shadow * strength) * (1.0 - corner * strength * 0.75);
        gl_FragColor = vec4(shade, dark);
        #include <colorspace_fragment>
      }`,
  });

  readonly mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.material);

  constructor() {
    this.mesh.renderOrder = -1;
    const sheet = new Mesh(new PlaneGeometry(1, 1), this.baking);
    sheet.frustumCulled = false;
    this.darkroom.add(sheet);
  }

  /** How soft the shadow is: 0 cut out with scissors, 1 as from a large, hazy sun. */
  set softness(soft: number) {
    this.baking.uniforms.soft.value = this.material.uniforms.soft.value = soft;
    this.stale = true;
  }

  /** Before the picture is drawn: works out the shadow if the sun or the block has changed. */
  prepare(renderer: WebGLRenderer): void {
    if (!this.stale || !this.baking.uniforms.heights.value) return;
    this.stale = false;
    renderer.setRenderTarget(this.map);
    renderer.render(this.darkroom, this.eye);
    renderer.setRenderTarget(null);
  }

  /** Notes how high everything stands above the ground. */
  fit(b: Block, land: Land): void {
    const cols = b.w * FINE + EDGE * 2;
    const rows = b.h * FINE + EDGE * 2;
    const data = new Float32Array(cols * rows);
    const top = (x: number, y: number) => {
      const v = b.veg(x, y);
      const tree = v === Veg.TREE ? 1.1 : v === Veg.FRUIT_TREE ? 1.1 : 0; // a tree lets light past: less than its height
      return tree * (0.4 + 0.6 * b.growth(x, y));
    };
    let highest = 0;
    for (let j = 0; j < b.h * FINE; j++) {
      for (let i = 0; i < b.w * FINE; i++) {
        const [x, y] = [(i + 0.5) / FINE, (j + 0.5) / FINE];
        const h = Math.max(land.heightAt(x, y), b.wet(Math.floor(x), Math.floor(y)) ? b.level(Math.floor(x), Math.floor(y)) : 0) + top(Math.floor(x), Math.floor(y)) - land.foot;
        data[(j + EDGE) * cols + i + EDGE] = h;
        highest = Math.max(highest, h);
      }
    }
    const texture = new DataTexture(data, cols, rows, RedFormat, FloatType);
    texture.magFilter = texture.minFilter = LinearFilter;
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
    texture.needsUpdate = true;
    const u = this.baking.uniforms;
    (u.heights.value as DataTexture | null)?.dispose();
    u.heights.value = texture;
    u.size.value.set(b.w, b.h);
    u.top.value = highest;
    this.material.uniforms.size.value.set(b.w, b.h);
    this.stale = true;
    this.mesh.position.y = land.foot;
    this.mesh.scale.set(b.w * WIDE, 1, b.h * WIDE);
  }

  /** `left`: the share of light in a dark night; the shadow gets darker with the ground it lies on. */
  light(sun: Vector3, strength: number, left = 1): void {
    this.left = left;
    this.dim();
    const way = sun.clone().normalize();
    this.material.uniforms.strength.value = strength;
    if (way.distanceTo(this.baking.uniforms.sun.value) < 0.004) return;
    this.baking.uniforms.sun.value.copy(way);
    this.stale = true;
  }

  private left = 1;
  private shade = "#000000";
  private dim(): void {
    this.material.uniforms.shade.value.set(this.shade).multiplyScalar(this.left);
  }

  setShade(color: string): void {
    this.shade = color;
    this.dim();
  }
}

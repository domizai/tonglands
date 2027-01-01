/** Whoever is hidden is seen all the same: where something is in front of a creature, its outline shows on it as one flat area in the
 *  creature's own colour, a little darker by day and much darker at night. That goes for ground, rock, boulders, walls, shelters and clouds. Trees
 *  have a hole there instead (see.ts), or show an outline as well if they are to have none.
 *
 *  For that the creatures are drawn a second time, by themselves, each in one colour, and so is what can hide them. Where that is nearer to
 *  the viewer than the nearest creature, it hides that one. So neither grass nor water nor one creature in front of another counts. */

import { Color, CustomBlending, DepthTexture, DoubleSide, DstAlphaFactor, FloatType, HalfFloatType, type InstancedMesh, type Mesh, MeshBasicMaterial, NearestFilter, type Object3D, OneFactor, OneMinusDstAlphaFactor, type OrthographicCamera, Scene, ShaderMaterial, Vector2, Vector3, Vector4, type WebGLRenderer, WebGLRenderTarget, ZeroFactor } from "three";
import { CLOUDED } from "./clouded";
import { leafing } from "./leaves";
import { asTree } from "./plants";
import { wide } from "./see";

export interface Body {
  /** Everything that belongs to it, and nothing that only shines or smokes. */
  shape: Object3D;
  color: Color;
  /** Where it stands. */
  at: Vector3;
  /** How high above that its middle is. */
  middle: number;
  /** It isn't looked for any more, but hides nobody either. */
  dead?: boolean;
}

/** The middles of the living, for whatever stands in front of them, and how large a hole each needs. */
export const middles = (bodies: readonly Body[]): Vector4[] => bodies.filter((b) => !b.dead).map(({ at, middle }) => new Vector4(at.x, at.y + middle, at.z, wide(middle)));

/** How bright an outline looks, compared with the fur by day: never quite as bright, or it seems to glow. */
export const BRIGHT = { day: 0.9, night: 0.2 };
export const brightness = (dark: number): number => BRIGHT.day + (BRIGHT.night - BRIGHT.day) * Math.max(0, Math.min(1, dark));
/** The colour of an outline. Darkened as one sees it, not as light is measured. */
export function shaded(color: Color, dark: number, to = new Color()): Color {
  return to.copy(color).convertLinearToSRGB().multiplyScalar(brightness(dark)).convertSRGBToLinear();
}

/** What is lower than this above the place where it stands is sunk into the ground, not hidden behind it. */
const SUNK = 0.08;
/** At so many of the nine points something has to hide it. */
const PARTS = 3;
/** From here up, in shares of its height, something has to hide it. */
const KNEES = 0.32;

/** How much nearer to the viewer something has to be, in cells, to hide a creature. */
export const NEARER = 0.02;
/** The same for this one; 0: its outline is never shown. */
export const needs = ({ dead }: Pick<Body, "dead">): number => (dead ? 0 : NEARER);

/** Leaves further from everybody than this, in cells, hide nobody: a tree is hardly taller than it seems long from above. */
const FAR = 7;
/** Whether there is anybody living behind or beside a patch of leaves. */
const near = ({ boundingSphere: s }: InstancedMesh): boolean => !s || all.some((b) => !b.dead && s.center.distanceTo(b.at) < s.radius + FAR);

let all: readonly Body[] = [];
let dark = 0;
/** The creatures there are now. `night`: 0 by day, 1 in the middle of the night. */
export function outline(bodies: readonly Body[], night = 0): void {
  [all, dark] = [bodies, night];
}

/** For a shader: the colour of whoever is hidden at a point, in `a` whether there is anyone. And the same for clouds. */
export const HIDDEN = `
  ${CLOUDED}
  uniform highp sampler2D bodyDepth, coverDepth;
  uniform float reach;
  vec4 hidden() {
    ivec2 at = ivec2(gl_FragCoord.xy);
    vec4 body = texelFetch(bodies, at, 0);
    float nearer = (texelFetch(bodyDepth, at, 0).r - texelFetch(coverDepth, at, 0).r) * reach;
    return vec4(body.rgb, float(body.a > 0.0 && nearer > body.a));
  }`;

const target = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthTexture: new DepthTexture(1, 1, FloatType) });

export class Outlines {
  /** What stands still: ground, rock and boulders, and what was built. */
  cover: Object3D[] = [];
  /** What sways in the wind, and what grows on it, in patches. */
  trees: Object3D[] = [];
  leaves: InstancedMesh[] = [];
  private readonly bodies = target();
  private readonly front = target();
  private readonly scene = new Scene();
  private readonly of = new Map<Object3D, Body>();
  /** For what hides them only its depth matters. */
  private readonly plain = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: `
      void main() {
        vec4 at = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          at = instanceMatrix * at;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * at;
      }`,
    fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
  });
  private readonly swaying = asTree(new MeshBasicMaterial({ side: DoubleSide }));
  private readonly fluttering = asTree(leafing(new MeshBasicMaterial({ side: DoubleSide })));
  /** For the creatures. In `a` how much nearer something has to be to hide them, or less than 0 if nothing solid does. Each looks for itself, at nine points from its knees up, whether anything is in front of it: if that only hides its
   *  feet, as every rise in a meadow does, or a strip of it, as the pole of a shelter that has just been begun, there is no outline. */
  private readonly flat = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { color: { value: new Color() }, needs: { value: 0 }, reach: { value: 1 }, foot: { value: new Vector3() }, tall: { value: 1 }, coverDepth: { value: this.front.depthTexture } },
    vertexShader: `
      uniform highp sampler2D coverDepth;
      uniform float needs, reach, tall;
      uniform vec3 foot;
      varying float vHigh, vShown;
      void main() {
        vec4 at = modelMatrix * vec4(position, 1.0);
        vHigh = at.y - foot.y;
        gl_Position = projectionMatrix * viewMatrix * at;
        vShown = needs > 0.0 ? -1.0 : 0.0;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        int hidden = 0;
        for (int i = 0; i < 9; i++) {
          vec3 p = foot + right * (float(i % 3) - 1.0) * 0.24 * tall + vec3(0.0, (${KNEES.toFixed(2)} + 0.3 * float(i / 3)) * tall, 0.0);
          vec3 seen = (projectionMatrix * viewMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
          if (min(seen.x, seen.y) < 0.0 || max(seen.x, seen.y) >= 1.0) continue;
          if (texelFetch(coverDepth, ivec2(seen.xy * vec2(textureSize(coverDepth, 0))), 0).r < seen.z - needs / reach) hidden++;
        }
        if (needs > 0.0 && hidden >= ${PARTS}) vShown = needs;
      }`,
    fragmentShader: `
      uniform vec3 color;
      varying float vHigh, vShown;
      void main() {
        if (vHigh < ${SUNK.toFixed(2)}) discard;
        gl_FragColor = vec4(color, vShown);
      }`,
  });
  readonly uniforms = { bodies: { value: this.bodies.texture }, bodyDepth: { value: this.bodies.depthTexture }, coverDepth: { value: this.front.depthTexture }, reach: { value: 1 }, anyone: { value: false } };
  /** Laid over the smooth picture. */
  private readonly over = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: this.uniforms,
    vertexShader: "void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }",
    fragmentShader: `
      ${HIDDEN}
      void main() {
        gl_FragColor = hidden();
        if (gl_FragColor.a == 0.0) discard;
        #include <colorspace_fragment>
      }`,
  });

  /** The same where a cloud is: the picture has in its alpha how much still shows through it. */
  private readonly above = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneMinusDstAlphaFactor,
    blendDst: DstAlphaFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    uniforms: this.uniforms,
    vertexShader: "void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }",
    fragmentShader: `
      ${CLOUDED}
      void main() {
        gl_FragColor = clouded(ivec2(gl_FragCoord.xy), 1.0);
        if (gl_FragColor.a == 0.0) discard;
        #include <colorspace_fragment>
      }`,
  });
  /** Then that alpha has to go, or the page would shine through. */
  private readonly sealing = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: ZeroFactor,
    vertexShader: "void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }",
    fragmentShader: "void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }",
  });

  constructor() {
    this.scene.matrixWorldAutoUpdate = false; // the picture has just been drawn: everything is in its place
    this.flat.onBeforeRender = (_renderer, _scene, _camera, _geometry, part) => {
      let o: Object3D | null = part as Object3D;
      while (o && !this.of.has(o)) o = o.parent;
      const body = o ? this.of.get(o) : undefined;
      const { color, needs: least, foot, tall } = this.flat.uniforms;
      if (!body) return;
      shaded(body.color, dark, color.value);
      foot.value.copy(body.at);
      [least.value, tall.value] = [needs(body), body.middle * 2];
      this.flat.uniformsNeedUpdate = true;
    };
  }

  /** Draws both by themselves, if there is anybody. */
  render(renderer: WebGLRenderer, camera: OrthographicCamera, width: number, height: number): void {
    this.uniforms.anyone.value = this.cover.length > 0 && all.some((b) => !b.dead);
    if (!this.uniforms.anyone.value) return;
    this.uniforms.reach.value = this.flat.uniforms.reach.value = camera.far - camera.near;
    this.of.clear();
    for (const b of all) this.of.set(b.shape, b);
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    const clears = renderer.autoClear;
    for (const [to, what, material] of [[this.front, this.cover, this.plain], [this.front, this.trees, this.swaying], [this.front, this.leaves.filter(near), this.fluttering], [this.bodies, all.map((b) => b.shape), this.flat]] as const) {
      if (!what.length) continue;
      renderer.autoClear = material === this.plain || material === this.flat; // trees are added to the rest
      to.setSize(width, height);
      this.scene.overrideMaterial = material;
      this.scene.children = what; // only to be drawn: they stay where they belong
      renderer.setRenderTarget(to);
      renderer.render(this.scene, camera);
    }
    renderer.autoClear = clears;
    renderer.setClearAlpha(alpha);
    this.scene.children = [];
  }

  /** The same without pixels, right onto the screen. */
  lay(renderer: WebGLRenderer, camera: OrthographicCamera, quad: Mesh, eye: OrthographicCamera): void {
    const { x, y } = renderer.getDrawingBufferSize(new Vector2());
    this.render(renderer, camera, x, y);
    renderer.setRenderTarget(null);
    const clears = renderer.autoClear;
    renderer.autoClear = false;
    for (const material of this.uniforms.anyone.value ? [this.over, this.above, this.sealing] : [this.sealing]) {
      quad.material = material;
      renderer.render(quad, eye);
    }
    renderer.autoClear = clears;
  }

  dispose(): void {
    for (const t of [this.bodies, this.front, this.plain, this.swaying, this.fluttering, this.flat, this.over, this.above, this.sealing]) t.dispose();
  }
}

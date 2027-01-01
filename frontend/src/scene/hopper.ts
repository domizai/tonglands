/** A Tongling that hops on the spot while one waits: a real one, in a small picture of its own that can be shown before there is a world. The
 *  lower edge of the picture is what it hops on. */

import { DirectionalLight, HemisphereLight, NeutralToneMapping, OrthographicCamera, Scene, WebGLRenderer } from "three";
import { Creature, HOP } from "./creature";

/** Its fur goes with its name: another one each time. */
const NAMES = ["Momo", "Pip", "Zuzu", "Tuffo", "Fluffo", "Bubbo", "Luna", "Wobbo", "Bolbo", "Nubo", "Rombi", "Tibbli"];
/** So many hops, then so many seconds of rest. */
const [HOPS, REST] = [2, 0.8];
/** Cells the picture is high, and how far below its feet it ends. */
const HIGH = 1.62;
const BELOW = 0.02;
/** How large its pixels are, in CSS pixels. */
const PIXEL = 1.5;

/** How far along a hop it is, 0 to 1, or null while it rests. `t`: seconds since it began. */
export function beat(t: number): number | null {
  const at = t % (HOPS * HOP + REST);
  return at < HOPS * HOP ? (at / HOP) % 1 : null;
}

export class Hopper {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  private readonly creature = new Creature(NAMES[Math.floor(Math.random() * NAMES.length)]);
  private request = 0;
  private readonly began = performance.now();

  /** `still`: for whoever wants less movement. */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly still = false) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = NeutralToneMapping;
    const sun = new DirectionalLight(0xfff3dc, 2.5);
    sun.position.set(-2, 4, 5);
    this.scene.add(sun, new HemisphereLight(0xdfe8f5, 0x9a8f80, 1.9), this.creature.group);
    // A little from above, as one looks at the world.
    this.camera.position.set(0, 2.6, 8);
    this.camera.lookAt(0, 0, 0);
    this.creature.mood = "happy";
    this.draw();
  }

  private readonly draw = (): void => {
    this.request = requestAnimationFrame(this.draw);
    const [w, h] = [Math.round(this.canvas.clientWidth / PIXEL), Math.round(this.canvas.clientHeight / PIXEL)];
    if (!w || !h) return;
    if (this.canvas.width !== w || this.canvas.height !== h) this.renderer.setSize(w, h, false);
    const half = ((HIGH / h) * w) / 2;
    Object.assign(this.camera, { left: -half, right: half, top: HIGH - BELOW, bottom: -BELOW });
    this.camera.updateProjectionMatrix();
    const t = (performance.now() - this.began) / 1000;
    this.creature.hopping = this.still ? null : beat(t);
    this.creature.update(t);
    this.renderer.render(this.scene, this.camera);
  };

  close(): void {
    cancelAnimationFrame(this.request);
    this.creature.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // a page may have few of them
  }
}

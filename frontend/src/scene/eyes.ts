/** Eyes in the dark: on spring and summer nights something looks out of the woods now and then, two orange dots that blink and are
 *  gone again. They are only for show, and nobody in the simulation knows of them. They shun fires and whoever comes close. */

import { Color, InstancedMesh, MeshBasicMaterial, Object3D, PlaneGeometry, type Quaternion, type Vector3 } from "three";
import { type Block, Veg } from "./block";
import type { Land } from "./land";
import * as palette from "./palette";
import { standing, treeSize } from "./plants";

const MOST = 40;
/** How high they are, in cells. */
const HEIGHTS: Record<number, number> = { [Veg.TREE]: 3.2, [Veg.FRUIT_TREE]: 2.7, [Veg.BUSH]: 0.8, [Veg.BERRY]: 0.8 };
/** How near a light and somebody may be, in cells. */
export const SHY = { light: 4.5, being: 3.2 };

type Ground = Pick<Block, "w" | "h" | "veg" | "burning" | "growth" | "random" | "ground"> & Partial<Pick<Block, "built">>;
/** A place, in cells from the corner of the block. */
type Spot = { x: number; y: number };

/** Whether it is the time of the year for them: spring and summer. 0 midwinter, 0.5 midsummer. */
export const awake = (year: number): boolean => year >= 0.125 && year < 0.625;

/** How well one can hide at a tree and still be seen from the front: 0 not at all, else the more trees there are around it.
 *  `front`: towards the viewer, 1 long. `steep`: how much higher the viewer looks from with every cell. */
export function hiding(b: Ground, x: number, y: number, front: Spot, steep = 0.7): number {
  const tree = (i: number, j: number) => i >= 0 && j >= 0 && i < b.w && j < b.h && b.veg(i, j) === Veg.TREE;
  if (!tree(x, y) || b.burning(x, y) || treeSize(b, x, y).size < SMALLEST) return 0;
  // Whatever is in front and high enough would hide it: other trees, a wall, the next hill.
  const from = b.ground(x, y) + HIGH[0];
  for (let far = 0.8; far < 9; far += 0.6) {
    const [i, j] = [Math.floor(x + 0.5 + front.x * far), Math.floor(y + 0.5 + front.y * far)];
    if ((i === x && j === y) || i < 0 || j < 0 || i >= b.w || j >= b.h) continue;
    const veg = b.veg(i, j);
    const high = b.built?.has(`${i},${j}`) ? 1.5 : (HEIGHTS[veg] ?? 0);
    if (b.ground(i, j) + high > from + far * steep) return 0;
  }
  let around = 0;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if ((i || j) && tree(x + i, y + j)) around++;
  return around >= 2 ? around : 0;
}

export interface Pair extends Spot {
  up: number;
  /** The tree it sits in. */
  tree: [number, number];
  /** Seconds until it comes or goes. */
  left: number;
  here: boolean;
  /** 0: not there. */
  shown: number;
  /** Seconds until it blinks, and below zero while it does. */
  blinks: number;
  /** From where it was looked at when it came. */
  front: Spot;
  color: Color;
  size: number;
}

export interface Night {
  /** 0 by day to 1 at midnight. */
  dark: number;
  /** How far into the year it is. */
  year: number;
  /** How wide a pixel of the picture is, in cells: no eye gets smaller. */
  pixel: number;
  /** Towards the viewer, on the ground, 1 long, and how the camera is turned. */
  front: Spot;
  steep: number;
  turn: Quaternion;
  right: Vector3;
  /** Lights and beings, in cells from the corner of the block. */
  lights: readonly Spot[];
  beings: readonly Spot[];
}

const BLINK = 0.15;
/** Where they are in a tree of the usual size, in cells: so far in front of its middle and so high, among its lowest branches. Whichever
 *  way one looks at them, there are branches behind them. */
const OUT = 0.5;
const HIGH = [0.8, 1.1] as const;
/** A smaller tree has no room for them. */
const SMALLEST = 0.65;

export class Eyes {
  readonly mesh = new InstancedMesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }), MOST * 2);
  readonly all: Pair[] = [];
  /** For every hundred cells; never more than one for every four trees. */
  many = 0;
  private trees: [number, number][] = [];
  private block?: Ground;
  private land?: Pick<Land, "heightAt">;
  private readonly pose = new Object3D();
  private readonly tone = new Color();

  constructor(private readonly dice: () => number = Math.random) {
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    // They shine through all branches, or one would often see only one of the two. Where a hill or a wall is in front there are none (hiding).
    this.mesh.renderOrder = 2.6; // after everything solid, before rain and clouds
    this.mesh.setColorAt(0, this.tone.set("#ffffff")); // makes room for one colour each
  }

  over(block: Ground, land: Pick<Land, "heightAt">): void {
    if (this.block && (this.block.w !== block.w || this.block.h !== block.h)) this.all.length = 0;
    [this.block, this.land, this.trees] = [block, land, []];
    for (let y = 0; y < block.h; y++) for (let x = 0; x < block.w; x++) if (block.veg(x, y) === Veg.TREE) this.trees.push([x, y]);
  }

  /** How many there may be at a time. */
  get wanted(): number {
    if (!this.block || this.many <= 0) return 0;
    return Math.min(MOST, Math.floor(this.trees.length / 4), Math.max(1, Math.round((this.block.w * this.block.h * this.many) / 100)));
  }

  /** The best of a few trees, by chance. */
  private place(n: Night): Pick<Pair, "x" | "y" | "up" | "tree"> | null {
    let best: Pick<Pair, "x" | "y" | "up" | "tree"> | null = null;
    let most = 0;
    for (let k = 0; k < 24; k++) {
      const [x, y] = this.trees[Math.floor(this.dice() * this.trees.length)];
      const score = hiding(this.block!, x, y, n.front, n.steep) * (0.4 + this.dice());
      if (score <= most) continue;
      const { size, tall } = treeSize(this.block!, x, y);
      const foot = standing(this.block!, x, y);
      const aside = (this.dice() - 0.5) * 0.3 * size;
      const up = (HIGH[0] + this.dice() * (HIGH[1] - HIGH[0])) * size * tall;
      const at = { x: foot.x + n.front.x * OUT * size + n.right.x * aside, y: foot.y + n.front.y * OUT * size + n.right.z * aside, up, tree: [x, y] as [number, number] };
      if (at.x < 0.2 || at.y < 0.2 || at.x > this.block!.w - 0.2 || at.y > this.block!.h - 0.2 || this.disturbed(at, n)) continue;
      if (this.all.some((p) => p.here && Math.hypot(p.x - at.x, p.y - at.y) < 1.5)) continue;
      [best, most] = [at, score];
    }
    return best;
  }

  private disturbed(at: Spot, { lights, beings, front }: Night): boolean {
    const near = (all: readonly Spot[], reach: number) => all.some((s) => Math.hypot(s.x - at.x, s.y - at.y) < reach);
    // Nor do they shine through somebody who passes in front of them.
    const before = beings.some((s) => {
      const [dx, dy] = [s.x - at.x, s.y - at.y];
      const far = dx * front.x + dy * front.y;
      return far > 0 && far < 7 && Math.abs(dx * front.y - dy * front.x) < 0.9;
    });
    return before || near(lights, SHY.light) || near(beings, SHY.being);
  }

  update(dt: number, n: Night): void {
    const [b, land] = [this.block, this.land];
    if (!b || !land) return;
    const time = n.dark > 0.6 && awake(n.year);
    const wanted = this.wanted;
    while (this.all.length < wanted) {
      const { eyes } = palette;
      this.all.push({ x: 0, y: 0, up: 0, tree: [0, 0], left: this.dice() * 9, here: false, shown: 0, blinks: 2, front: n.front, color: eyes[Math.floor(this.dice() * eyes.length)], size: 0.85 + this.dice() * 0.4 });
    }
    let count = 0;
    this.all.forEach((p, i) => {
      p.left -= dt;
      if (p.here) {
        // It is gone at once if somebody comes, and when one walks around it.
        const turned = p.front.x * n.front.x + p.front.y * n.front.y < 0.9;
        const gone = b.veg(...p.tree) !== Veg.TREE || b.burning(...p.tree);
        if (gone) p.shown = 0; // with its tree, at once
        if (!time || i >= wanted || turned || gone || this.disturbed(p, n)) p.left = 0;
        if (p.left <= 0) [p.here, p.left] = [false, 4 + this.dice() * 16];
      } else if (p.left <= 0 && p.shown < 0.02) {
        const at = time && i < wanted ? this.place(n) : null;
        if (at) Object.assign(p, at, { here: true, left: 5 + this.dice() * 12, front: { ...n.front }, blinks: 0.8 + this.dice() * 2 });
        else p.left = 1 + this.dice() * 3;
      }
      p.shown += (Number(p.here) - p.shown) * (1 - Math.exp(-dt * (p.here ? 3 : 9)));
      p.blinks -= dt;
      if (p.blinks < -BLINK) p.blinks = this.dice() < 0.25 ? 0.12 : 1.5 + this.dice() * 4; // now and then twice in a row
      if (p.shown < 0.05 || p.blinks < 0) return;
      const { position, scale, quaternion } = this.pose;
      const size = Math.max(0.0425 * p.size, n.pixel); // never less than a pixel, or it would flicker
      const apart = Math.max(0.055 * p.size, n.pixel); // so that there is something dark between them
      quaternion.copy(n.turn);
      scale.set(size, size, 1);
      const foot = standing(b, ...p.tree);
      const level = land.heightAt(foot.x, foot.y) + p.up;
      for (const side of [-1, 1]) {
        position.set(p.x - b.w / 2 + n.right.x * side * apart, level, p.y - b.h / 2 + n.right.z * side * apart);
        this.pose.updateMatrix();
        this.mesh.setMatrixAt(count, this.pose.matrix);
        this.mesh.setColorAt(count++, this.tone.copy(p.color).multiplyScalar(p.shown));
      }
    });
    if (this.all.length > wanted && this.all.slice(wanted).every((p) => p.shown < 0.02)) this.all.length = wanted;
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

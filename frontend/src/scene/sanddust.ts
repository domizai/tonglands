/** Sand the wind blows over dry, bare sand, as it blows snow over snow (spindrift.ts): long, winding ribbons that come in squalls. It
 *  is carried on a little way over the land behind, with the wind. Where the sand is moist, by the water or after rain, hardly any of
 *  it flies, and none under snow. */

import { DataTexture, LinearFilter, RedFormat } from "three";
import type { Look } from "../look";
import { type Block, Mat, Veg } from "./block";
import * as palette from "./palette";
import { type Drifting, type Dust, skin, Veil } from "./spindrift";

export interface Dusting extends Drifting {
  /** How much of it still flies where the sand is wet, 0 to 1. */
  moist: number;
}
export const USUAL: Dusting = { strong: 1, high: 0.3, long: 5, fast: 0.7, shade: 0.6, share: 0.3, squall: 10, moist: 0.2 };
/** As the section [view] of the config says it. */
export const dustingOf = (look: Pick<Look, "blown_sand" | "blown_sand_height" | "blown_sand_length" | "blown_sand_speed" | "blown_sand_shadow" | "blown_sand_often" | "blown_sand_squall" | "blown_sand_wet">): Dusting => ({
  strong: look.blown_sand, high: look.blown_sand_height, long: look.blown_sand_length, fast: look.blown_sand_speed, shade: look.blown_sand_shadow, share: look.blown_sand_often, squall: look.blown_sand_squall, moist: look.blown_sand_wet,
});

/** Cells it is carried on beyond the sand. */
export const CARRIED = 3;
/** Drier than the first number everything flies, moister than the second only what `moist` says. */
const [DRY, WET] = [0.3, 0.8];

const sand = { sandMap: { value: null as DataTexture | null } };
const SANDY: Dust = {
  name: "sanddust",
  light: palette.dust.light,
  shade: palette.dust.shade,
  declares: `
        uniform sampler2D sandMap;
        float sandAt(vec2 p) { return texture2D(sandMap, p / snowSize + 0.5).r; }`,
  lies: `
          // What flies here comes from upwind; the further from the sand, the less is left.
          float lies = sandAt(vFlat);
          for (int i = 1; i <= 3; i++) lies = max(lies, sandAt(vFlat - windWay * ${CARRIED.toFixed(1)} * float(i) / 3.0) * (1.0 - float(i) * 0.28));
          lies *= (1.0 - smoothstep(0.1, 0.5, snowMuch * cell.r)) * mix(1.0, 0.5, vWet);`,
  uniforms: sand,
};

/** How much sand flies from a cell, 0 to 1. */
export function loose(b: Pick<Block, "surface" | "veg" | "wet" | "moisture" | "tended" | "built">, x: number, y: number, moist: number): number {
  if (b.surface(x, y) !== Mat.SAND || b.veg(x, y) !== Veg.NONE || b.wet(x, y) || b.tended.has(`${x},${y}`) || b.built.has(`${x},${y}`)) return 0;
  const damp = Math.max(0, Math.min(1, (b.moisture(x, y) - DRY) / (WET - DRY)));
  return 1 + (moist - 1) * damp * damp * (3 - 2 * damp);
}

type Ground = { heightAt(x: number, y: number): number };

export class Sanddust extends Veil {
  declare how: Dusting;
  private block?: Block;
  private land?: Ground;
  private map?: DataTexture;
  /** Whether what is known of the sand, and the skin it streams over, are those of the land that is there now. */
  private known = false;
  private laid = false;
  private any = false;
  private moist = -1;

  constructor() {
    super(SANDY);
    this.how = { ...USUAL, strong: 0 };
  }

  /** The land is new, or lies differently; or only what grows there and how moist it is. */
  over(block: Block, land: Ground): void {
    if (land !== this.land) this.laid = false;
    [this.block, this.land, this.known] = [block, land, false];
  }

  private look(b: Block): void {
    this.known = true;
    this.moist = this.how.moist;
    if (!this.map || this.map.image.width !== b.w || this.map.image.height !== b.h) {
      this.map?.dispose();
      this.map = new DataTexture(new Uint8Array(b.w * b.h), b.w, b.h, RedFormat);
      this.map.minFilter = this.map.magFilter = LinearFilter;
      this.map.unpackAlignment = 1;
      sand.sandMap.value = this.map;
      this.laid = false;
    }
    const data = this.map.image.data as Uint8Array;
    let [any, more] = [false, false];
    for (let k = 0; k < data.length; k++) {
      const now = Math.round(255 * loose(b, k % b.w, Math.floor(k / b.w), this.how.moist));
      any ||= now > 0;
      more ||= now > 0 && !data[k];
      data[k] = now;
    }
    this.any = any;
    if (more) this.laid = false; // sand where there was none: its skin may not reach there
    this.map.needsUpdate = true;
  }

  /** The skin, only over sand and where it can be carried to: most lands have little of it. */
  private lay(b: Block, land: Ground): void {
    this.laid = true;
    const per = b.w * b.h > 128 * 128 ? 1 : 2;
    const [cols, rows] = [b.w * per + 1, b.h * per + 1];
    const data = this.map!.image.data as Uint8Array;
    const near = new Uint8Array(b.w * b.h);
    for (let k = 0; k < data.length; k++) {
      if (!data[k]) continue;
      const [x, y] = [k % b.w, Math.floor(k / b.w)];
      for (let j = Math.max(0, y - CARRIED - 1); j <= Math.min(b.h - 1, y + CARRIED + 1); j++) near.fill(1, j * b.w + Math.max(0, x - CARRIED - 1), j * b.w + Math.min(b.w - 1, x + CARRIED + 1) + 1);
    }
    const cell = (k: number): [number, number] => [Math.min(b.w - 1, Math.floor((k % cols) / per)), Math.min(b.h - 1, Math.floor(Math.floor(k / cols) / per))];
    // Over water it flies above its surface.
    const ground = Float32Array.from({ length: cols * rows }, (_, k) => {
      const [x, y] = cell(k);
      const here = land.heightAt((k % cols) / per, Math.floor(k / cols) / per);
      return b.wet(x, y) ? Math.max(here, b.level(x, y)) : here;
    });
    const over = skin(ground, b.w, b.h, per);
    const [at, wets, faces] = [new Float32Array(cols * rows * 3), new Float32Array(cols * rows), [] as number[]];
    for (let k = 0; k < cols * rows; k++) {
      const [x, y] = cell(k);
      at.set([(k % cols) / per - b.w / 2, over[k], Math.floor(k / cols) / per - b.h / 2], k * 3);
      wets[k] = Number(b.wet(x, y));
      if (k % cols < cols - 1 && k < cols * (rows - 1) && near[y * b.w + x]) faces.push(k, k + cols, k + cols + 1, k, k + cols + 1, k + 1);
    }
    this.dress(at, wets, faces);
  }

  update(dt: number, busy = false): void {
    const { block: b, land } = this;
    this.mesh.visible = false;
    if (!b || !land || this.much <= 0.004) return;
    if (!busy || !this.laid) {
      if (!this.known || this.moist !== this.how.moist) this.look(b);
      if (this.any && !this.laid) this.lay(b, land);
    }
    if (!(this.mesh.visible = this.any && this.laid)) return;
    this.stream(dt);
  }
}

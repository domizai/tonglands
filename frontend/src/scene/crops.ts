/** Grain from sprouting to harvest. How tall it is says how far it has grown; its colour and its ears say how much there is to eat on it. */

import { type BufferGeometry, Color } from "three";
import { plants } from "./palette";
import { cone, merge, rolls, stick, tint } from "./shapes";

/** The ears of ripe grain, wild and sown: how wide and how long. Before, each is a share of that. */
export const EARS = { wild: [0.055, 0.24], sown: [0.065, 0.26] } as const;

/** One stalk, `h` tall. Young it is a blade without an ear; the riper, the heavier the ear and the deeper it nods. */
export function stalk(h: number, thick: number, stage: number, [wide, long]: readonly [number, number] = EARS.wild): BufferGeometry {
  const { straw, ears } = plants.grain;
  const low = straw[stage].clone().multiplyScalar(0.86);
  if (!stage) return merge([-0.28, 0.24].map((lean, i) => tint(cone(thick * 2.7, h * (1.1 - i * 0.25), 3).translate(0, h * (0.55 - i * 0.125), 0).rotateZ(lean), straw[0], low)));
  const [share, nods] = [[0.55, 0], [0.7, 0.08], [0.85, 0.18], [1, 0.3]][stage - 1];
  const light = ears[stage - 1];
  const ear = tint(cone(wide * share, long * share, 4).translate(0, (long * share) / 2, 0), light.clone().lerp(new Color("#ffffff"), 0.12), light);
  return merge([tint(stick(thick * 0.64, thick, h, 3).translate(0, h / 2, 0), straw[stage], low), ear.rotateZ(-nods).translate(0, h - 0.04, 0)]);
}

export function wildGrain(seed: number, stage: number): BufferGeometry {
  const r = rolls(seed);
  return merge(Array.from({ length: 11 }, () => {
    const h = 0.42 + r() * 0.28;
    const turn = r() * 6.28;
    return stalk(h, 0.022, stage).rotateY(turn).rotateZ((r() - 0.5) * 0.35).translate((r() - 0.5) * 0.9, 0, (r() - 0.5) * 0.9);
  }));
}

/** Sown by hand: in three straight rows, along the furrows. */
export function sownGrain(seed: number, stage: number): BufferGeometry {
  const r = rolls(seed);
  return merge([-0.33, 0, 0.33].flatMap((z) => [-0.375, -0.125, 0.125, 0.375].map((x) => {
    const h = 0.5 + r() * 0.14;
    const turn = (r() - 0.5) * 1.6; // they all nod about the same way, with the wind
    return stalk(h, 0.024, stage, EARS.sown).rotateY(turn).rotateZ((r() - 0.5) * 0.16).translate(x + (r() - 0.5) * 0.06, 0.06, z);
  })));
}

/** What is left of a creature in the end. It lies inside the body, in the same place and to the same measure, so that
 *  the body only has to vanish for it to be there: a skull with their round outline, a few ribs, little arms and feet. */

import { type BufferGeometry, LatheGeometry, TorusGeometry, Vector2 } from "three";
import { box, type Flat, lay, shape } from "./creature";
import * as palette from "./palette";
import { BEAN, Outline } from "./shape";
import { blob, merge, soften, stick, tint } from "./shapes";

/** After what share of its time on the ground the flesh is gone, and over what share it goes. 1: never. */
export const remains = { after: 0.5 };
const GOING = 0.12;

/** How much of a body has turned to bones, 0 to 1, after `lain` of the time it lies there (0 to 1). */
export function bared(lain: number): number {
  if (remains.after >= 1) return 0;
  return Math.min(1, Math.max(0, (lain - remains.after) / GOING + 1));
}

/** How much narrower than the bean a body is, where it is narrowest between two heights; hardly ever wider. */
function room(body: Outline, from: number, to: number): number {
  const bean = new Outline(BEAN);
  let least = 1.06;
  for (let y = from; y <= to; y += 0.03) least = Math.min(least, body.inside(y) / bean.inside(y));
  return least;
}

/** The bones for a body of some shape. */
export function skeleton(body = new Outline(BEAN)): BufferGeometry {
  const [head, chest, hips] = body.plain ? [1, 1, 1] : [room(body, 0.6, 1.34), room(body, 0.2, 0.62), room(body, 0.02, 0.24)];
  const { bone, hollow } = palette.creature;
  const white = (g: BufferGeometry) => soften(tint(g, bone));
  /** A bone with a knob at each end, from the origin down. */
  const limb = (length: number, thick: number) =>
    [stick(thick, thick, length, 6).translate(0, -length / 2, 0), blob(thick * 1.7, 1, 0.9, 1, 0), blob(thick * 1.7, 1, 0.9, 1, 0).translate(0, -length, 0)].map(white);
  const placed = (parts: BufferGeometry[], turn: number, x: number, y: number, z: number) => parts.map((g) => g.rotateZ(turn).translate(x, y, z));

  const outline = [[0, 0.6], [0.2, 0.6], [0.25, 0.73], [0.41, 0.83], [0.44, 1.0], [0.34, 1.2], [0.17, 1.3], [0, 1.32]];
  const skull = white(new LatheGeometry(outline.map(([r, y]) => new Vector2(r, y)), 8).rotateY(Math.PI / 8).scale(1, 1, 0.8));
  const eye = (x: number): Flat => {
    const [r, y] = [0.105, 0.965];
    return shape(...Array.from({ length: 8 }, (_, i): [number, number] => [x + Math.cos((i + 0.5) * Math.PI / 4) * r, y + Math.sin((i + 0.5) * Math.PI / 4) * r * 1.15]));
  };
  const nose = shape([-0.035, 0.81], [0.035, 0.81], [0, 0.865]);
  const teeth = [-0.09, 0, 0.09].flatMap((x) => box(x, 0.67, 0.014, 0.045));

  const rib = (y: number, r: number) => {
    const gap = 0.9; // radians, open in front
    return white(new TorusGeometry(r, 0.036, 5, 12, Math.PI * 2 - gap).rotateZ(Math.PI / 2 + gap / 2).rotateX(Math.PI / 2).scale(1, 1, 0.7).translate(0, y, -0.04));
  };
  const narrow = (k: number, ...parts: BufferGeometry[]) => parts.map((g) => g.scale(k, 1, k));
  const face = lay(skull, [...eye(-0.17), ...eye(0.17), ...nose, ...teeth], hollow, 0.01);
  const all = merge([
    ...narrow(head, skull, face),
    ...narrow(chest,
      white(stick(0.045, 0.045, 0.48, 6).translate(0, 0.38, -0.2)),
      rib(0.5, 0.25),
      rib(0.375, 0.29),
      rib(0.25, 0.25),
      ...[-1, 1].flatMap((s) => placed(limb(0.24, 0.036), s * 0.32, s * 0.36, 0.55, s > 0 ? -0.12 : 0.18)),
    ),
    ...narrow(hips,
      white(blob(0.13, 1, 0.55, 1, 0).scale(1.3, 1, 0.8).translate(0, 0.15, -0.17)),
      ...[-1, 1].flatMap((s) => placed(limb(0.1, 0.042), s * 0.35, s * 0.17, 0.175, -0.12)),
    ),
  ]);
  const p = all.getAttribute("position");
  if (!body.plain) for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + body.bend(p.getY(i)));
  return all;
}

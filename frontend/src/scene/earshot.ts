/** How far a voice carries or somebody sees: a line on the ground around all the cells within so many steps. For one's own voice it shows while
 *  one is about to say something, for others while one reads about them. A step to the side counts as much as one ahead, so that is a square
 *  and no circle. */

export interface Place {
  x: number;
  y: number;
}

type Point = [x: number, y: number];
/** The border around all cells no more than `reach` steps from `from`, in pieces one cell long, from corner to corner of the block that is
 *  shown. What is beyond its edge comes up again on the other side, as the world does. */
export function border(from: Place, reach: number, view: { x: number; y: number; w: number; h: number }, world: { width: number; height: number }): [Point, Point][] {
  const out: [Point, Point][] = [];
  const side = (at: number, size: number) => ((at % size) + size) % size;
  const add = (cx: number, cy: number, a: Point, b: Point) => {
    const [x, y] = [side(cx - view.x, world.width), side(cy - view.y, world.height)];
    if (x < view.w && y < view.h) out.push([[x + a[0], y + a[1]], [x + b[0], y + b[1]]]);
  };
  for (let i = -reach; i <= reach; i++) {
    // If the world is so small that it reaches all around, there is no border on that side.
    if (2 * reach + 1 < world.height) add(from.x + i, from.y - reach, [0, 0], [1, 0]), add(from.x + i, from.y + reach, [0, 1], [1, 1]);
    if (2 * reach + 1 < world.width) add(from.x - reach, from.y + i, [0, 0], [0, 1]), add(from.x + reach, from.y + i, [1, 0], [1, 1]);
  }
  return out;
}

/** Every second of these pieces: so that a line shows through another one that runs in the same place. */
export const dashed = (pieces: [Point, Point][]): [Point, Point][] => pieces.filter(([[x, y]]) => (Math.floor(x) + Math.floor(y)) % 2 === 0);

/** Where on a line its label belongs: at the lowest point of it on the screen that lies between the panels, for there it is nearest to who looks;
 *  or at the highest, while the field in which one writes covers the lower part. */
export function lowest(points: Point[], free: { left: number; right: number; top: number; bottom: number }, highest = false): Point | null {
  let best: Point | null = null;
  for (const [x, y] of points) if (x >= free.left && x <= free.right && y >= free.top && y <= free.bottom && (!best || (highest ? y < best[1] : y > best[1]))) best = [x, y];
  return best;
}

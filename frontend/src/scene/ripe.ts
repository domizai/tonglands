/** How ripe grain is, by what it bears. By itself, as block.ts needs it, too, and may not draw in any colours or shapes. */

import type { Block } from "./block";

/** Young, grown but empty, filling, nearly ripe, ripe. */
export const RIPE = 4;
/** Food from which on each of the last three begins. A wild cell bears 1 at most, a well-kept field more. */
const FILLS = [0.15, 0.45, 0.8];

export function ripeness(b: Pick<Block, "growth" | "food">, x: number, y: number): number {
  const food = b.food(x, y);
  const filled = FILLS.filter((from) => food >= from).length;
  return filled ? 1 + filled : b.growth(x, y) > 0.97 ? 1 : 0;
}

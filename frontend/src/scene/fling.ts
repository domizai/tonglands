/** Letting go of the world while it is being dragged: it runs on with the speed of the hand and comes gently to rest. */

/** Only the last moments count: whoever stops before letting go wants it to stay there. In milliseconds. */
const RECENT = 100;
/** How quickly it comes to rest, per second; what is left of the way shrinks at this rate. */
export const REST = 4.5;

export class Fling {
  private moves: { x: number; z: number; at: number }[] = [];

  start(): void {
    this.moves = [];
  }

  moved(x: number, z: number, at: number): void {
    this.moves.push({ x, z, at });
    this.moves = this.moves.filter((m) => at - m.at < RECENT);
  }

  /** How far it still runs when let go at this time. Shrinking at REST, it begins exactly as fast as the hand was. */
  rest(at: number): [x: number, z: number] {
    const last = this.moves.filter((m) => at - m.at < RECENT);
    const far = (axis: "x" | "z") => last.reduce((sum, m) => sum + m[axis], 0) / (RECENT / 1000) / REST;
    return [far("x"), far("z")];
  }
}

/** Where it comes to rest on one axis: not beyond the edge of the world, unless it was dragged there already. */
export const landing = (from: number, way: number, half: number) => Math.max(Math.min(-half, from), Math.min(Math.max(half, from), from + way));

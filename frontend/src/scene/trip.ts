/** A short trip of the camera to something that happens, and back. It is laid over the view one has: that goes on underneath, so that
 *  in the end one is where one would be without it, even with somebody who has walked on meanwhile. */

import { MathUtils, Vector3 } from "three";

/** Seconds there, and as many back. */
export const FLIES = 1.1;
/** So much of the way there is done when what one came for may begin. */
const NEAR = 0.92;
/** Cells within which two things are seen from the same place: lightning, and whom it kills. */
const BESIDE = 2;

export interface Sight {
  /** What there is to see, and how many cells from top to bottom one sees of the land around it. */
  at: Vector3;
  span: number;
  /** Seconds one stays. */
  stay: number;
  /** Once one is there, or nearly: what is over too quickly to begin without anybody looking. */
  then?: () => void;
}

export interface Eye {
  zoom: number;
  target: Vector3;
}

const soft = (v: number) => MathUtils.smootherstep(v, 0, 1);

/** Two things at one place, seen in one go. `after`: how long one has been there when the second happens. */
const both = (one: Sight, two: Sight, after = 0): Sight => ({ ...one, stay: Math.max(one.stay, after + two.stay), then: () => (one.then?.(), two.then?.()) });

export class Trip {
  /** Where one would be without it. */
  home: Eye;
  private s = 0;
  /** While it goes on to a second sight: where from. */
  private from?: Sight;
  private next?: Sight;
  private begun = false;

  constructor(home: Eye, private sight: Sight) {
    this.home = { zoom: home.zoom, target: home.target.clone() };
  }

  private get returns(): number {
    return FLIES + this.sight.stay;
  }
  get done(): boolean {
    return this.s >= this.returns + FLIES;
  }
  /** What came too late to be seen on this trip. */
  get left(): Sight | undefined {
    return this.next;
  }

  /** Something else happens meanwhile. What happens right there is seen as well; otherwise there is time for one more; false if not. */
  also(sight: Sight): boolean {
    const beside = (other?: Sight) => !!other && other.at.distanceTo(sight.at) < BESIDE;
    if (beside(this.sight) && this.s < this.returns) {
      this.sight = both(this.sight, sight, Math.max(0, this.s - FLIES));
      if (this.begun) sight.then?.();
      return true;
    }
    if (this.next && beside(this.next)) {
      this.next = both(this.next, sight);
      return true;
    }
    if (this.next) return false;
    this.next = sight;
    return true;
  }

  /** Whether one is close enough for what one came for. */
  get near(): boolean {
    return soft(this.s / FLIES) >= NEAR;
  }
  /** What one came for begins, if it hasn't yet. */
  begin(): void {
    if (this.begun) return;
    this.begun = true;
    this.sight.then?.();
  }

  pass(dt: number): void {
    this.s += dt;
    if (this.s < this.returns || this.s - dt >= this.returns || !this.next) return;
    // On to the next one, without going home first.
    [this.from, this.sight, this.next] = [this.sight, this.next, undefined];
    [this.s, this.begun] = [0, false];
  }

  /** How one sees it now. */
  get view(): Eye {
    const { home, sight, from } = this;
    const way = soft(this.s / FLIES);
    const between = (a: number, b: number, t: number) => Math.exp(MathUtils.lerp(Math.log(a), Math.log(b), t));
    if (from && this.s < FLIES) return { zoom: between(from.span, sight.span, way), target: from.at.clone().lerp(sight.at, way) };
    const there = this.s < this.returns ? way : 1 - soft((this.s - this.returns) / FLIES);
    return { zoom: between(home.zoom, sight.span, there), target: home.target.clone().lerp(sight.at, there) };
  }
}

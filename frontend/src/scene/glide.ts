/** Between two states of the sky. The simulation tells about once a second where it rains; the picture stays
 *  one state behind, so that it always knows where the clouds are going. On the way the old state moves
 *  with the wind to where the new one is, the new one comes from where the old one was, and one turns into
 *  the other. At both ends the picture is exactly what the simulation said. */

type Move = [x: number, y: number];

export interface State<T> {
  what: T;
  tick: number;
}

/** Further than this between two states, in cells, nobody could follow: then they only fade. */
const FAR = 9;
/** For so long, as a share of the usual time, they drift on if the next state is late. */
const LATE = 0.6;

export class Glide<T> {
  from?: State<T>;
  to?: State<T>;
  /** From the old state to the new one, 0 to 1; beyond that they drift on in the same direction, until there
   *  is a new one. */
  private way = 1;
  private fresh = true;
  /** How far the clouds move on the way, and how many cells per second that is. */
  move: Move = [0, 0];
  private waiting?: State<T>;
  private perTick: Move = [0, 0];
  private seconds = 1;
  private since = 0;

  /** `perTick`: how far the wind carries them in one tick. */
  add(what: T, tick: number, perTick: Move): void {
    this.perTick = perTick;
    if (this.since > 0) this.seconds += (Math.max(0.3, Math.min(4, this.since)) - this.seconds) * 0.3;
    this.since = 0;
    if (!this.to) this.from = this.to = { what, tick };
    else this.waiting = { what, tick };
  }

  /** Time goes by. Returns whether a new pair of states has begun. */
  pass(dt: number): boolean {
    this.since += dt;
    this.way = Math.min(1 + LATE, this.way + dt / (this.seconds * 1.08)); // a little slower than they come: one is mostly waiting
    if (this.way < 1 || !this.waiting) return false;
    [this.from, this.to, this.waiting] = [this.to, this.waiting, undefined];
    this.way = this.fresh ? 0 : this.way - 1;
    this.fresh = false;
    const ticks = this.to.tick - this.from!.tick;
    const [x, y] = [this.perTick[0] * ticks, this.perTick[1] * ticks];
    this.move = ticks > 0 && Math.hypot(x, y) < FAR ? [x, y] : [0, 0];
    return true;
  }

  /** How far each of the two maps has to be moved right now. */
  get shifts(): { from: Move; to: Move } {
    const [x, y] = this.move;
    return { from: [x * this.way, y * this.way], to: [x * (this.way - 1), y * (this.way - 1)] };
  }

  /** How much of the new state shows. */
  get share(): number {
    return Math.min(1, this.way);
  }

  get speed(): Move {
    const s = this.seconds * 1.08;
    return [this.move[0] / s, this.move[1] / s];
  }
}

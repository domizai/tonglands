/** Thins out leaves and grass when pictures come too slowly, and the steps in which the bed of shallow water is worked out,
 *  and brings them back when there is time for them. Where that isn't enough it goes down in steps, one after the other: all
 *  colours instead of a set of them, then larger pixels. One sees most of them, so they are the last to come and the first to go, and it takes its time.
 *
 *  A screen shows a picture at fixed moments, so one never sees how much time was left: whether there could be
 *  more can only be tried. If that goes wrong, it takes longer each time until the next try, or the trees would
 *  forever change. */

const WINDOW = 30; // pictures that are judged together
const PAUSE = 0.4; // seconds: whatever takes longer was no picture being drawn, but a page out of sight
const PATIENCE = [3, 60] as const; // seconds until more is tried
const STEP_PATIENCE = [20, 300] as const; // the same for a step
const NO_USE = 900; // seconds without steps after all of them together didn't help: the screen or something else is what is slow
const OURS = 0.45; // of the time there is for a picture: if the graphics card needs less for one, it isn't the picture that is slow
const SETTLES = 0.5; // seconds after a step that aren't judged
/** How much of the whole range it goes in a second: down before one gets annoyed, up without being noticed. */
const [DOWN, UP] = [0.8, 0.15];

export class Pace {
  /** Pictures per second below which there is less; 0: always everything. */
  private wanted = 0;
  /** 0: as few as there may be, 1: all of them. Moves slowly towards `goal`. */
  share = 1;
  private goal = 1;
  /** Milliseconds the graphics card works on a picture (gauge.ts); undefined: it isn't known. */
  work?: number;
  /** Pictures come too slowly, but less in them wouldn't help: the graphics card has hardly anything to do for one, or it was tried in vain. */
  elsewhere = false;
  /** How many steps there are, and how many of them it has gone down. */
  steps = 0;
  step = 0;
  private stepPatience: number = STEP_PATIENCE[0];
  /** Seconds until a step up is tried; whether one is being tried; and whether the last try went wrong. */
  private stepWait = 0;
  private climbing = false;
  private slipped = false;
  private settling = 0;
  private useless = 0;
  private times: number[] = [];
  private patience: number = PATIENCE[0];
  /** Seconds for which it has gone well. */
  private well = 0;
  /** What was last enough, while more is being tried. */
  private tried?: number;
  /** Milliseconds for a picture before anything was thinned out. */
  private before?: number;
  /** Seconds for which nothing is thinned out, as it was no use. */
  private rest = 0;
  private cell = 0;

  /** Whether anything is to be saved at all. */
  get aims(): boolean {
    return this.wanted > 0;
  }
  get perSecond(): number {
    return this.wanted;
  }

  aim(perSecond: number): void {
    this.wanted = perSecond;
    this.again();
    this.goal = this.share = 1;
    this.step = this.useless = 0;
    this.elsewhere = false;
  }

  private go(step: number): void {
    this.step = step;
    this.settling = SETTLES;
    this.times = [];
    this.well = 0;
  }

  private again(): void {
    this.times = [];
    [this.patience, this.well, this.rest] = [PATIENCE[0], 0, 0];
    this.tried = undefined;
    if (this.share === 1 && !this.step) this.before = undefined; // else it is all one has to compare with
    [this.stepPatience, this.stepWait, this.climbing, this.slipped] = [STEP_PATIENCE[0], STEP_PATIENCE[0], false, false];
  }

  /** `seconds`: since the last picture. `cell`: how large a cell is on the screen, 0 if there is nothing to be saved. */
  frame(seconds: number, cell: number): number {
    if (!this.wanted || !cell || !(seconds > 0) || seconds > PAUSE) return this.share;
    // Closer or further away, everything is different.
    if (Math.abs(Math.log(cell / (this.cell || cell))) > 0.25 || !this.cell) {
      this.cell = cell;
      this.again();
    }
    this.rest = Math.max(0, this.rest - seconds);
    this.useless = Math.max(0, this.useless - seconds);
    if (this.share !== this.goal) {
      const step = this.goal - this.share;
      this.share += Math.sign(step) * Math.min(Math.abs(step), seconds * (step < 0 ? DOWN : UP));
      this.times = []; // judged once it is there
      return this.share;
    }
    if (this.settling > 0) {
      this.settling -= seconds;
      return this.share;
    }
    this.times.push(seconds * 1000);
    if (this.times.length >= WINDOW) this.judge();
    return this.share;
  }

  private judge(): void {
    // Without the slowest: now and then the land is made anew, which has nothing to do with leaves.
    const kept = this.times.sort((a, b) => a - b).slice(0, Math.round(WINDOW * 0.85));
    const long = this.times.reduce((sum, t) => sum + t, 0) / 1000;
    const took = kept.reduce((sum, t) => sum + t, 0) / kept.length;
    this.times = [];
    const most = 1000 / this.wanted;
    // A page in the background, or somebody else at the graphics card: less in the picture wouldn't make it faster.
    const ours = this.work === undefined || this.work > most * OURS;
    this.elsewhere = took > most * 1.05 && (!ours || this.rest > 0);
    if (ours && took > most * 1.05) {
      this.well = 0;
      if (this.rest > 0) return;
      if (this.climbing) {
        // The step up was too much: down again, and longer until the next try. Until then leaves may use what time is left.
        this.stepPatience = Math.min(STEP_PATIENCE[1], this.stepPatience * 2);
        [this.climbing, this.slipped, this.stepWait] = [false, true, this.stepPatience];
        this.go(this.step + 1);
      } else if (this.tried !== undefined) {
        // It was too much. What was before is enough.
        this.patience = Math.min(PATIENCE[1], this.patience * 2);
        this.goal = this.tried;
        this.tried = undefined;
      } else if (this.share > 0) {
        if (this.share === 1 && !this.step) this.before = took;
        this.goal = Math.max(0, this.share - Math.min(0.4, Math.max(0.1, 1 - most / took)));
      } else if (this.step < this.steps && !this.useless) {
        this.stepWait = this.stepPatience;
        this.slipped = false;
        this.go(this.step + 1);
      } else if (this.before !== undefined && took > this.before * 0.85) {
        // Even without them it is hardly faster: something else takes the time, or the screen shows no more.
        this.goal = 1;
        if (this.step) this.useless = NO_USE;
        this.go(0);
        this.rest = PATIENCE[1];
        this.before = undefined;
      }
      return;
    }
    this.tried = undefined;
    this.climbing = false;
    if (ours && took > most * 0.9) return void (this.well = 0);
    this.well += long;
    this.stepWait = Math.max(0, this.stepWait - long);
    if (this.step > 0 && this.stepWait === 0) {
      this.stepWait = this.stepPatience;
      this.climbing = true;
      this.go(this.step - 1);
    } else if (this.share < 1 && (!this.step || this.slipped) && this.well >= this.patience) {
      this.tried = this.share;
      this.goal = Math.min(1, this.share + 0.15);
      this.well = 0;
    }
  }
}

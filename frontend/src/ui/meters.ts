/** Energy bars above the creatures. Like the speech bubbles they are part of the page, so they stay sharp. */

/** This much fills the bar; whoever has more is simply full. */
export const PLENTY = 10000;
const EVEN = 2; // CSS pixels: as large as the pixels of the picture, so that it fits in

export interface Meter {
  id: string;
  /** The point above its head on the screen, or null if it is out of sight. */
  at: [number, number] | null;
  energy: number;
  starving: boolean;
}

/** Green, orange and red. */
export type Level = "high" | "half" | "low";
const HIGH = 0.6;
const LOW = 0.2;

/** How full the bar is, 0 to 1, and its colour: the same above the head and in the panel. Whoever still lives has at
 *  least a little. */
export function filled(energy: number, starving = false): { share: number; level: Level } {
  const share = Math.min(1, Math.max(0, energy) / PLENTY);
  return { share: energy > 0 ? Math.max(0.12, share) : 0, level: starving || share < LOW ? "low" : share < HIGH ? "half" : "high" };
}

/** How wide it is, for the size of a cell on the screen: small from afar, but never larger than it has to be. */
export const width = (cell: number) => EVEN * Math.round(Math.min(44, Math.max(14, cell * 0.52)) / EVEN);

/** How much room it takes above a head. */
export const HEIGHT = 10;

export class Meters {
  shown = true;
  private readonly all = new Map<string, { bar: HTMLElement; fill: HTMLElement }>();

  constructor(private readonly layer: HTMLElement) {}

  update(meters: Meter[], cell: number): void {
    const wide = width(cell);
    const here = new Set<string>();
    for (const m of this.shown ? meters : []) {
      if (!m.at) continue;
      here.add(m.id);
      const { bar, fill } = this.of(m.id);
      const { share, level } = filled(m.energy, m.starving);
      bar.style.width = `${wide}px`;
      bar.style.transform = `translate(${Math.round(m.at[0] - wide / 2)}px, ${Math.round(m.at[1] - 6)}px)`;
      fill.style.width = `${share * 100}%`;
      bar.className = `meter ${level}`;
    }
    for (const [id, { bar }] of this.all) {
      if (here.has(id)) continue;
      bar.remove();
      this.all.delete(id);
    }
  }

  private of(id: string): { bar: HTMLElement; fill: HTMLElement } {
    const known = this.all.get(id);
    if (known) return known;
    const bar = document.createElement("div");
    bar.className = "meter";
    const fill = document.createElement("i");
    bar.append(fill);
    this.layer.prepend(bar); // below what is said
    const made = { bar, fill };
    this.all.set(id, made);
    return made;
  }
}

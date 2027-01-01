/** Speech bubbles above the creatures. They are part of the page, not of the picture, so that the words
 *  stay sharp however large its pixels are. */

const GAP = 6; // between two bubbles
const EDGE = 8; // to the edge of the window
const FEW = 4; // at a time, when the whole world is in view

/** How long a line stays: long enough to read it. */
export const reading = (text: string) => Math.min(14, Math.max(3, 2 + text.length * 0.06));

/** x, y: the point above the creature; w, h: the size; shift: how far to the side it hung before. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  shift?: number;
}
export interface Place {
  left: number;
  top: number;
  shift: number;
}

/** Where every bubble goes, as its left upper corner. The lowest one hangs right above its creature. One
 *  that would cover it moves to the side as far as it still reaches over its own, and up if it must. */
export function arrange(boxes: Box[], width: number): Place[] {
  const out: Place[] = [];
  const done: (Place & Box)[] = [];
  const order = boxes.map((_, i) => i).sort((i, j) => boxes[j].y - boxes[i].y);
  order.forEach((i, n) => {
    const b = boxes[i];
    // Those still to come at the same height: it leans away from them, so that both have room.
    const coming = order.slice(n + 1).map((j) => boxes[j]).filter((o) => b.y - o.y < b.h);
    done.sort((p, q) => q.top - p.top); // from the bottom up, so that it takes the first gap it fits into
    const far = Math.max(0, b.w / 2 - 14);
    let best: Place = { left: EDGE, top: EDGE, shift: 0 }; // if there is no telling where, as while the page is being left
    let least = Infinity;
    for (const part of [0, -0.5, 0.5, -1, 1]) {
      const shift = part * far;
      const left = Math.max(EDGE, Math.min(width - b.w - EDGE, b.x - b.w / 2 + shift));
      let top = b.y - b.h;
      for (const o of done) {
        const beside = left + b.w + GAP <= o.left || o.left + o.w + GAP <= left;
        if (!beside && top < o.top + o.h + GAP && o.top < top + b.h + GAP) top = o.top - b.h - GAP;
      }
      const crowded = coming.reduce((sum, o) => sum + Math.max(0, Math.min(left + b.w, o.x + o.w / 2) - Math.max(left, o.x - o.w / 2)), 0);
      // It stays on the side where it is unless another one is clearly better, or it would jump about.
      const cost = b.y - b.h - top + Math.abs(shift) * 0.1 + crowded * 0.3 + (Math.abs(shift - (b.shift ?? shift)) > 2 ? 24 : 0);
      if (cost < least) [least, best] = [cost, { left, top, shift }];
    }
    out[i] = { ...best, top: Math.max(EDGE, best.top) };
    done.push({ ...b, ...out[i] });
  });
  return out;
}

interface Bubble {
  element: HTMLElement;
  stem: HTMLElement;
  left: number; // seconds
  /** Stays while the world is paused. */
  waits: boolean;
  /** Where it is, moving towards its place: how far above its creature and to the side. */
  lift?: number;
  aside?: number;
  shift?: number;
}

export class Bubbles {
  private readonly all = new Map<string, Bubble>();

  constructor(private readonly layer: HTMLElement) {}

  /** A creature has one bubble: what it says now takes the place of what it said before. `waits`: it stays for as long as
   *  the world is paused, to be looked at. `calls`: it is a call for help. */
  say(id: string, text: string, waits = false, calls = false): void {
    this.drop(id);
    const element = document.createElement("div");
    element.className = calls ? "bubble calls" : "bubble";
    const who = document.createElement("b");
    who.textContent = id;
    const words = document.createElement("p");
    words.textContent = text;
    const stem = document.createElement("i");
    element.append(who, words, stem);
    this.layer.append(element);
    this.all.set(id, { element, stem, left: reading(text), waits });
  }

  /** `above`: the point on the screen above a creature, or null if it can't be seen. `short`: only the
   *  beginning of what is said, because the creatures are small and close together; and of more than a
   *  few at once, only the newest. The others are there again as soon as one looks closer. */
  update(dt: number, above: (id: string) => [number, number] | null, short: (id: string) => boolean, running = true): void {
    const seen: [Bubble, Box][] = [];
    let age = this.all.size; // the newest are the last
    for (const [id, b] of this.all) {
      age--;
      if (running || !b.waits) b.left -= dt;
      const at = above(id);
      if (b.left <= 0) {
        this.drop(id);
        continue;
      }
      const brief = short(id);
      b.element.hidden = !at || (brief && age >= FEW);
      if (!at || b.element.hidden) continue;
      b.element.classList.toggle("short", brief);
      b.element.classList.toggle("going", b.left < 0.3);
      seen.push([b, { x: at[0], y: at[1], w: b.element.offsetWidth, h: b.element.offsetHeight, shift: b.shift }]);
    }
    const ease = 1 - Math.exp(-dt * 12);
    arrange(seen.map(([, box]) => box), this.layer.clientWidth).forEach(({ left, top, shift }, i) => {
      const [b, box] = seen[i];
      const [lift, aside] = [box.y - box.h - top, left - box.x];
      b.shift = shift;
      b.lift = b.lift === undefined ? lift : b.lift + (lift - b.lift) * ease;
      b.aside = b.aside === undefined ? aside : b.aside + (aside - b.aside) * ease;
      const { style } = b.element;
      style.left = `${Math.round(box.x + b.aside)}px`;
      style.top = `${Math.round(box.y - box.h - b.lift)}px`;
      style.setProperty("--at", `${Math.round(Math.max(9, Math.min(box.w - 9, -b.aside)))}px`);
      b.stem.style.height = `${Math.round(Math.max(0, b.lift))}px`;
    });
  }

  clear(): void {
    for (const id of this.all.keys()) this.drop(id);
  }

  private drop(id: string): void {
    this.all.get(id)?.element.remove();
    this.all.delete(id);
  }
}

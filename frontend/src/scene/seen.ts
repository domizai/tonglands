/** What was made, as far as it lies in the piece of the world that is shown, in cells from its corner. */

import type { Header } from "../net/frame";
import type { View } from "../net/link";
import { coatOf } from "./creature";
import type { House } from "./houses";
import type { Things } from "./made";

const FINE = 20; // ticks: a fire is set anew when it has burned down by so much
const round = (v: number, by: number) => Math.round(v * by) / by;

export function seen(header: Header, view: View, world: { width: number; height: number }): Things {
  /** The world runs into itself, the piece may lie across its edge. */
  const inside = <T extends [number, number, ...unknown[]]>(list: T[] = []): T[] =>
    list.flatMap(([x, y, ...more]) => {
      const [i, j] = [(x - view.x + world.width) % world.width, (y - view.y + world.height) % world.height];
      return i < view.w && j < view.h ? [[i, j, ...more] as T] : [];
    });
  return {
    campfires: inside(header.campfires).map(([x, y, ticks, wet = 0]) => [x, y, Math.ceil(ticks / FINE) * FINE, round(wet, 20)]),
    cold: inside(header.cold_fires).map(([x, y, ticks]) => [x, y, Math.ceil(ticks / FINE) * FINE]),
    shelters: inside(header.shelters),
    // The stones and boards of each lie in a way of their own, always the same at a place.
    houses: inside((header.houses ?? []).map(([x, y, state, form, walls, roof, paint]): [number, number, number, House] => [x, y, state, { form, walls, roof, seed: 1 + ((x * 37 + y * 101) % 997), ...(paint ? { paint: coatOf({ hue: paint[0], light: paint[1] }) } : {}) }])),
    structures: inside(header.structures),
    spears: inside(header.spears),
    lying: inside(header.lying).map(([x, y, kind, amount]) => [x, y, kind === "pot" && amount < 0.05 ? "empty pot" : kind]),
    soil: inside(header.crops).map(([x, y, , , , moisture]) => [x, y, round(moisture ?? 0, 5)]),
  };
}

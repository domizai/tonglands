import { type BufferGeometry, Color } from "three";
import { describe, expect, it } from "vitest";
import { buildHouse, type Form, FORMS, type House, nameOf, type Roof, ROOFS, type Walls, WALLS } from "./houses";
import * as palette from "./palette";

const all = Object.keys(FORMS).flatMap((form) => Object.keys(WALLS).flatMap((walls) => Object.keys(ROOFS).map((roof) => ({ form: form as Form, walls: walls as Walls, roof: roof as Roof }) satisfies House)));
const corners = (g: BufferGeometry) => g.getAttribute("position").count;
const box = (g: BufferGeometry) => (g.computeBoundingBox(), g.boundingBox!);
const paint = new Color("#4466ff");
/** How many corners are in a colour close to the paint. */
const blue = (g: BufferGeometry) => {
  const c = g.getAttribute("color");
  return Array.from({ length: c.count }, (_, i) => c.getZ(i) > 2 * c.getX(i) && c.getZ(i) > 0.5).filter(Boolean).length;
};

describe("houses", () => {
  it("have walls of clay that are thick while one can look into them, and only a face afterwards", () => {
    // How far apart the outermost and the innermost points of the wall below a window are.
    const thick = (state: number) => {
      const p = buildHouse({ form: "rect", walls: "clay", roof: "wood" }, state).solid.getAttribute("position");
      const deep = Array.from({ length: p.count }, (_, i) => i).filter((i) => Math.abs(p.getZ(i)) < 0.15 && p.getX(i) > 0.2 && p.getY(i) > 0.12 && p.getY(i) < 0.3).map((i) => p.getX(i));
      return Math.max(...deep) - Math.min(...deep);
    };
    expect(thick(0.4)).toBeGreaterThan(0.12);
    expect(thick(0.8)).toBeGreaterThan(0.12);
    expect(thick(1)).toBeLessThan(0.05);
  });

  it("have no mortar that stands above the stones, and no stones that hang in the air", () => {
    const mortar = palette.made.mortar;
    for (const form of ["rect", "round"] as const) for (const state of [0.1, 0.2, 0.27, 0.33, 0.4, 0.47, 0.53]) {
      const { solid } = buildHouse({ form, walls: "stone", roof: "wood" }, state);
      const [p, color] = [solid.getAttribute("position"), solid.getAttribute("color")];
      /** How high the mortar or the stones reach in every direction, seen from the middle. */
      const around = (which: boolean) => {
        const top = Array<number>(24).fill(-1);
        for (let i = 0; i < p.count; i++) {
          const is = Math.abs(color.getX(i) - mortar.r) + Math.abs(color.getY(i) - mortar.g) + Math.abs(color.getZ(i) - mortar.b) < 1e-3;
          if (is !== which) continue;
          const k = Math.floor(((Math.atan2(p.getX(i), p.getZ(i)) / Math.PI + 1) / 2) * 24) % 24;
          top[k] = Math.max(top[k], p.getY(i));
        }
        return top;
      };
      const [stones, joints] = [around(false), around(true)];
      // A long stone has corners only at its ends.
      for (let k = 0; k < 24; k++) expect(joints[k], `${form} ${state} ${k}`).toBeLessThan(Math.max(...[-2, -1, 0, 1, 2].map((d) => stones[(k + d + 24) % 24])));
    }
    // The arch closes before anything lies above it.
    const lowest = (state: number, over: number) => {
      const p = buildHouse({ form: "rect", walls: "stone", roof: "wood" }, state).solid.getAttribute("position");
      return Array.from({ length: p.count }, (_, i) => i).filter((i) => Math.abs(p.getX(i)) < 0.05 && p.getZ(i) > 0.2 && p.getY(i) > over).length;
    };
    expect(lowest(0.36, 0.7)).toBe(0);
    expect(lowest(0.42, 0.7)).toBeGreaterThan(0);
  });

  it("have real openings until door and window are in, and nothing black in them", () => {
    const dark = palette.made.char;
    for (const house of all) for (const state of [0.35, 0.6, 0.85, 1]) {
      const { solid } = buildHouse(house, state);
      const [p, color] = [solid.getAttribute("position"), solid.getAttribute("color")];
      let black = 0;
      const wall = [0, 0]; // in front and at the back
      for (let i = 0; i < p.count; i += 3) {
        if (Math.abs(color.getX(i) - dark.r) + Math.abs(color.getY(i) - dark.g) + Math.abs(color.getZ(i) - dark.b) < 1e-3) black++;
        // Whatever closes the middle of a door, above the slab and below the arch.
        const [x, y, z] = [p.getX, p.getY, p.getZ].map((get) => (get.call(p, i) + get.call(p, i + 1) + get.call(p, i + 2)) / 3);
        if (Math.abs(x) < 0.12 && y > 0.12 && y < 0.5 && Math.abs(z) > 0.3) wall[z > 0 ? 0 : 1]++;
      }
      const name = `${nameOf(house)} ${state}`;
      if (state < 1) expect([black, ...wall], name).toEqual([0, 0, 0]);
      else expect(Math.min(...wall), name).toBeGreaterThan(0);
    }
  });

  it("come in every combination of shape, walls and roof, each without holes in its numbers", () => {
    expect(all).toHaveLength(12);
    for (const house of all) {
      const { solid, light } = buildHouse(house);
      expect(solid.getAttribute("position").array.every(Number.isFinite), nameOf(house)).toBe(true);
      expect(light).not.toBeNull();
      const { min, max } = box(solid);
      // On a footing that reaches into the ground, and higher than a Tongling.
      expect(min.y).toBeCloseTo(-0.7, 1);
      expect(max.y).toBeGreaterThan(1.5);
      expect(max.y).toBeLessThan(2.1);
      expect(corners(solid) / 3, nameOf(house)).toBeLessThan(6000);
    }
  });

  it("stand on a single cell, with only the roof and the doorstep reaching beyond it", () => {
    const reach = (g: BufferGeometry) => { const { min, max } = box(g); return Math.max(-min.x, max.x, -min.z, max.z); };
    for (const house of all) {
      expect(reach(buildHouse(house, 0.29).solid), nameOf(house)).toBeLessThan(0.66); // half a cell, how uneven its stones are, and the door frame, which stands out a little
      expect(reach(buildHouse(house, 0.95).solid), nameOf(house)).toBeLessThan(0.8);
      expect(reach(buildHouse(house).solid), nameOf(house)).toBeLessThan(0.85);
    }
  });

  // It looks very often: with everything else running beside it, that takes longer than the usual five seconds.
  it("have no holes in their walls: stones reach right up to the door and the window", { timeout: 30_000 }, () => {
    // Looks at the wall from outside, straight on, and counts where the mortar behind the stones is what one sees first.
    for (const form of ["round", "rect"] as const) for (let seed = 1; seed <= 6; seed++) {
      const p = buildHouse({ form, walls: "stone", roof: "wood", seed }).solid.getAttribute("position");
      const faces = Array.from({ length: p.count / 3 }, (_, f) => [0, 1, 2].map((k) => [p.getX(f * 3 + k), p.getY(f * 3 + k), p.getZ(f * 3 + k)]));
      /** How far out the outermost thing is at a place, looking along `out`. */
      const seen = (side: number, up: number, out: 0 | 2) => {
        let most = -Infinity;
        for (const [a, b, c] of faces) {
          const [u, v, w] = [a, b, c].map((q) => [q[2 - out], q[1], q[out]]);
          const area = (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
          if (Math.abs(area) < 1e-8) continue;
          const s = ((side - u[0]) * (w[1] - u[1]) - (up - u[1]) * (w[0] - u[0])) / area;
          const t = ((v[0] - u[0]) * (up - u[1]) - (v[1] - u[1]) * (side - u[0])) / area;
          if (s >= 0 && t >= 0 && s + t <= 1) most = Math.max(most, u[2] + (v[2] - u[2]) * s + (w[2] - u[2]) * t);
        }
        return most;
      };
      let [holes, all] = [0, 0];
      // Around the window, and to the left and right of the door, where both are nearly flat.
      for (const [out, reach] of [[0, 0.27], [2, 0.32]] as const) for (let side = -reach; side <= reach; side += 0.02) for (let up = 0.06; up < 0.84; up += 0.02) {
        const round = form === "round" ? Math.sqrt(0.49 ** 2 - side ** 2) : out ? 0.41 : 0.45;
        all++, (holes += Number(seen(side, up, out) < round * 1.02 - 0.02));
      }
      expect(holes / all, `${form} ${seed}`).toBeLessThan(0.02); // the joints
    }
  });

  it("grow piece by piece, from the walls to the roof, and the light comes last", () => {
    for (const house of all) {
      const steps = [0.05, 0.3, 0.55, 0.8, 1].map((state) => buildHouse(house, state));
      // Finished, walls of clay need fewer corners: one no longer sees how thick they are.
      const counts = steps.slice(0, 4).map(({ solid }) => corners(solid));
      expect(counts).toEqual([...counts].sort((a, b) => a - b));
      expect(new Set(counts).size).toBe(4);
      expect(steps.map(({ light }) => !!light)).toEqual([false, false, false, false, true]);
      expect(box(steps[1].solid).max.y).toBeLessThan(box(steps[4].solid).max.y / 2);
    }
  });

  it("always look alike with the same number, and different with another", () => {
    const at = (seed: number) => Array.from(buildHouse({ form: "round", walls: "stone", roof: "straw", seed }).solid.getAttribute("position").array.slice(0, 3000));
    expect(at(3)).toEqual(at(3));
    expect(at(3)).not.toEqual(at(4));
  });

  it("are painted only if they are of clay, and only when they are nearly done", () => {
    const of = (walls: Walls, state = 1, colour?: Color) => blue(buildHouse({ form: "rect", walls, roof: "wood", paint: colour }, state).solid);
    expect(of("clay", 1, paint)).toBeGreaterThan(500);
    expect([of("clay"), of("clay", 0.8, paint), of("stone", 1, paint)]).toEqual([0, 0, 0]);
    expect(nameOf({ form: "rect", walls: "stone", roof: "wood", paint })).toBe(nameOf({ form: "rect", walls: "stone", roof: "wood" }));
  });

  it("bulge as much as one wants", () => {
    const wide = (round: number) => box(buildHouse({ form: "round", walls: "clay", roof: "wood", round }, 0.5).solid).max.x;
    expect(wide(0)).toBeLessThan(wide(1));
    expect(wide(1)).toBeLessThan(wide(2));
  });
});

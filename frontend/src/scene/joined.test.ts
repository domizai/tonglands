import { BufferGeometry, Color, type Mesh, type MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { buildHouse, type House, type Roof, ROOFS } from "./houses";
import { buildJoined, CORNERS, Cover, type Near, openingsOf, SIDES, sizeOf, wallsOf, within } from "./joined";
import { Made, nothing } from "./made";
import { leftIn } from "./shelters";

const TOP = 0.435;
const house = (more: Partial<House> = {}): House => ({ form: "rect", walls: "stone", roof: "wood", ...more });
/** What a house sees of others on nine cells, given as bits. */
const has = (bits: number, x: number, y: number) => x >= 0 && y >= 0 && x < 3 && y < 3 && !!(bits & (1 << (y * 3 + x)));
const near = (bits: number, x: number, y: number): Near => ({ sides: SIDES.map(([dx, dy]) => has(bits, x + dx, y + dy)), corners: CORNERS.map(([dx, dy]) => has(bits, x + dx, y + dy)) });
const every = Array.from({ length: 512 }, (_, bits) => bits);
const roofs = Object.keys(ROOFS) as Roof[];
const joined = (n: Near) => n.sides.some(Boolean);

describe("connected houses", () => {
  it("have roofs that meet at the same height, however they stand", () => {
    for (const kind of roofs) for (const bits of every) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      const n = near(bits, x, y);
      if (!has(bits, x, y)) continue;
      const own = new Cover(n, false, TOP, kind);
      for (const k of [0, 1]) if (n.sides[k]) {
        const [dx, dy] = SIDES[k];
        const other = new Cover(near(bits, x + dx, y + dy), false, TOP, kind);
        for (let s = -0.45; s <= 0.45; s += 0.225) {
          const [px, pz] = k ? [0.5, s] : [s, 0.5];
          expect(own.over(px, pz), `${kind} ${bits} ${x} ${y} ${k} ${s}`).toBeCloseTo(other.over(px - dx, pz - dy), 6);
        }
      }
    }
  });

  it("are covered everywhere, and nowhere twice", () => {
    const cell: [number, number][] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
    for (const bits of every) {
      const n = near(bits, 1, 1);
      if (!has(bits, 1, 1) || !joined(n)) continue;
      const parts = new Cover(n, false, TOP).facets.map((f) => within(f.area, cell)).filter((a) => a.length > 2);
      expect(parts.reduce((all, a) => all + sizeOf(a), 0), String(bits)).toBeCloseTo(1, 6);
    }
  });

  it("have walls that end where those of the neighbour begin", () => {
    for (const form of ["rect", "round"] as const) for (const bits of every) {
      const ends = new Map<string, number>();
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
        const n = near(bits, x, y);
        if (!has(bits, x, y) || !joined(n)) continue;
        for (const { rim } of wallsOf(n, house({ form }), [])) for (const s of [0, rim.long]) {
          const [px, pz] = rim.at(s);
          // On the border, or in an inner corner, where both go a little past each other.
          const key = [x + px, y + pz].map((v) => (Math.round(v * 20) / 20).toFixed(2)).join();
          ends.set(key, (ends.get(key) ?? 0) + 1);
        }
      }
      expect([...ends.values()].every((n) => n === 2), `${form} ${bits}`).toBe(true);
    }
  });

  it("have doors on two opposite sides and windows on the other two, as far as they are free", () => {
    for (let bits = 0; bits < 15; bits++) for (let front = 0; front < 4; front++) {
      const sides = [0, 1, 2, 3].map((k) => !!(bits & (1 << k)));
      if (sides[front]) continue;
      const kinds = [0, 1, 2, 3].map((k) => openingsOf({ sides, corners: [] }, front).find((o) => o.side === k)?.kind);
      expect(kinds).toEqual(sides.map((shut, k) => (shut ? undefined : k === front || k === (front + 2) % 4 ? "door" : "window")));
    }
  });

  it("can be made in every arrangement, and take less than houses on their own", () => {
    const seen = new Set<string>();
    const alone = new Map<string, number>();
    const count = (g: BufferGeometry) => g.getAttribute("position").count / 3;
    for (const bits of every) {
      const n = near(bits, 1, 1);
      const key = JSON.stringify([n.sides, n.corners.map((c, k) => c && n.sides[k] && n.sides[(k + 1) % 4])]);
      if (!has(bits, 1, 1) || !joined(n) || seen.has(key)) continue;
      seen.add(key);
      for (const roof of roofs) for (const [form, walls] of [["rect", "stone"], ["round", "clay"]] as const) {
        const h = house({ form, walls, roof, paint: new Color("#48f") });
        const name = `${roof} ${form}`;
        if (!alone.has(name)) alone.set(name, count(buildHouse(h).solid));
        const { solid } = buildJoined(h, n, 0);
        const p = solid.getAttribute("position");
        expect(p.array.every(Number.isFinite), `${name} ${key}`).toBe(true);
        expect(count(solid), `${name} ${key}`).toBeLessThan(alone.get(name)! * 1.35);
        solid.computeBoundingBox();
        const { min, max } = solid.boundingBox!;
        for (const [k, v] of [[0, max.z], [1, max.x], [2, -min.z], [3, -min.x]]) expect(v, `${name} ${key}`).toBeLessThan(n.sides[k] && roof !== "straw" ? 0.68 : 0.85); // a little into the neighbour: beams, stones, and the knob or tuft in the middle of four
      }
    }
    expect(seen.size).toBeGreaterThan(40);
  });

  const ground = (step = 0) => ({ heightAt: (x: number) => (x > 5 ? step : 0), waterIn: () => null });
  const both = (a: Partial<House>, b: Partial<House>, state = 1, step = 0) => {
    const m = new Made();
    m.set({ ...nothing(), houses: [[4, 2, 1, house(a)], [5, 2, state, house(b)]] }, ground(step), 10, 8);
    m.update(0, Math.PI / 4, 0);
    return m.group.children[0].children as Mesh[];
  };
  it("connect only if both are finished, covered alike and stand about equally high", () => {
    const turned = (meshes: Mesh[]) => meshes.filter((o) => o.rotation.y !== 0 || o.geometry.name).length;
    const count = (meshes: Mesh[]) => meshes.reduce((n, o) => n + (o.geometry.getAttribute("position")?.count ?? 0), 0);
    const together = count(both({}, {}));
    expect(turned(both({}, {}))).toBe(0);
    for (const apart of [both({}, { roof: "straw" }), both({}, {}, 0.5), both({}, {}, 1, 1)]) expect(count(apart)).not.toBe(together);
    expect(count(both({ walls: "clay" }, { form: "round" }))).toBeGreaterThan(0);
  });

  it("stand on one level however the land lies, and what lies much lower stands apart", () => {
    const slope = [0, 0.2, 0.3, 0.5, 0.6, 1.5];
    const m = new Made();
    const land = { heightAt: (x: number) => slope[Math.floor(x) - 2], waterIn: () => null };
    m.set({ ...nothing(), houses: slope.map((_, i) => [2 + i, 2, 1, house()]) }, land, 10, 8);
    m.update(0, Math.PI / 4, 0);
    const levels = [...new Map((m.group.children[0].children as Mesh[]).map((o) => [o.position.x, o.position.y])).values()];
    expect(levels).toHaveLength(6);
    expect([...levels].sort()).toEqual([0.2, 0.2, 0.6, 0.6, 0.6, 1.5]);
  });

  it("have light in the window only while somebody is at home", () => {
    const m = new Made();
    m.set({ ...nothing(), houses: [[4, 2, 1, house()], [5, 2, 1, house()], [8, 6, 1, house()]] }, ground(), 10, 8);
    m.update(0, Math.PI / 4, 0);
    const shining = () => (m.group.children[0].children as Mesh<BufferGeometry, MeshStandardMaterial>[]).filter((o) => o.material.emissiveIntensity > 0.1 && o.material.emissive.getHex() !== 0).map((o) => [o.position.x + 4.5, o.position.z + 3.5]);
    expect(shining()).toHaveLength(3); // on the style page, where nobody lives
    m.home([[5.3, 2.8], [1.2, 1.2]]);
    expect(shining()).toEqual([[5, 2]]);
    m.home([]);
    expect(shining()).toEqual([]);
    expect(m.roofOver(4.5, 2.5)).toBeNull(); // only in a shelter one has to duck
  });

  it("leave nothing behind when they are gone", () => {
    const m = new Made();
    const at = (seed: number) => m.set({ ...nothing(), houses: [[4, 2, 1, house({ seed })], [5, 2, 1, house({ seed: seed + 1 })]] }, ground(), 10, 8);
    const solid = () => (m.group.children[0].children as Mesh<BufferGeometry>[])[0].geometry;
    at(900);
    const first = solid();
    let freed = 0;
    first.addEventListener("dispose", () => void freed++);
    at(900); // the same again: nothing is made anew
    expect([solid(), freed]).toEqual([first, 0]);
    at(910);
    expect(freed).toBe(1);
  });

  it("smoke while somebody is at home, out of the chimney, and the last puffs still go their way", () => {
    const m = new Made();
    m.set({ ...nothing(), houses: [[4, 2, 1, house()], [5, 2, 1, house()], [8, 6, 1, house()], [1, 6, 0.6, house()]] }, ground(), 10, 8);
    let t = 100;
    const puffs = () => (m.group.children[1].children as Mesh[]).filter((o) => o.visible);
    const pass = (seconds: number, at: [number, number][], each = () => {}) => {
      for (const end = t + seconds; t < end; t += 0.05) m.home(at), m.update(t, Math.PI / 4, 0), each();
    };
    pass(6, []);
    expect(puffs()).toHaveLength(0);
    // One in a connected house, one in a house on its own, one in an unfinished house, one in the open.
    const born = new Map<string, number[]>();
    const seen = new Set<Mesh>();
    pass(10, [[5.5, 2.5], [8.2, 6.7], [1.5, 6.5], [3.5, 5.5]], () => {
      for (const o of puffs()) if (!seen.has(o)) {
        seen.add(o);
        born.set(`${Math.floor(o.position.x + 5)},${Math.floor(o.position.z + 4)}`, [o.position.y]);
      }
    });
    expect(puffs()).toHaveLength(6);
    expect([...born.keys()].sort()).toEqual(["5,2", "8,6"]);
    for (const [cell, [y]] of born) expect(y, cell).toBeGreaterThan(1.4); // above the roof
    pass(1, [[8.2, 6.7]]);
    expect(puffs().length).toBeGreaterThan(3); // whoever was in the other one has just left
    pass(5, [[8.2, 6.7]]);
    expect(puffs()).toHaveLength(3);
    // The house is gone: so is its smoke, in time.
    m.set(nothing(), ground(), 10, 8);
    pass(5, [[8.2, 6.7]]);
    expect(m.group.children[1].children).toHaveLength(0);
  });

  it("stay as they are however one turns the world, with the door rather where nothing stands in front of it", () => {
    const m = new Made();
    const [x, y] = [[3, 2], [4, 2]].find(([a, b]) => leftIn(a, b))!; // its door would be in the south
    const looks = (houses: [number, number, number, House][], shelters: [number, number, number][] = []) => {
      m.set({ ...nothing(), houses, shelters }, ground(), 10, 8);
      const all = [0, 1, 2, 3].map((q) => {
        m.update(0, Math.PI / 4 + (q * Math.PI) / 2, 0);
        return (m.group.children[0].children as Mesh<BufferGeometry>[]).map((o) => `${o.rotation.y.toFixed(2)} ${o.geometry.uuid}`).join();
      });
      expect(new Set(all).size).toBe(1);
      return (m.group.children[0].children as Mesh<BufferGeometry>[]).at(-2)!.rotation.y / (Math.PI / 2);
    };
    looks([[4, 2, 1, house()], [5, 2, 1, house()], [8, 6, 1, house()]], [[1, 6, 1]]);
    expect(looks([[x, y, 1, house()]])).toBe(0);
    expect(looks([[x, y, 1, house()]], [[x, y + 1, 1]])).toBe(1);
    expect(looks([[x, y, 1, house()]], [[x, y + 1, 1], [x + 1, y, 1]])).toBe(1); // one door in the west
  });
});

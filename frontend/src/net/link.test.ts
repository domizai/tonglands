import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { burns, steepness, type Inspected, type Listener, middle, placeOf, WorldLink } from "./link";

class FakeSocket {
  readyState = 1;
  binaryType = "";
  sent: Record<string, unknown>[] = [];
  onmessage?: (e: { data: unknown }) => void;
  onclose?: () => void;
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {}
  json(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  frame(layers: string[], size = 2) {
    const header = {
      cols: size, rows: size, agents: [{ id: "A1", x: 1, y: 1, alive: true, energy: 5, state: "standing" }], status: { tick: 7 },
      layers: layers.map((name, i) => ({ name, offset: i * size * size * 2, length: size * size * 2, bits: 16, max: 10 })),
    };
    const text = new TextEncoder().encode(JSON.stringify(header));
    const data = new Uint8Array(4 + text.length + layers.length * size * size * 2);
    new DataView(data.buffer).setUint32(0, text.length, true);
    data.set(text, 4);
    this.onmessage?.({ data: data.buffer });
  }
  asked = (type: string) => this.sent.filter((m) => m.type === type);
}

let sockets: FakeSocket[];
let to: { [K in keyof Listener]: ReturnType<typeof vi.fn> };
const meta = { type: "meta", seed: 1, width: 2, height: 2, day_ticks: 1200 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  sockets = [];
  to = { world: vi.fn(), tick: vi.fn(), happened: vi.fn(), soon: vi.fn(), land: vi.fn(), problem: vi.fn(), said: vi.fn(), about: vi.fn(), thinks: vi.fn(), place: vi.fn(), saves: vi.fn(), autosave: vi.fn(), saveState: vi.fn(), params: vi.fn(), tuned: vi.fn(), summoned: vi.fn(), chronicle: vi.fn(), avatar: vi.fn(), choices: vi.fn() };
});
afterEach(() => void vi.useRealTimers());

const link = () =>
  new WorldLink("ws://x", to as unknown as Listener, () => {
    sockets.push(new FakeSocket());
    return sockets.at(-1) as unknown as WebSocket;
  });

test("the land is asked for once a second, the creatures come with every frame", () => {
  link();
  const s = sockets[0];
  s.json(meta);
  expect(to.world).not.toHaveBeenCalled(); // first it has to know where the creatures are
  s.frame([]);
  expect(to.world).toHaveBeenCalledOnce();
  expect(s.asked("view").at(-1)!.layers).toContain("elev16");
  s.frame(["elev16", "water16"]);
  expect(to.land).not.toHaveBeenCalled(); // the sides are still missing
  s.json({ type: "sides" });
  expect(to.land).toHaveBeenCalledOnce();
  expect(s.asked("view").at(-1)!.layers).toEqual([]);
  for (let i = 0; i < 5; i++) s.frame([]);
  expect(to.tick).toHaveBeenCalledTimes(7);
  expect(to.land).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1000);
  expect(s.asked("view").at(-1)!.layers).toContain("elev16");
  s.frame(["elev16", "water16"]);
  expect(to.land).toHaveBeenCalledTimes(2); // with the sides it knows
  expect(s.asked("sides")).toHaveLength(1);
});

test("after a break it comes back, and another world starts afresh", () => {
  link();
  sockets[0].json(meta);
  sockets[0].onclose!();
  expect(to.problem.mock.lastCall![0]).toMatch(/isn't running/);
  vi.advanceTimersByTime(1500);
  expect(sockets).toHaveLength(2);
  sockets[1].json({ ...meta, width: 1024, height: 1024 });
  expect(to.problem.mock.lastCall![0]).toBeNull();
  sockets[1].frame([]);
  expect(to.world.mock.lastCall![1]).toEqual({ x: 769, y: 769, w: 512, h: 512 }); // a piece of a very large world, around 1, 1
  sockets[1].json({ type: "sides" });
  sockets[1].frame(["elev16"]); // still the old size
  expect(to.land).not.toHaveBeenCalled();
});

test("the world is cut where Tonglands cuts it, but of a very large one a piece is shown", () => {
  link();
  sockets[0].json({ ...meta, width: 32, height: 32, cut: [30, 7] });
  sockets[0].frame([]);
  expect(to.world.mock.lastCall![1]).toEqual({ x: 30, y: 7, w: 32, h: 32 });
  sockets[0].json({ ...meta, width: 1024, height: 1024, cut: [30, 7] });
  sockets[0].frame([]);
  expect(to.world.mock.lastCall![1]).toMatchObject({ x: 769, w: 512 });
});

test("a version from before the 3D view is named as the reason", () => {
  link();
  sockets[0].json(meta);
  sockets[0].frame([]);
  sockets[0].frame(["veg"]);
  expect(to.problem.mock.lastCall![0]).toMatch(/older/);
});

test("the middle of a group is found across the edge of the world", () => {
  expect(middle([62, 2], 64)).toBeCloseTo(0, 5);
  expect(middle([10, 20], 64)).toBeCloseTo(15, 5);
  expect(middle([], 64)).toBe(32);
});

test("what was said before one came is handed on, a new world begins without it, and so are the details asked for", () => {
  link();
  const s = sockets[0];
  s.json(meta);
  expect(to.said).toHaveBeenLastCalledWith([], []);
  s.json({ type: "chat", lines: [{ id: 1, tick: 2, kind: "said", agent: "A1", text: "hello" }] });
  expect(to.said.mock.lastCall![0]).toHaveLength(1);
  s.json({ type: "agent", id: "A1", energy: 5 });
  expect(to.about.mock.lastCall![0].id).toBe("A1");
});

const cell = (over: Partial<Inspected> = {}, values = {}): Inspected => ({
  x: 1, y: 2, things: [], veg: "grass", surface: "soil", spring: false, burning: false, column: ["soil", "clay", "stone", "stone"],
  values: { water: 0, growth: 0.5, food: 0.4, moisture: 0.3, fertility: 0.6, temperature: 12, rain: 0, fuel: 0.2, ash: 0, gw_depth: 2.5, ...values }, ...over,
});

test("what there is in a cell, without the animals that pass, and also from older versions", () => {
  const deer = [{ title: "mellow4, Mellow", facts: [] }];
  const bush = { title: "Berry bush", facts: ["Bears 0.40 food", "Soil is moist"], bars: [{ name: "Growth", share: 0.5 }, { name: "Moisture", share: 0.3 }] };
  // How moist it is stands with the ground, and not twice.
  expect(placeOf(cell({ veg: "berry", things: deer, nature: [bush] })).things).toEqual([{ title: "Berry bush", facts: ["Bears 0.40 food"], bars: [{ name: "Growth", share: 0.5 }] }]);
  expect(placeOf(cell({ veg: "berry", things: deer })).things[0]).toMatchObject({ title: "Berry bush", facts: ["50% grown", "Bears 0.40 food"] });
  expect(placeOf(cell()).things).toEqual([]);
  expect(placeOf(cell({ things: [{ title: "Shelter", facts: ["x"] }] })).things.map((t) => t.title)).toEqual(["Shelter"]);
});

test("every cell has its ground", () => {
  expect(placeOf(cell()).ground).toMatchObject({ title: "Grass", moisture: 0.3, fertility: 0.6, green: true, raining: false, groundwater: 2.5, layers: ["soil", "clay", "stone", "stone"], fire: "Could burn" });
  const title = (over: Partial<Inspected>, values = {}) => placeOf(cell(over, values)).ground.title;
  expect([title({ veg: "none" }), title({ veg: "none", surface: "sand" }), title({ veg: "none" }, { ash: 0.4 }), title({ veg: "tree" }), title({ veg: "none" }, { water: 1 })]).toEqual(["Bare soil", "Sand", "Burnt ground", "The ground", "The bed"]);
  expect([[0.2, 0.1], [0.2, 0.4], [0.2, 0.7], [0.2, 0.95], [0, 0.1]].map(([fuel, wet]) => burns(fuel, wet))).toEqual(["Would catch fire easily", "Could burn", "Hard to set alight", "Too wet to burn", "Nothing here burns"]);
  expect(burns(0.2, 0.95, true)).toBe("On fire");
  expect([0, 0.05, 0.1, 1].map((snow) => placeOf(cell({}, { snow })).ground.fire)).toEqual(["Could burn", "Could burn", "Not under the snow", "Not under the snow"]);
});

test("all values of a cell, as many as are sent", () => {
  const list = (c: Inspected) => Object.fromEntries(placeOf(c).values.map((g) => [g.of, Object.fromEntries(g.rows)]));
  const plant = { tended: 0.8, age_days: 3.25, genome: { yield: 1.1, drought: 0.35, speed: 0.98 } };
  const all = list(cell({ veg: "fruit_tree", river: true, flow: 1234, structure: null, shelter: 0.5, plant }, { elev: 7.421, vigor: 0.9, fish: 0, heat: 0.1, gw_depth: -0.5, soil: 0.1234 }));
  expect(all.Place).toEqual({ Cell: "1, 2", Elevation: "7.42 layers", Surface: "Soil" });
  expect(all.Water).toEqual({ Depth: "0.00 layers", Groundwater: "0.50 layers above ground", "Soil water": "0.123 layers", River: "Yes", Spring: "No", Catchment: "1,234 cells", Fish: "None" });
  expect(all.Plant).toEqual({ Kind: "Fruit tree", Growth: "50%", Food: "0.40", Vigour: "90%", Age: "3.3 days", Planted: "By a Tongling, care 80%", Yield: "1.10 ×", Drought: "35% tolerance", Speed: "0.98 ×" });
  expect(all.Built).toEqual({ Structure: "None", Shelter: "50% complete" });
  const few = list(cell({ veg: "none" })); // an older version
  expect(few.Plant).toBeUndefined();
  expect(few.Built).toBeUndefined();
  expect(few.Water).not.toHaveProperty("River");
});

test("whether kept worlds can be deleted: older versions can't", () => {
  link();
  const s = sockets[0];
  s.json({ type: "saves", saves: [] });
  expect(to.saves).toHaveBeenLastCalledWith([], false, { files: false, keepIn: "folder" });
  s.json({ type: "saves", saves: [], deletes: true });
  expect(to.saves).toHaveBeenLastCalledWith([], true, { files: false, keepIn: "folder" });
});

test("how steep a cell is, in words and in numbers, and whether anything can be built there", () => {
  expect([0.1, 0.4, 0.9, 1].map((falls) => steepness({ falls, most: 1 }))).toEqual(["Flat", "Gentle", "Moderate", "Moderate"].map((how) => `${how}, fit to build on`));
  expect([1.01, 2.5].map((falls) => steepness({ falls, most: 1 }))).toEqual(["Steep, not fit to build on", "Very steep, not fit to build on"]);
  expect(steepness({ falls: 0.9, most: 0.75 })).toBe("Steep, not fit to build on"); // by what the config says
  const place = placeOf(cell({ slope: { falls: 0.42, most: 1 } }));
  expect(place.ground.slope).toBe("Gentle, fit to build on");
  expect(place.values.find((g) => g.of === "Place")!.rows).toEqual(expect.arrayContaining([["Slope", "0.42 layers"], ["Buildable", "Up to 1.00 layers"]]));
  expect(placeOf(cell()).ground.slope).toBeUndefined(); // an older version
});

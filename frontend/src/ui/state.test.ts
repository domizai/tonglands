import { MathUtils, OrthographicCamera, Vector3 } from "three";
import { expect, test } from "vitest";
import type { Being, Status } from "../net/link";
import { another, choices, dealt, onGround, shared, statusOf, towards, trouble } from "./state";

const about = { seed: 42, size: [64, 48] as [number, number], dayTicks: 1200 };
const old: Status = { tick: 1500, time_of_day: 0.25, wind_dir: 0, wind_strength: 0.5, running: false, waiting_for_minds: false, speed: 1 };
const full: Status = {
  ...old, tick: 12345, running: true, waiting_for_minds: true, actual_speed: 0.4, tick_ms: 9.9, takes: 1.84, takes_of: 7, works_ms: 1.234, works_of: 100, overruns: 1, burning: 1, deer: 7, wolves: 0, errors: 0, error: "",
  climate: { raining: 12.5, clouds: 0, temp_min: 4, temp_max: 15.5, surface: 1000, soil: 200, vapour: 30, cloud: 4 },
  minds: { model: "online", thinking: 2, calls: 1234, tokens: 5678901, errors: 0, last_error: "", avg_seconds: 3.24, avg_of: 100 },
};
const being = (id: string, over: Partial<Being> = {}): Being => ({ id, x: 0, y: 0, alive: true, energy: 5000, state: "standing", ...over });
const list = (s: Status, beings: Being[] = []) => Object.fromEntries(statusOf(s, beings, about).map((g) => [g.of, Object.fromEntries(g.rows.map(([k, v]) => [k, v.replaceAll("\u00a0", " ")]))]));

test("the whole state of a world", () => {
  const it = list(full, [being("Momo", { state: "sleeping" }), being("Luna", { grown: 0.2, starving: true }), being("Bolbo", { alive: false, old: 1 }), being("You", { human: true })]);
  expect(it.Time).toEqual({ Tick: "12,345", Day: "11, 06:00", Speed: "0.4×, waiting for thoughts", "One tick takes": "1.8 s (avg of 7)", Simulation: "1.2 ms (avg of 100)", "Too slow": "1 tick" });
  expect(it.Tonglings).toEqual({ Alive: "3", Children: "1", Asleep: "1", Starving: "1", Dead: "1" });
  expect(it.Animals).toEqual({ Mellows: "7", Snarls: "0" });
  expect(it.Weather).toEqual({ Wind: "To the east", Strength: "0.50", Temperature: "4 to 15.5 °C", Rain: "On 12.5% of the cells", Clouds: "None", Fire: "1 cell burns" });
  expect(it.Thoughts).toEqual({ Model: "Online", Thinking: "2 now", "One thought": "3.2 s (avg of 100)" });
  expect(it.Water.Together).toBe("1,234 layers");
  expect(it.World).toEqual({ Seed: "42", Size: "64 × 48 cells" });
  expect(Object.fromEntries(statusOf(full, [], { ...about, landscape: "desert" }).at(-1)!.rows).Landscape).toBe("Desert");
  expect(statusOf(full, [], about).slice(0, 2).map((g) => g.of)).toEqual(["Time", "Tonglings"]);
});

test("how long a tick takes is told in seconds or milliseconds, and only once there has been one", () => {
  const takes = (s: number | null) => list({ ...full, takes: s }).Time["One tick takes"]?.replace(" (avg of 7)", "");
  expect([0.1, 0.0042, 0.9996, 1, 12.34, null].map(takes)).toEqual(["100 ms", "4 ms", "1.0 s", "1.0 s", "12.3 s", undefined]);
});

test("the season stands below the day, if the world has a year", () => {
  const rows = statusOf({ ...full, season: "winter", year_day: 8, year_days: 8 }, [], about)[0].rows;
  expect(rows.slice(1, 3)).toEqual([["Day", "11, 06:00"], ["Season", "Winter, day 8 of 8"]]);
  expect(list({ ...full, season: "" }).Time.Season).toBeUndefined();
});

test("an older version tells less, and nothing is made up for it", () => {
  const it = list(old);
  expect(Object.keys(it)).toEqual(["Time", "Tonglings", "Weather", "World"]);
  expect(it.Time).toEqual({ Tick: "1,500", Day: "2, 06:00", Speed: "Paused" });
  expect(it.Weather).toEqual({ Wind: "To the east", Strength: "0.50" });
});

test("an average says of how many it is, if Tonglands tells", () => {
  const it = list({ ...full, takes_of: undefined, works_of: undefined, minds: { ...full.minds!, avg_of: undefined } });
  expect([it.Time["One tick takes"], it.Time.Simulation, it.Thoughts["One thought"]]).toEqual(["1.8 s (avg)", "1.2 ms (avg)", "3.2 s (avg)"]);
  expect(list({ ...full, minds: { ...full.minds!, avg_seconds: 0, avg_of: 0 } }).Thoughts["One thought"]).toBeUndefined();
});

test("directions all around, and what goes wrong is said", () => {
  expect([0, Math.PI / 2, Math.PI, -Math.PI / 2, 2 * Math.PI, 0.8].map(towards)).toEqual(["east", "south", "west", "north", "east", "south-east"]);
  expect(trouble(full)).toEqual([]);
  expect(trouble({ ...full, minds: { ...full.minds!, model: "unreachable" }, errors: 2, error: "oops" })).toEqual(["The model server doesn't answer, so nobody can think.", "2 errors in the simulation; the world goes on. The last one: oops"]);
});

test("directions lie on the ground as the camera sees it, however the world is turned", () => {
  // Exactly the way the stage puts the camera.
  const seen = (angle: number, yaw: number) => {
    const e = MathUtils.degToRad(35.264);
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.set(Math.sin(yaw) * Math.cos(e), Math.sin(e), Math.cos(yaw) * Math.cos(e)).multiplyScalar(10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const p = new Vector3(Math.cos(angle), 0, Math.sin(angle)).project(camera);
    return [p.x, -p.y];
  };
  for (const yaw of [0.25, 0.75, 1.25, 1.75, -0.3].map((v) => v * Math.PI)) {
    for (const angle of [0, 1, 2.5, 4]) onGround(angle, yaw).forEach((v, i) => expect(v).toBeCloseTo(seen(angle, yaw)[i], 4));
  }
  const [right, down] = onGround(-Math.PI / 2, Math.PI / 4); // north, as the world is seen at first
  expect(right).toBeGreaterThan(0);
  expect(down).toBeLessThan(0);
});

test("what there is of everything, and on how much of the land", () => {
  const stocks = { water: 23.44, wood: [18.25, 1167] as [number, number], food: [0.02, 1] as [number, number], metal: [0.38, 13] as [number, number], grass: 41.2, soil: 62.1, sand: 7.94, clay: 0, stone: 3 };
  expect(list({ ...full, stocks })["Resources, share of all cells"]).toEqual({
    Water: "23%", Wood: "18%, 1,167 pieces", Food: "Under 0.1%, 1 meal", Metal: "0.4%, 13 pieces", Grass: "41%", Soil: "62%", Sand: "7.9%", Clay: "None", Stone: "3.0%",
  });
});

test("each model tells how many it thinks for and what it costs, and why it can't", () => {
  const models = [{ name: "Qwen", state: "online", said: "", living: 4, calls: 900 }, { name: "Haiku 5.5", state: "spent", said: "", living: 1, calls: 381, usd: 0.2141 }, { name: "Unused", state: "no key", said: "", living: 0, calls: 0, usd: 0 }];
  const s = { ...full, minds: { ...full.minds!, usd: 0.2141, models } };
  expect(list(s)["Thoughts since the start"]).toEqual({ Qwen: "900 thoughts", "Haiku 5.5": "381 thoughts\n$0.214", Total: "$0.214" });
  expect(trouble(s)).toEqual(["1 Tongling with Haiku 5.5 can't think: the spending limit is reached; it can be raised under Settings, Connect."]);
  models[1] = { ...models[1], state: "refused", said: "Anthropic doesn't accept the key" };
  expect(trouble(s)[0]).toBe("1 Tongling with Haiku 5.5 can't think: its provider refuses (Anthropic doesn't accept the key).");
  const down = (living: number) => trouble({ ...s, minds: { ...s.minds, models: [{ name: "Local", state: "unreachable", said: "", living, calls: 0, wanted: true, swaps: true }] } })[0];
  expect(down(2)).toBe("Local isn't running. When you press Play, its 2 Tonglings think with another model until it is.");
  expect(down(1)).toBe("Local isn't running. When you press Play, its Tongling thinks with another model until it is.");
  expect(down(0)).toBeUndefined();
  const away = (state: string, n: number, said = "") => trouble({ ...s, minds: { ...s.minds, models: [{ name: "Haiku 5.5", state, said, living: 0, calls: 0, wanted: true, away: n }] } });
  expect(away("spent", 3)).toEqual(["3 Tonglings with Haiku 5.5 think with another model for now: the spending limit is reached; it can be raised under Settings, Connect."]);
  expect(away("refused", 1, "Anthropic doesn't accept the key")).toEqual(["1 Tongling with Haiku 5.5 thinks with another model for now: its provider refuses (Anthropic doesn't accept the key)."]);
  const none = (state: string, wanted?: boolean) => trouble({ ...s, minds: { ...s.minds, models: [{ name: "GPT-6 Luna", state, said: "", living: 0, calls: 0, wanted }] } });
  expect(none("no key", true)).toEqual([]); // that is no trouble: one can connect it
  expect(none("no provider", true)[0]).toContain("doesn't know the provider");
  expect([none("no key", false), none("no key"), none("not yet asked", true)]).toEqual([[], [], []]);
});

test("what this world has cost stands apart from what was paid since Tonglands was started", () => {
  const model = (name: string, over: object) => ({ name, state: "online", said: "", living: 0, calls: 0, ...over });
  const told = (models: ReturnType<typeof model>[], over = {}) => {
    const all = list({ ...full, minds: { ...full.minds!, limit: 5, world_from: 0, models, ...over } });
    return Object.entries(all).filter(([of]) => of.startsWith("Thoughts ")).map(([of, rows]) => [of, rows]);
  };
  const [here, start] = ["Thoughts in this world", "Thoughts since the start"];
  // As it was when it confused: a world with Haiku has been loaded, and before it another ran with Luna.
  expect(told([model("Haiku 5.5", { living: 9, usd: 0, world: null }), model("GPT-6 Luna", { calls: 24, usd: 0.0082, world: null })])).toEqual([
    [here, { "Haiku 5.5": "9 Tonglings\nNo thoughts yet\n$0.00", Total: "$0.00" }], [start, { "GPT-6 Luna": "24 thoughts\n$0.0082", Total: "$0.0082 of $5.00" }],
  ]);
  // Nobody here has Luna any more, but it has cost something; Qwen is free.
  expect(told([model("Qwen", { living: 1, calls: 1, judged: 2, world: { calls: 40, judged: 2, usd: 0 } }), model("GPT-6 Luna", { usd: 0, world: { calls: 14, reports: 1, usd: 0.5 } })], { world_from: 2400 })).toEqual([
    [`${here}, counted from day 3`, { Qwen: "1 Tongling\n40 thoughts, 2 verdicts", "GPT-6 Luna": "14 thoughts, 1 report\n$0.500", Total: "$0.500" }], [start, { Qwen: "1 thought, 2 verdicts" }],
  ]);
  expect(told([model("Qwen", {})])).toEqual([]);
  // What was read and written; and a version that doesn't count for each world isn't told as if nobody had thought.
  const tokens = (read: number, written: number) => (told([model("Qwen", { calls: 1, read, written, world: null })])[0][1] as Record<string, string>).Qwen.split("\n").slice(1).join(", ");
  expect([tokens(7500, 126), tokens(75_200, 864_200), tokens(999_499, 2_050_100), tokens(999_500, 120_000_000), tokens(0, 0)]).toEqual([
    "7,500 tokens in, 126 tokens out", "75.2k tokens in, 864k tokens out", "999k tokens in, 2.05M tokens out", "1.00M tokens in, 120M tokens out", "",
  ]);
  expect(told([model("Haiku 5.5", { living: 9, calls: 30, usd: 0.02 })])[0]).toEqual([here, { "Haiku 5.5": "9 Tonglings" }]);
});

test("which models one can give to a Tongling, and what is said when they are dealt anew", () => {
  const model = (name: string, over: object = {}) => ({ name, state: "online", said: "", living: 0, calls: 0, ready: true, wanted: true, share: 1, ...over });
  const minds = (models: ReturnType<typeof model>[], over = {}) => ({ ...full.minds!, switch: true, models, ...over });
  const all = [model("Gemma", { wanted: false, share: 0 }), model("Haiku 5.5"), model("GPT-6 Luna"), model("Gone", { ready: false })];
  expect(choices(minds(all), "Haiku 5.5")).toEqual(["Gemma", "Haiku 5.5", "GPT-6 Luna"]); // also without a share
  expect([choices(minds([all[1]]), "Haiku 5.5"), choices(minds(all, { switch: undefined }), "Haiku 5.5"), choices(undefined)]).toEqual([[], [], []]); // no choice, or an older version
  expect(choices(minds([all[1]]), "Gone")).toEqual(["Haiku 5.5"]);
  expect([shared(minds(all)), shared(minds([model("A"), model("B", { share: 3 })])), shared(minds([all[0]]))]).toEqual(["Haiku 5.5 and GPT-6 Luna", "A (1) and B (3)", ""]);
  const s = (tick: number) => ({ ...full, tick, minds: minds(all, { dealt: { said: "Now 4 have Luna.", tick: 100 } }) });
  expect([dealt(s(100), 480), dealt(s(579), 480), dealt(s(580), 480), dealt(full, 480)]).toEqual(["Now 4 have Luna.", "Now 4 have Luna.", undefined, undefined]);
});

test("a local server that runs another model than the config says is told", () => {
  const runs = (name: string, file: string, living = 1) => trouble({ ...full, minds: { ...full.minds!, models: [{ name, state: "online", said: "", living, calls: 0, runs: file }] } });
  expect(runs("Gemma", "Qwen3.5-9B-Q4_K_M.gguf")).toEqual(["The server for Gemma runs Qwen3.5-9B-Q4_K_M."]);
  expect([runs("Gemma", "gemma-4-26B-A4B-it-UD-Q4_K_XL.gguf"), runs("My favourite", "Qwen3.5.gguf"), runs("Gemma", "Qwen3.5.gguf", 0)]).toEqual([[], [], []]);
});

test("news of the same cell is no other cell", () => {
  expect(another({ x: 3, y: 4 }, { x: 3, y: 4 })).toBe(false);
  expect([another(null, { x: 3, y: 4 }), another({ x: 3, y: 4 }, { x: 4, y: 4 }), another({ x: 3, y: 4 }, { x: 3, y: 5 })]).toEqual([true, true, true]);
  expect([another({ x: 3, y: 4 }, null), another(null, null)]).toEqual([false, false]);
});

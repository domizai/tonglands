import { expect, test } from "vitest";
import { aboutHard, howHard, changed, found, fromSlider, type Param, readNumber, STEPS, tidy, toSlider, written, noteOf, ofMonsters } from "./tune";

const param = (over: Partial<Param> = {}): Param => ({ section: "climate", key: "rain_rate", label: "Rain rate", min: 0.001, max: 0.5, log: true, integer: false, value: 0.03, default: 0.03, ...over });

test("sliders go there and back, evenly or by multiplying", () => {
  const [log, even, whole] = [param(), param({ log: false, min: -10, max: 35 }), param({ log: false, integer: true, min: 1, max: 12 })];
  for (const p of [log, even, whole]) {
    expect([fromSlider(p, 0), fromSlider(p, STEPS)]).toEqual([p.min, p.max]);
    for (const at of [100, 350, 800]) expect(Math.abs(toSlider(p, fromSlider(p, at)) - at)).toBeLessThan(p.integer ? 50 : 3);
  }
  expect(fromSlider(log, STEPS / 2)).toBeCloseTo(Math.sqrt(0.001 * 0.5), 3);
  expect(fromSlider(whole, 500)).toBe(7);
  expect([toSlider(even, -99), toSlider(even, 99), toSlider(log, 0)]).toEqual([0, STEPS, 0]);
  expect([tidy(even, 99), tidy(even, 12.3456), tidy(whole, 3.4)]).toEqual([35, 12.3, 3]);
});

test("numbers as one reads and writes them", () => {
  expect([0, 0.03, 0.000001, 0.0000123456, 18, 300, 15000, 1.5, -10, 0.1].map(written)).toEqual(["0", "0.03", "0.000001", "0.0000123", "18", "300", "15000", "1.5", "-10", "0.1"]);
  expect(["0,5", " 12 ", "1e-3", "", "much", "3 4"].map(readNumber)).toEqual([0.5, 12, 0.001, null, null, null]);
});

test("what is changed, and what one looks for", () => {
  expect([param(), param({ value: 0.05 }), param({ default: undefined }), param({ value: 0, default: 0 })].map(changed)).toEqual([false, true, false, false]);
  const all = { sections: { climate: "Climate and rain", wolves: "Wolves", fire: "Fire" }, params: [param(), param({ key: "base_temp", label: "Base temperature" }), param({ section: "wolves", key: "bite", label: "Energy lost by a bite" })] };
  const keys = (search: string) => found(all, search).map((g) => [g.section, ...g.params.map((p) => p.key)]);
  expect(keys("")).toEqual([["climate", "rain_rate", "base_temp"], ["wolves", "bite"]]); // no empty groups
  expect(keys("wolves energy")).toEqual([["wolves", "bite"]]);
  expect(keys("RAIN rate")).toEqual([["climate", "rain_rate"]]);
  expect(keys("rain")).toEqual([["climate", "rain_rate"]]); // not all of "Climate and rain"
  expect(keys("climate")).toEqual([["climate", "rain_rate", "base_temp"]]);
  expect(keys("snow")).toEqual([]);
});

test("what is said of the monsters one lets in", () => {
  expect(ofMonsters(0, null)).toContain("over the edge");
  expect([ofMonsters(1, null), ofMonsters(3, { wanted: 3, came: 3 })]).toEqual(["1 is here now.", "3 are here now."]);
  expect(ofMonsters(4, { wanted: 5, came: 2 })).toBe("Only 2 of 5 came in. 4 are here now.");
  expect(ofMonsters(10, { wanted: 1, came: 0 })).toBe("Ten are here already. More at a time isn't possible.");
  expect(ofMonsters(2, { wanted: 1, came: 0 })).toBe("None found a way in. Try it again in a moment.");
});

test("what isn't clear from its name is explained below the slider", () => {
  const limit = { section: "minds", key: "spend_limit", value: 5 };
  expect(noteOf(limit, 0.2141)).toBe("$0.214 spent in this world so far. At the limit, Tonglings with a paid model stop thinking until you raise it.");
  expect(noteOf({ ...limit, value: 0.2 }, 0.2141)).toMatch(/^Reached: \$0\.214 spent/);
  expect(noteOf(limit, null)).toMatch(/^Counts for each world/);
  expect(noteOf({ section: "minds", key: "reasoning:Qwen", value: 0 }, 0)).toMatch(/0 = not at all/);
  expect(noteOf({ section: "minds", key: "at_stake:Qwen", value: 500 }, 0)).toMatch(/attacked, starving or freezing/);
  expect(noteOf({ section: "plants", key: "sprout", value: 0 }, 0)).toBeNull();
});

test("how hard life is, in words", () => {
  expect([0, 0.2, 0.5, 0.8, 1].map(howHard)).toEqual(["Easy", "Easier", "Normal", "Harder", "Hard"]);
  const now = (level: number, by_hand = 0) => aboutHard({ level, default: 0.5, sets: ["A", "B", "C"], by_hand });
  expect(now(0.5)).toBe("Everything as in the config.");
  expect(now(0.8)).toMatch(/^Sets 3 values .* hard:/), expect(now(0.1)).toMatch(/ easy:/);
  expect([now(0.8, 1), now(0.5, 2)].map((t) => t.split(". ").at(-1))).toEqual(["One of them is different at the moment; moving the slider sets it again.", "2 of them are different at the moment; moving the slider sets them again."]);
});

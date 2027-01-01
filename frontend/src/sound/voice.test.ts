import { expect, test } from "vitest";
import { Pace, tones } from "./player";
import { apart, bleep, cry, dice, farewell, hello, type Traits, USUAL, voiceOf } from "./voice";

const some = (roll: () => number): Traits => ({ look: [roll() * 2 - 1, roll() * 2 - 1, roll() * 2 - 1, roll() * 2 - 1, roll(), roll()], build: [0.7 + roll() * 0.7, 0.7 + roll() * 0.7, 0.7 + roll() * 0.7] });

/** As it is heard with the usual settings: the curve counts only as much as it is let. */
const heard = (name: string, traits: Traits) => {
  const v = voiceOf(name, traits);
  return { ...v, bends: v.bends.map((b) => b * USUAL.swing), long: v.long * USUAL.long };
};

test("nobody sounds like anybody else, in worlds as full as they get, not even twins", () => {
  let closest = Infinity;
  for (let world = 0; world < 60; world++) {
    const roll = dice(`world ${world}`);
    const voices = Array.from({ length: 30 }, (_, i) => heard(`Being${world}x${i}`, some(roll)));
    voices.forEach((a, i) => voices.slice(i + 1).forEach((b) => (closest = Math.min(closest, apart(a, b)))));
  }
  expect(closest).toBeGreaterThan(1); // one just hears it
  const same = some(dice("one body"));
  const twins = ["Momo", "Pip", "Zuzu", "Tuffo", "Fluffo", "Bubbo", "Luna", "Bolbo"].map((n) => heard(n, same));
  twins.forEach((a, i) => twins.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(1.5)));
});

test("a voice stays the same, and is high but not shrill", () => {
  const roll = dice("many");
  for (let i = 0; i < 400; i++) {
    const [name, traits] = [`N${i}`, { ...some(roll), grown: i % 3 ? 1 : roll(), old: i % 5 ? 0 : roll() }];
    const v = voiceOf(name, traits);
    expect(voiceOf(name, traits)).toEqual(v);
    expect(v.pitch).toBeGreaterThan(290);
    expect(v.pitch).toBeLessThan(1700);
    expect(Object.values(v).flat().every((x) => typeof x === "string" || Number.isFinite(x))).toBe(true);
  }
});

test("the body is heard: small, slender and young is higher, boxy is sharper", () => {
  const pitch = (t: Traits) => voiceOf("Momo", t).pitch;
  expect(pitch({ look: [0, 0, 0, 1] })).toBeGreaterThan(pitch({ look: [0, 0, 0, -1] }));
  expect(pitch({ build: [0.7, 1, 1] })).toBeGreaterThan(pitch({ build: [1.4, 1, 1] }));
  expect(pitch({ grown: 0 })).toBeGreaterThan(pitch({ grown: 1 }) * 1.3);
  expect(pitch({ old: 1 })).toBeLessThan(pitch({}));
  const sum = (t: Traits) => voiceOf("Momo", t).overtones.reduce((a, b) => a + b);
  expect(sum({ look: [0, 0, 1] })).toBeGreaterThan(sum({ look: [0, 0, -1] }) * 1.3);
});

test("families are closer to each other than strangers, on the whole", () => {
  const roll = dice("families");
  let [kin, strange] = [0, 0];
  for (let i = 0; i < 300; i++) {
    const [parent, other] = [some(roll), some(roll)];
    const child = { ...parent, look: parent.look!.map((g) => g + (roll() - 0.5) * 0.2) };
    kin += apart(heard(`P${i}`, parent), heard(`C${i}`, child));
    strange += apart(heard(`P${i}`, parent), heard(`C${i}`, other));
  }
  expect(kin).toBeLessThan(strange * 0.9);
});

test("whatever is said, it is the same one bleep: only questions end higher", () => {
  for (const name of ["Momo", "Pip", "Zuzu"]) {
    const v = voiceOf(name);
    const plain = bleep("Hello.", v)!;
    expect(bleep("I have four pieces of wood. There is more in the north, but it gets dark soon.", v)).toEqual(plain);
    expect(bleep("Shall we go? I am ready.", v)).toEqual(plain); // how it ends is what counts
    expect(bleep("Give it back!", v)).toEqual(plain);
    expect(bleep("Shall we go?", v)!.bends.at(-1)).toBeGreaterThan(plain.bends.at(-1)! + 2);
    expect(plain.long).toBeGreaterThan(0.07);
    expect(plain.long).toBeLessThan(0.35);
  }
  expect(bleep("  ", voiceOf("Momo"))).toBeNull();
});

test("no voice is made louder by its colour", () => {
  const roll = dice("loud");
  for (let i = 0; i < 100; i++) {
    const all = tones(voiceOf(`L${i}`, some(roll)), { ...USUAL, soft: roll() });
    expect(all[0]).toBe(0);
    expect(all.every((a) => a >= 0 && a <= 1)).toBe(true);
  }
});

test("the pitch hardly swings within a bleep, and not at all if one doesn't want it", () => {
  const roll = dice("swing");
  for (let i = 0; i < 300; i++) {
    const v = voiceOf(`S${i}`, some(roll));
    const range = (b: number[]) => Math.max(...b) - Math.min(...b);
    expect(range(bleep("Hello.", v, { long: 1, swing: 1 })!.bends)).toBeLessThan(3.8);
    expect(range(bleep("Hello.", v, { long: 1, swing: 0 })!.bends)).toBe(0);
  }
});

test("however many talk, one hears a few at once and then one now and then", () => {
  const pace = new Pace(3, 1.2);
  let heard = 0;
  for (let t = 100; t < 160; t += 0.01) if (pace.allows(t)) heard++;
  expect(heard).toBeGreaterThan(48);
  expect(heard).toBeLessThan(55);
  expect([200, 200, 200, 200].map((t) => pace.allows(t))).toEqual([true, true, true, false]);
});

test("a call for help is longer and higher than talking, in the voice of whoever calls", () => {
  for (const name of ["Momo", "Zuzu", "Wuki"]) {
    const voice = voiceOf(name);
    const said = bleep("food", voice)!;
    const calls = cry(voice);
    expect(calls).toHaveLength(2);
    expect(calls.reduce((sum, b) => sum + b.long, 0)).toBeGreaterThan(said.long * 2);
    expect(Math.min(...calls.map((b) => Math.max(...b.bends)))).toBeGreaterThan(Math.max(...said.bends) + 3);
    expect(calls[1].bends.at(-1)).toBeLessThan(calls[1].bends[0]);
  }
});

test("everybody sings a little faster or slower than others, always at the same pace", () => {
  const paces = ["Momo", "Zuzu", "Wuki", "Pip"].map((name) => voiceOf(name).sings);
  expect(new Set(paces).size).toBe(4);
  for (const pace of paces) expect(Math.abs(pace - 7.5)).toBeLessThanOrEqual(0.8);
  expect(voiceOf("Momo").sings).toBe(paces[0]);
});

test("a birth goes up in two short notes, a death goes down in a long one", () => {
  const voice = voiceOf("Momo");
  const [first, second] = hello(voice);
  expect(second.bends.at(-1)).toBeGreaterThan(first.bends[0] + 5);
  expect(first.long + second.long).toBeLessThan(0.8);
  const [only, ...more] = farewell(voice);
  expect(more).toHaveLength(0);
  expect(only.long).toBeGreaterThan(1);
  expect(only.bends.at(-1)).toBeLessThan(only.bends[0] - 5);
});

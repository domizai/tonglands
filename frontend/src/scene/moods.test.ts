import { expect, test } from "vitest";
import type { Happening } from "../net/link";
import { feelings, Temper } from "./moods";

const what = (kind: string, more: Partial<Happening> = {}) => feelings({ id: 1, tick: 1, kind, agent: "A1", ...more });

test("a face only follows what the creature itself knows", () => {
  expect(what("stole", { of: "A2", landed: true })).toEqual([]);
  expect(what("stole", { of: "A2", landed: false })).toEqual([["A2", "angry"]]);
  expect(what("died", { seen_by: ["A3"] })).toEqual([["A3", "surprised"]]);
  expect(what("fished", { amount: 0 })).toEqual([]);
  expect(what("attack", { to: "A2" })).toEqual([["A1", "angry"], ["A2", "scared"]]);
  expect(what("lightning_hit")).toEqual([["A1", "scared"]]);
  expect(what("said", { to: ["A2"], text: "hello" })).toEqual([]);
});

test("what is urgent shows first, and feelings pass", () => {
  const t = new Temper();
  t.starving = true;
  expect(t.mood).toBe("hungry");
  t.feel("happy");
  expect(t.mood).toBe("happy");
  t.feel("scared");
  t.feel("happy");
  expect(t.mood).toBe("scared"); // a bite of food doesn't end a fright
  t.speak(2);
  expect(t.mood).toBe("talking");
  t.pass(3);
  expect(t.mood).toBe("scared");
  t.pass(3);
  expect(t.mood).toBe("hungry");
  t.fire = true;
  expect(t.mood).toBe("scared");
});

test("anger that lasts shows in the face, but not over what happens right now", () => {
  const t = new Temper();
  t.mind = "angry";
  expect(t.mood).toBe("angry");
  t.feel("happy");
  expect(t.mood).toBe("happy");
  t.pass(10);
  expect(t.mood).toBe("angry");
  t.mind = "";
  expect(t.mood).toBe("calm");
});

test("happiness and grief show in the face, unless something is more urgent", () => {
  const t = new Temper();
  t.mind = "happy";
  expect(t.mood).toBe("happy");
  t.mind = "sad";
  expect(t.mood).toBe("sad");
  t.mind = "lonely";
  expect(t.mood).toBe("lonely");
  t.starving = true;
  expect(t.mood).toBe("hungry");
});

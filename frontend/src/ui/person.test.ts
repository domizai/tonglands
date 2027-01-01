import { expect, test } from "vitest";
import { completed, epitaph, hearers, mentioned, news, proposal, ready, since, stillThinking, told, waitingFor, wayOf } from "./person";
import { onGround } from "./state";

test("what is said of one's last being", () => {
  expect(epitaph({ id: "Nurel", cause: "starved", days: 12.3, children: [] })).toBe("Nurel starved after 12.3 days.");
  expect(epitaph({ id: "Nurel", cause: "old age", days: 1, children: ["Tilli"] })).toBe("Nurel died of old age after 1 day. Tilli lives on.");
  expect(epitaph({ id: "Nurel", cause: "killed by Momo", days: 20, children: ["Tilli", "Pip"] })).toBe("Nurel was killed by Momo after 20 days. Tilli and Pip live on.");
});

test("after an @ the best name is proposed, and completed", () => {
  const names = ["Pip", "Momo", "Moffli"]; // the closest first
  expect(["@", "@m", "@MOF", "Hello @p", "@Momo and @mo"].map((t) => proposal(t, names))).toEqual(["Pip", "Momo", "Moffli", "Pip", "Momo"]);
  expect(["", "m", "@x", "@Momo", "@m hello", "me@mo", "@Momo "].map((t) => proposal(t, names))).toEqual([null, null, null, null, null, null, null]);
  expect([completed("Hello @p", "Pip"), completed("@", "Momo"), completed("@Pip and @mo", "Momo")]).toEqual(["Hello @Pip ", "@Momo ", "@Pip and @Momo "]);
  expect(["Hi @momo, hello", "@nobody @Pip", "Pip"].map((t) => mentioned(t, names))).toEqual(["Momo", "Pip", null]);
});

test("who hears one, and what happened that isn't in the chat", () => {
  expect([[], ["Momo"], ["Momo", "Pip", "Zuzu"]].map(hearers)).toEqual(["Nobody is near enough to hear you", "Momo can hear you", "Momo, Pip and Zuzu can hear you"]);
  expect(news(["t5: you take 0.4 berries", 't6: Momo says "hello"', 't7: you say "hi"', "t8: you arrive at there after 4 ticks", "t8: you are already next to f1; moving there changes nothing", "t9: Momo gives you wood"])).toEqual(["You take 0.4 berries", "Momo gives you wood"]);
  expect(news(["t1: a", "t2: b", "t3: c", "t4: d"])).toEqual(["B", "C", "D"]);
});

test("an arrow key leads the way it points on the screen, however the world is turned", () => {
  expect(wayOf(0, 1, Math.PI / 4)).toEqual([-1, -1]);
  expect(wayOf(0, 0, 1)).toEqual([0, 0]);
  for (const yaw of [0.25, 0.75, 1.25, 1.75].map((v) => v * Math.PI)) {
    for (const [right, up] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [x, y] = wayOf(right, up, yaw);
      const [across, down] = onGround(Math.atan2(y, x), yaw);
      expect(Math.sign(Math.round(across * 10)) + 0).toBe(right);
      expect(Math.sign(Math.round(-down * 10)) + 0).toBe(up);
    }
  }
});

test("news is what came after the last one seen, each once, and never what one sees anyway", () => {
  const all = ["t1: you take 2 wood", 't2: Momo says "hello"', "t3: you arrive at there after 4 ticks", "t4: Momo gives you 0.5 berries", "t4: Momo gives you 0.5 berries"];
  expect(since(all, null)).toEqual(["t1: you take 2 wood", "t4: Momo gives you 0.5 berries"]);
  expect(since(all, "t1: you take 2 wood")).toEqual(["t4: Momo gives you 0.5 berries"]);
  expect(since(all, all.at(-1)!)).toEqual([]);
  expect(since(all, "t0: long ago")).toHaveLength(2);
  expect(told("t12: you take 2 wood")).toBe("You take 2 wood");
});

test("for whom one waits", () => {
  const all = ["Bubbo", "Momo", "Pip", "Zumi"];
  expect([0, 1, 2, 3, 4].map((n) => waitingFor(all.slice(0, n)))).toEqual([
    "Waiting for the next tick", "Waiting for Bubbo to think", "Waiting for Bubbo and Momo to think", "Waiting for Bubbo, Momo and Pip to think", "Waiting for Bubbo, Momo and 2 others to think",
  ]);
  expect(waitingFor(["Momo"], true)).toBe("On the way, waiting for Momo to think");
  expect([1, 7].map((h) => waitingFor(["Momo"], false, h))).toEqual(["Asleep for about 1 more hour", "Asleep for about 7 more hours"]);
});

test("how far a tick has got: it counts up to everybody", () => {
  expect([3, 1, 0].map((left) => ready(left, 7))).toEqual(["4 of 7 Tonglings ready", "6 of 7 Tonglings ready", "7 of 7 Tonglings ready"]);
  expect(ready(1, 1)).toBe("0 of 1 Tongling ready");
  expect(stillThinking(["Fumo", "Lopo", "Subbli"])).toBe("Still thinking: Fumo, Lopo and Subbli");
});

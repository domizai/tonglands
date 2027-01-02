import { expect, test } from "vitest";
import { whyStuck } from "./Stuck";

test("it says why nobody can think, and what helps", () => {
  expect(whyStuck({ why: "spent" }, 4)).toMatchObject({ what: "This world has reached its spending limit of $4.00.", does: "Raise the limit" });
  expect(whyStuck({ why: "refused", said: "Refused: Anthropic doesn't accept the key" }, 4)).toMatchObject({ what: "Anthropic doesn't accept the key.", does: "Connect" });
  expect(whyStuck({ why: "refused" }, 4).what).toMatch(/turned them away/);
  for (const why of ["no key", "no provider", "isn't listed"] as const) expect(whyStuck({ why }, 4)).toMatchObject({ what: "The model they think with isn't connected.", does: "Connect" });
});

test("if it passes by itself there is nothing to be done, and it says so", () => {
  const it = whyStuck({ why: "waits", said: "Anthropic can't be reached" }, 4);
  expect(it).toMatchObject({ title: "Nobody can think right now", what: "Anthropic can't be reached." });
  expect(it.does).toBeUndefined();
  expect(it.helps).toMatch(/goes on by itself/);
  expect(whyStuck({ why: "waits" }, 4).what).toBe("Their model doesn't answer.");
});

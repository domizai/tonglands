import { expect, test } from "vitest";
import { whyStuck } from "./Stuck";

test("it says why nobody can think any more, and what helps", () => {
  expect(whyStuck({ why: "spent" }, 4)).toEqual({ what: "The spending limit of $4.00 is reached.", helps: "Raise it and press Play to go on.", does: "Raise the limit" });
  expect(whyStuck({ why: "refused", said: "Refused: Anthropic doesn't accept the key" }, 4).what).toBe("Anthropic doesn't accept the key.");
  expect(whyStuck({ why: "refused" }, 4).what).toMatch(/turned them away/);
  for (const why of ["no key", "no provider", "isn't listed"] as const) expect(whyStuck({ why }, 4)).toMatchObject({ what: "The model they think with isn't connected.", does: "Connect" });
});

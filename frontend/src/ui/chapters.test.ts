import { expect, test } from "vitest";
import { guide, USUAL } from "./chapters";

const all = (f = USUAL) => guide(f).flatMap((c) => [c.title, ...c.text]).join("\n");

test("it tells of what there is in this world, and not of what there isn't", () => {
  expect(all()).toContain("Mellows and Snarls");
  expect(all()).toContain("A year has 8 days");
  expect(all({ ...USUAL, snarls: false })).not.toMatch(/snarl/i);
  expect(all({ ...USUAL, mellows: false, snarls: false })).not.toMatch(/mellow/i);
  expect(all({ ...USUAL, monster: false })).not.toMatch(/monster/i);
  expect(all({ ...USUAL, year: 0 })).not.toMatch(/winter|season/i);
  expect(all({ ...USUAL, shelter: 12 })).toContain("about 12 wood");
});

test("it is written for players", () => {
  expect(all()).not.toMatch(/\btick|\bmodel\b|\btoken|\bconfig|\bcell|\bagent|\bdeer\b|\bwol[fv]|undefined|NaN/i);
});

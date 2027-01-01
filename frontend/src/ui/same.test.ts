import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

/** There is one Tonglands, started in different ways. Here stands every place in the interface that may tell them apart, and why. */
const MAY = {
  "LiveView.tsx": 1, // the finished page on a public site looks for no local model, so it needn't wait to hear of one
};

test("the interface is the same however Tonglands is started", () => {
  const files = readdirSync("src/ui").filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
  const tells = files.map((f) => [f, readFileSync(`src/ui/${f}`, "utf8").split("\n").filter((l) => /\bINSIDE\b/.test(l) && !l.startsWith("import")).length] as const);
  expect(Object.fromEntries(tells.filter(([, n]) => n))).toEqual(MAY);
});

test("the page has an icon, for a tab and for the home screen of a phone", () => {
  const html = readFileSync("index.html", "utf8");
  const icons = [...html.matchAll(/<link rel="(?:apple-touch-)?icon"[^>]*href="\/([^"]+)"/g)].map((m) => m[1]);
  expect(icons).toEqual(["favicon.png", "apple-touch-icon.png"]);
  for (const f of icons) expect([...readFileSync(`public/${f}`).subarray(1, 4)], f).toEqual([0x50, 0x4e, 0x47]); // PNG
});

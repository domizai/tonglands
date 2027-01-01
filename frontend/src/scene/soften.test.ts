import { Color, SphereGeometry, Vector3 } from "three";
import { expect, test } from "vitest";
import { soften, tint } from "./shapes";

test("smooth directions point outwards and are the same for all facets that share a corner", () => {
  const g = soften(tint(new SphereGeometry(1, 8, 6), new Color(1, 1, 1)));
  const [at, soft] = [g.getAttribute("position"), g.getAttribute("soft")];
  const seen = new Map<string, number[]>();
  for (let i = 0; i < at.count; i++) {
    const [p, n] = [at, soft].map((a) => new Vector3().fromBufferAttribute(a, i));
    expect(n.length()).toBeCloseTo(1);
    expect(n.dot(p)).toBeGreaterThan(0.97);
    const key = p.toArray().map((v) => Math.round(v * 1e4)).join();
    expect(seen.get(key) ?? n.toArray()).toEqual(n.toArray());
    seen.set(key, n.toArray());
  }
});

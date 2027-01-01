import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { expect, test } from "vitest";
import { Creature } from "./creature";
import { loadParts } from "./loads";
import { BEAN, type Shape } from "./shape";

const BUILDS: Partial<Shape>[] = [
  {}, { top: -1 }, { top: 1 }, { waist: 1 }, { waist: -1 }, { corner: 1 }, { corner: -1 }, { top: -1, waist: -1 }, { top: -1, waist: 1, corner: -1 },
  { crooked: 1 }, { crooked: -1 }, { crooked: 1, top: -1 }, { crooked: -1, top: -1 }, { top: -0.121, waist: -0.727, corner: 0.604 },
];

/** How far each corner of the quiver is behind the back, by its height in the world of the body. */
function gaps(shape: Partial<Shape>): number[] {
  const c = new Creature();
  c.life = { shape: { ...BEAN, ...shape } };
  c.carry({ arrows: 5 });
  c.update(0);
  const { loads, figure } = c as unknown as { loads: Mesh[]; figure: { skin: Mesh["geometry"] } };
  const body = new Mesh(figure.skin, new MeshBasicMaterial({ side: 2 }));
  const [quiver] = loads;
  quiver.updateMatrix();
  const p = quiver.geometry.getAttribute("position");
  return Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i).applyMatrix4(quiver.matrix)).flatMap((v) => {
    const hit = new Raycaster(new Vector3(v.x, v.y, -5), new Vector3(0, 0, 1)).intersectObject(body)[0];
    return hit && v.y < 1.2 ? [hit.point.z - v.z] : [];
  });
}

test("a quiver lies against the back, however its bearer is built", () => {
  for (const build of BUILDS) {
    const nearest = Math.min(...gaps(build));
    expect(nearest, JSON.stringify(build)).toBeLessThan(0.05);
    expect(nearest, JSON.stringify(build)).toBeGreaterThan(-0.14);
  }
});

test("it hangs further out over logs, and comes back once they are gone", () => {
  const c = new Creature();
  const at = () => (c as unknown as { loads: Mesh[] }).loads.find((m) => m.userData.kind === "quiver")!.position.z;
  c.carry({ arrows: 3 });
  const close = at();
  c.carry({ arrows: 3, wood: 8 });
  expect(at()).toBeLessThan(close - 0.3);
  c.carry({ arrows: 3 });
  expect(at()).toBe(close);
  expect(loadParts({ arrows: 3, wood: 8 }).map((p) => p.kind)).toEqual(["wood", "quiver"]);
});

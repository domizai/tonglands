/** Spears and arrows in the air. The simulation decides at once whether one hits; here it still has to fly there. */

import { type BufferGeometry, Group, type Material, Mesh, Vector3 } from "three";

interface Flight {
  mesh: Mesh;
  from: Vector3;
  to: Vector3;
  high: number;
  seconds: number;
  t: number;
}

const UP = new Vector3(0, 1, 0);

export class Throws {
  readonly group = new Group();
  private flights: Flight[] = [];

  /** `flight`: how high its arc is and how many seconds it takes, each at once and per cell; `size`: how large it is. */
  constructor(private readonly shape: BufferGeometry, private readonly material: Material, private readonly flight = { high: [0.3, 0.16], seconds: [0.22, 0.075] }, private readonly size = 0.72) {}

  get busy(): boolean {
    return this.flights.length > 0;
  }

  throw(from: Vector3, to: Vector3): void {
    const mesh = new Mesh(this.shape, this.material);
    mesh.castShadow = true;
    mesh.scale.setScalar(this.size);
    const far = from.distanceTo(to);
    const { high, seconds } = this.flight;
    this.group.add(mesh);
    this.flights.push({ mesh, from: from.clone(), to: to.clone(), high: high[0] + far * high[1], seconds: seconds[0] + far * seconds[1], t: 0 });
    this.place(this.flights.at(-1)!);
  }

  update(dt: number): void {
    for (const f of this.flights) {
      f.t += dt / f.seconds;
      if (f.t < 1) this.place(f);
      else this.group.remove(f.mesh);
    }
    this.flights = this.flights.filter((f) => f.t < 1);
  }

  /** Along an arc, its point always ahead. */
  private place({ mesh, from, to, high, t }: Flight): void {
    const way = to.clone().sub(from);
    mesh.position.copy(from).addScaledVector(way, t);
    mesh.position.y += 4 * t * (1 - t) * high;
    way.y += 4 * (1 - 2 * t) * high;
    mesh.quaternion.setFromUnitVectors(UP, way.normalize());
  }

  clear(): void {
    this.flights = [];
    this.group.clear();
  }
}

/** What one sees when somebody is born or dies. They belong together: at a birth sparks in the colours of both parents
 *  rise, circle each other and meet where the child pops up; at a death the leaves let go of the head and drift away
 *  upwards, and a few sparks follow and go out one by one. Only for show: nobody in the simulation knows of it. */

import { Color, Group, InstancedMesh, MathUtils, type Mesh, MeshBasicMaterial, Object3D, OctahedronGeometry, Vector3 } from "three";

const MOST = 3000;
/** At high speeds many may come at once: so many are shown, the others go without. */
const TOGETHER = 6;
/** Seconds until the sparks have met and the child is there. */
export const MEET = 1.7;
/** How long each of them is on its way. */
const TRAVELS = 1.15;
const BURST = 0.95;
/** For how long it glitters around the child. */
const LINGERS = 2.3;
/** Seconds from a death until the leaves let go, and for how long they rise. */
const LETS_GO = 0.6;
const RISES = 4.4;

const WHITE = new Color("#ffffff");
/** Of a person who comes and goes: among the colours of their own. */
export const GOLD = new Color("#ffc53d");
const BLADES = ["#5f9c3f", "#86bf4c", "#4b8437"];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => MathUtils.smoothstep(v, 0, 1);

/** Pops up, a little too large at first, with a small jump. `s`: seconds since; before that it isn't there. */
export function pop(s: number): { size: number; up: number; done: boolean } {
  if (s <= 0) return { size: 0, up: 0, done: false };
  const u = Math.min(1, s / 0.5) - 1;
  return { size: Math.max(0, 1 + 3.1 * u ** 3 + 2.1 * u ** 2), up: 0.34 * Math.sin(Math.PI * Math.min(1, s / 0.55)), done: s >= 0.55 };
}

/** Somebody goes away in a whirl: they wind up, spin faster and faster, grow thin and are drawn down into one spot.
 *  `u`: 0 to 1, how much of it has passed. `turn` in radians, the rest as shares of how they stand there. */
export function whirl(u: number): { turn: number; wide: number; tall: number } {
  if (u <= 0) return { turn: 0, wide: 1, tall: 1 };
  if (u >= 1) return { turn: TURNS, wide: 0, tall: 0 };
  const windup = -0.5 * Math.sin(Math.PI * Math.min(1, u / 0.24));
  return { turn: windup + TURNS * u ** 2.3, wide: 1 - 0.93 * smooth((u - 0.2) / 0.72) ** 1.2, tall: (1 + 0.38 * smooth(u / 0.68)) * (1 - smooth((u - 0.74) / 0.26)) };
}
const TURNS = 6 * Math.PI * 2;
/** Seconds for which something still flies about afterwards. */
const SETTLES = 0.7;

/** A spark at a moment: where it is, relative to its passage, and how large, 1 as usual (0: it isn't there). */
interface Spark {
  color: Color;
  /** It shines steadily; all others sparkle. */
  steady?: boolean;
  /** A blade of grass: long and thin, tumbles and doesn't shine. */
  blade?: boolean;
  at(s: number, to: Vector3): number;
}

interface Passage {
  s: number;
  long: number;
  sparks: Spark[];
  /** Something that happens once, after so many seconds. False: not yet, try again. */
  cues: { at: number; do: () => boolean | void }[];
  each?: (s: number, dt: number) => void;
  end?: () => void;
}

/** A ring over the grass, and sparks that fly up and fall back. `when`: in seconds. */
function burst(at: Vector3, color: () => Color, when: number, many: number): Spark[] {
  const sparks: Spark[] = [];
  const tone = new Color();
  for (let k = 0; k < many; k++) {
    const ring = k % 2 === 0;
    const angle = (k / many) * Math.PI * 2 + Math.random() * 0.3;
    const [far, high] = ring ? [1.05, 0.12] : [0.35 + Math.random() * 0.5, 1.1 + Math.random() * 0.7];
    const own = Math.random() * 0.4;
    sparks.push({
      get color() { return tone.copy(color()).lerp(WHITE, 0.05 + own); },
      at: (s, to) => {
        const u = (s - when) / (BURST * (ring ? 0.7 : 1));
        if (u <= 0 || u >= 1) return 0;
        const out = 1 - (1 - u) ** 2;
        to.set(at.x + Math.cos(angle) * far * out, at.y + (ring ? high : 0.4 + high * 4 * u * (1 - u) * 0.6 - 0.35 * u * u), at.z + Math.sin(angle) * far * out);
        return (1 - u) ** 0.6;
      },
    });
  }
  return sparks;
}

export interface Birth {
  /** On the ground, where the child will stand. */
  at: Vector3;
  /** Where they stand, and their colours. */
  parents: { at: Vector3; color: Color }[];
  /** Asked when it is there. */
  color: () => Color;
  onPop?: () => void;
}
export interface Leaving {
  /** On the ground, where they stand. */
  at: Vector3;
  color: Color;
  /** How long it takes. */
  seconds: number;
  /** Whether there is grass to be swept up. */
  grass?: boolean;
}
export interface Death {
  /** On the ground, where the body lies. */
  at: Vector3;
  color: Color;
  /** Takes the leaves off its head: null as long as it doesn't lie there yet. */
  leaves: () => Mesh | null;
  onLetGo?: () => void;
}

export class Passages {
  readonly group = new Group();
  /** How many sparks: 1 as they were made; 0: none of it. */
  strength = 1;
  private readonly all: Passage[] = [];
  private readonly mesh = new InstancedMesh(new OctahedronGeometry(1, 0), new MeshBasicMaterial(), MOST);
  private readonly pose = new Object3D();
  private readonly spot = new Vector3();
  private readonly shade = new Color();

  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new Color("#ffffff")); // makes room for one colour each
    this.group.add(this.mesh);
  }

  get busy(): boolean {
    return this.all.length > 0;
  }
  /** How many sparks there are right now. */
  get sparks(): number {
    return this.mesh.count;
  }
  private get full(): boolean {
    return this.strength <= 0 || this.all.length >= TOGETHER;
  }

  /** Returns after how many seconds the child is to appear, or null if it goes without. */
  birth({ at, parents, color, onPop }: Birth): number | null {
    if (this.full) return null;
    const from = parents.length ? parents : [{ at, color: color() }];
    const each = Math.max(1, Math.round((130 / from.length) * this.strength));
    const meet = at.clone().setY(at.y + 0.55);
    const sparks: Spark[] = [];
    from.forEach((p, i) => {
      const start = p.at.clone().setY(p.at.y + 0.75);
      for (let k = 0; k < each; k++) {
        const late = (k / each) * (MEET - TRAVELS);
        const [aside, deep, high] = [0, 1, 2].map(() => Math.random() - 0.5);
        const angle = (i / from.length) * Math.PI * 2;
        sparks.push({
          color: p.color.clone().lerp(WHITE, Math.random() * 0.22),
          at: (s, to) => {
            const u = (s - late) / TRAVELS;
            if (u <= 0 || u >= 1) return 0;
            const e = smooth(u * 1.5);
            // One after the other, so that they draw two ribbons, which spiral into the middle across from each other.
            const wide = 0.85 * Math.sin(Math.PI * u) ** 0.75;
            const round = angle + u * Math.PI * 2.5;
            to.lerpVectors(start, meet, e);
            to.x += Math.cos(round) * wide + aside * 0.3;
            to.z += Math.sin(round) * wide + deep * 0.3;
            to.y += Math.sin(Math.PI * u) * 0.65 + high * 0.3;
            return Math.min(1, u * 6) * (0.75 + 0.25 * e);
          },
        });
      }
    });
    sparks.push(...burst(at, color, MEET, Math.round(84 * this.strength)));
    const tone = new Color();
    // And a glitter that stays around the child for a while and sinks slowly.
    for (let k = 0; k < Math.round(56 * this.strength); k++) {
      const angle = Math.random() * Math.PI * 2;
      const [far, high, late, lasts] = [0.2 + Math.random() * 0.6, 0.35 + Math.random() * 0.95, Math.random() * 0.5, 1.1 + Math.random() * (LINGERS - 1.6)];
      const own = Math.random() * 0.5;
      sparks.push({
        get color() { return tone.copy(color()).lerp(WHITE, 0.2 + own); },
        at: (s, to) => {
          const u = (s - MEET - late) / lasts;
          if (u <= 0 || u >= 1) return 0;
          const round = angle + u * 0.9;
          to.set(at.x + Math.cos(round) * far, at.y + high - 0.4 * u * u, at.z + Math.sin(round) * far);
          return Math.min(1, u * 7) * (1 - u) ** 0.5 * 0.9;
        },
      });
    }
    // What gathers in the middle grows, and flashes for a moment.
    sparks.push({ color: WHITE, steady: true, at: (s, to) => {
      const [grows, u] = [clamp((s - TRAVELS) / (MEET - TRAVELS)), (s - MEET + 0.1) / 0.24];
      to.copy(meet).y -= 0.12 * grows;
      return u >= 1 ? 0 : grows * 3.2 + (u > 0 ? Math.sin(Math.PI * u) * 4.4 : 0);
    } });
    this.all.push({ s: 0, long: MEET + LINGERS, sparks, cues: onPop ? [{ at: MEET, do: onPop }] : [] });
    return MEET;
  }

  /** Somebody comes into a new world: it bursts out of the ground after so many seconds. */
  arrival(at: Vector3, color: () => Color, after: number): void {
    const sparks = burst(at, color, after, 44);
    this.all.push({ s: 0, long: after + BURST, sparks, cues: [] });
  }

  /** Somebody leaves in a whirl (see above): it sweeps up sparks and grass from all around, and they go down with them, as
   *  in a drain. Whether it is shown. */
  leaving({ at, color, seconds, grass = true }: Leaving): boolean {
    if (this.full) return false;
    const strong = color.clone().offsetHSL(0, 0.25, -0.12);
    const spark = (k: number): Spark => {
      const blade = grass && k % 3 === 0;
      const late = Math.random() * 0.42; // some are swept up only when it turns fast
      const [far, high, angle, wild] = [0.75 + Math.random() * 1.05, 0.55 + Math.random() * 0.75, Math.random() * Math.PI * 2, Math.random() * 6];
      return {
        blade,
        color: blade ? new Color(BLADES[k % BLADES.length]) : (k % 3 === 1 ? GOLD : strong).clone().lerp(WHITE, Math.random() * 0.25),
        at: (s, to) => {
          const u = (s / seconds - late) / (1 - late);
          if (u <= 0 || u >= 1) return 0;
          // Lies there, is lifted and drawn closer, and goes down the narrow middle.
          const [near, lift, sink] = [smooth(u / 0.62), smooth(u / 0.5), smooth((u - 0.6) / 0.4)];
          const wide = far * (1 - near) + (0.5 - 0.47 * sink) * near;
          const round = angle + TURNS * 0.42 * (late + (1 - late) * u) ** 2;
          to.set(at.x + Math.cos(round) * wide, at.y + 0.05 + high * lift * (1 - sink) + Math.sin(u * 9 + wild) * 0.05 * (1 - sink), at.z + Math.sin(round) * wide);
          return Math.min(1, u * 5) * (1 - 0.45 * sink);
        },
      };
    };
    const sparks = Array.from({ length: Math.round(150 * this.strength) }, (_, k) => spark(k));
    // The spot itself: it swallows the last of them with a flash, and a few hop out again.
    sparks.push({ color: WHITE, steady: true, at: (s, to) => {
      const u = (s - seconds + 0.12) / 0.26;
      to.copy(at).y += 0.12;
      return u <= 0 || u >= 1 ? 0 : 4.6 * Math.sin(Math.PI * u);
    } });
    for (let k = 0; k < Math.round(26 * this.strength); k++) {
      const [angle, far, high, lasts] = [Math.random() * Math.PI * 2, 0.15 + Math.random() * 0.4, 0.45 + Math.random() * 0.6, 0.35 + Math.random() * (SETTLES - 0.4)];
      sparks.push({ color: (k % 2 ? GOLD : strong).clone().lerp(WHITE, 0.3), at: (s, to) => {
        const u = (s - seconds) / lasts;
        if (u <= 0 || u >= 1) return 0;
        to.set(at.x + Math.cos(angle) * far * u, at.y + 0.08 + high * 4 * u * (1 - u) * 0.7, at.z + Math.sin(angle) * far * u);
        return (1 - u) ** 0.5;
      } });
    }
    this.all.push({ s: 0, long: seconds + SETTLES, sparks, cues: [] });
    return true;
  }

  /** Whether it is shown. */
  death({ at, color, leaves, onLetGo }: Death): boolean {
    if (this.full) return false;
    let flown: Mesh | null = null;
    let begun = 0;
    const from = new Vector3();
    const own = Math.random() * 6;
    const sparks = Array.from({ length: Math.round(110 * this.strength) }, (_, k): Spark => {
      const late = LETS_GO + 0.15 + Math.random() * 2.3;
      const lasts = 1.2 + Math.random() * 1.1;
      const [x, z] = [(Math.random() - 0.5) * 0.95, (Math.random() - 0.5) * 0.6];
      const high = 0.7 + Math.random() * 2;
      return {
        // Stronger than its fur, or they would be lost over the pale body.
        color: color.clone().offsetHSL(0, 0.15, -0.06).lerp(WHITE, Math.random() * 0.25),
        at: (s, to) => {
          const u = (s - late) / lasts;
          if (u <= 0 || u >= 1) return 0;
          to.set(at.x + x * (1 - 0.4 * u) + Math.sin(s * 2.1 + k) * 0.09, at.y + 0.5 + high * (0.45 * u + 0.55 * u * u), at.z + z * (1 - 0.4 * u) + Math.cos(s * 1.7 + k * 2) * 0.09);
          return Math.min(1, u * 5) * (1 - u) ** 0.45 * 1.1; // and goes out
        },
      };
    });
    this.all.push({
      s: 0, long: LETS_GO + RISES, sparks,
      cues: [{ at: LETS_GO, do: () => {
        flown = leaves();
        if (!flown) return false;
        from.copy(flown.position);
        flown.userData.size = flown.scale.x;
        this.group.add(flown);
        onLetGo?.();
      } }],
      each: (s, dt) => {
        if (!flown) return;
        begun ||= s;
        const v = s - begun;
        const u = clamp(v / (RISES - 0.1));
        const sway = 0.42 * smooth(clamp(u * 1.6)); // more and more, from nothing
        flown.position.set(from.x + Math.sin(v * 1.5 + own) * sway, from.y + 3.4 * (0.25 * u + 0.75 * u ** 1.7), from.z + Math.cos(v * 1.15 + own * 2) * sway * 0.7);
        // It rights itself, and turns as it rises.
        const ease = 1 - Math.exp(-dt * 1.6);
        flown.rotation.x += (Math.sin(v * 1.5 + own) * 0.45 - flown.rotation.x) * ease;
        flown.rotation.z += (Math.cos(v * 1.2 + own) * 0.5 - flown.rotation.z) * ease;
        flown.rotation.y += dt * 1.1;
        flown.scale.setScalar(Math.max(0.001, flown.userData.size * (1 - smooth((u - 0.72) / 0.28))));
      },
      end: () => void (flown && (this.group.remove(flown), (flown.material as MeshBasicMaterial).dispose())),
    });
    return true;
  }

  /** `pixel`: how wide a pixel is, in cells: none gets smaller than that. */
  update(dt: number, pixel: number): void {
    let n = 0;
    const size = Math.max(0.03, pixel * 0.7);
    for (const p of this.all) {
      p.s += dt;
      p.cues = p.cues.filter((c) => p.s < c.at || (c.do() === false && p.s < c.at + 3));
      p.each?.(p.s, dt);
      for (const [i, k] of p.sparks.entries()) {
        const large = n < MOST ? k.at(p.s, this.spot) : 0;
        if (large < 0.05) continue;
        this.pose.position.copy(this.spot);
        // Each flares up white for an instant, now one and now another, and none is as large as its neighbour.
        const flare = k.steady || k.blade ? 0 : Math.max(0, Math.sin(p.s * (7 + (i % 5) * 1.3) + i * 2.4)) ** 6;
        const own = k.steady ? 1 : (0.65 + (i % 7) * 0.1) * (0.8 + 0.4 * flare);
        const wide = Math.max(pixel * 0.55, size * large * own);
        if (k.blade) this.pose.scale.set(wide * 0.75, wide * 2.6, wide * 0.75), this.pose.rotation.set(p.s * 6 + i, i, p.s * 4 + i * 2);
        else this.pose.scale.setScalar(wide), this.pose.rotation.set(0, 0, 0);
        this.pose.updateMatrix();
        this.mesh.setMatrixAt(n, this.pose.matrix);
        this.mesh.setColorAt(n++, this.shade.copy(k.color).lerp(WHITE, flare * 0.85).multiplyScalar(1 + flare * 0.5));
      }
    }
    for (let i = this.all.length - 1; i >= 0; i--) if (this.all[i].s > this.all[i].long) this.all.splice(i, 1)[0].end?.();
    this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }

  clear(): void {
    for (const p of this.all.splice(0)) p.end?.();
    this.mesh.count = 0;
  }
}

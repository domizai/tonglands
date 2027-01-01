/** The lessons in the world: who teaches whom right now, as the simulation says, and what one sees of it (lessons.ts). */

import { Group, Vector3 } from "three";
import type { Being, Happening } from "../net/link";
import { glowing, legible, LESSON, Lesson, SIZES } from "./lessons";

/** Above a head up to the upper edge of a model, in cells, beyond where a speech bubble hangs otherwise. */
const CLEAR = 0.6;

interface Class {
  lesson: Lesson;
  teacher: string;
  learner: string;
  done: number;
}

export class School {
  readonly group = new Group();
  private readonly classes: Class[] = [];
  private scale = 1;

  /** Everybody as the simulation has them now. */
  set(beings: Being[]): void {
    const now = new Map(beings.flatMap((b) => (b.alive && b.teaches ? [[b.id, b.teaches] as const] : [])));
    for (const c of this.classes) {
      const t = now.get(c.teacher);
      if (t && !c.lesson.ended && t.who === c.learner && t.about === c.lesson.topic) c.done = t.done, now.delete(c.teacher);
      else c.lesson.end("broken");
    }
    for (const [teacher, { who, about, done }] of now) {
      const lesson = new Lesson(about, done);
      this.classes.push({ lesson, teacher, learner: who, done });
      this.group.add(lesson.group);
    }
  }

  /** Somebody has learned something: its lesson ends well. */
  happened(e: Happening): void {
    if (e.kind === "learned" && e.how === "taught") this.classes.findLast((c) => c.learner === e.agent && c.lesson.topic === e.what)?.lesson.end("learned");
  }

  /** The other one of its lesson, and what its body does. */
  of(id: string): { other: string; teaches: number; nods: number; talks: boolean } | null {
    const c = this.classes.find(({ lesson, teacher, learner }) => !lesson.ended && (teacher === id || learner === id));
    if (!c) return null;
    const [gives, { teaches, nods }] = [c.teacher === id, c.lesson.gestures];
    return { other: gives ? c.learner : c.teacher, teaches: gives ? teaches : 0, nods: gives ? 0 : nods, talks: gives && LESSON.talk };
  }

  /** How much higher a speech bubble has to hang so that it doesn't cover the model. */
  room(id: string): number {
    return this.classes.some((c) => c.teacher === id || c.learner === id) ? CLEAR + (this.scale - 1) * SIZES.teacher : 0;
  }

  /** `head`: where somebody's head ends, or null if one doesn't see it. `cell`: how many pixels a cell has. */
  update(dt: number, head: (id: string, to: Vector3) => Vector3 | null, viewer: number, cell: number, dark: number): void {
    if (!this.classes.length) return;
    glowing(dark);
    this.scale = LESSON.size * legible(cell * LESSON.size);
    for (let i = this.classes.length - 1; i >= 0; i--) {
      const { lesson, teacher, learner, done } = this.classes[i];
      const [a, b] = [head(teacher, new Vector3()), head(learner, new Vector3())];
      lesson.group.visible = !!a && !!b;
      if (a && b) {
        lesson.size = this.scale;
        lesson.update(dt, a, b, done, viewer);
      }
      if (lesson.over || (lesson.ended && !lesson.group.visible)) this.drop(i);
    }
  }

  clear(): void {
    while (this.classes.length) this.drop(0);
  }
  private drop(i: number): void {
    const [c] = this.classes.splice(i, 1);
    if (!c) return;
    this.group.remove(c.lesson.group);
    c.lesson.dispose();
  }
}

/** What one has entered for new worlds: it is there again for the next one, also after the page was loaded anew. */

export interface Plan {
  /** Cells per side. */
  size?: number;
  /** How many Tonglings one would like, even if a small world has room for fewer. */
  people?: number;
  /** The hour at which it begins. */
  hour?: number;
}

const KEY = "new-world";

/** Only what makes sense: anything may be in there. */
export function planOf(text: string | null): Plan {
  let kept: unknown;
  try {
    kept = JSON.parse(text ?? "{}");
  } catch {
    return {};
  }
  const { size, people, hour } = (kept ?? {}) as Record<string, unknown>;
  const whole = (v: unknown, low: number, high: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= low && v <= high;
  return {
    ...(whole(size, 16, 256) ? { size } : {}),
    ...(whole(people, 1, 1000) ? { people } : {}),
    ...(typeof hour === "number" && hour >= 0 && hour < 24 ? { hour } : {}),
  };
}

export const planned = (): Plan => planOf(localStorage.getItem(KEY));
export const plan = (change: Plan): void => localStorage.setItem(KEY, JSON.stringify({ ...planned(), ...change }));

/** Work that takes longer than there is time for between two pictures. It is a generator: at every `yield` a picture may come in
 *  between. Whoever has no patience does all of it at once. */

export type Work<T> = Generator<void, T>;

/** All of it, now. */
export function finish<T>(work: Work<T>): T {
  for (;;) {
    const { done, value } = work.next();
    if (done) return value as T;
  }
}

/** As much of it as fits into so many milliseconds, and at least one piece. What has come of it once it is done, in a list, for that may
 *  be nothing. */
export function some<T>(work: Work<T>, ms: number, clock: () => number = () => performance.now()): [T] | null {
  const end = clock() + ms;
  do {
    const { done, value } = work.next();
    if (done) return [value as T];
  } while (clock() < end);
  return null;
}

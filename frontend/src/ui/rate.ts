/** How often something happens in a second, over the last second: `count` is how often it has so far, `now` in milliseconds. */
export function rate(count: number, now: number): (count: number, now: number) => number {
  const before: [count: number, at: number][] = [[count, now]];
  return (count, now) => {
    before.push([count, now]);
    while (before.length > 2 && now - before[1][1] >= 1000) before.shift();
    const [first, at] = before[0];
    return Math.round(((count - first) * 1000) / Math.max(1, now - at));
  };
}

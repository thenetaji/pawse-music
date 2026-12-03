// YouTube history lists each song once, at its latest play, newest first. Comparing two reads tells
// which songs were played in between: the ones that rose above where the old list still lines up.

// A match counts as the old list resuming only if the songs after it line up too.
const CONFIRM = 3;

/** Whether `now` from i follows `before` from o, skipping songs that moved up. */
function linesUp(
  now: string[],
  i: number,
  before: string[],
  o: number,
  moved: Set<string>,
): boolean {
  for (let k = 0; k < CONFIRM && i < now.length; k++, i++, o++) {
    while (o < before.length && moved.has(before[o])) o++;
    if (o >= before.length) return true;
    if (now[i] !== before[o]) return false;
  }
  return true;
}

/** Indexes in `now` played since `before` was read; a first read (`before` empty) has none. */
export function playedSince(now: string[], before: string[]): number[] {
  if (!before.length) return [];
  const fresh: number[] = [];
  const moved = new Set<string>();
  let o = 0;
  for (let i = 0; i < now.length; i++) {
    // The old read's first song not played again is where the old list resumes.
    while (o < before.length && moved.has(before[o])) o++;
    if (
      o < before.length &&
      now[i] === before[o] &&
      linesUp(now, i, before, o, moved)
    )
      return fresh;
    fresh.push(i);
    moved.add(now[i]);
  }
  // Nothing lined up: everything shown is new, and older plays scrolled past what one read holds.
  return fresh;
}

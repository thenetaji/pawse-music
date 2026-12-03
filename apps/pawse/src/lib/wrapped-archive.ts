// Every Wrapped ever made, kept on the device and in backups. Clearing listening history leaves
// them; a year's own plays still win when they are there, so a re-import can make it fuller.
import { allPlays } from "../data/journal";
import { kv } from "../data/storage";
import { summarise, type Wrapped } from "./wrapped";

const KEY = "pawse.wrapped.v1";

export type WrappedArchive = Record<string, Wrapped>;

export function readArchive(): WrappedArchive {
  try {
    const v = JSON.parse((kv.getItem(KEY) as string | null) ?? "{}");
    return v && typeof v === "object" ? (v as WrappedArchive) : {};
  } catch {
    return {};
  }
}

/** Keeps this year's Wrapped; a fuller one (more minutes) replaces an older copy, a thinner one never does. */
export function archiveWrapped(w: Wrapped): void {
  if (w.minutes < 1) return;
  const all = readArchive();
  const had = all[w.year];
  const covers = (x: Wrapped) => x.topSongs.filter((s) => s.art).length;
  // Fewer minutes never replaces; the same minutes replace only with more covers found.
  if (
    had &&
    (had.minutes > w.minutes + 0.5 ||
      (Math.abs(had.minutes - w.minutes) <= 0.5 && covers(had) >= covers(w)))
  )
    return;
  all[w.year] = w;
  kv.setItem(KEY, JSON.stringify(all));
}

/** Merges a backup's archive in, keeping the fuller copy of each year. */
export function mergeArchive(theirs: WrappedArchive): number {
  const all = readArchive();
  let added = 0;
  for (const [year, w] of Object.entries(theirs)) {
    if (!w || typeof w.minutes !== "number" || !Array.isArray(w.topSongs))
      continue;
    if (all[year] && all[year].minutes >= w.minutes) continue;
    all[year] = w;
    added++;
  }
  if (added) kv.setItem(KEY, JSON.stringify(all));
  return added;
}

/** Years with a Wrapped to show, newest first: archived ones and any with plays. */
export const archivedYears = (): number[] =>
  Object.keys(readArchive())
    .map(Number)
    .filter((y) => y > 1900)
    .sort((a, b) => b - a);

/** Works out and keeps the Wrapped of each year that has plays (all years when `years` is left out). */
export async function archiveYears(years?: number[]): Promise<void> {
  const plays = await allPlays(
    years ? new Date(Math.min(...years), 0, 1).getTime() : 0,
  );
  const by = new Map<number, typeof plays>();
  for (const p of plays) {
    const y = new Date(p.startedAt).getFullYear();
    if (years && !years.includes(y)) continue;
    const l = by.get(y) ?? [];
    l.push(p);
    by.set(y, l);
  }
  for (const [y, list] of by) archiveWrapped(summarise(list, y));
}

const SETTLE_MS = 20_000;
/** A while after start, keeps this year's and last year's Wrapped up to date. */
export function startWrappedArchive(): () => void {
  const t = setTimeout(() => {
    const y = new Date().getFullYear();
    void archiveYears([y - 1, y]).catch(() => {});
  }, SETTLE_MS);
  return () => clearTimeout(t);
}

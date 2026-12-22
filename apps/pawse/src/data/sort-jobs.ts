import type { Track } from "@pawse/music-core";
import { AppState } from "react-native";
import { create } from "zustand";

import { useLibrary } from "./library";
import { ensureMoodLists, isLabelled, labelFocused } from "./mood-library";

export type SortJob =
  | { state: "queued" }
  | { state: "working"; done: number; total: number }
  // Stopped by you, or unable to go on (incognito, data saver, no connection, the phone put Pawse to sleep).
  | { state: "paused"; done: number; total: number; byYou?: boolean }
  | { state: "done"; total: number };

// Jobs live here, not in the page, so leaving it keeps one running and coming back shows where it got to.
export const useSortJobs = create<Record<string, SortJob | undefined>>(
  () => ({}),
);

const set = (list: string, job: SortJob) =>
  useSortJobs.setState({ [list]: job });

const WAIT_FOR_LISTS_MS = 8000;
const stops = new Set<string>();
const asked = new Map<string, { songs: Track[]; region: string }>();
let queue: Promise<void> = Promise.resolve();

async function run(list: string, songs: Track[], region: string) {
  const total = songs.length;
  // Counted from what is already known, so a second start carries on instead of showing 0 again.
  const todo = songs.filter((t) => !isLabelled(t));
  const known = total - todo.length;
  const incognito = useLibrary.getState().settings.incognito;
  set(list, { state: "working", done: known, total });
  if (!incognito)
    await Promise.race([
      ensureMoodLists(region),
      new Promise((r) => setTimeout(r, WAIT_FOR_LISTS_MS)),
    ]);
  const done = await labelFocused(todo, {
    onProgress: (n) => set(list, { state: "working", done: known + n, total }),
    stopped: () => stops.has(list),
  });
  set(
    list,
    done.length === todo.length
      ? { state: "done", total }
      : {
          state: "paused",
          done: known + done.length,
          total,
          byYou: stops.has(list),
        },
  );
}

/** Looks up what the list's songs lack, one at a time in the background; songs already known are skipped, so it resumes. */
export function startSort(list: string, songs: Track[], region: string) {
  const now = useSortJobs.getState()[list]?.state;
  if (now === "queued" || now === "working") return;
  stops.delete(list);
  asked.set(list, { songs, region });
  set(list, { state: "queued" });
  queue = queue
    .then(() => run(list, songs, region))
    .catch(() => set(list, { state: "paused", done: 0, total: songs.length }));
}

/** Goes on with a list left unfinished, unless you stopped it. */
export function resumeSort(list: string, songs: Track[], region: string) {
  const job = useSortJobs.getState()[list];
  if (!job || (job.state === "paused" && !job.byYou))
    startSort(list, songs, region);
}

export const stopSort = (list: string) => void stops.add(list);

// iPhone puts Pawse to sleep in the background unless music is playing; whatever that cut off goes on here.
AppState.addEventListener("change", (st) => {
  if (st !== "active") return;
  for (const [list, a] of asked) {
    const job = useSortJobs.getState()[list];
    if (job?.state === "paused" && !job.byYou)
      startSort(list, a.songs, a.region);
  }
});

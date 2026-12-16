import type { VideoAnswer } from "@pawse/innertube";
import { create } from "zustand";

import { kv } from "../../data/storage";
import { ytv } from "../../lib/engine";

const KEY = "pawse.yt.summaries";
const KEPT = 30;
export const SUMMARY_QUESTION = "Summarize this video";

export type SummaryJob =
  | { state: "loading" }
  | { state: "done"; answer: VideoAnswer }
  | { state: "failed" };

// Finished summaries, oldest first; the last few are kept across launches.
const saved = new Map<string, VideoAnswer>(restore());

function restore(): [string, VideoAnswer][] {
  try {
    const raw = kv.getItem(KEY);
    const list = typeof raw === "string" ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list)
      ? list.filter(
          (e): e is [string, VideoAnswer] =>
            Array.isArray(e) &&
            typeof e[0] === "string" &&
            typeof e[1]?.text === "string" &&
            Array.isArray(e[1]?.links),
        )
      : [];
  } catch {
    return [];
  }
}

function keep(id: string, answer: VideoAnswer) {
  saved.delete(id);
  saved.set(id, answer);
  while (saved.size > KEPT) saved.delete(saved.keys().next().value!);
  void kv.set(KEY, JSON.stringify([...saved])).catch(() => {});
}

// Jobs live here, not in the sheet, so closing it leaves one running and reopening shows it.
export const useSummaries = create<Record<string, SummaryJob>>(() =>
  Object.fromEntries(
    [...saved].map(([id, answer]) => [id, { state: "done", answer }]),
  ),
);

/** Asks YouTube for its summary unless one is loading or made; a failed one is tried again. */
export function startSummary(id: string) {
  const now = useSummaries.getState()[id];
  if (now && now.state !== "failed") return;
  useSummaries.setState({ [id]: { state: "loading" } });
  void ytv
    .ask(id, SUMMARY_QUESTION)
    .catch(() => null)
    .then((answer) => {
      useSummaries.setState({
        [id]: answer ? { state: "done", answer } : { state: "failed" },
      });
      if (answer) keep(id, answer);
    });
}

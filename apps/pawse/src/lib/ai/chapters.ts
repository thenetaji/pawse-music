import type { VideoAnswer } from "@pawse/innertube";

import { parseStamp } from "./chunks";

export type Chapter = { startSec: number; title: string };
export type Respond = (
  prompt: string,
  context: string,
) => Promise<string | null>;

export const secOf = (at: unknown): number | undefined => {
  if (typeof at === "number") return Number.isFinite(at) ? at : undefined;
  if (typeof at !== "string") return undefined;
  return (
    parseStamp(at) ?? (Number.isFinite(Number(at)) ? Number(at) : undefined)
  );
};

export const AUTO_CHAPTERS_MIN_SEC = 20 * 60;
const MIN_GAP_SEC = 120;
const MIN_CHAPTERS = 3;

export const CHAPTER_QUESTION =
  "List this video's chapters in order, one per line: the start time, then a title of at most 6 words.";

const titleOf = (line: string) =>
  line
    .replace(/\*+/g, "")
    .replace(/[([]\s*[-–,\s]*[)\]]/g, "")
    .replace(/^[\s•\-–:.\d)]*(?=\D)/, "")
    .replace(/["“”]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-–:]\s*/, "")
    .replace(/[\s.:;,\-–]+$/, "")
    .slice(0, 60);

/** One chapter per line of YouTube's answer that links to a time. */
export function chaptersFromAnswer(
  answer: VideoAnswer,
  durationSec: number,
): Chapter[] {
  const found: Chapter[] = [];
  let at = 0;
  for (const line of answer.text.split("\n")) {
    const end = at + line.length;
    const links = answer.links.filter((l) => l.start >= at && l.start < end);
    if (links.length) {
      let rest = line;
      for (const l of [...links].reverse())
        rest =
          rest.slice(0, l.start - at) + rest.slice(l.start - at + l.length);
      const title = titleOf(rest);
      if (title) found.push({ startSec: links[0].sec, title });
    }
    at = end + 1;
  }
  return mergeChapters(found, durationSec);
}

export function mergeChapters(
  found: Chapter[],
  durationSec: number,
): Chapter[] {
  const sorted = [...found].sort((a, b) => a.startSec - b.startSec);
  let kept: Chapter[] = [];
  for (const c of sorted) {
    const last = kept.at(-1);
    if (
      last &&
      (c.startSec - last.startSec < MIN_GAP_SEC || c.title === last.title)
    )
      continue;
    kept.push(c);
  }
  const most = Math.max(MIN_CHAPTERS, Math.floor(durationSec / 180));
  if (kept.length > most)
    kept = Array.from(
      { length: most },
      (_, i) => kept[Math.floor((i * kept.length) / most)],
    );
  if (kept.length < MIN_CHAPTERS) return [];
  return [{ ...kept[0], startSec: 0 }, ...kept.slice(1)];
}

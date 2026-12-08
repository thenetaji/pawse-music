import type { DownloadEntry } from "./downloads-core";

type Status = Pick<DownloadEntry, "state" | "error" | "waiting">;

/** Why a download failed, in words a person can act on. */
export function problemText(raw?: string): string {
  const m = raw ?? "";
  if (/ENOSPC|no space|not enough space|disk full/i.test(m))
    return "Not enough space on the phone";
  if (/network|offline|internet|timed? ?out|fetch failed|ECONN/i.test(m))
    return "No connection";
  if (/\b40[13]\b|\b410\b|expired|forbidden|unavailable|private/i.test(m))
    return "YouTube refused this one";
  return "Couldn't save";
}

/** The line under a download's title while it is not finished. */
export function downloadStatus(e: Status, progress: number): string {
  if (e.state === "error") return `${problemText(e.error)} · tap to retry`;
  if (e.state === "queued")
    return e.waiting === "wifi"
      ? "Waiting for Wi-Fi"
      : e.waiting === "offline"
        ? "Waiting for a connection"
        : "Waiting in line";
  if (e.state === "downloading") return `Saving ${Math.round(progress * 100)}%`;
  return "";
}

export type DownloadSort = "newest" | "title" | "size";
export const DOWNLOAD_SORTS: { by: DownloadSort; label: string }[] = [
  { by: "newest", label: "Newest first" },
  { by: "title", label: "Title A to Z" },
  { by: "size", label: "Largest first" },
];

type Sortable = {
  track: { title: string };
  bytes: number;
  addedAt: number;
};

export function sortDownloads<T extends Sortable>(
  list: T[],
  by: DownloadSort,
): T[] {
  const cmp: Record<DownloadSort, (a: T, b: T) => number> = {
    newest: (a, b) => b.addedAt - a.addedAt,
    title: (a, b) => a.track.title.localeCompare(b.track.title),
    size: (a, b) => b.bytes - a.bytes,
  };
  return [...list].sort(cmp[by]);
}

/** A download matches when the search is part of its title, artist or album. */
export function matchesDownload(
  e: {
    track: {
      title: string;
      artists: { name: string }[];
      album?: { title: string };
    };
  },
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    e.track.title,
    e.track.album?.title,
    ...e.track.artists.map((a) => a.name),
  ].some((x) => x?.toLowerCase().includes(q));
}

// Songs Pawse already has, so an import only searches for what's new: the library itself, and
// every match an earlier import made (kept on the device).
import type { Track } from "@pawse/music-core";

import { useLibrary } from "../library";
import { strip } from "../library-model";
import { kv } from "../storage";
import type { ImportItem } from "./formats";
import { normArtist, normTitle } from "./score";

const KEY = "pawse.import-matches.v1";
const KEEP = 5000;

export const itemKey = (title: string, artist = "") =>
  `${normTitle(title)}|${normArtist(artist)}`;

function saved(): Record<string, Track> {
  try {
    return JSON.parse((kv.getItem(KEY) as string | null) ?? "{}");
  } catch {
    return {};
  }
}

/** Looks an import row up among songs already here; undefined means it needs a search. */
export function knownSongs(): (item: ImportItem) => Track | undefined {
  const s = useLibrary.getState();
  const byId = new Map<string, Track>();
  const byName = new Map<string, Track>();
  const add = (t: Track) => {
    if (t.source !== "youtube") return;
    byId.set(t.id, t);
    const k = itemKey(t.title, t.artists[0]?.name);
    if (!byName.has(k)) byName.set(k, t);
  };
  s.liked.forEach(add);
  s.playlists.forEach((p) => p.tracks.forEach(add));
  s.history.forEach((h) => add(h.track));
  const earlier = saved();
  return (item) => {
    if (item.videoId) return byId.get(item.videoId);
    const k = itemKey(item.title, item.artist);
    const t = byName.get(k) ?? earlier[k];
    return t && strip(t);
  };
}

/** Remembers sure matches so the next import of the same songs needs no search. */
export function rememberMatches(pairs: [ImportItem, Track][]): void {
  if (!pairs.length) return;
  const all = saved();
  for (const [item, t] of pairs)
    if (!item.videoId)
      all[itemKey(item.title, item.artist)] = {
        id: t.id,
        source: t.source,
        title: t.title,
        artists: t.artists,
        ...(t.album ? { album: t.album } : {}),
        ...(t.durationSec ? { durationSec: t.durationSec } : {}),
        thumbnails: t.thumbnails.slice(-1),
      };
  const keys = Object.keys(all);
  // Oldest first by insertion; the newest KEEP stay.
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[k];
  kv.setItem(KEY, JSON.stringify(all));
}

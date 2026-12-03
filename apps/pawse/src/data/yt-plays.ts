// Plays from the account's other devices (Pawse on the desktop, YouTube Music itself), read from
// YouTube Music history: what rose to the top since the last look, minus what this device played.
// History keeps no times or lengths, so each counts as a whole song spread over the time between looks.
import { bestThumbnail } from "@pawse/music-core";

import { ytAccount } from "./clients";
import { playedSince } from "./history-diff";
import { addPlays, allPlays } from "./journal";
import type { JournalPlay } from "./journal-types";
import { useLibrary } from "./library";
import { kv } from "./storage";

const KEY = "pawse.yt-plays.v1";
const EVERY_MS = 15 * 60_000;
const KEEP = 200;
// Talks and long mixes are not songs.
const MAX_SONG_SEC = 15 * 60;
const GUESS_SEC = 210;
// This device's plays reach history a little after they start.
const SLACK_MS = 10 * 60_000;

type Seen = { ids: string[]; at: number };

let busy = false;

/** Adds plays made elsewhere on the account to the journal; quietly does nothing signed out or paused. */
export async function syncOtherDevicePlays(force = false): Promise<number> {
  const s = useLibrary.getState().settings;
  if (!s.cookies || !s.reportPlays || s.incognito || s.pauseHistory || busy)
    return 0;
  let seen: Seen | null = null;
  try {
    seen = JSON.parse(kv.getItem(KEY) as string) as Seen | null;
  } catch {}
  if (!force && seen && Date.now() - seen.at < EVERY_MS) return 0;
  busy = true;
  try {
    const tracks = (await ytAccount.history()).flatMap((p) => p.tracks);
    const now = Date.now();
    const ids = tracks.map((t) => t.id);
    let added = 0;
    if (seen) {
      const fresh = playedSince(ids, seen.ids);
      const mine = new Set(
        (await allPlays(seen.at - SLACK_MS))
          .filter((p) => p.origin === "pawse")
          .map((p) => p.trackId),
      );
      const others = fresh
        .map((i) => tracks[i])
        .filter(
          (t) =>
            !mine.has(t.id) && (t.durationSec ?? GUESS_SEC) <= MAX_SONG_SEC,
        );
      const span = now - seen.at;
      const plays = others.map((t, n): JournalPlay => {
        const art = bestThumbnail(t.thumbnails, 120);
        const sec = t.durationSec ?? GUESS_SEC;
        return {
          trackId: t.id,
          source: "youtube",
          title: t.title,
          artists: t.artists.map((a) => a.name),
          ...(t.album ? { album: t.album.title, albumId: t.album.id } : {}),
          durationSec: sec,
          ...(art ? { art } : {}),
          // Newest first, evenly between the two looks.
          startedAt: Math.round(now - ((n + 1) * span) / (others.length + 1)),
          listenedMs: sec * 1000,
          ended: "finished",
          origin: "ytm-history",
        };
      });
      added = await addPlays(plays);
    }
    kv.setItem(KEY, JSON.stringify({ ids: ids.slice(0, KEEP), at: now }));
    return added;
  } catch {
    return 0;
  } finally {
    busy = false;
  }
}

import type {
  AlbumSummary,
  ArtistRef,
  ArtistSummary,
  AudioQuality,
  PlaylistSummary,
  Track,
} from "@pawse/music-core";

import { DEFAULT_EQ, type EqSetting } from "../lib/audio-fx/eq";

// Library types, defaults and pure helpers; the store lives in library.ts.
export const GROUP_BYS = ["mood", "era", "language"] as const;
export type GroupBy = (typeof GROUP_BYS)[number];

/** A playlist made from one group of a sorted list; songs that join or leave the source follow. */
export type SortedFrom = {
  /** "liked" or the id of a Pawse playlist. */
  sourceId: string;
  by: GroupBy;
  group: string;
};

export type LocalPlaylist = {
  id: string;
  title: string;
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
  /** YouTube playlist this was imported from. */
  sourceId?: string;
  /** When each song joined, by track id (older playlists: list order). */
  added?: Record<string, number>;
  sortedFrom?: SortedFrom;
  /** Its private copy on the YouTube account, kept in step by account.ts. */
  ytId?: string;
  /** Title and YouTube song ids as YouTube last had them, so only changes are sent. */
  ytSent?: { title: string; ids: string[]; at: number; count?: number };
  /** Songs YouTube refused to add, left out so they don't hold back the rest. */
  ytSkipped?: string[];
};
export type Play = { track: Track; at: number };
export type CatColor = "orange" | "black" | "white" | "grey";

export type Settings = {
  /** Which copy of a song to play: JioSaavn 320 when certain, else Opus, else AAC ("best"), or only that format. */
  audioFormat: "best" | "opus" | "aac" | "saavn";
  /** iPhone: repackage YouTube's Opus on the phone (no re-encoding) for the songs coming up next. */
  opusIphone: boolean;
  normalize: boolean;
  reportPlays: boolean;
  /** Mirror likes to YouTube Music when signed in. */
  syncLikes: boolean;
  /** Signed-in Google cookies for music.youtube.com; null when signed out. */
  cookies: string | null;
  accountName: string | null;
  // Playback
  /** Streaming quality on Wi-Fi (and when the network type is unknown); "auto" follows the connection. */
  quality: AudioQuality | "auto";
  /** Streaming quality on mobile data; Low there also turns on data saving. */
  qualityCellular: AudioQuality | "auto";
  /** Set once older quality settings have been moved to Automatic. */
  qualityV2: boolean;
  /** Set once the old India/English defaults have moved to Automatic. */
  localeV2: boolean;
  defaultsV3: boolean;
  /** Set once everyone who never picked another cat has moved to the dancing cat. */
  catKindV2: boolean;
  /** The lighter motion defaults were applied once on a slow phone. */
  lightMotion?: boolean;
  radioContinue: boolean;
  /** Also add similar songs after a playlist or album ends. */
  listsContinue: boolean;
  resume: boolean;
  /** Read when the player starts; a change applies on the next launch. */
  pauseOnDisconnect: boolean;
  /** Play again once a call, video or other app's audio ends, if Pawse was playing before. */
  resumeAfterInterruption: boolean;
  /** Sleep timer fade-out, seconds. */
  sleepFade: number;
  /** Seconds each song fades out at its end (the next fades in); 0 is off. */
  crossfade: number;
  /** Songs from one album play straight into each other, with no crossfade between them. */
  gapless: boolean;
  eq: EqSetting;
  crossfeed: boolean;
  trimSilence: boolean;
  visualiser: boolean;
  // Downloads
  downloadQuality: AudioQuality;
  wifiOnly: boolean;
  autoDownloadLiked: boolean;
  autoDownloadPlaylists: boolean;
  cacheLimitMb: number;
  /** Keep songs you finish on the phone (up to cacheLimitMb) so they play offline. */
  autoCache: boolean;
  // Lyrics
  lyricsLine: boolean;
  lyricsSize: "s" | "m" | "l";
  // Appearance
  accentMode: "artwork" | "fixed";
  accentColor: string;
  amoled: boolean;
  npBackground: "field" | "blur" | "black";
  reduceMotion: boolean;
  // Cat
  catName: string;
  catWire: boolean;
  pawseIsland: boolean;
  catColor: CatColor;
  catKind: "mochi" | "lottie" | "kitten";
  mochiHat: string;
  mochiCups: string;
  mochiIdle: string;
  mochiUnlocked: string[];
  /** Daily video limit in minutes; 0 is off. */
  mindfulLimit: number;
  // Content
  /** YouTube `gl`. */
  region: string;
  /** YouTube `hl`. */
  language: string;
  explicitFilter: boolean;
  /** Track ids hidden from Home, newest first. */
  hiddenFromHome: string[];
  /** Track ids taken out of Top 50, On repeat and the other lists built from listening; plays and stats stay. */
  hiddenFromSmart: string[];
  // Privacy
  pauseHistory: boolean;
  /** Nothing played, watched or searched is kept or sent to YouTube's history. */
  incognito: boolean;
  // Android
  androidPill: boolean;
  /** Pill offset from its default spot, dp. */
  androidPillOffset: number;
  // Videos
  /** YouTube videos in Home, Search and the player. */
  videos: boolean;
  /** Home's sections in order, each on or off; null for the default. */
  homeSections: { id: string; on: boolean }[] | null;
  /** "auto", or the tallest height to play by default. */
  videoPreferred: "auto" | number;
  /** Offer 1440p and 4K (AV1) in the player; for phones that decode AV1 in hardware. */
  videoHigher: boolean;
  /** The Song and Video switch at the top of the player. */
  videoInPlayer: boolean;
  /** The player shows the song's video (Video side of the switch). */
  npVideo: boolean;
  /** The watch page without comments, counts or Up next. */
  videoCalm: boolean;
  /** Start the next video when one ends. */
  videoAutoplay: boolean;
  /** SponsorBlock: jump over the non-music parts of music videos. */
  skipNonMusic: boolean;
  /** SponsorBlock: jump over sponsor reads and plugs in videos. */
  skipSponsors: boolean;
  /** DeArrow's community titles and thumbnails instead of clickbait. */
  dearrow: boolean;
  /** Return YouTube Dislike's estimate on the video page. */
  showDislikes: boolean;
  blockedChannels: { id: string; name: string }[];
  /** Videos with any of these in the title are hidden. */
  blockedWords: string[];
  // Onboarding
  onboarded: boolean;
  seedArtists: ArtistSummary[];
  seedLanguages: string[];
};

export const DEFAULT_SETTINGS: Settings = {
  audioFormat: "best",
  opusIphone: true,
  normalize: true,
  reportPlays: true,
  syncLikes: true,
  cookies: null,
  accountName: null,
  quality: "auto",
  qualityCellular: "auto",
  qualityV2: true,
  localeV2: true,
  defaultsV3: true,
  catKindV2: true,
  radioContinue: true,
  listsContinue: false,
  resume: true,
  pauseOnDisconnect: true,
  resumeAfterInterruption: true,
  sleepFade: 10,
  crossfade: 0,
  gapless: true,
  eq: DEFAULT_EQ,
  crossfeed: false,
  trimSilence: true,
  visualiser: false,
  downloadQuality: "high",
  wifiOnly: false,
  autoDownloadLiked: false,
  autoDownloadPlaylists: false,
  cacheLimitMb: 500,
  autoCache: true,
  lyricsLine: true,
  lyricsSize: "m",
  accentMode: "artwork",
  accentColor: "#FF7A45",
  amoled: false,
  npBackground: "field",
  reduceMotion: false,
  catName: "Mochi",
  catWire: true,
  pawseIsland: false,
  catColor: "orange",
  catKind: "lottie",
  mochiHat: "none",
  mochiCups: "artwork",
  mochiIdle: "sleep",
  mochiUnlocked: [],
  mindfulLimit: 0,
  region: "auto",
  language: "auto",
  explicitFilter: false,
  hiddenFromHome: [],
  hiddenFromSmart: [],
  pauseHistory: false,
  incognito: false,
  androidPill: false,
  androidPillOffset: 0,
  videos: true,
  homeSections: null,
  videoPreferred: "auto",
  videoHigher: false,
  videoInPlayer: true,
  npVideo: false,
  videoCalm: false,
  videoAutoplay: false,
  skipNonMusic: true,
  skipSponsors: true,
  dearrow: true,
  showDislikes: true,
  blockedChannels: [],
  blockedWords: [],
  onboarded: false,
  seedArtists: [],
  seedLanguages: [],
};

export type LibraryData = {
  liked: Track[];
  playlists: LocalPlaylist[];
  history: Play[];
  settings: Settings;
  recentSearches: string[];
  savedAlbums: AlbumSummary[];
  followedArtists: ArtistSummary[];
  /** The account's YouTube Music playlists, from the last sync. */
  ytPlaylists: PlaylistSummary[];
  /** Liked ids YouTube reported at the last sync, so remote unlikes can be told from local-only likes. */
  likedRemoteIds: string[];
  /** The stored Liked order was set to YouTube's once, after older versions had shuffled it. */
  likedOrderReset?: boolean;
  syncedAt: number;
  /** Thumbs-down songs, newest first; kept out of radio, autoplay and recommendations. */
  disliked: Track[];
};

export const HISTORY_MAX = 1000;
export const DISLIKED_MAX = 2000;
export const strip = (t: Track): Track => ({ ...t, setVideoId: undefined });

/** Puts removed songs back at the positions they had, skipping any already in the list. */
export function reinsertTracks(
  list: Track[],
  items: { track: Track; at: number }[],
): Track[] {
  const have = new Set(list.map((t) => t.id));
  const next = [...list];
  // Lowest position first, so each insert lands where the list had it before the removal.
  for (const { track, at } of [...items].sort((a, b) => a.at - b.at)) {
    if (have.has(track.id)) continue;
    have.add(track.id);
    next.splice(Math.min(at, next.length), 0, track);
  }
  return next;
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, x);
  return next;
}

export type PlaylistSort = "title" | "artist" | "added" | "plays";

const songNorm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[([].*?[)\]]/g, " ")
    .replace(/\s(feat|ft)\.?\s.*$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const songOf = (t: Track) =>
  `${songNorm(t.title)}|${songNorm(t.artists[0]?.name ?? "")}`;

/** Drops repeats: the same id, or the same song from another upload (title and main artist, length within 3 s). */
export function dedupeTracks(tracks: Track[]): Track[] {
  const ids = new Set<string>();
  const songs = new Map<string, number | undefined>();
  return tracks.filter((t) => {
    if (ids.has(t.id)) return false;
    const key = songOf(t);
    if (songs.has(key)) {
      const d = songs.get(key);
      if (!d || !t.durationSec || Math.abs(d - t.durationSec) <= 3)
        return false;
    }
    ids.add(t.id);
    songs.set(key, t.durationSec);
    return true;
  });
}

/** Join times for a playlist, filling in list order for songs added before Pawse kept them. */
export function addedTimes(p: LocalPlaylist): Record<string, number> {
  const out: Record<string, number> = {};
  p.tracks.forEach((t, i) => (out[t.id] = p.added?.[t.id] ?? p.createdAt + i));
  return out;
}

const byText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/** A playlist's songs in a new order; ties keep their current order. */
export function sortTracks(
  tracks: Track[],
  by: PlaylistSort,
  added: Record<string, number>,
  plays: Map<string, number>,
): Track[] {
  const at = new Map(tracks.map((t, i) => [t.id, i]));
  const cmp: Record<PlaylistSort, (a: Track, b: Track) => number> = {
    title: (a, b) => byText(a.title, b.title),
    artist: (a, b) =>
      byText(a.artists[0]?.name ?? "", b.artists[0]?.name ?? "") ||
      byText(a.title, b.title),
    added: (a, b) => (added[b.id] ?? 0) - (added[a.id] ?? 0),
    plays: (a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0),
  };
  return [...tracks].sort(
    (a, b) => cmp[by](a, b) || at.get(a.id)! - at.get(b.id)!,
  );
}

const MAX_REMOTE_UNLIKES = 10;

/**
 * Keeps the order likes were made in: songs YouTube has that this phone has not seen go on top (they were liked
 * elsewhere), then the local list as it is. Likes YouTube had at the last sync but no longer has are dropped.
 */
export function mergeLikes(
  local: Track[],
  remote: Track[],
  previousRemoteIds: string[],
  /** Once, to repair a list older versions shuffled: likes made here only, then YouTube's order. */
  adoptRemoteOrder = false,
): Track[] {
  const remoteIds = new Set(remote.map((t) => t.id));
  const wasRemote = new Set(previousRemoteIds);
  const have = new Set(local.map((t) => t.id));
  const unliked = local.filter(
    (t) => !remoteIds.has(t.id) && wasRemote.has(t.id),
  ).length;
  // A few unlikes on YouTube are real; many at once is a short or broken list, and dropping them lost likes.
  const trust = unliked <= MAX_REMOTE_UNLIKES;
  const kept = local.filter(
    (t) => remoteIds.has(t.id) || !trust || !wasRemote.has(t.id),
  );
  if (adoptRemoteOrder) {
    const byId = new Map(local.map((t) => [t.id, t]));
    return [
      ...kept.filter((t) => !remoteIds.has(t.id)),
      ...remote.map((t) => byId.get(t.id) ?? strip(t)),
    ];
  }
  const fresh = remote.filter((t) => !have.has(t.id)).map(strip);
  return [...fresh, ...kept];
}

const DAY = 86400_000;

/** Most played tracks in the last `days`, for the library summary. */
export function topTracks(history: Play[], days: number, n = 20) {
  return listeningStats(history, Date.now() - days * DAY, Date.now(), n)
    .topSongs;
}

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export type HistoryDay = {
  /** Local midnight, epoch ms; also a stable key. */
  date: number;
  plays: Play[];
};

/** History grouped by local day, newest first; a Play's `at` is its id for removeFromHistory. */
export function historyByDay(history: Play[]): HistoryDay[] {
  const out: HistoryDay[] = [];
  for (const p of history) {
    const date = startOfDay(p.at);
    const last = out[out.length - 1];
    if (last?.date === date) last.plays.push(p);
    else out.push({ date, plays: [p] });
  }
  return out;
}

export type TrackStat = {
  track: Track;
  plays: number;
  minutes: number;
  last: number;
};
export type ArtistStat = {
  artist: ArtistRef;
  plays: number;
  minutes: number;
  /** The artist's most played track, for art. */
  track: Track;
};
export type ListeningStats = {
  topSongs: TrackStat[];
  topArtists: ArtistStat[];
  minutes: number;
  plays: number;
};

// A play counts its full duration (3.5 min when unknown); history only records plays past 30 s.
const playMinutes = (t: Track) => (t.durationSec ?? 210) / 60;
const artistKey = (a: ArtistRef) => a.id ?? a.name.toLowerCase();

/** Top songs, top artists, minutes and play count for plays in [since, until). History is newest first. */
export function listeningStats(
  history: Play[],
  since: number,
  until = Date.now(),
  n = 10,
): ListeningStats {
  const songs = new Map<string, TrackStat>();
  const artists = new Map<string, ArtistStat>();
  let minutes = 0;
  let plays = 0;
  for (const p of history) {
    if (p.at >= until) continue;
    if (p.at < since) break;
    const m = playMinutes(p.track);
    minutes += m;
    plays++;
    const s = songs.get(p.track.id);
    if (s) {
      s.plays++;
      s.minutes += m;
    } else
      songs.set(p.track.id, {
        track: p.track,
        plays: 1,
        minutes: m,
        last: p.at,
      });
    const a = p.track.artists[0];
    if (!a) continue;
    const st = artists.get(artistKey(a));
    if (st) {
      st.plays++;
      st.minutes += m;
      if (!st.artist.id && a.id) st.artist = a;
    } else
      artists.set(artistKey(a), {
        artist: a,
        plays: 1,
        minutes: m,
        track: p.track,
      });
  }
  const best = new Map<string, number>();
  for (const s of songs.values()) {
    const a = s.track.artists[0];
    const st = a && artists.get(artistKey(a));
    if (st && s.plays > (best.get(artistKey(a)) ?? 0)) {
      best.set(artistKey(a), s.plays);
      st.track = s.track;
    }
  }
  return {
    topSongs: [...songs.values()]
      .sort((a, b) => b.plays - a.plays || b.last - a.last)
      .slice(0, n),
    topArtists: [...artists.values()]
      .sort((a, b) => b.plays - a.plays || b.minutes - a.minutes)
      .slice(0, n),
    minutes: Math.round(minutes),
    plays,
  };
}

/** Stats for the last `days` days (7 = "Your week"). */
export const statsForDays = (history: Play[], days: number, n = 10) =>
  listeningStats(history, Date.now() - days * DAY, Date.now(), n);

const PLAYLIST_ID = /^(VL)?((PL|OLAK5uy_|RDCLAK|UU|FL|LL|LM)[\w-]*)$/;

/** Playlist id from a music.youtube.com / youtube.com link, `list=`, a browse VL id or a bare id. */
export function parsePlaylistId(input: string): string | undefined {
  const s = input.trim();
  const list = s.match(/[?&#]list=([\w-]+)/)?.[1];
  if (list) return list;
  const browse = s.match(/\/browse\/(VL[\w-]+)/)?.[1];
  if (browse) return browse.slice(2);
  const bare = s.replace(/^list=/, "");
  const m = bare.match(PLAYLIST_ID);
  if (m) return m[2];
  return /^[\w-]{12,}$/.test(bare) ? bare.replace(/^VL/, "") : undefined;
}

// Older builds had High/Normal/Low per network plus a data saver switch: move to Automatic once,
// keeping an explicit Low (or the old switch) on mobile data.
export function migrateQuality(
  s: Settings,
  saved?: Partial<Settings>,
): Settings {
  if (!saved || saved.qualityV2) return s;
  const old = saved as Partial<Settings> & { dataSaver?: boolean };
  const { dataSaver: _, ...rest } = s as Settings & { dataSaver?: boolean };
  return {
    ...rest,
    quality: old.quality === "saver" ? "saver" : "auto",
    downloadQuality: s.downloadQuality === "saver" ? "saver" : "high",
    qualityCellular: old.dataSaver ? "saver" : "auto",
    qualityV2: true,
  };
}

// "Highest quality source" (on: JioSaavn 320 when certain, else YouTube) became the Audio format choice. Off meant
// YouTube only, which Opus is the best of.
export function migrateAudioFormat(
  s: Settings,
  saved?: Partial<Settings>,
): Settings {
  const old = saved as
    (Partial<Settings> & { bestSource?: boolean }) | undefined;
  const { bestSource: _, ...rest } = s as Settings & { bestSource?: boolean };
  if (!old || old.audioFormat) return rest;
  return { ...rest, audioFormat: old.bestSource === false ? "opus" : "best" };
}

// Region and language used to default to India and English; follow the phone instead, once.
export function migrateLocale(
  s: Settings,
  saved?: Partial<Settings>,
): Settings {
  if (!saved || saved.localeV2) return s;
  return {
    ...s,
    region: !saved.region || saved.region === "IN" ? "auto" : saved.region,
    language:
      !saved.language || saved.language === "en" ? "auto" : saved.language,
    localeV2: true,
  };
}

// Show dislikes and Skip silence turned out to be what most people want: switch them on once.
export function migrateDefaults(
  s: Settings,
  saved?: Partial<Settings>,
): Settings {
  if (!saved || saved.defaultsV3) return s;
  return { ...s, showDislikes: true, trimSilence: true, defaultsV3: true };
}

// Older builds saved Mochi for everyone, so a saved Mochi can't be told from a pick. The dancing cat is the default now: move those once, and leave a pixel kitten alone.
export function migrateCatKind(
  s: Settings,
  saved?: Partial<Settings>,
): Settings {
  if (!saved || saved.catKindV2) return s;
  return {
    ...s,
    catKind: saved.catKind === "kitten" ? "kitten" : "lottie",
    catKindV2: true,
  };
}

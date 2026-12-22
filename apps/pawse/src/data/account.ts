import type { PlaylistPrivacy } from "@pawse/innertube";
import type { ArtistSummary, PlaylistSummary, Track } from "@pawse/music-core";
import { desktop } from "../lib/desktop";
import { logEvent } from "../lib/diagnostics";
import { refreshResources } from "../lib/use-resource";
import { yt, ytAccount } from "./clients";
import { onDislike, onLike, useLibrary } from "./library";
import {
  addedTimes,
  listeningStats,
  type LocalPlaylist,
  parsePlaylistId,
  strip,
} from "./library-model";
import { kv } from "./storage";

const MAX_PAGES = 50;
// Every 6 to 9 hours, so syncs never land on a fixed clock.
const SYNC_EVERY_MS = (6 + Math.random() * 3) * 3600_000;
// The playlist list and the newest likes are two requests, so they follow YouTube more closely: on opening Library or the app, at most every 10 min.
const PLAYLISTS_EVERY_MS = 10 * 60_000;
// A pull-to-refresh within this long of the last one reuses it.
const PULL_GAP_MS = 30_000;
const PAGE_GAP_MS = 400;
// Likes and follows reach YouTube 2.5 to 4.5 s apart, 40 an hour at most; the rest wait their turn.
const WRITE_GAP_MS = 2500;
const WRITE_JITTER_MS = 2000;
const WRITES_PER_HOUR = 40;
// A like YouTube did not take (resting after pushback, offline) is sent again after the rest ends, then once more.
const RETRY_AFTER_MS = [35 * 60_000, 2 * 3600_000];
const MIX_TTL_MS = 86400_000;
const MIX_KEY = "pawse.mixes.v1";
// Liked music and episodes are not real library playlists.
const SKIP_PLAYLISTS = new Set(["LM", "SE"]);

const signedIn = () => !!useLibrary.getState().settings.cookies;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bareId = (id: string) => (id.startsWith("VL") ? id.slice(2) : id);

/** Every page of a playlist (LM = liked songs), one request at a time. */
async function allTracks(
  id: string,
): Promise<{ title: string; tracks: Track[] }> {
  const first =
    id === "LM" ? await ytAccount.likedSongs() : await ytAccount.playlist(id);
  const tracks = [...first.tracks];
  let cont = first.continuation;
  for (let i = 0; cont && i < MAX_PAGES; i++) {
    await sleep(PAGE_GAP_MS);
    const page = await ytAccount.playlistMore(cont);
    tracks.push(...page.tracks);
    cont = page.continuation;
  }
  const seen = new Set<string>();
  return {
    title: first.title,
    tracks: tracks.filter((t) => !seen.has(t.id) && !!seen.add(t.id)),
  };
}

let syncing: Promise<{ liked: number; playlists: number }> | undefined;
let listing: Promise<void> | undefined;
let playlistsAt = 0;

/** Pulls YouTube Music liked songs and library playlists into the store; no-op when signed out. */
export function syncYouTubeLibrary(): Promise<{
  liked: number;
  playlists: number;
}> {
  if (!signedIn()) return Promise.resolve({ liked: 0, playlists: 0 });
  syncing ??= (async () => {
    const liked = (await allTracks("LM")).tracks;
    await sleep(PAGE_GAP_MS);
    const playlists = await ytAccount.libraryPlaylists();
    useLibrary.getState().applyRemote({ liked });
    dropOwnCopies();
    takeRemotePlaylists(playlists);
    pushMissingLikes();
    playlistsAt = Date.now();
    return { liked: liked.length, playlists: playlists.length };
  })().finally(() => {
    syncing = undefined;
  });
  return syncing;
}

/** Re-reads the account's playlist list and newest likes (two requests), so changes from other devices show up. */
function refreshYouTubePlaylists(): Promise<void> {
  // Counted from the attempt, so a refused request isn't retried on every visit.
  playlistsAt = Date.now();
  listing ??= ytAccount
    .libraryPlaylists()
    .then(takeRemotePlaylists)
    .then(() => sleep(PAGE_GAP_MS))
    .then(pullNewLikes)
    .then(pushMissingLikes)
    .finally(() => {
      listing = undefined;
    });
  return listing;
}

/** Full sync when the last is over 6 hours old, else the playlist list when it is over 10 min old; Library calls this on focus. */
export async function maybeSyncLibrary(): Promise<boolean> {
  if (!signedIn() || syncing || listing) return false;
  const now = Date.now();
  if (now - useLibrary.getState().syncedAt >= SYNC_EVERY_MS)
    await syncYouTubeLibrary();
  else if (now - playlistsAt >= PLAYLISTS_EVERY_MS)
    await refreshYouTubePlaylists();
  else return false;
  return true;
}

/** Pull-to-refresh on Library: likes and playlists now, unless that just happened. */
export async function refreshLibrary(): Promise<void> {
  if (!signedIn()) return;
  if (syncing) return void (await syncing);
  if (Date.now() - useLibrary.getState().syncedAt < PULL_GAP_MS) return;
  await syncYouTubeLibrary();
}

/** Creates a local playlist for a YouTube playlist, or refreshes the one imported before; returns its id. */
function upsertSourcePlaylist(
  sourceId: string,
  title: string,
  tracks: Track[],
): string {
  const all = useLibrary.getState().playlists;
  const ids = new Set(tracks.map((t) => t.id));
  const same = (p: LocalPlaylist) =>
    p.title.trim().toLowerCase() === title.trim().toLowerCase() &&
    p.tracks.filter((t) => ids.has(t.id)).length >=
      Math.min(p.tracks.length, ids.size) * 0.6;
  // One Pawse made on YouTube, or the same name with mostly the same songs, is the same playlist.
  const mine = all.find((p) => p.ytId === sourceId) ?? all.find(same);
  if (mine && mine.sourceId !== sourceId) {
    const have = new Set(mine.tracks.map((t) => t.id));
    const fresh = tracks.filter((t) => !have.has(t.id)).map(strip);
    if (fresh.length)
      useLibrary.setState((s) => ({
        playlists: s.playlists.map((p) =>
          p.id === mine.id
            ? { ...p, tracks: [...p.tracks, ...fresh], updatedAt: Date.now() }
            : p,
        ),
      }));
    return mine.id;
  }
  const existing = all.find((p) => p.sourceId === sourceId);
  if (existing) {
    useLibrary.setState((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === existing.id
          ? { ...p, title, tracks: tracks.map(strip), updatedAt: Date.now() }
          : p,
      ),
    }));
    return existing.id;
  }
  const localId = useLibrary.getState().createPlaylist(title, tracks);
  useLibrary.setState((s) => ({
    playlists: s.playlists.map((p) =>
      p.id === localId ? { ...p, sourceId } : p,
    ),
  }));
  return localId;
}

/** Removes playlists imported from YouTube that are only copies of ones Pawse put there; extra songs move to the original. */
export function dropOwnCopies(): number {
  const all = useLibrary.getState().playlists;
  const original = new Map(
    all.flatMap((p) => (p.ytId ? [[p.ytId, p] as const] : [])),
  );
  const copies = all.filter(
    (p) => p.sourceId && !p.ytId && original.has(p.sourceId),
  );
  if (!copies.length) return 0;
  const gone = new Set(copies.map((p) => p.id));
  useLibrary.setState((s) => ({
    playlists: s.playlists
      .filter((p) => !gone.has(p.id))
      .map((p) => {
        const from = copies.filter((c) => c.sourceId === p.ytId);
        if (!from.length) return p;
        const have = new Set(p.tracks.map((t) => t.id));
        const extra = from
          .flatMap((c) => c.tracks)
          .filter((t) => !have.has(t.id) && !!have.add(t.id));
        return extra.length
          ? { ...p, tracks: [...p.tracks, ...extra], updatedAt: Date.now() }
          : p;
      }),
  }));
  return copies.length;
}

/** Every song of a YouTube playlist, for combining it with others. */
export async function playlistTracks(id: string): Promise<Track[]> {
  return (await allTracks(bareId(id))).tracks;
}

/** Copies every page of a YouTube playlist into a local playlist (refreshing an earlier import); returns its id. */
export async function importPlaylist(urlOrId: string): Promise<string> {
  const id = parsePlaylistId(urlOrId);
  if (!id) throw new Error("Not a playlist link");
  const { title, tracks } = await allTracks(id);
  if (!tracks.length) throw new Error("Playlist is empty");
  return upsertSourcePlaylist(id, title || "Imported", tracks);
}

/** Copies the account's liked songs and library playlists into Pawse's own library, so they stay after sign-out. */
export async function importFromYouTubeAccount(
  onProgress?: (label: string) => void,
): Promise<{ liked: number; playlists: number }> {
  if (!signedIn()) throw new Error("Sign in to YouTube Music first");
  onProgress?.("Liked songs");
  const liked = (await allTracks("LM")).tracks;
  onProgress?.(`Liked songs ${liked.length}`);
  useLibrary.setState((s) => {
    const have = new Set(s.liked.map((t) => t.id));
    return {
      liked: [...s.liked, ...liked.filter((t) => !have.has(t.id)).map(strip)],
    };
  });
  await sleep(PAGE_GAP_MS);
  // Playlists Pawse made on YouTube are already here; copying them back made duplicates.
  const ours = new Set(
    useLibrary.getState().playlists.flatMap((p) => (p.ytId ? [p.ytId] : [])),
  );
  const lists = (await ytAccount.libraryPlaylists()).filter(
    (p) => !SKIP_PLAYLISTS.has(bareId(p.id)) && !ours.has(bareId(p.id)),
  );
  let playlists = 0;
  for (const [i, p] of lists.entries()) {
    onProgress?.(`Playlist ${i + 1} of ${lists.length}`);
    await sleep(PAGE_GAP_MS);
    try {
      const id = bareId(p.id);
      const { title, tracks } = await allTracks(id);
      if (!tracks.length) continue;
      upsertSourcePlaylist(id, title || p.title || "Imported", tracks);
      playlists++;
    } catch {
      // One unreadable playlist never stops the rest.
    }
  }
  return { liked: liked.length, playlists };
}

export type DailyMix = { artist: ArtistSummary; playlistId: string };
type MixCache = Record<
  string,
  { at: number; artist: ArtistSummary; playlistId?: string }
>;

/** Up to 6 artist radios from your top artists of the last 30 days, then onboarding seeds. */
export async function dailyMixes(): Promise<DailyMix[]> {
  const { history, settings } = useLibrary.getState();
  const top = listeningStats(
    history,
    Date.now() - 30 * 86400_000,
    Date.now(),
    20,
  )
    .topArtists.map((a) => a.artist)
    .filter((a): a is { id: string; name: string } => !!a.id);
  const ids = [
    ...new Set([
      ...top.map((a) => a.id),
      ...settings.seedArtists.map((a) => a.id),
    ]),
  ].slice(0, 6);
  let cache: MixCache = {};
  try {
    cache = JSON.parse((await kv.get(MIX_KEY)) ?? "{}") as MixCache;
  } catch {
    cache = {};
  }
  const now = Date.now();
  const rows = await Promise.allSettled(
    ids.map(async (id) => {
      const hit = cache[id];
      if (hit && now - hit.at < MIX_TTL_MS) return hit;
      const a = await yt.artist(id);
      const entry = {
        at: now,
        artist: {
          id,
          name: a.name,
          subtitle: a.subtitle,
          thumbnails: a.thumbnails,
        },
        playlistId: a.radioPlaylistId,
      };
      cache[id] = entry;
      return entry;
    }),
  );
  void kv.set(MIX_KEY, JSON.stringify(cache)).catch(() => {});
  return rows.flatMap((r) =>
    r.status === "fulfilled" && r.value.playlistId
      ? [{ artist: r.value.artist, playlistId: r.value.playlistId }]
      : [],
  );
}

// Likes, dislikes and follows mirror to YouTube one at a time; the latest change per song or artist wins.
type Rating = "like" | "dislike" | "none";
const pendingWrites = new Map<string, () => Promise<unknown>>();
const recentWrites: number[] = [];
// The newest request per key; a retry that lost to a later like or unlike drops itself.
const latest = new Map<string, symbol>();
let writing = false;
let toldAboutFailure = false;
let notify: (text: string) => void = () => {};

async function drainWrites(): Promise<void> {
  if (writing) return;
  writing = true;
  try {
    for (let next = pendingWrites.entries().next(); !next.done;) {
      const hourAgo = Date.now() - 3600_000;
      while (recentWrites.length && recentWrites[0] < hourAgo)
        recentWrites.shift();
      if (recentWrites.length >= WRITES_PER_HOUR) {
        await sleep(recentWrites[0] - hourAgo + 1000);
        continue;
      }
      const [key, write] = next.value;
      pendingWrites.delete(key);
      recentWrites.push(Date.now());
      // Retried quietly, so the log is the only place a change YouTube keeps refusing shows up.
      await write().catch((e: Error) =>
        logEvent("account-write-failed", `${key}: ${e?.message ?? e}`),
      );
      await sleep(WRITE_GAP_MS + Math.random() * WRITE_JITTER_MS);
      next = pendingWrites.entries().next();
    }
  } finally {
    writing = false;
  }
}

function queueWrite(
  key: string,
  write: () => Promise<unknown>,
  retry = false,
): void {
  const token = Symbol(key);
  latest.set(key, token);
  const send = !retry
    ? write
    : async () => {
        try {
          await write();
          if (latest.get(key) === token) latest.delete(key);
        } catch (e) {
          retryLater(key, token, write, 0);
          throw e;
        }
      };
  pendingWrites.delete(key);
  pendingWrites.set(key, send);
  void drainWrites();
}

function retryLater(
  key: string,
  token: symbol,
  write: () => Promise<unknown>,
  attempt: number,
): void {
  // Background catch-up (old likes going up after a restore) retries quietly; only your own taps get a note.
  if (attempt === 0 && !toldAboutFailure && !key.startsWith("backfill-")) {
    toldAboutFailure = true;
    notify("YouTube didn't take that change yet. Pawse will try again.");
  }
  const wait = RETRY_AFTER_MS[attempt];
  if (wait === undefined) return;
  setTimeout(() => {
    if (latest.get(key) !== token) return;
    pendingWrites.set(key, async () => {
      try {
        await write();
        if (latest.get(key) === token) latest.delete(key);
      } catch (e) {
        retryLater(key, token, write, attempt + 1);
        throw e;
      }
    });
    void drainWrites();
  }, wait);
}

/** Mirrors a follow to the YouTube account as a channel subscription, when signed in and syncing. */
export function mirrorFollow(channelId: string, on: boolean): void {
  const s = useLibrary.getState().settings;
  if (!s.cookies || !s.syncLikes) return;
  queueWrite(
    `follow:${channelId}`,
    () => ytAccount.subscribe(channelId, on),
    true,
  );
}

// Playlist edits wait in the same queue as likes; the count moves at once and moves back if YouTube refuses.
let editSeq = 0;
const NOT_SIGNED_IN = "Sign in to YouTube Music to edit playlists";
function bumpCount(playlistId: string, delta: number): void {
  if (!delta) return;
  const id = bareId(playlistId);
  useLibrary.setState((s) => ({
    ytPlaylists: s.ytPlaylists.map((p) =>
      bareId(p.id) === id && p.trackCount !== undefined
        ? { ...p, trackCount: Math.max(0, p.trackCount + delta) }
        : p,
    ),
  }));
}

function queuePlaylistEdit(
  playlistId: string,
  delta: number,
  send: () => Promise<void>,
): Promise<void> {
  bumpCount(playlistId, delta);
  const done = new Promise<void>((resolve, reject) => {
    queueWrite(`playlist:${bareId(playlistId)}:${editSeq++}`, async () => {
      try {
        await send();
        resolve();
      } catch (e) {
        bumpCount(playlistId, -delta);
        reject(e);
      }
    });
  });
  // The caller may not await it; a refused edit must not surface as an unhandled rejection.
  done.catch(() => {});
  return done;
}

/** Adds YouTube tracks to one of the account's playlists; resolves once YouTube accepted it, rejects if it refused. */
export async function addToYouTubePlaylist(
  playlistId: string,
  tracks: Track[],
): Promise<void> {
  const ids = [
    ...new Set(tracks.filter((t) => t.source === "youtube").map((t) => t.id)),
  ];
  if (!signedIn()) throw new Error(NOT_SIGNED_IN);
  if (!ids.length) return;
  return queuePlaylistEdit(playlistId, ids.length, () =>
    ytAccount.addToPlaylist(bareId(playlistId), ids),
  );
}

/** Removes tracks from one of the account's playlists; resolves once YouTube accepted it, rejects if it refused. Only tracks that carry a setVideoId (from the playlist page) can go. */
export async function removeFromYouTubePlaylist(
  playlistId: string,
  tracks: Track[],
): Promise<void> {
  const items = tracks.flatMap((t) =>
    t.source === "youtube" && t.setVideoId
      ? [{ videoId: t.id, setVideoId: t.setVideoId }]
      : [],
  );
  if (!signedIn()) throw new Error(NOT_SIGNED_IN);
  // Resolving here would report a removal that never happened.
  if (!items.length) throw new Error("These songs can't be removed from here");
  return queuePlaylistEdit(playlistId, -items.length, () =>
    ytAccount.removeFromPlaylist(bareId(playlistId), items),
  );
}

// Edits of one playlist still on their way; its cached page is read again once the last one settles.
const inFlight = new Map<string, number>();

function editYouTubePlaylist(
  playlistId: string,
  send: () => Promise<void>,
): Promise<void> {
  if (!signedIn()) return Promise.reject(new Error(NOT_SIGNED_IN));
  const id = bareId(playlistId);
  inFlight.set(id, (inFlight.get(id) ?? 0) + 1);
  return queuePlaylistEdit(id, 0, send).finally(() => {
    const left = (inFlight.get(id) ?? 1) - 1;
    if (left) return void inFlight.set(id, left);
    inFlight.delete(id);
    void refreshResources([`playlist:${id}`, `playlist:VL${id}`]);
  });
}

/** Moves a song of an owned playlist before another; both are setVideoIds, and `before` is left out to send it to the end. */
export function moveInYouTubePlaylist(
  playlistId: string,
  setVideoId: string,
  before?: string,
): Promise<void> {
  return editYouTubePlaylist(playlistId, () =>
    ytAccount.movePlaylistItem(bareId(playlistId), setVideoId, before),
  );
}

export async function renameYouTubePlaylist(
  playlistId: string,
  name: string,
): Promise<void> {
  await editYouTubePlaylist(playlistId, () =>
    ytAccount.renamePlaylist(bareId(playlistId), name),
  );
  // The edit went through; a failed list read must not report it as refused.
  await refreshYouTubePlaylists().catch(() => {});
}

export function describeYouTubePlaylist(
  playlistId: string,
  description: string,
): Promise<void> {
  return editYouTubePlaylist(playlistId, () =>
    ytAccount.setPlaylistDescription(bareId(playlistId), description),
  );
}

export function setYouTubePlaylistPrivacy(
  playlistId: string,
  privacy: PlaylistPrivacy,
): Promise<void> {
  return editYouTubePlaylist(playlistId, () =>
    ytAccount.setPlaylistPrivacy(bareId(playlistId), privacy),
  );
}

/** Deletes an owned playlist from the account and from the library list once YouTube accepted it. */
export async function deleteYouTubePlaylist(playlistId: string): Promise<void> {
  const id = bareId(playlistId);
  if (!signedIn()) throw new Error(NOT_SIGNED_IN);
  await queuePlaylistEdit(id, 0, () => ytAccount.deletePlaylist(id));
  useLibrary.setState((s) => ({
    ytPlaylists: s.ytPlaylists.filter((p) => bareId(p.id) !== id),
  }));
}

// Pawse playlists keep a private copy on the account, so every device signed in to it sees them.
// One queued job per playlist sends only what changed since YouTube last had it; a pull folds in edits made elsewhere.
const CREATE_BATCH = 50;
// Four requests a turn at most; a big playlist goes up over several turns of the queue.
const ADD_PER_TURN = 200;
const PUSH_DEBOUNCE_MS = 3000;
// The likes YouTube doesn't have yet go up a few per sync, so a big backlog never floods the queue.
const LIKE_BACKFILL = 5;

const syncsAccount = () => {
  const s = useLibrary.getState().settings;
  return !!s.cookies && s.syncLikes;
};
const ytSongIds = (p: LocalPlaylist) => {
  const skip = new Set(p.ytSkipped);
  return [
    ...new Set(
      p.tracks
        .filter((t) => t.source === "youtube" && !skip.has(t.id))
        .map((t) => t.id),
    ),
  ];
};
const sameSet = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
};
const findPlaylist = (id: string) =>
  useLibrary.getState().playlists.find((p) => p.id === id);

// Imported copies of YouTube playlists already live there.
function needsPush(p: LocalPlaylist): boolean {
  if (p.sourceId) return false;
  if (!p.ytId || !p.ytSent) return true;
  return p.ytSent.title !== p.title || !sameSet(p.ytSent.ids, ytSongIds(p));
}

function patchPlaylist(id: string, patch: Partial<LocalPlaylist>): void {
  useLibrary.setState((s) => ({
    playlists: s.playlists.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    // Once linked, the account's copy shows as this playlist instead of twice.
    ...(patch.ytId
      ? {
          ytPlaylists: s.ytPlaylists.filter((y) => bareId(y.id) !== patch.ytId),
        }
      : {}),
  }));
}

// One song YouTube won't take (removed, or blocked where you are) fails its whole batch of 50, so a refused
// batch is halved until only the songs at fault are left out. Nothing getting through means the playlist
// itself is the problem, not a song.
const REFUSED_MAX = 12;
const isRefusal = (e: unknown) =>
  (e as { status?: number })?.status === 400 ||
  /playlist edit failed/.test(String(e));

async function addSkipping(ytId: string, ids: string[]): Promise<string[]> {
  const skipped: string[] = [];
  let refused = 0;
  let taken = 0;
  const send = async (part: string[]): Promise<void> => {
    try {
      await ytAccount.addToPlaylist(ytId, part);
      taken += part.length;
      return;
    } catch (e) {
      if (!isRefusal(e) || (++refused > REFUSED_MAX && !taken)) throw e;
      if (part.length === 1) {
        // The only song asked for: can't tell it from a playlist that takes nothing.
        if (ids.length === 1) throw e;
        return void skipped.push(part[0]);
      }
    }
    await sleep(300);
    const half = Math.ceil(part.length / 2);
    await send(part.slice(0, half));
    await send(part.slice(half));
  };
  for (let i = 0; i < ids.length; i += CREATE_BATCH)
    await send(ids.slice(i, i + CREATE_BATCH));
  if (ids.length && !taken)
    throw new Error("YouTube Music didn't take any of these songs");
  return skipped;
}

async function pushPlaylist(localId: string, asked = false): Promise<void> {
  const p = findPlaylist(localId);
  if (!p || !needsPush(p) || !(asked || syncsAccount())) return;
  const ids = ytSongIds(p);
  if (!p.ytId) {
    // Made empty: a song YouTube refuses would stop the playlist from being made at all.
    const ytId = await ytAccount.createPlaylist(p.title, []);
    patchPlaylist(localId, {
      ytId,
      ytSent: { title: p.title, ids: [], at: Date.now() },
    });
    if (ids.length) await pushPlaylist(localId, asked);
    return;
  }
  const sent = p.ytSent ?? { title: "", ids: [], at: 0 };
  if (sent.title !== p.title) await ytAccount.renamePlaylist(p.ytId, p.title);
  const had = new Set(sent.ids);
  const want = new Set(ids);
  const missing = ids.filter((i) => !had.has(i));
  const add = missing.slice(0, ADD_PER_TURN);
  const gone = new Set(sent.ids.filter((i) => !want.has(i)));
  const skipped = add.length ? await addSkipping(p.ytId, add) : [];
  const out = new Set(skipped);
  if (gone.size) {
    // Removing needs each row's setVideoId, which only the playlist page has.
    const rows = (await allTracks(p.ytId)).tracks.flatMap((t) =>
      gone.has(t.id) && t.setVideoId
        ? [{ videoId: t.id, setVideoId: t.setVideoId }]
        : [],
    );
    if (rows.length) await ytAccount.removeFromPlaylist(p.ytId, rows);
  }
  patchPlaylist(localId, {
    ytSent: {
      title: p.title,
      ids: [
        ...sent.ids.filter((i) => !gone.has(i)),
        ...add.filter((i) => !out.has(i)),
      ],
      at: Date.now(),
    },
    ...(skipped.length
      ? { ytSkipped: [...(p.ytSkipped ?? []), ...skipped] }
      : {}),
  });
  if (missing.length > add.length) schedulePush(localId);
}

/**
 * Sends one Pawse playlist to YouTube now, whatever the sync setting, and takes in changes made there first.
 * An imported copy becomes a playlist of your own. Rejects with YouTube's reason when it doesn't go up.
 */
export async function uploadPlaylist(
  localId: string,
): Promise<{ sent: number; left: number }> {
  if (!signedIn()) throw new Error("Sign in to YouTube first");
  const p = findPlaylist(localId);
  if (!p) throw new Error("This playlist is gone");
  clearTimeout(pushTimers.get(localId));
  // Songs refused before get another try when you ask.
  patchPlaylist(localId, { sourceId: undefined, ytSkipped: undefined });
  if (p.ytId && p.ytSent) {
    try {
      await pullPlaylist(localId);
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status !== 404 && status !== 400) throw e;
      // Deleted on YouTube since: it goes up again as a new one.
      patchPlaylist(localId, { ytId: undefined, ytSent: undefined });
    }
  }
  for (let turn = 0; turn < 20; turn++) {
    const now = findPlaylist(localId);
    if (!now || !needsPush(now)) break;
    await pushPlaylist(localId, true);
  }
  clearTimeout(pushTimers.get(localId));
  const done = findPlaylist(localId);
  const sent = done?.ytSent?.ids.length ?? 0;
  void refreshYouTubePlaylists().catch(() => {});
  return { sent, left: (done?.tracks.length ?? 0) - sent };
}

/** Reads the account's copy and takes in songs and a title changed on another device, then sends what is left. */
async function pullPlaylist(localId: string, count?: number): Promise<void> {
  const before = findPlaylist(localId);
  if (!before?.ytId || !before.ytSent) return;
  const remote = await allTracks(before.ytId);
  const p = findPlaylist(localId);
  if (!p?.ytId || !p.ytSent) return;
  const sent = p.ytSent;
  const had = new Set(sent.ids);
  const remoteIds = remote.tracks.map((t) => t.id);
  const there = new Set(remoteIds);
  const mine = new Set(p.tracks.map((t) => t.id));
  const added = remote.tracks.filter((t) => !had.has(t.id) && !mine.has(t.id));
  // An empty read is more likely a hiccup than a playlist emptied elsewhere.
  const removed = new Set(
    remote.tracks.length ? sent.ids.filter((i) => !there.has(i)) : [],
  );
  // A title changed here and not yet sent wins over one changed there.
  const title =
    remote.title && remote.title !== sent.title && p.title === sent.title
      ? remote.title
      : p.title;
  const now = Date.now();
  useLibrary.setState((s) => ({
    playlists: s.playlists.map((x) =>
      x.id !== localId
        ? x
        : {
            ...x,
            title,
            tracks: [
              ...x.tracks.filter((t) => !removed.has(t.id)),
              ...added.map(strip),
            ],
            added: {
              ...addedTimes(x),
              ...Object.fromEntries(added.map((t) => [t.id, now])),
            },
            updatedAt: added.length || removed.size ? now : x.updatedAt,
            ytSent: {
              title: remote.title || sent.title,
              ids: remoteIds,
              at: now,
              count,
            },
          },
    ),
  }));
  await pushPlaylist(localId);
}

const pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
function schedulePush(localId: string): void {
  clearTimeout(pushTimers.get(localId));
  pushTimers.set(
    localId,
    setTimeout(() => {
      pushTimers.delete(localId);
      queueWrite(`playlist-sync:${localId}`, () => pushPlaylist(localId), true);
    }, PUSH_DEBOUNCE_MS),
  );
}

function pushAllPlaylists(): void {
  if (!syncsAccount()) return;
  for (const p of useLibrary.getState().playlists)
    if (needsPush(p)) schedulePush(p.id);
}

/** Stores the account's playlist list, minus the copies of this device's playlists, and pulls copies changed elsewhere. */
function takeRemotePlaylists(list: PlaylistSummary[]): void {
  const linked = new Map(
    useLibrary
      .getState()
      .playlists.flatMap((p) => (p.ytId ? [[p.ytId, p] as const] : [])),
  );
  if (syncsAccount())
    for (const r of list) {
      const p = linked.get(bareId(r.id));
      if (!p?.ytSent || r.trackCount === undefined) continue;
      const known = p.ytSent.count ?? p.ytSent.ids.length;
      if (r.trackCount !== known || (r.title && r.title !== p.ytSent.title))
        queueWrite(
          `playlist-sync:${p.id}`,
          () => pullPlaylist(p.id, r.trackCount),
          true,
        );
    }
  useLibrary.getState().applyRemote({
    playlists: list.filter((y) => !linked.has(bareId(y.id))),
  });
}

/** Likes made on another device show up within minutes: one request for the newest page of Liked music. */
async function pullNewLikes(): Promise<void> {
  const first = await ytAccount.likedSongs();
  const s = useLibrary.getState();
  const have = new Set(s.liked.map((t) => t.id));
  // Liked there before and missing here means it was unliked here and that is on its way.
  const known = new Set(s.likedRemoteIds);
  const fresh = first.tracks.filter(
    (t) => !have.has(t.id) && !known.has(t.id) && !s.isDisliked(t.id),
  );
  if (!fresh.length) return;
  useLibrary.setState((st) => ({
    liked: [...fresh.map(strip), ...st.liked],
    likedRemoteIds: [...fresh.map((t) => t.id), ...st.likedRemoteIds],
  }));
}

/** Likes YouTube has never seen (made before signing in, or offline): a few each sync. */
const likesSent = new Set<string>();
function pushMissingLikes(): void {
  if (!syncsAccount()) return;
  const s = useLibrary.getState();
  const remote = new Set(s.likedRemoteIds);
  s.liked
    .filter(
      (t) =>
        t.source === "youtube" && !remote.has(t.id) && !likesSent.has(t.id),
    )
    .slice(0, LIKE_BACKFILL)
    .forEach((t) => {
      likesSent.add(t.id);
      queueWrite(`backfill-rate:${t.id}`, () => yt.rate(t.id, "like"), true);
    });
}

let started = false;
/** Registers the account write paths (like mirroring); reads only sync from maybeSyncLibrary. */
export function startAccountSync(tell?: (text: string) => void): void {
  if (started) return;
  started = true;
  if (tell) notify = tell;
  dropOwnCopies();
  const mirror = (track: Track, value: Rating) => {
    const s = useLibrary.getState().settings;
    if (!s.cookies || !s.syncLikes || track.source !== "youtube") return;
    queueWrite(`rate:${track.id}`, () => yt.rate(track.id, value), true);
  };
  onLike((track, on) => mirror(track, on ? "like" : "none"));
  onDislike((track, on) => mirror(track, on ? "dislike" : "none"));
  // Playlist edits go up a moment after they settle; a deleted playlist takes its copy with it.
  useLibrary.subscribe((s, prev) => {
    const turnedOn =
      (!!s.settings.cookies && !prev.settings.cookies) ||
      (s.settings.syncLikes && !prev.settings.syncLikes);
    if (turnedOn) return pushAllPlaylists();
    if (s.playlists === prev.playlists || !syncsAccount()) return;
    const now = new Set(s.playlists.map((p) => p.id));
    for (const p of prev.playlists)
      if (p.ytId && !now.has(p.id)) {
        const ytId = p.ytId;
        queueWrite(`playlist-delete:${ytId}`, () =>
          ytAccount.deletePlaylist(ytId),
        );
      }
    const before = new Map(prev.playlists.map((p) => [p.id, p]));
    for (const p of s.playlists)
      if (p !== before.get(p.id) && needsPush(p)) schedulePush(p.id);
  });
  pushAllPlaylists();
  // A Firefox sign-in follows Google's cookie refreshes while the desktop app runs.
  desktop?.onSession((cookies) => {
    if (useLibrary.getState().settings.cookies)
      useLibrary.getState().setSettings({ cookies });
  });
}

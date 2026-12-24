import {
  artistLine,
  bestThumbnail,
  type ResolvedStream,
  type ResolveOptions,
  type Track,
} from "@pawse/music-core";
import TrackPlayer, {
  Event,
  type MediaItem,
  RepeatMode as NativeRepeat,
  type PlaybackErrorEvent,
  PlaybackState,
  PlayerCommand,
} from "@rntp/player";
import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";

import { equalPowerGain } from "./fade";
import { POS_KEY, QUEUE_KEY } from "./keys";
import * as Q from "./queue";
import {
  hasData,
  judge,
  kbpsOf,
  noBytesAfter,
  PREPARE_AFTER_MS,
  type Probe,
  progressed,
  type Sample,
  saavnNext,
  shouldProbe,
  WATCH_MS,
  type Watch,
} from "./stall";
import { emitPlayerEvent, type StoreState, usePlayerStore } from "./store";
import type {
  Player,
  PlayerStatus,
  PlayOptions,
  Progress,
  RadioSeed,
  RepeatMode,
  SetupOptions,
} from "./types";

const REFRESH_MS = 10 * 60_000;
// The next two songs resolve early, so Next and autoplay start without a spinner; the first one also preloads.
const AHEAD = 2;
const FINISHED_AT = 0.8;
const RADIO_LOW = 3;
const TICK_MS = 5_000;
const SAVE_MS = 1_000;
const POS_EVERY_SEC = 15;
/** A song you switch away from fades out this fast, like Apple Music, instead of cutting off. */
const FADE_OUT_MS = 100;
const FADE_IN_MS = 250;
/** A single file this long is a mix or a set: nothing fades into or out of it. */
const MIX_SEC = 20 * 60;
const FADE_STEP_MS = 25;
const MAX_SOURCE_SWITCHES = 3;
// A source that was refused on two songs goes last for this long (YouTube's PO-token 403s are per client); it is
// forgiven sooner by playing a song through.
const AVOID_MS = 10 * 60_000;
// A source must play this far into a song to be forgiven its strikes.
const FORGIVE_SEC = 10;
// This many songs in a row that never start stop playback instead of skipping through the queue.
const MAX_FAILED_STARTS = 3;
// A skip someone asked for looks this far ahead for a song that can play (e.g. while YouTube rests).
const USER_SCAN = 10;
// Resolved streams survive a restart, so reopening the app doesn't re-ask YouTube for the queue.
const STREAMS_KEY = "pawse.streams";
const STREAMS_MAX = 200;
// A pause this soon after a song change is the item loading, not the system.
const SETTLE_MS = 1500;
const END_GRACE_SEC = 1.5;
const STOP_GRACE_MS = 1500;
const ARTWORK_PX = 1200;
// Played songs are written to disk and the next one preloads once the current is fully cached.
const CACHE_BYTES = 256 * 1024 * 1024;
const PRELOAD_WINDOW = 1;
// Near the end of a song, retry a next-song prefetch that failed earlier.
const NEAR_END_SEC = 30;
// Upcoming URLs that have gone stale (a long pause, a long song) are re-resolved this often at most.
const STALE_CHECK_MS = 30_000;
// googlevideo slows one request for more than 10 MiB (about 11 min at 128 kbps) to playback speed, so the
// cache proxy, which fetches a song in one request, only takes smaller ones; longer ones play from their playlist.
const CACHE_MAX_STREAM_BYTES = 10 * 1024 * 1024;
const HLS_MIME = "application/x-mpegURL";

export { POS_KEY, QUEUE_KEY };

const PLACEHOLDER = "https://pawse.invalid/pending/";
const NATIVE_REPEAT: Record<RepeatMode, NativeRepeat> = {
  off: NativeRepeat.Off,
  all: NativeRepeat.All,
  one: NativeRepeat.One,
};

const get = usePlayerStore.getState;
const set = (patch: Partial<StoreState>) => usePlayerStore.setState(patch);

let opts: SetupOptions | null = null;
let setupPromise: Promise<void> | null = null;
const streams = new Map<string, ResolvedStream>(); // by track id
const inflight = new Map<string, Promise<ResolvedStream>>();
const upgraded = new Set<string>(); // track ids already offered to opts.upgrade
const live = new Map<string, number>(); // entry key -> expiresAt of the URL the native queue holds
const retried = new Map<string, number>(); // entry key -> position of the last error re-resolve
const failedVia = new Map<string, Set<string>>(); // track id -> stream sources that failed for it
const avoidVia = new Map<string, number>(); // source -> until; failed on this device, tried last (latest last)
const strikes = new Map<string, Map<string, number>>(); // source -> track id -> when it failed there
const fromDisk = new WeakSet<ResolvedStream>(); // streams restored from storage, maybe for another network
const onPlaylist = new Set<string>(); // entry keys the native queue holds as a byte-range playlist
// A player that couldn't open a playlist plays long songs direct for the rest of the session.
let playlistsOff = false;
let failedStarts = 0;
let userScan = false;
let changedAt = 0;
let streamsTimer: ReturnType<typeof setTimeout> | undefined;
let nativeLoaded = false;
let pendingSeek: { key: string; position: number } | undefined;
/** goTo is loading a different song: seeks wait for it instead of moving the old one. */
let switching = false;
let navGen = 0;
let queueGen = 0;
let radio = {
  continuation: undefined as string | undefined,
  playlistId: undefined as string | undefined,
  endless: undefined as boolean | undefined,
  busy: false,
  done: false,
};
let currentKey: string | undefined;
let playedFired = false;
let finishedFired = false;
let ahead = AHEAD;
let savedPos = 0;
let wantPlay = false;
let loading = false;
let playing = false;
/** When a play was asked for, to log how long the first sound took. */
let tapAt = 0;
let nativeState: PlaybackState = PlaybackState.Idle;
let ticker: ReturnType<typeof setInterval> | undefined;
const TRIM_HEAD_SEC = 8;
const TRIM_TAIL_SEC = 20;
const TRIM_SILENT_MS = 700;
const TRIM_STEP_MS = 300;
let trimTimer: ReturnType<typeof setInterval> | undefined;
let trimSkipping = false;
let trimmedKey: string | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let stallTimer: ReturnType<typeof setInterval> | undefined;
const diag = (kind: string, detail?: string) =>
  opts?.onDiagnostic?.(kind, detail);
let endTimer: ReturnType<typeof setTimeout> | undefined;
let stopTimer: ReturnType<typeof setTimeout> | undefined;
type Skip = { start: number; end: number; category: string };
const segments = new Map<string, Skip[]>(); // track id -> parts to skip (empty while loading or none)
let skipTimer: ReturnType<typeof setTimeout> | undefined;
// The song "end of this song" stops after; the engine checks it too, since its own song changes can outrun the native timer's pause.
let sleepKey: string | undefined;
const SLEEP_GRACE_MS = 15_000;

// iOS can misread the length of YouTube's audio files and keep "playing" silence past the end.
const isHeAac = (st?: ResolvedStream) =>
  /mp4a\.40\.(5|29)\b/i.test(st?.mimeType ?? "");
const nativeDuration = (track: Track) =>
  nativeLoaded && get().tracks[get().index]?.id === track.id
    ? TrackPlayer.getProgress().duration
    : 0;
// AVPlayer doubles HE-AAC (itag 139) lengths, and older builds saved that doubled length as the song's own.
function trustedDuration(track?: Track, native?: number): number | undefined {
  if (!track) return undefined;
  const st = streams.get(track.id);
  if (st?.durationSec) return st.durationSec;
  const saved = track.durationSec;
  native ??= nativeDuration(track);
  if (Platform.OS === "ios" && native > 0 && isHeAac(st)) {
    if (!saved || Math.abs(native - saved) < saved * 0.05) return native / 2;
  }
  return saved;
}
const disagrees = (native: number, trusted: number) =>
  !native || Math.abs(native - trusted) > Math.max(10, trusted * 0.15);
function chooseDuration(native: number, track?: Track): number {
  const trusted = trustedDuration(track, native);
  return trusted && disagrees(native, trusted) ? trusted : native;
}

// Floor at about -9 dB: estimated loudness can overshoot, and a near-silent song reads as "no audio".
export function normalizeVolume(loudnessDb?: number): number {
  return loudnessDb && loudnessDb > 0
    ? Q.clamp(10 ** (-loudnessDb / 20), 0.35, 1)
    : 1;
}

const isFresh = (expiresAt?: number) =>
  expiresAt !== undefined && expiresAt - Date.now() > REFRESH_MS;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function syncStatus(): void {
  const s = get();
  let status: PlayerStatus;
  if (loading) status = "loading";
  else if (playing) status = "playing";
  else if (nativeState === PlaybackState.Error) status = "error";
  else if (wantPlay && nativeState === PlaybackState.Buffering)
    status = "buffering";
  else status = s.tracks.length ? "paused" : "idle";
  if (status !== s.status) set({ status });
}

/** Sources still avoided, oldest failure first; expired ones drop out. */
function avoided(): string[] {
  const now = Date.now();
  for (const [via, until] of avoidVia) if (until <= now) avoidVia.delete(via);
  return [...avoidVia.keys()];
}

function resolveOptions(track: Track): ResolveOptions | undefined {
  const exclude = [...(failedVia.get(track.id) ?? [])];
  const avoid = avoided();
  return exclude.length || avoid.length ? { exclude, avoid } : undefined;
}

const streamListeners = new Set<() => void>();

function remember(id: string, st: ResolvedStream): void {
  streams.delete(id);
  streams.set(id, st);
  saveStreams();
  for (const cb of streamListeners) cb();
}

function saveStreams(): void {
  if (!opts?.storage) return;
  clearTimeout(streamsTimer);
  streamsTimer = setTimeout(() => {
    const bad = new Set(avoided());
    const keep = [...streams].filter(
      ([id, st]) =>
        !onDevice(st) &&
        isFresh(st.expiresAt) &&
        !bad.has(st.via) &&
        !failedVia.get(id)?.has(st.via),
    );
    const data = { streams: keep.slice(-STREAMS_MAX), avoid: [...avoidVia] };
    void opts?.storage?.set(STREAMS_KEY, JSON.stringify(data)).catch(() => {});
  }, SAVE_MS);
}

async function loadStreams(): Promise<void> {
  const raw = await opts?.storage?.get(STREAMS_KEY);
  if (!raw) return;
  const d = JSON.parse(raw) as {
    streams?: [string, ResolvedStream][];
    avoid?: [string, number][];
  };
  const now = Date.now();
  for (const [via, until] of d.avoid ?? [])
    if (typeof via === "string" && until > now && !avoidVia.has(via))
      avoidVia.set(via, until);
  for (const [id, st] of d.streams ?? []) {
    // Playlists live in the cache folder, which the system may have cleared.
    if (streams.has(id) || typeof st?.url !== "string" || st.playlist) continue;
    if (!isFresh(st.expiresAt) || avoidVia.has(st.via)) continue;
    streams.set(id, st);
    fromDisk.add(st);
  }
}

/** The saved copy to play, remembered in place of any online stream; undefined when there is none or it failed. */
function savedCopy(id: string): ResolvedStream | undefined {
  const st = opts?.local?.(id);
  if (!st || failedVia.get(id)?.has(st.via)) return;
  if (streams.get(id)?.url !== st.url) remember(id, st);
  return st;
}

function resolveStream(track: Track, force = false): Promise<ResolvedStream> {
  const saved = !force && savedCopy(track.id);
  if (saved) return Promise.resolve(saved);
  const cached = streams.get(track.id);
  const failed = failedVia.get(track.id);
  if (!force && cached && isFresh(cached.expiresAt) && !failed?.has(cached.via))
    return Promise.resolve(cached);
  // A resolve already in flight may predate the failure and return the same source.
  let p = failed?.size ? undefined : inflight.get(track.id);
  if (!p) {
    const next = opts!.resolver
      .resolve(track, resolveOptions(track))
      .then((st) => (remember(track.id, st), st))
      .finally(() => {
        if (inflight.get(track.id) === next) inflight.delete(track.id);
      });
    inflight.set(track.id, next);
    p = next;
  }
  return p;
}

/** Records that `via` failed for this track; false when it already had. */
/** `strike: false` moves this track to the next source without counting against `via` on other songs. */
function blame(trackId: string, via: string, strike = true): boolean {
  const failed = failedVia.get(trackId) ?? new Set<string>();
  if (failed.has(via)) return false;
  failed.add(via);
  failedVia.set(trackId, failed);
  if (strike) strikeAgainst(trackId, via);
  return true;
}

/** Counts a refusal of `via` on this track toward demoting it; only evidence of a refusal belongs here, never mere slowness. */
function strikeAgainst(trackId: string, via: string): void {
  // One bad song says little about a source; a second song failing on it within the window does.
  const now = Date.now();
  const hits = strikes.get(via) ?? new Map<string, number>();
  for (const [id, at] of hits) if (now - at > AVOID_MS) hits.delete(id);
  hits.set(trackId, now);
  strikes.set(via, hits);
  if (via !== "local" && hits.size >= 2) {
    const fresh = !avoided().includes(via);
    avoidVia.delete(via);
    avoidVia.set(via, Date.now() + AVOID_MS);
    if (fresh) {
      diag("source-avoided", via);
      forgetVia(via);
    }
    saveStreams();
  }
}

/** A source that played a song through is not refusing anything: its strikes and demotion end. */
function forgive(via: string): void {
  strikes.delete(via);
  if (avoidVia.delete(via)) saveStreams();
}

/** Drops cached streams from `via` for every other entry, so they re-resolve before they play. */
function forgetVia(via: string): void {
  const { keys, tracks, index } = get();
  tracks.forEach((t, j) => {
    if (j === index || streams.get(t.id)?.via !== via) return;
    streams.delete(t.id);
    live.delete(keys[j]);
  });
}

const artworkOf = (track: Track) =>
  opts?.artwork?.(track) ??
  bestThumbnail(track.thumbnails, opts?.artworkPx?.() ?? ARTWORK_PX);

// ExoPlayer opens byte 0 without a Range header, and googlevideo throttles such requests to about 30 KB/s.
const RANGE_FROM_START =
  Platform.OS === "android" ? { Range: "bytes=0-" } : undefined;
const headersOf = (st: ResolvedStream) =>
  st.headers && RANGE_FROM_START && st.via.startsWith("youtube:")
    ? { ...RANGE_FROM_START, ...st.headers }
    : st.headers;

// A file on this phone, made by the app (a download or a repackaged copy): nothing to cache, nothing to refresh.
const onDevice = (st: ResolvedStream) =>
  st.via === "local" || st.via.startsWith("remux:");

const streamBytes = (st: ResolvedStream) =>
  st.contentLength ?? ((st.durationSec ?? 0) * st.bitrate) / 8;
const cacheable = (st: ResolvedStream) =>
  !onDevice(st) && !st.playlist && streamBytes(st) <= CACHE_MAX_STREAM_BYTES;
const playlistOf = (st: ResolvedStream) =>
  playlistsOff ? undefined : st.playlist;

function mediaItem(key: string, track: Track): MediaItem {
  savedCopy(track.id);
  const st = streams.get(track.id);
  const ok = st && isFresh(st.expiresAt);
  if (ok) live.set(key, st.expiresAt);
  else live.delete(key);
  const playlist = ok ? playlistOf(st) : undefined;
  if (playlist) onPlaylist.add(key);
  else onPlaylist.delete(key);
  const headers = ok ? (playlist ? st.headers : headersOf(st)) : undefined;
  const relayed = ok && opts?.streamUrl ? opts.streamUrl(st) : undefined;
  const uri = playlist ?? st?.url;
  return {
    mediaId: key,
    url: !ok
      ? PLACEHOLDER + key
      : (relayed ?? (headers ? { uri: uri!, headers } : uri!)),
    mimeType: ok
      ? playlist
        ? HLS_MIME
        : st.mimeType.split(";")[0]
      : undefined,
    // Keyed by song, not URL (which changes every resolve), so a replay plays from the disk cache.
    cacheKey:
      ok && cacheable(st)
        ? `${track.id}:${st.via.split(":")[0]}:${st.contentLength ?? st.bitrate}`
        : undefined,
    title: track.title,
    artist: artistLine(track.artists),
    albumTitle: track.album?.title,
    artworkUrl: artworkOf(track),
    duration: trustedDuration(track),
    extras: { trackId: track.id },
  };
}

const itemAt = (i: number) => mediaItem(get().keys[i], get().tracks[i]);

/** Makes entry i playable: resolved into the cache, and swapped into the native queue when loaded. */
async function ensureReady(
  i: number,
  force = false,
  quiet = false,
): Promise<boolean> {
  const { keys, tracks } = get();
  const key = keys[i];
  const track = tracks[i];
  if (!track) return false;
  // The queue can still hold an online address for a song that has since been saved.
  const saved = savedCopy(track.id);
  const outdated = !!saved && nativeLoaded && live.get(key) !== saved.expiresAt;
  if (
    !force &&
    !outdated &&
    (nativeLoaded
      ? isFresh(live.get(key))
      : isFresh(streams.get(track.id)?.expiresAt))
  )
    return true;
  try {
    const st = await resolveStream(track, force);
    const at = get().keys.indexOf(key);
    if (nativeLoaded && at >= 0 && live.get(key) !== st.expiresAt) {
      if (at === get().index) changedAt = Date.now();
      TrackPlayer.replaceMediaItem(at, mediaItem(key, track));
    }
    return true;
  } catch (e) {
    // A failed prefetch of a later song must not show as an error on the one playing.
    if (quiet) diag("prefetch-failed", `${track.id}: ${errorText(e)}`);
    else set({ error: errorText(e) });
    return false;
  }
}

/** Re-reads setup's artwork() for every queued entry of the track; updates metadata only, playback is untouched. */
export function refreshArtwork(trackId: string): void {
  // The web player has no metadata update; its Media Session art is set per item.
  if (!nativeLoaded || Platform.OS === "web") return;
  get().tracks.forEach((t, i) => {
    const url = t.id === trackId ? artworkOf(t) : undefined;
    if (url) TrackPlayer.updateMetadata(i, { artworkUrl: url });
  });
}

/** The stream resolved for the current song (format, bitrate, source) for Song info; undefined until resolved. */
export function currentStream(): ResolvedStream | undefined {
  const { tracks, index } = get();
  const t = tracks[index];
  return t ? streams.get(t.id) : undefined;
}

/** The current song plays from a byte-range playlist, which the native audio tap can't reach. */
export function currentOnPlaylist(): boolean {
  const st = currentStream();
  return !!st && !!playlistOf(st);
}

const subscribeStream = (cb: () => void) => {
  streamListeners.add(cb);
  const off = usePlayerStore.subscribe(cb);
  return () => {
    streamListeners.delete(cb);
    off();
  };
};

/** The stream behind the current song; re-renders when the song or its stream changes. */
export function useCurrentStream(): ResolvedStream | undefined {
  return useSyncExternalStore(subscribeStream, currentStream, () => undefined);
}

/** How many upcoming songs get resolved ahead (data saver uses 1); no argument restores the default. */
export function setPrefetchAhead(n?: number): void {
  ahead = n === undefined ? AHEAD : Math.max(0, Math.round(n));
}

function ensureAhead(): void {
  const { index, tracks, keys } = get();
  for (let i = index + 1; i <= index + ahead && i < tracks.length; i++) {
    const key = keys[i];
    const track = tracks[i];
    void ensureReady(i, false, true).then((ok) => {
      if (ok) void upgradeAhead(key, track);
    });
  }
}

/** Gives an upcoming song a better stream made in the background, once; the song playing is never touched. */
async function upgradeAhead(key: string, track: Track): Promise<void> {
  const upgrade = opts?.upgrade;
  const st = streams.get(track.id);
  if (!upgrade || !st || upgraded.has(track.id) || onDevice(st)) return;
  if (!isFresh(st.expiresAt)) return;
  upgraded.add(track.id);
  let better: ResolvedStream | undefined;
  try {
    better = await upgrade(track, st, resolveOptions(track));
  } catch (e) {
    return diag("upgrade-failed", `${track.id}: ${errorText(e)}`);
  }
  if (!better || failedVia.get(track.id)?.has(better.via)) return;
  // Swapping a song that has started would cut its sound.
  const at = get().keys.indexOf(key);
  if (at <= get().index) return;
  remember(track.id, better);
  if (nativeLoaded) TrackPlayer.replaceMediaItem(at, mediaItem(key, track));
}

/** Forgets the streams of the songs still to come so they resolve again, for a setting that changes what a stream is. */
export function refreshUpcoming(): void {
  const { keys, tracks, index } = get();
  tracks.forEach((t, j) => {
    if (t.id === tracks[index]?.id) return;
    streams.delete(t.id);
    upgraded.delete(t.id);
    live.delete(keys[j]);
  });
  ensureAhead();
}

/**
 * Plays the current song from the stream `pick` makes, resuming where it was; `pick` returns undefined to keep
 * the one playing. If it throws nothing changes and the error comes back to the caller.
 */
export async function restream(
  pick: (track: Track) => Promise<ResolvedStream | undefined>,
): Promise<void> {
  const { keys, tracks, index } = get();
  const key = keys[index];
  const track = tracks[index];
  if (!track) return;
  const gen = navGen;
  const position = nativeLoaded
    ? TrackPlayer.getProgress().position || savedPos
    : 0;
  const st = await pick(track);
  if (!st || gen !== navGen || get().keys[get().index] !== key) return;
  failedVia.delete(track.id);
  remember(track.id, st);
  if (!nativeLoaded) return;
  changedAt = Date.now();
  TrackPlayer.replaceMediaItem(get().index, mediaItem(key, track));
  if (position > 0) TrackPlayer.seekTo(position);
  if (wantPlay) TrackPlayer.play();
}

let staleCheckedAt = 0;
/** Re-resolves upcoming songs whose URL went stale while waiting; ones never resolved are left to ensureAhead. */
function refreshStaleAhead(): void {
  const now = Date.now();
  if (now - staleCheckedAt < STALE_CHECK_MS) return;
  staleCheckedAt = now;
  const { index, tracks } = get();
  for (let i = index + 1; i <= index + ahead && i < tracks.length; i++) {
    const st = streams.get(tracks[i].id);
    if (st && !onDevice(st) && !isFresh(st.expiresAt))
      void ensureReady(i, false, true);
  }
}

function loadNative(i: number): void {
  const s = get();
  TrackPlayer.setMediaItems(
    s.tracks.map((t, j) => mediaItem(s.keys[j], t)),
    i,
  );
  changedAt = Date.now();
  nativeLoaded = true;
  TrackPlayer.setRepeatMode(NATIVE_REPEAT[s.repeat]);
  if (pendingSeek?.key === s.keys[i] && pendingSeek.position > 0)
    TrackPlayer.seekTo(pendingSeek.position);
  pendingSeek = undefined;
}

let volume = 1;
let fadeGen = 0;
/** The last switch faded the old song out, so the next one fades in. */
let fadedOut = false;
/** The current song is fading out into the next one (crossfade). */
let endFading = false;
let endFadeTimer: ReturnType<typeof setTimeout> | undefined;

function setVolume(v: number): void {
  volume = v;
  TrackPlayer.setVolume(v);
}

/** Moves the volume to `to` in small steps; a newer ramp or a direct set cancels it. */
function ramp(to: number, ms: number): Promise<void> {
  const gen = ++fadeGen;
  const from = volume;
  const steps = Math.max(1, Math.round(ms / FADE_STEP_MS));
  return new Promise((done) => {
    let n = 0;
    const next = () => {
      if (gen !== fadeGen) return done();
      n += 1;
      setVolume(from + ((to - from) * n) / steps);
      if (n >= steps) return done();
      setTimeout(next, FADE_STEP_MS);
    };
    setTimeout(next, FADE_STEP_MS);
  });
}

/** Starts fading out the playing song; the switch waits for it. Undefined when nothing plays. */
function fadeOutCurrent(): Promise<void> | undefined {
  clearTimeout(endFadeTimer);
  endFading = false;
  if (!playing || !nativeLoaded) return undefined;
  fadedOut = true;
  return ramp(0, FADE_OUT_MS);
}

let quietStart: { ms: number; until: number } | undefined;

/** The next song to start comes in from silence over `ms` (the wake-up alarm). */
export function startQuiet(ms: number): void {
  quietStart = { ms, until: Date.now() + 30_000 };
}

function baseVolume(): number {
  const s = get();
  const t = s.tracks[s.index];
  if (!t || !s.normalize) return 1;
  return normalizeVolume(streams.get(t.id)?.loudnessDb ?? t.loudnessDb);
}

function applyVolume(): void {
  const s = get();
  const t = s.tracks[s.index];
  if (!nativeLoaded || !t) return;
  const target = baseVolume() * sleepGain();
  if (quietStart) {
    const { ms, until } = quietStart;
    quietStart = undefined;
    if (Date.now() < until) {
      fadedOut = false;
      endFading = false;
      setVolume(0);
      void ramp(target, ms);
      return;
    }
  }
  if (fadedOut) {
    fadedOut = false;
    // After a crossfade the new song comes in over half the fade; after a skip, quickly.
    const xf = endFading ? (opts?.crossfadeSec?.() ?? 0) * 500 : 0;
    endFading = false;
    void ramp(target, Math.max(FADE_IN_MS, xf));
    return;
  }
  fadeGen++;
  setVolume(target);
}

/** Bookkeeping when entry `key` becomes current (from our navigation or a native transition). */
function entered(key: string, rearmSleep: boolean): void {
  const s = get();
  const i = s.keys.indexOf(key);
  if (i < 0) return;
  // Native repeat all wraps to its first item; the loop starts at the list, after the history.
  const start = Q.listStart(s);
  if (
    s.repeat === "all" &&
    i < start &&
    s.index === s.tracks.length - 1 &&
    !loading
  ) {
    void goTo(start, ++navGen, true);
    return;
  }
  if (i !== s.index) set({ index: i });
  if (key !== currentKey) {
    // "Play n times" belongs to the song it was set on.
    if (currentKey !== undefined && s.repeatLeft !== undefined) {
      set({ repeat: "off", repeatLeft: undefined });
      if (nativeLoaded) TrackPlayer.setRepeatMode(NativeRepeat.Off);
    }
    currentKey = key;
    playedFired = false;
    finishedFired = false;
    savedPos = 0;
    emitPlayerEvent("trackChanged", s.tracks[i]);
    const st = streams.get(s.tracks[i].id);
    diag(
      "track",
      `${s.tracks[i].id} via=${st?.via ?? "?"}${st ? ` ${streamInfo(st, key)}` : ""}`,
    );
  }
  if (s.sleepAt === "endOfQueue" && i === s.tracks.length - 1)
    player.setSleepTimer("endOfTrack");
  // Picking another song moves "end of this song" to it; playback moving on by itself stops.
  if (s.sleepAt === "endOfTrack" && key !== sleepKey) {
    if (rearmSleep || !sleepKey) {
      sleepKey = key;
      TrackPlayer.sleepAfterMediaItemAtIndex(i);
    } else sleepNow("end of song");
  }
  // Native advanced onto a URL that is about to expire: swap it now (placeholders are left to onError).
  if (nativeLoaded && !loading && live.has(key) && !isFresh(live.get(key)))
    void swapCurrent(true);
  applyVolume();
  ensureAhead();
  void refill();
  savePosition(0);
  loadSegments(s.tracks[i]);
}

// Each part skips once per play: seeking back into one means you want to hear it.
const skippedNow = new Set<{ start: number; end: number }>();

function loadSegments(track: Track): void {
  skippedNow.clear();
  const load = opts?.skipSegments;
  if (!load || segments.has(track.id)) return armSkip();
  segments.set(track.id, []);
  load(track)
    .then((list) => {
      segments.set(track.id, list);
      armSkip();
    })
    .catch(() => segments.delete(track.id));
}

/** Waits for the next part of the current song to skip, then jumps past it; a part that runs to the end ends the song. */
function armSkip(): void {
  clearTimeout(skipTimer);
  const s = get();
  const track = s.tracks[s.index];
  if (!track || !playing || !nativeLoaded || switching) return;
  const list = segments.get(track.id);
  if (!list?.length) return;
  const pos = TrackPlayer.getProgress().position;
  const next = list.find((g) => g.end > pos + 0.5 && !skippedNow.has(g));
  if (!next) return;
  if (pos < next.start - 0.2) {
    skipTimer = setTimeout(armSkip, (next.start - pos) * 1000);
    return;
  }
  diag(
    "skip-segment",
    `${track.id} ${next.category} ${Math.round(next.start)}-${Math.round(next.end)}s`,
  );
  skippedNow.add(next);
  opts?.onSkip?.(track, next.category);
  const dur = chooseDuration(TrackPlayer.getProgress().duration, track) || 0;
  TrackPlayer.seekTo(
    dur && next.end >= dur - 1 ? Math.max(0, dur - 0.3) : next.end,
  );
  skipTimer = setTimeout(armSkip, 1000);
}

async function goTo(
  target: number,
  gen: number,
  autoplay = true,
  fade = fadeOutCurrent(),
  dir: 1 | -1 = 1,
): Promise<void> {
  loading = true;
  switching = true;
  const user = userScan;
  userScan = false;
  const wasPlaying = playing && wantPlay;
  const from = get().index;
  let misses = 0;
  // The old song fades out; if the new one still has to load, it then pauses instead of playing on under the new title.
  const next = get().tracks[target];
  if (fade && next && !isFresh(streams.get(next.id)?.expiresAt))
    void fade.then(() => {
      if (switching && gen === navGen) TrackPlayer.pause();
    });
  syncStatus();
  for (
    let i = target;
    (user ? misses < USER_SCAN : failedStarts < MAX_FAILED_STARTS) &&
    i >= 0 &&
    i < get().tracks.length;
    i += dir
  ) {
    // Scanning never lands back on the song being skipped from.
    if (user && i === from && i !== target) continue;
    const ok = await ensureReady(i);
    if (gen !== navGen) return;
    if (!ok) {
      misses++;
      if (!user) failedStarts++;
      continue;
    }
    if (fade) await fade;
    if (gen !== navGen) return;
    if (nativeLoaded) {
      changedAt = Date.now();
      TrackPlayer.skipToIndex(i);
      // A drag made while this song loaded lands now, so the cat doesn't snap back.
      if (pendingSeek?.key === get().keys[i] && pendingSeek.position > 0)
        TrackPlayer.seekTo(pendingSeek.position);
      pendingSeek = undefined;
    } else loadNative(i);
    switching = false;
    set({ index: i });
    wantPlay = autoplay;
    if (autoplay) TrackPlayer.play();
    loading = false;
    entered(get().keys[i], true);
    syncStatus();
    return;
  }
  loading = false;
  switching = false;
  pendingSeek = undefined;
  // Nothing ahead can play: the song you skipped from carries on where it was instead of going quiet.
  if (user && wasPlaying && nativeLoaded && get().index === from) {
    diag("skip-guard", `none of the next ${misses} songs can play`);
    wantPlay = true;
    TrackPlayer.play();
    applyVolume();
    return syncStatus();
  }
  if (failedStarts >= MAX_FAILED_STARTS) stopFailing();
  nativeState = PlaybackState.Error;
  // Nothing could play: bring the volume back for whatever plays next.
  applyVolume();
  syncStatus();
}

async function start(
  tracks: Track[],
  startIndex: number,
  o: PlayOptions,
  seed?: { continuation?: string; playlistId?: string },
) {
  need();
  tapAt = Date.now();
  const gen = ++navGen;
  queueGen++;
  let q = Q.createQueue(tracks, startIndex);
  if (get().shuffle) q = Q.shuffle(q);
  // The songs heard before stay behind the new list, so Previous can go back to them.
  q = Q.withHistory(q, get());
  radio = {
    continuation: seed?.continuation,
    playlistId: seed?.playlistId,
    endless: o.endless,
    busy: false,
    done: false,
  };
  retried.clear();
  reloaded.clear();
  failedVia.clear();
  failedStarts = 0;
  set({ failed: {} });
  const fade = fadeOutCurrent();
  nativeLoaded = false;
  pendingSeek = undefined;
  currentKey = undefined;
  set({
    ...q,
    source: o.source,
    radio: !!o.radio,
    endless: o.endless,
    error: undefined,
  });
  saveQueue();
  if (!q.tracks.length) {
    TrackPlayer.clear();
    return syncStatus();
  }
  await goTo(q.index, gen, true, fade);
}

function need(): SetupOptions {
  if (!opts) throw new Error("setupPlayer() must run before playback");
  return opts;
}

async function refill(): Promise<void> {
  const s = get();
  const catalog = opts?.catalog;
  const auto =
    !s.radio &&
    s.repeat === "off" &&
    (radio.endless ?? opts?.radioContinue?.() ?? false);
  if (
    !(s.radio || auto) ||
    s.sleepAt === "endOfQueue" ||
    !catalog ||
    radio.busy ||
    radio.done ||
    !s.tracks.length ||
    Q.remaining(s) >= RADIO_LOW
  )
    return;
  radio.busy = true;
  const gen = queueGen;
  try {
    const last = s.tracks[s.tracks.length - 1];
    const res = await catalog.upNext(
      radio.continuation
        ? { playlistId: radio.playlistId, continuation: radio.continuation }
        : { videoId: last.id, playlistId: radio.playlistId },
    );
    if (gen !== queueGen || get().sleepAt === "endOfQueue") return;
    radio.continuation = res.continuation;
    radio.playlistId = res.playlistId ?? radio.playlistId;
    const skip = opts?.skipTrack;
    const fresh = Q.freshTracks(get(), res.tracks).filter((t) => !skip?.(t));
    if (!fresh.length) {
      radio.done = !res.continuation;
      return;
    }
    appendEntries(fresh);
  } catch {
    // Radio is best effort; the next transition tries again.
  } finally {
    if (gen === queueGen) radio.busy = false;
  }
}

function appendEntries(tracks: Track[]): void {
  const before = get();
  const q = Q.append(before, tracks);
  set(q);
  if (nativeLoaded)
    TrackPlayer.addMediaItems(
      tracks.map((_, j) => itemAt(before.tracks.length + j)),
    );
  saveQueue();
  ensureAhead();
}

/** Rewrites the native queue around the playing item after a reorder of our model. */
function syncNativeOrder(oldIndex: number, oldLength: number): void {
  if (!nativeLoaded) return;
  const s = get();
  if (oldIndex + 1 < oldLength)
    TrackPlayer.removeMediaItems(oldIndex + 1, oldLength);
  if (oldIndex > 0) TrackPlayer.removeMediaItems(0, oldIndex);
  const items = s.tracks.map((t, j) => mediaItem(s.keys[j], t));
  if (s.index > 0) TrackPlayer.insertMediaItems(0, items.slice(0, s.index));
  if (s.index + 1 < items.length)
    TrackPlayer.addMediaItems(items.slice(s.index + 1));
}

// A browser's answer to a skip or pause while a song loads, not a source that failed.
const INTERRUPTED = /play\(\) request was interrupted/i;

async function onError(e: PlaybackErrorEvent): Promise<void> {
  if (e.code === "play-not-permitted") return;
  if (INTERRUPTED.test(e.message ?? "")) return;
  const s = get();
  const key = s.keys[s.index];
  const track = s.tracks[s.index];
  const st = track && live.has(key) ? streams.get(track.id) : undefined;
  const via = st?.via;
  diag(
    "error",
    `${e.code}: ${e.message}${via ? ` via=${via}` : ""} ${playerNow()}`,
  );
  if (e.code === "controller-connection-failed")
    return set({ error: e.message });
  if (!track) return;
  const note = (e.code as string) === "stalled" ? incident : undefined;
  incident = undefined;
  const gen = navGen;
  const position = TrackPlayer.getProgress().position || savedPos;
  // The player can't open a playlist (an error, or stuck before the first second): play long songs direct from now on.
  const playlistFailed =
    e.code === "source" || ((e.code as string) === "stalled" && position < 1);
  if (playlistFailed && onPlaylist.has(key) && st && !playlistsOff) {
    playlistsOff = true;
    diag("playlist-off", `${track.id}: ${e.message}`);
    changedAt = Date.now();
    for (const k of [...onPlaylist]) {
      const at = s.keys.indexOf(k);
      if (at >= 0) TrackPlayer.replaceMediaItem(at, itemAt(at));
    }
    if (position > 0) TrackPlayer.seekTo(position);
    if (wantPlay) TrackPlayer.play();
    return;
  }
  const last = retried.get(key);
  // A source error (HTTP status, unreadable file) blames the stream's source, so the next source gets a turn.
  // A YouTube URL that stalls moves on too, but only a refusal (the server said 403) counts against the source for
  // other songs: a slow network would otherwise demote every client in turn.
  // A repackaged file that never starts is as bad as a refused URL.
  const stalledYouTube =
    (e.code as string) === "stalled" &&
    !!(via?.startsWith("youtube:") || via?.startsWith("remux:"));
  // A URL saved before a restart may belong to another network: fetch a new one before blaming its client.
  const stale = !!st && fromDisk.has(st);
  const switched =
    !stale &&
    (e.code === "source" || stalledYouTube) &&
    !!via &&
    blame(track.id, via, e.code === "source" || note?.why === "refused") &&
    (failedVia.get(track.id)?.size ?? 0) <= MAX_SOURCE_SWITCHES;
  if (stale) fromDisk.delete(st);
  // Otherwise one re-resolve per incident; a track that played 30 s since the last retry earns another.
  if (switched || stale || last === undefined || position > last + 30) {
    retried.set(key, position);
    loading = true;
    syncStatus();
    try {
      await nextStream(
        track,
        switched || live.has(key),
        switched ? note : undefined,
      );
      if (gen !== navGen || get().keys[get().index] !== key) return;
      changedAt = Date.now();
      TrackPlayer.replaceMediaItem(get().index, mediaItem(key, track));
      if (position > 0) TrackPlayer.seekTo(position);
      if (wantPlay) TrackPlayer.play();
      loading = false;
      nativeState = PlaybackState.Buffering;
      syncStatus();
      ensureAhead();
      return;
    } catch (err) {
      diag("resolve-failed", `${track.id}: ${errorText(err)}`);
      set({ error: errorText(err) });
    }
  } else set({ error: e.message });
  if (note && gen === navGen) giveUp(track, note.refused ? "refused" : "slow");
  return skipFailed(gen, position);
}

/** Moves past a song that could not play, or stops when several in a row fail. */
async function skipFailed(gen: number, position: number): Promise<void> {
  loading = false;
  if (gen !== navGen) return;
  if (sleepDue()) sleepNow("end of song (failed)");
  failedStarts = position < 1 ? failedStarts + 1 : 0;
  if (failedStarts >= MAX_FAILED_STARTS) {
    stopFailing();
    nativeState = PlaybackState.Error;
    return syncStatus();
  }
  const now = get();
  const n = Q.stepIndex(
    now.tracks.length,
    now.index,
    1,
    now.repeat === "all",
    Q.listStart(now),
  );
  if (n !== null && n !== now.index) await goTo(n, ++navGen, wantPlay);
  else syncStatus();
}

/** Songs keep failing to start (e.g. YouTube resting with no other source): stop and leave the error showing. */
function stopFailing(): void {
  diag("skip-guard", `${failedStarts} songs in a row did not start`);
  failedStarts = 0;
  wantPlay = false;
  if (nativeLoaded) TrackPlayer.pause();
}

/** What the watch knows when it hands a stalled source to onError. */
interface Incident {
  why: "refused" | "no-bytes" | "idle";
  /** The next source, already resolved and found answering, when the watch had time to prepare one. */
  rival?: ResolvedStream;
  songMs: number;
  midSong: boolean;
  refused: boolean;
}
let incident: Incident | undefined;

interface Watching extends Watch {
  key: string;
  /** Changes with each source, so a late answer about an earlier one is ignored. */
  sourceId: number;
  last: Sample;
  rival?: { stream?: ResolvedStream };
  /** Sources that gave nothing; they are blamed for good once another source delivers on this song. */
  suspects: string[];
  refused: boolean;
  probing: boolean;
  weakShown: boolean;
}
let watch: Watching | undefined;
let sourceSeq = 0;
/** Entries already reloaded once for sitting at 0:00 (see reloadStuck). */
const reloaded = new Set<string>();
// The player can sit at 0:00 on the first song after launch with its bytes in hand, or with the server's probe
// timing out, while the same item plays at once when loaded again (Next then Previous did it by hand).
const STUCK_RELOAD_MS = 3000;

const sampleNow = (): Sample => {
  const p = TrackPlayer.getProgress() as Sample & { cached?: number };
  return {
    position: p.position,
    duration: p.duration,
    buffered: p.buffered,
    cached: p.cached ?? 0,
  };
};

/** The source reaches the player through a file or playlist it reads in its own way, so only audio proves bytes came. */
const readsDirect = (st: ResolvedStream) => !onDevice(st) && !cacheable(st);

function newWatch(key: string, st: ResolvedStream): Watching {
  const last = sampleNow();
  return {
    key,
    sourceId: ++sourceSeq,
    songMs: 0,
    sourceMs: 0,
    idleMs: 0,
    gotData: false,
    midSong: last.position >= 1,
    noBytesMs: noBytesAfter(readsDirect(st), st.durationSec),
    canProbe: !!opts?.probe,
    last,
    suspects: [],
    refused: false,
    probing: false,
    weakShown: false,
  };
}

function stopWatch(): void {
  clearInterval(stallTimer);
  stallTimer = undefined;
}

/** Runs while the song buffers: tells a source that sends nothing from a network that is slow, and acts on it. */
function armWatch(): void {
  if (nativeState !== PlaybackState.Buffering || !wantPlay) return stopWatch();
  stallTimer ??= setInterval(watchTick, WATCH_MS);
}

async function askServer(
  st: ResolvedStream,
  w: Watching,
  id: number,
): Promise<Probe | undefined> {
  const answer = await opts!.probe!(st).catch(() => "unreachable" as const);
  return watch === w && w.sourceId === id ? answer : undefined;
}

function prepareRival(w: Watching, track: Track, st: ResolvedStream): void {
  const id = w.sourceId;
  const rival: NonNullable<Watching["rival"]> = (w.rival = {});
  const o = resolveOptions(track);
  opts!.resolver
    .resolve(track, { ...o, exclude: [...(o?.exclude ?? []), st.via] })
    .then(async (next) => {
      if (watch !== w || w.sourceId !== id) return;
      rival.stream = next;
      if (opts?.probe) w.rivalProbe = await askServer(next, w, id);
    })
    .catch(() => {});
}

function watchTick(): void {
  const s = get();
  const key = s.keys[s.index];
  const track = s.tracks[s.index];
  const st = track && streams.get(track.id);
  if (
    !st ||
    !nativeLoaded ||
    !wantPlay ||
    nativeState !== PlaybackState.Buffering
  )
    return stopWatch();
  // iOS throttles a backgrounded app, so a song that buffers there says nothing about its source.
  if (AppState.currentState !== "active") return;
  if (watch?.key !== key) watch = newWatch(key, st);
  const w = watch;
  w.songMs += WATCH_MS;
  // A replacement source is being resolved: the budget runs, the old source is no longer judged.
  if (loading) return;
  const cur = sampleNow();
  w.sourceMs += WATCH_MS;
  if (progressed(w.last, cur)) {
    w.idleMs = 0;
    w.probe = undefined;
  } else w.idleMs += WATCH_MS;
  const kbps = kbpsOf(w.last, cur, WATCH_MS, st.bitrate);
  if (kbps !== undefined) opts?.onThroughput?.(kbps);
  w.last = cur;
  if (!w.gotData && hasData(cur, readsDirect(st))) {
    w.gotData = true;
    // Another source delivering proves the network was fine, so the ones that sent nothing were at fault.
    for (const via of w.suspects)
      if (via !== st.via) strikeAgainst(track.id, via);
    w.suspects = [];
  }
  if (
    !w.gotData &&
    !w.rival &&
    opts?.probe &&
    w.sourceMs >= PREPARE_AFTER_MS &&
    !onDevice(st)
  )
    prepareRival(w, track, st);
  if (shouldProbe(w) && !w.probing) {
    w.probing = true;
    const id = w.sourceId;
    void askServer(st, w, id).then((answer) => {
      w.probing = false;
      if (answer) w.probe = answer;
      if (answer === "refused") w.refused = true;
    });
  }
  if (
    !w.midSong &&
    w.sourceMs >= STUCK_RELOAD_MS &&
    cur.position < 0.05 &&
    (w.gotData || w.probe === "unreachable") &&
    !reloaded.has(key)
  )
    return reloadStuck(w, key, track);
  const v = judge(w);
  if (v.kind === "weak" && !w.weakShown) {
    w.weakShown = true;
    diag(
      "weak-connection",
      `${track.id} after ${Math.round(w.songMs / 1000)} s`,
    );
    opts?.onLoadIssue?.({ kind: "weak", track });
  } else if (v.kind === "failover") failOver(w, track, st, v.why);
  else if (v.kind === "giveup") {
    stopWatch();
    watch = undefined;
    giveUp(track, w.refused ? "refused" : "slow");
    void skipFailed(navGen, w.last.position);
  }
}

/** Loads the same stream into the player again, once per entry; the source is not blamed and keeps its turn. */
function reloadStuck(w: Watching, key: string, track: Track): void {
  reloaded.add(key);
  diag("reload-stuck", `${track.id} after ${Math.round(w.songMs / 1000)} s`);
  w.sourceMs = 0;
  w.idleMs = 0;
  w.gotData = false;
  w.probe = undefined;
  changedAt = Date.now();
  TrackPlayer.replaceMediaItem(get().index, mediaItem(key, track));
  TrackPlayer.play();
  w.last = sampleNow();
}

/** Hands a source that is not delivering to onError: the next source starts at once, from the one prepared if any. */
function failOver(
  w: Watching,
  track: Track,
  st: ResolvedStream,
  why: "refused" | "no-bytes" | "idle",
): void {
  const switchable =
    fromDisk.has(st) ||
    ((st.via.startsWith("youtube:") || st.via.startsWith("remux:")) &&
      (failedVia.get(track.id)?.size ?? 0) < MAX_SOURCE_SWITCHES);
  const rival = w.rival?.stream;
  if (why === "refused") w.refused = true;
  if (why === "no-bytes") w.suspects.push(st.via);
  incident = {
    why,
    rival:
      rival && !failedVia.get(track.id)?.has(rival.via) ? rival : undefined,
    songMs: w.songMs,
    midSong: w.midSong,
    refused: w.refused,
  };
  w.sourceId = ++sourceSeq;
  w.sourceMs = 0;
  w.idleMs = 0;
  w.gotData = false;
  w.probe = undefined;
  w.rivalProbe = undefined;
  w.rival = undefined;
  w.weakShown = false;
  const seconds = Math.round(w.songMs / 1000);
  const label = why === "no-bytes" ? "no data" : why;
  if (!switchable) {
    incident = undefined;
    stopWatch();
    watch = undefined;
    giveUp(track, w.refused ? "refused" : "slow");
    return void skipFailed(navGen, w.last.position);
  }
  void onError({
    code: "stalled",
    message: `Playback stalled after ${seconds} s (${label})${pathNow()}`,
  } as unknown as PlaybackErrorEvent);
}

/** The next stream for a source that stalled: the one prepared, JioSaavn when no more YouTube clients fit the budget, or a fresh resolve. */
async function nextStream(
  track: Track,
  force: boolean,
  note?: Incident,
): Promise<void> {
  const rival = note?.rival;
  if (rival) return void remember(track.id, rival);
  if (note && opts && saavnNext(note.songMs, note.midSong)) {
    try {
      const o = resolveOptions(track);
      remember(
        track.id,
        await opts.resolver.resolve(track, { ...o, skipYouTube: true }),
      );
      return;
    } catch {
      // No match there: the YouTube clients left get what remains of the budget.
    }
  }
  await resolveStream(track, force);
}

/** Tells the listener a song was given up on, and keeps it in the queue marked as failed. */
function giveUp(track: Track, reason: "slow" | "refused"): void {
  diag("gave-up", `${track.id}: ${reason}`);
  set({
    failed: { ...get().failed, [track.id]: reason },
    error:
      reason === "refused"
        ? "YouTube didn't send this song"
        : "Connection too slow",
  });
  opts?.onLoadIssue?.({ kind: "gave-up", track, reason });
}

/** Format, size, route and URL age of a stream, for the diagnostics log: "webm/opus 3.0MB cache 352m left". */
function streamInfo(st: ResolvedStream, key: string): string {
  const [type = "", codecs] = st.mimeType.split(";");
  const codec = /codecs="?([^".]+)/.exec(codecs ?? "")?.[1];
  const format = `${type.split("/")[1] ?? type}${codec ? `/${codec}` : ""}`;
  const bytes = streamBytes(st);
  const size = bytes > 0 ? ` ${(bytes / 1048576).toFixed(1)}MB` : "";
  const route = onDevice(st)
    ? "local"
    : onPlaylist.has(key)
      ? "playlist"
      : cacheable(st)
        ? "cache"
        : "direct";
  const left = Math.round((st.expiresAt - Date.now()) / 60_000);
  return `${format}${size} ${route}${onDevice(st) ? "" : ` ${left}m left`}`;
}

/** Where the native player stood when something went wrong: position, how far it had loaded, and its state. */
function playerNow(): string {
  const p = TrackPlayer.getProgress();
  const n = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : "?");
  return `at=${n(p.position)}s buffered=${n(p.buffered)}s cached=${n(p.cached)}s native=${nativeState}`;
}

/** How the current song reaches the player, for the diagnostics log: its playlist, direct, or through the cache. */
function pathNow(): string {
  const key = get().keys[get().index];
  const track = get().tracks[get().index];
  const st = track && streams.get(track.id);
  if (!st || onDevice(st)) return "";
  if (onPlaylist.has(key)) return " (playlist)";
  return cacheable(st) ? "" : " (direct)";
}

let tickRead: { key: string; at: number; sample: Sample } | undefined;

/** Reports how fast the song is arriving, from how much more of it the player holds than five seconds ago. */
function reportThroughput(key: string, st: ResolvedStream): void {
  const sample = sampleNow();
  const at = Date.now();
  const prev = tickRead;
  tickRead = { key, at, sample };
  const dt = prev ? at - prev.at : 0;
  if (!prev || prev.key !== key || dt > TICK_MS * 2) return;
  if (AppState.currentState !== "active") return;
  const kbps = kbpsOf(prev.sample, sample, dt, st.bitrate);
  if (kbps !== undefined) opts?.onThroughput?.(kbps);
}

function tick(): void {
  const s = get();
  const track = s.tracks[s.index];
  if (!track || !nativeLoaded) return;
  const { position, duration } = TrackPlayer.getProgress();
  if (position >= 1) failedStarts = 0;
  const playingStream = streams.get(track.id);
  if (playingStream && playing) {
    reportThroughput(s.keys[s.index], playingStream);
    if (position >= FORGIVE_SEC) {
      forgive(playingStream.via);
      if (s.failed[track.id]) {
        const { [track.id]: _, ...rest } = s.failed;
        set({ failed: rest });
      }
    }
  }
  const dur = chooseDuration(duration, track) || 0;
  if (!playedFired && (position >= 30 || (dur > 0 && position >= dur / 2))) {
    playedFired = true;
    opts?.onPlayed?.(track, Math.round(position));
  }
  // Played past 80%: counts as finished (the tick before the end always lands past it).
  if (!finishedFired && dur > 0 && position >= dur * FINISHED_AT) {
    finishedFired = true;
    emitPlayerEvent("finished", track);
  }
  if (Math.abs(position - savedPos) >= POS_EVERY_SEC) savePosition(position);
  // Backstop for a countdown the native timer let slip (it counts ticks, which stall when iOS pauses the app).
  if (
    playing &&
    typeof s.sleepAt === "number" &&
    Date.now() > s.sleepAt + SLEEP_GRACE_MS
  )
    return sleepNow("timer backstop");
  if (dur > 0 && dur - position < NEAR_END_SEC) ensureAhead();
  else refreshStaleAhead();
  guardEnd(position, duration, track);
  armEndFade(position, dur);
}

/**
 * Songs that belong together run into each other untouched: an album played through (same album, or an album
 * queue), and a long mix or a live stream (no length) at either end. Everything else may crossfade.
 */
function runsOn(from: Track, to: Track, dur: number): boolean {
  if (!dur || dur > MIX_SEC) return true;
  if ((to.durationSec ?? 0) > MIX_SEC) return true;
  if (opts?.gapless && !opts.gapless()) return false;
  const a = from.album?.id;
  const b = to.album?.id;
  if (a && b) return a === b;
  return get().source?.type === "album";
}

/** Crossfade: near the end, the song fades out over the set seconds and the next one fades in (one player, so they don't overlap). */
function armEndFade(position: number, dur: number): void {
  const secs = opts?.crossfadeSec?.() ?? 0;
  if (!secs || !playing || endFading || !dur || get().repeat === "one") return;
  const s = get();
  const n = Q.stepIndex(
    s.tracks.length,
    s.index,
    1,
    s.repeat === "all",
    Q.listStart(s),
  );
  // Nothing follows, or the next song continues this one: play on to the end, gapless.
  if (
    n === null ||
    n === s.index ||
    runsOn(s.tracks[s.index], s.tracks[n], dur)
  )
    return;
  const left = dur - position;
  if (left > secs + TICK_MS / 1000 || left < 1) return;
  const key = get().keys[get().index];
  clearTimeout(endFadeTimer);
  endFadeTimer = setTimeout(
    () => {
      if (!playing || get().keys[get().index] !== key) return;
      const now = dur - TrackPlayer.getProgress().position;
      if (now < 0.5) return;
      endFading = true;
      fadedOut = true;
      void ramp(0, now * 1000);
    },
    Math.max(0, (left - secs) * 1000),
  );
}

function trimSkip(on: boolean): void {
  if (on === trimSkipping) return;
  trimSkipping = on;
  opts?.trimSilence?.skip?.(on);
}

// Silence is only touched in the first and last seconds, so quiet passages inside a song play as recorded.
function trimStep(): void {
  const trim = opts?.trimSilence;
  const s = get();
  const track = s.tracks[s.index];
  if (!trim?.on() || !playing || !nativeLoaded || switching || !track)
    return trimSkip(false);
  const { position, duration } = TrackPlayer.getProgress();
  const dur = chooseDuration(duration, track) || 0;
  if (!dur || dur > MIX_SEC) return trimSkip(false);
  const left = dur - position;
  if (trim.skip)
    return trimSkip(position < TRIM_HEAD_SEC || left < TRIM_TAIL_SEC);
  const key = s.keys[s.index];
  if (
    left < TRIM_TAIL_SEC &&
    left > 1 &&
    position > TRIM_HEAD_SEC &&
    key !== trimmedKey &&
    (trim.silentMs?.() ?? 0) >= TRIM_SILENT_MS
  ) {
    trimmedKey = key;
    TrackPlayer.seekTo(dur - 0.3);
  }
}

/** A seek or resume away from the end undoes a crossfade that had started. */
function cancelEndFade(): void {
  clearTimeout(endFadeTimer);
  if (!endFading) return;
  endFading = false;
  fadedOut = false;
  applyVolume();
}

let sleepFade: { start: number; end: number } | undefined;
let sleepFadeTimer: ReturnType<typeof setTimeout> | undefined;

const sleepGain = (): number =>
  sleepFade
    ? equalPowerGain(
        sleepFade.end - Date.now(),
        sleepFade.end - sleepFade.start,
      )
    : 1;

function stopSleepFade(): void {
  clearTimeout(sleepFadeTimer);
  if (!sleepFade) return;
  sleepFade = undefined;
  set({ sleepFading: false });
  applyVolume();
}

/** The sleep timer's fade is ours rather than the native one: native steps once a second and only fades linearly. */
function armSleepFade(endAt: number, seconds: number): void {
  stopSleepFade();
  if (seconds <= 0) return;
  const start = endAt - seconds * 1000;
  const stepMs = Math.min(500, Math.max(FADE_STEP_MS, (seconds * 1000) / 300));
  const run = () => {
    if (!sleepFade) {
      sleepFade = { start, end: endAt };
      set({ sleepFading: true });
    }
    fadeGen++;
    setVolume(baseVolume() * sleepGain());
    if (Date.now() < endAt) sleepFadeTimer = setTimeout(run, stepMs);
  };
  sleepFadeTimer = setTimeout(run, Math.max(0, start - Date.now()));
}

const sleepDue = () =>
  get().sleepAt === "endOfTrack" && sleepKey === get().keys[get().index];

function sleepNow(reason: string): void {
  diag("sleep", reason);
  sleepKey = undefined;
  set({ sleepAt: undefined });
  TrackPlayer.cancelSleepTimer();
  pause();
  stopSleepFade();
}

// When the player's own length is wrong, end the song at its real length instead of playing silence.
// The native player reports the length the app gave it, so a song still going past that length is the sign.
function guardEnd(position: number, native: number, track: Track): void {
  clearTimeout(endTimer);
  const end = chooseDuration(native, track);
  if (!playing || !end || end > MIX_SEC) return;
  const left = end + END_GRACE_SEC - position;
  if (left > TICK_MS / 1000) return;
  const key = get().keys[get().index];
  endTimer = setTimeout(
    () => {
      if (get().keys[get().index] !== key || !playing) return;
      diag("duration-guard", `${track.id} ${Math.round(end)}s`);
      endByHand();
    },
    Math.max(0, left * 1000),
  );
}

// The player stopped on the last second and never said the song ended: move on as if it had.
function guardStop(): void {
  clearTimeout(stopTimer);
  const s = get();
  const track = s.tracks[s.index];
  if (!track || !nativeLoaded) return;
  const { position, duration } = TrackPlayer.getProgress();
  const end = chooseDuration(duration, track);
  if (!end || end - position > END_GRACE_SEC) return;
  const key = s.keys[s.index];
  stopTimer = setTimeout(() => {
    if (get().keys[get().index] !== key || playing || !wantPlay || loading)
      return;
    diag("stopped-at-end", `${track.id} at ${Math.round(position)}s`);
    endByHand();
  }, STOP_GRACE_MS);
}

/** A repeat-one loop began another play: counts it, and lets the last counted play move on. */
function countRepeat(): void {
  const left = get().repeatLeft;
  if (left === undefined) return;
  if (left > 1) return set({ repeatLeft: left - 1 });
  set({ repeat: "off", repeatLeft: undefined });
  TrackPlayer.setRepeatMode(NativeRepeat.Off);
  saveQueue();
}

function endByHand(): void {
  const s = get();
  const n = Q.stepIndex(
    s.tracks.length,
    s.index,
    1,
    s.repeat === "all",
    Q.listStart(s),
  );
  // "End of this song": stop, with the next song loaded for whenever play is pressed.
  if (sleepDue()) {
    sleepNow("end of song");
    if (n !== null && n !== s.index) void goTo(n, ++navGen, false);
    return;
  }
  if (s.repeat === "one" || n === s.index) {
    if (s.repeat === "one") countRepeat();
    TrackPlayer.seekTo(0);
    TrackPlayer.play();
    return;
  }
  if (n !== null && n !== s.index) void goTo(n, ++navGen, true);
  else {
    pause();
    seekTo(0);
  }
}

function savePosition(position: number): void {
  savedPos = position;
  const key = get().keys[get().index];
  if (key)
    void opts?.storage
      ?.set(POS_KEY, JSON.stringify({ key, position }))
      .catch(() => {});
}

function saveQueue(): void {
  if (!opts?.storage) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const s = get();
    const data = {
      tracks: s.tracks,
      keys: s.keys,
      index: s.index,
      original: s.original,
      head: s.head,
      source: s.source,
      shuffle: s.shuffle,
      repeat: s.repeat,
      normalize: s.normalize,
      radio: {
        on: s.radio,
        continuation: radio.continuation,
        playlistId: radio.playlistId,
        endless: radio.endless,
      },
    };
    void opts?.storage?.set(QUEUE_KEY, JSON.stringify(data)).catch(() => {});
  }, SAVE_MS);
}

async function restore(): Promise<void> {
  const storage = opts?.storage;
  if (!storage) return;
  const [rawQ, rawP] = await Promise.all([
    storage.get(QUEUE_KEY),
    storage.get(POS_KEY),
  ]);
  if (!rawQ || get().tracks.length) return;
  const d = JSON.parse(rawQ) as {
    tracks: Track[];
    keys: string[];
    index: number;
    original: string[] | null;
    head?: string | null;
    source?: StoreState["source"];
    shuffle: boolean;
    repeat: RepeatMode;
    normalize: boolean;
    radio?: {
      on: boolean;
      continuation?: string;
      playlistId?: string;
      endless?: boolean;
    };
  };
  if (!Array.isArray(d.tracks) || d.tracks.length !== d.keys?.length) return;
  const pos = rawP
    ? (JSON.parse(rawP) as { key: string; position: number })
    : undefined;
  const at = pos ? d.keys.indexOf(pos.key) : -1;
  const index = Q.clamp(at >= 0 ? at : d.index, 0, d.tracks.length - 1);
  radio = {
    continuation: d.radio?.continuation,
    playlistId: d.radio?.playlistId,
    endless: d.radio?.endless,
    busy: false,
    done: false,
  };
  if (at >= 0 && pos) pendingSeek = { key: pos.key, position: pos.position };
  savedPos = pendingSeek?.position ?? 0;
  set({
    tracks: d.tracks,
    keys: d.keys,
    index,
    original: d.original ?? null,
    head: d.head ?? null,
    source: d.source,
    shuffle: !!d.shuffle,
    repeat: d.repeat ?? "off",
    normalize: d.normalize ?? true,
    radio: !!d.radio?.on,
    endless: d.radio?.endless,
  });
  TrackPlayer.setRepeatMode(NATIVE_REPEAT[get().repeat]);
  syncStatus();
}

/** Idempotent. The sync part runs before the first await so headless starts get handlers. */
export function setupPlayer(o: SetupOptions): Promise<void> {
  opts = o;
  if (setupPromise) return setupPromise;
  TrackPlayer.setupPlayer({
    contentType: "music",
    handleAudioBecomingNoisy: o.pauseOnDisconnect ?? true,
    android: { wakeMode: "network" },
    cache: {
      maxSizeBytes: CACHE_BYTES,
      preloading: { window: PRELOAD_WINDOW },
    },
  });
  TrackPlayer.setCommands({
    capabilities: [
      PlayerCommand.PlayPause,
      PlayerCommand.Next,
      PlayerCommand.Previous,
      PlayerCommand.Seek,
    ],
  });
  TrackPlayer.registerRemoteHandlers({
    play: () => resume(),
    pause: () => pause(),
    next: () => (userMove(), step(1)),
    previous: () => (userMove(), back()),
    seek: ({ position }) => seekTo(position),
  });
  TrackPlayer.addEventListener(
    Event.MediaItemTransition,
    ({ item, reason }) => {
      if (!item?.mediaId) return;
      changedAt = Date.now();
      entered(item.mediaId, reason === "seek" || reason === "playlistChanged");
      if (reason === "repeat") {
        countRepeat();
        playedFired = finishedFired = false;
        emitPlayerEvent("seeked", get().tracks[get().index]);
      }
    },
  );
  TrackPlayer.addEventListener(Event.PlaybackStateChanged, ({ state }) => {
    nativeState = state;
    syncStatus();
    armWatch();
  });
  // Going to the background mid-song: re-assert playback, but never over a call or Siri pause.
  AppState.addEventListener("change", (st) => {
    if (wantPlay) diag("app", `${st} native=${nativeState}`);
    // Bytes that stopped while iOS had the app throttled are not the source's silence.
    if (st === "active" && watch) {
      watch.idleMs = 0;
      watch.probe = undefined;
    }
    if (st === "background" && wantPlay && nativeLoaded && playing) {
      diag("background-nudge");
      TrackPlayer.play();
    }
  });
  TrackPlayer.addEventListener(Event.IsPlayingChanged, ({ playing: on }) => {
    // A pause nobody asked for: a call, Siri, another app or headphones unplugged (not a song still loading).
    const settling =
      Date.now() - changedAt < SETTLE_MS &&
      (nativeState === PlaybackState.Ready ||
        nativeState === PlaybackState.Buffering);
    if (!on && wantPlay && !loading && !settling) {
      // A browser reports every wait for data as a pause; only a real one is worth a log line.
      if (nativeState !== PlaybackState.Buffering)
        diag("paused-by-system", nativeState);
      guardStop();
    }
    playing = on;
    if (!on) checkSavedCopy();
    if (on) {
      if (tapAt) {
        const now = get();
        diag(
          "start-latency",
          `${now.tracks[now.index]?.id} ${Date.now() - tapAt} ms`,
        );
        tapAt = 0;
      }
      watch = undefined;
      stopWatch();
    }
    armSkip();
    clearInterval(ticker);
    ticker = on ? setInterval(tick, TICK_MS) : undefined;
    clearInterval(trimTimer);
    trimTimer =
      on && opts?.trimSilence ? setInterval(trimStep, TRIM_STEP_MS) : undefined;
    if (!on) {
      trimSkip(false);
      tick();
    }
    syncStatus();
  });
  TrackPlayer.addEventListener(Event.PlaybackError, (e) => onError(e));
  TrackPlayer.addEventListener(Event.SleepTimerTriggered, () => {
    wantPlay = false;
    sleepKey = undefined;
    set({ sleepAt: undefined });
    stopSleepFade();
  });
  setupPromise = loadStreams()
    .catch(() => {})
    .then(restore)
    .catch(() => {});
  return setupPromise;
}

let savedCopyTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * A song on the phone that left the player idle and silent: its file is gone or unreadable, so fetch it again
 * (the cache may have been cleared to make room). A file still opening reads as idle for a moment, so the check
 * waits out the settle time first and looks again.
 */
function checkSavedCopy(): void {
  const here = get();
  const st = streams.get(here.tracks[here.index]?.id ?? "");
  if (
    playing ||
    !wantPlay ||
    loading ||
    nativeState !== PlaybackState.Idle ||
    !st ||
    !onDevice(st)
  )
    return;
  const wait = SETTLE_MS - (Date.now() - changedAt);
  if (wait > 0) {
    clearTimeout(savedCopyTimer);
    savedCopyTimer = setTimeout(checkSavedCopy, wait + 50);
    return;
  }
  void onError({
    code: "source",
    message: "The saved copy couldn't be opened",
  } as unknown as PlaybackErrorEvent);
}

/** A song change someone asked for: clears the error and gives the skip guard a fresh count. */
function userMove(): void {
  failedStarts = 0;
  userScan = true;
  set({ error: undefined });
}

function step(dir: 1 | -1): Promise<void> {
  const s = get();
  const n = Q.stepIndex(
    s.tracks.length,
    s.index,
    dir,
    s.repeat === "all",
    Q.listStart(s),
  );
  if (n === null) {
    userScan = false;
    return Promise.resolve();
  }
  return goTo(n, ++navGen, true, fadeOutCurrent(), dir);
}

function back(): Promise<void> {
  const pos = nativeLoaded ? TrackPlayer.getProgress().position : 0;
  const s = get();
  if (
    pos > 3 ||
    Q.stepIndex(s.tracks.length, s.index, -1, s.repeat === "all") === null
  ) {
    userScan = false;
    seekTo(0);
    return Promise.resolve();
  }
  return step(-1);
}

function pause(): void {
  wantPlay = false;
  if (nativeLoaded) {
    TrackPlayer.pause();
    savePosition(TrackPlayer.getProgress().position);
  }
  emitPlayerEvent("paused", get().tracks[get().index]);
}

async function resume(): Promise<void> {
  const s = get();
  if (!s.tracks.length || !opts) return;
  failedStarts = 0;
  if (!nativeLoaded) return goTo(s.index, ++navGen);
  wantPlay = true;
  const key = s.keys[s.index];
  // A long pause can outlive the URL, an errored item needs a new one, and a saved copy replaces both.
  const saved = savedCopy(s.tracks[s.index].id);
  if (
    !isFresh(live.get(key)) ||
    nativeState === PlaybackState.Error ||
    (saved && live.get(key) !== saved.expiresAt)
  )
    await swapCurrent(live.has(key));
  else {
    TrackPlayer.play();
    syncStatus();
  }
  ensureAhead();
}

/** Re-resolves the current entry and swaps it in at the same position. */
async function swapCurrent(force: boolean): Promise<void> {
  const s = get();
  const position = TrackPlayer.getProgress().position;
  const gen = ++navGen;
  switching = false;
  loading = true;
  syncStatus();
  const ok = await ensureReady(s.index, force);
  loading = false;
  if (gen !== navGen) return;
  if (!ok) return step(1);
  if (position > 0) TrackPlayer.seekTo(position);
  if (wantPlay) TrackPlayer.play();
  syncStatus();
}

function seekTo(sec: number): void {
  const s = get();
  const real = trustedDuration(s.tracks[s.index]);
  if (real) sec = Math.min(sec, Math.max(0, real - 1));
  if (nativeLoaded && !switching) {
    TrackPlayer.seekTo(sec);
    cancelEndFade();
    clearTimeout(skipTimer);
    skipTimer = setTimeout(armSkip, 300);
  } else if (s.keys[s.index])
    pendingSeek = { key: s.keys[s.index], position: sec };
  savePosition(sec);
  emitPlayerEvent("seeked", s.tracks[s.index]);
}

function mutate(q: Q.Queue): void {
  set({
    tracks: q.tracks,
    keys: q.keys,
    index: q.index,
    original: q.original,
    head: q.head,
  });
  saveQueue();
  syncStatus();
}

export const player: Player = {
  play: (tracks, startIndex = 0, o = {}) => start(tracks, startIndex, o),
  async playRadio(seed: RadioSeed) {
    const catalog = need().catalog;
    if (!catalog) throw new Error("playRadio needs a catalog");
    const gen = ++navGen;
    // Supersedes any song switch; start() opens a new one.
    switching = false;
    loading = true;
    syncStatus();
    try {
      const res = await catalog.upNext({
        videoId: seed.videoId,
        playlistId: seed.playlistId,
      });
      if (gen !== navGen) return;
      loading = false;
      // The seed stays first; disliked songs drop from the rest of the station.
      const skip = opts?.skipTrack;
      await start(
        res.tracks.filter((t, i) => i === 0 || !skip?.(t)),
        0,
        {
          source: {
            type: "radio",
            id: seed.playlistId ?? seed.videoId,
            title: seed.title,
          },
          radio: true,
        },
        {
          continuation: res.continuation,
          playlistId: res.playlistId ?? seed.playlistId,
        },
      );
    } catch (e) {
      loading = false;
      set({ error: errorText(e) });
      syncStatus();
    }
  },
  toggle() {
    const st = get().status;
    if (st === "playing" || st === "buffering" || st === "loading") pause();
    else void resume();
  },
  pause,
  resume: () => void resume(),
  next() {
    const s = get();
    emitPlayerEvent("skipped", s.tracks[s.index]);
    userMove();
    void step(1);
  },
  previous() {
    userMove();
    void back();
  },
  seekTo,
  addNext(track) {
    const q = Q.insertNext(get(), track);
    mutate(q);
    const at = get().tracks.length === 1 ? 0 : q.index + 1;
    if (nativeLoaded) TrackPlayer.insertMediaItem(at, itemAt(at));
    ensureAhead();
  },
  addToQueue(track) {
    appendEntries([track]);
  },
  move(from, to) {
    const q = Q.move(get(), from, to);
    if (q === get()) return;
    mutate(q);
    if (nativeLoaded) TrackPlayer.moveMediaItem(from, to);
    ensureAhead();
  },
  remove(index) {
    const s = get();
    if (index < 0 || index >= s.tracks.length) return;
    const wasCurrent = index === s.index;
    live.delete(s.keys[index]);
    mutate(Q.remove(s, index));
    if (!nativeLoaded) return syncStatus();
    if (!get().tracks.length) {
      TrackPlayer.clear();
      nativeLoaded = false;
      currentKey = undefined;
      return syncStatus();
    }
    TrackPlayer.removeMediaItem(index);
    if (wasCurrent) entered(get().keys[get().index], true);
    else ensureAhead();
  },
  skipTo(index) {
    userMove();
    void goTo(index, ++navGen);
  },
  setAutoplay(on) {
    radio.endless = on;
    radio.done = false;
    // Off also ends a radio station at the last song it has.
    set(on ? { endless: on } : { endless: on, radio: false });
    saveQueue();
    void refill();
  },
  clearHistory() {
    const s = get();
    if (!s.index) return;
    const gone = s.keys.slice(0, s.index);
    gone.forEach((k) => live.delete(k));
    mutate(Q.clearHistory(s));
    if (nativeLoaded) TrackPlayer.removeMediaItems(0, s.index);
  },
  setShuffle(on) {
    const s = get();
    if (on === s.shuffle) return;
    const q = on ? Q.shuffle(s) : Q.unshuffle(s);
    set({ shuffle: on });
    mutate(q);
    syncNativeOrder(s.index, s.tracks.length);
    ensureAhead();
  },
  setRepeat(mode) {
    set({ repeat: mode, repeatLeft: undefined });
    if (nativeLoaded) TrackPlayer.setRepeatMode(NATIVE_REPEAT[mode]);
    saveQueue();
  },
  repeatTimes(plays) {
    const n = Math.round(plays);
    if (n < 2) return player.setRepeat("off");
    set({ repeat: "one", repeatLeft: n - 1 });
    if (nativeLoaded) TrackPlayer.setRepeatMode(NativeRepeat.One);
    saveQueue();
  },
  setSleepTimer(value) {
    sleepKey = undefined;
    stopSleepFade();
    if (value === null) {
      TrackPlayer.cancelSleepTimer();
      set({ sleepAt: undefined });
    } else if (
      value === "endOfQueue" &&
      get().index < get().tracks.length - 1
    ) {
      TrackPlayer.cancelSleepTimer();
      // A repeating queue has no end.
      if (get().repeat !== "off") player.setRepeat("off");
      set({ sleepAt: "endOfQueue" });
    } else if (value === "endOfTrack" || value === "endOfQueue") {
      sleepKey = get().keys[get().index];
      if (nativeLoaded) TrackPlayer.sleepAfterMediaItemAtIndex(get().index);
      set({ sleepAt: "endOfTrack" });
    } else {
      const seconds = Math.max(1, Math.round(value * 60));
      const fade = Math.max(0, opts?.sleepFadeSec?.() ?? 10);
      TrackPlayer.sleepAfterTime(seconds, { fadeOutSeconds: 0 });
      const endAt = Date.now() + seconds * 1000;
      set({ sleepAt: endAt });
      armSleepFade(endAt, Math.min(fade, seconds));
    }
  },
  setNormalize(on) {
    set({ normalize: on });
    applyVolume();
    saveQueue();
  },
};

function readProgress(): Progress {
  if (nativeLoaded && !switching) {
    const { position, duration, buffered } = TrackPlayer.getProgress();
    const track = get().tracks[get().index];
    const dur = chooseDuration(duration, track);
    return {
      position: Math.min(position, dur || position),
      duration: dur,
      buffered,
    };
  }
  const s = get();
  return {
    position:
      pendingSeek && pendingSeek.key === s.keys[s.index]
        ? pendingSeek.position
        : 0,
    duration: s.tracks[s.index]?.durationSec ?? 0,
    buffered: 0,
  };
}

/** One synchronous progress read, for controllers outside React (the Live Activity). */
export const getProgress = (): Progress => readProgress();

// One poll serves every progress reader (scrubber, lyrics, mini player), and readers re-render only when it moved.
let shownProgress: Progress | undefined;
const progressReaders = new Set<() => void>();
let progressPoll: ReturnType<typeof setInterval> | undefined;
let progressApp: { remove: () => void } | undefined;

// Moves under half a second count as the same, so paused screens don't redraw and a render can read twice.
const sameProgress = (a: Progress, b: Progress) =>
  Math.abs(a.position - b.position) < 0.5 &&
  a.duration === b.duration &&
  Math.abs(a.buffered - b.buffered) < 1;

function readShown(): Progress {
  const now = readProgress();
  if (!shownProgress || !sameProgress(shownProgress, now)) shownProgress = now;
  return shownProgress;
}

/** What a render sees: the last poll while anyone is listening, a fresh read otherwise. */
const progressNow = (): Progress =>
  progressReaders.size && shownProgress ? shownProgress : readShown();

function pollProgress(): void {
  const before = shownProgress;
  if (readShown() !== before) progressReaders.forEach((cb) => cb());
}

function pollWhile(active: boolean): void {
  clearInterval(progressPoll);
  progressPoll = active ? setInterval(pollProgress, 1000) : undefined;
}

function subscribeProgress(cb: () => void): () => void {
  progressReaders.add(cb);
  if (progressReaders.size === 1) {
    pollWhile(AppState.currentState === "active");
    progressApp = AppState.addEventListener("change", (st) => {
      if (st === "active") pollProgress();
      pollWhile(st === "active");
    });
  }
  pollProgress();
  return () => {
    progressReaders.delete(cb);
    if (progressReaders.size) return;
    pollWhile(false);
    progressApp?.remove();
    progressApp = undefined;
  };
}

/** Polls once a second while the app is in the foreground; nothing runs in the background. */
export function useProgress(): Progress {
  return useSyncExternalStore(subscribeProgress, progressNow);
}

/** Test hook: forget module state between tests. */
export function __resetForTests(): void {
  opts = null;
  quietStart = undefined;
  userScan = false;
  setupPromise = null;
  streams.clear();
  inflight.clear();
  upgraded.clear();
  reloaded.clear();
  live.clear();
  retried.clear();
  failedVia.clear();
  avoidVia.clear();
  strikes.clear();
  watch = undefined;
  incident = undefined;
  stopWatch();
  failedStarts = 0;
  changedAt = 0;
  onPlaylist.clear();
  playlistsOff = false;
  segments.clear();
  endFading = false;
  clearTimeout(endFadeTimer);
  clearTimeout(skipTimer);
  clearTimeout(streamsTimer);
  nativeLoaded = false;
  sleepKey = undefined;
  pendingSeek = undefined;
  switching = false;
  shownProgress = undefined;
  navGen = 0;
  queueGen = 0;
  radio = {
    continuation: undefined,
    playlistId: undefined,
    endless: undefined,
    busy: false,
    done: false,
  };
  currentKey = undefined;
  playedFired = false;
  finishedFired = false;
  ahead = AHEAD;
  wantPlay = false;
  loading = false;
  playing = false;
  nativeState = PlaybackState.Idle;
  clearInterval(ticker);
  clearInterval(trimTimer);
  trimSkipping = false;
  trimmedKey = undefined;
  clearTimeout(sleepFadeTimer);
  sleepFade = undefined;
  clearTimeout(saveTimer);
}

import {
  bestThumbnail,
  type ResolvedStream,
  type Track,
} from "@pawse/music-core";
import { onPlayerEvent, setPrefetchAhead } from "@pawse/player";
import { fetch as expoFetch } from "expo/fetch";
import { Directory, File, Paths } from "expo-file-system";
import * as Network from "expo-network";
import { useMemo } from "react";
import { Platform } from "react-native";
import { create, useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";
import { lowEnd } from "../lib/device-tier";
import {
  type NetworkKind,
  networkKind,
  networkStore,
  refreshNetworkKind,
} from "../lib/net";
import {
  autoIsLow,
  effectiveQuality,
  isLowData,
  keepQuality,
  useLowData,
} from "../lib/quality";
import { autoDownloadMode } from "../lib/settings";
import { resolver, setLocalLookup, ytv } from "./clients";
import {
  createDownloadManager,
  type DownloadDeps,
  type DownloadEntry,
  type DownloadState,
  type IndexState,
  type LiveState,
  pickEvictions,
  playStats,
} from "./downloads-core";
import { onLike, useLibrary } from "./library";
import { kv } from "./storage";

export type { DownloadEntry, DownloadState } from "./downloads-core";

const FAR_FUTURE = Date.UTC(2100, 0, 1);
const native = Platform.OS !== "web";

const settings = () => useLibrary.getState().settings;

const index = create<IndexState>()(
  persist(() => ({ entries: {} }), {
    name: "pawse.downloads.v1",
    storage: createJSONStorage(() => kv),
    version: 1,
  }),
);
const live = create<LiveState>()(() => ({ progress: {} }));
// Played songs kept for offline play: same manager, own index and folder, never mixed with user downloads.
const cacheIndex = create<IndexState>()(
  persist(() => ({ entries: {} }), {
    name: "pawse.cache.v1",
    storage: createJSONStorage(() => kv),
    version: 1,
  }),
);
const cacheLive = create<LiveState>()(() => ({ progress: {} }));

function lazyDir(name: string): () => Directory {
  let d: Directory | undefined;
  return () => {
    if (!d) {
      d = new Directory(Paths.document, name);
      if (!d.exists) d.create({ intermediates: true });
    }
    return d;
  };
}
const downloadsDir = lazyDir("downloads");
const cacheDir = lazyDir("song-cache");
const safeDelete = (f: File) => {
  try {
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
};

export async function fetchRange(
  url: string,
  headers: Record<string, string> | undefined,
  start: number,
  end: number,
) {
  const res = await expoFetch(url, {
    headers: { ...headers, Range: `bytes=${start}-${end}` },
  });
  const total = Number(
    res.headers.get("content-range")?.match(/\/(\d+)\s*$/)?.[1],
  );
  const bytes =
    res.status === 200 || res.status === 206
      ? new Uint8Array(await res.arrayBuffer())
      : new Uint8Array(0);
  return { status: res.status, bytes, total: total > 0 ? total : undefined };
}

type FileDeps = Omit<DownloadDeps, "resolve" | "canDownload">;
function fileDeps(dir: () => Directory): FileDeps {
  const fileAt = (name: string) => new File(dir(), name);
  const part = (id: string) => fileAt(`${id}.part`);
  return {
    fetchRange,
    partSize: (id) => {
      const f = part(id);
      return f.exists ? f.size : 0;
    },
    append(id, bytes) {
      const f = part(id);
      if (!f.exists) f.create();
      f.write(bytes, { append: true });
    },
    discardPart: (id) => safeDelete(part(id)),
    finish(id, ext) {
      const name = `${id}.${ext}`;
      safeDelete(fileAt(name));
      part(id).moveSync(fileAt(name));
      return name;
    },
    async saveArt(id, track) {
      const url = bestThumbnail(track.thumbnails, 544);
      if (!url) return undefined;
      const name = `${id}.jpg`;
      safeDelete(fileAt(name));
      await File.downloadFileAsync(url, fileAt(name), { idempotent: true });
      return name;
    },
    removeFiles(e) {
      safeDelete(part(e.id));
      if (e.file) safeDelete(fileAt(e.file));
      if (e.art) safeDelete(fileAt(e.art));
    },
  };
}

async function canDownload(): Promise<true | "wifi" | "offline"> {
  const s = await Network.getNetworkStateAsync();
  if (s.isConnected === false || s.isInternetReachable === false)
    return "offline";
  if (
    settings().wifiOnly &&
    s.type !== Network.NetworkStateType.WIFI &&
    s.type !== Network.NetworkStateType.ETHERNET
  )
    return "wifi";
  return true;
}

const manager = createDownloadManager(index, live, {
  ...fileDeps(downloadsDir),
  resolve: (track) =>
    resolver.resolve(track, {
      quality: settings().downloadQuality,
      remoteOnly: true,
    }),
  canDownload,
});

// A downloaded video is its sound (an ordinary download, so it plays in the music player) plus a picture-only file
// that plays muted alongside it, the way the player's Video side does online.
const videoIndex = create<IndexState>()(
  persist(() => ({ entries: {} }), {
    name: "pawse.video-downloads.v1",
    storage: createJSONStorage(() => kv),
    version: 1,
  }),
);
const videoLive = create<LiveState>()(() => ({ progress: {} }));
const videoDir = lazyDir("video-downloads");
// The height each video was asked for, so a restart resumes the same file.
const videoHeights = create<{ h: Record<string, number> }>()(
  persist(() => ({ h: {} }), {
    name: "pawse.video-heights.v1",
    storage: createJSONStorage(() => kv),
    version: 1,
  }),
);
const VIDEO_HEIGHT = 720;

const videoManager = createDownloadManager(videoIndex, videoLive, {
  ...fileDeps(videoDir),
  saveArt: async () => undefined,
  async resolve(track) {
    const max = videoHeights.getState().h[track.id] ?? VIDEO_HEIGHT;
    // Above 1080p is AV1 only. Decided by the height asked for, so a resumed file stays the same one.
    const s = await ytv.resolveStream(track.id, {
      maxHeight: 4320,
      av1: max > 1080,
    });
    const fits = s.variants.filter((p) => (p.height ?? 0) <= max);
    const top = fits[0]?.height;
    // The tallest that fits; at that height 30 fps when there's a choice, as it's half the size.
    const v =
      fits.find((p) => p.height === top && (p.fps ?? 30) <= 30) ??
      fits[0] ??
      s.variants[s.variants.length - 1];
    return {
      url: v.url,
      mimeType: v.mimeType,
      bitrate: v.bitrate,
      contentLength: v.contentLength,
      expiresAt: s.expiresAt,
      headers: s.headers,
      durationSec: s.durationSec,
      via: s.via,
    };
  },
  canDownload,
});

/** Low quality on mobile data, or Wi-Fi only, keeps caching off mobile data. */
const cacheBlockedOn = (kind: NetworkKind) =>
  kind === "cellular" && (isLowData() || settings().wifiOnly);

const cacheManager = createDownloadManager(cacheIndex, cacheLive, {
  ...fileDeps(cacheDir),
  // Kept at the listener's own quality: a copy made while Automatic was stepping down would stay low-quality for good.
  resolve: (track) =>
    resolver.resolve(track, { remoteOnly: true, quality: keepQuality() }),
  async canDownload() {
    const kind = await refreshNetworkKind().catch(networkKind);
    if (kind === "offline") return "offline";
    return cacheBlockedOn(kind) ? "wifi" : true;
  },
});

function stream(
  store: typeof index,
  dir: () => Directory,
  id: string,
): ResolvedStream | undefined {
  const e = store.getState().entries[id];
  if (e?.state !== "done" || !e.file) return undefined;
  const f = new File(dir(), e.file);
  if (!f.exists) return undefined;
  return {
    url: f.uri,
    mimeType: e.mimeType ?? "audio/mp4",
    bitrate: 0,
    contentLength: e.bytes || undefined,
    expiresAt: FAR_FUTURE,
    loudnessDb: e.loudnessDb,
    durationSec: e.durationSec,
    via: "local",
  };
}

// HE-AAC (YouTube's 48 kbps Low) sounds muddy; a cached copy of it is dropped as soon as a better stream is wanted.
const lowCopy = (s: ResolvedStream) => /mp4a\.40\.(5|29)\b/i.test(s.mimeType);

/** The downloaded (or cached) copy as a stream, or undefined; used by the resolver so playback works offline. */
export function localStream(id: string): ResolvedStream | undefined {
  if (!native) return undefined;
  const kept = stream(index, downloadsDir, id);
  if (kept) return kept;
  const cached = stream(cacheIndex, cacheDir, id);
  if (
    cached &&
    lowCopy(cached) &&
    effectiveQuality() !== "saver" &&
    networkKind() !== "offline"
  ) {
    queueMicrotask(() => cacheManager.remove(id));
    return undefined;
  }
  return cached;
}

/** file:// uri of the saved artwork, for offline rows. */
export function localArtwork(id: string): string | undefined {
  if (!native) return undefined;
  const d = index.getState().entries[id]?.art;
  if (d) return new File(downloadsDir(), d).uri;
  const c = cacheIndex.getState().entries[id]?.art;
  return c ? new File(cacheDir(), c).uri : undefined;
}

export const isDownloaded = (id: string) =>
  index.getState().entries[id]?.state === "done";
const isCached = (id: string) =>
  cacheIndex.getState().entries[id]?.state === "done";
/** Downloaded or cached: plays without a connection. */
export const isAvailableOffline = (id: string) =>
  isDownloaded(id) || isCached(id);

/** Roughly 128 kbps and up: good enough to keep when High quality is asked for. */
const HIGH_KBPS = 100;

// A song auto cache already kept moves into downloads instead of downloading again.
function adoptCached(track: Track): boolean {
  const e = cacheIndex.getState().entries[track.id];
  if (e?.state !== "done" || !e.file || index.getState().entries[track.id])
    return false;
  const sec = track.durationSec ?? e.track.durationSec ?? 0;
  const kbps = sec > 0 ? (e.bytes * 8) / sec / 1000 : 0;
  if (settings().downloadQuality === "high" && kbps < HIGH_KBPS) return false;
  try {
    const audio = new File(cacheDir(), e.file);
    if (!audio.exists) return false;
    audio.moveSync(new File(downloadsDir(), e.file));
    let art: string | undefined;
    if (e.art) {
      const pic = new File(cacheDir(), e.art);
      if (pic.exists) {
        pic.moveSync(new File(downloadsDir(), e.art));
        art = e.art;
      }
    }
    index.setState((s) => ({
      entries: { ...s.entries, [e.id]: { ...e, art, addedAt: Date.now() } },
    }));
    return true;
  } catch {
    return false;
  }
}

export function download(track: Track): void {
  if (native && track.source !== "local" && !adoptCached(track))
    manager.download(track);
}
export function downloadMany(tracks: Track[]): void {
  if (!native) return;
  manager.downloadMany(
    tracks.filter((t) => t.source !== "local" && !adoptCached(t)),
  );
}
export const removeDownload = (id: string) => {
  manager.remove(id);
  videoManager.remove(id);
};
/** Removes a video's picture, and its sound only when it came with the video rather than as a song. */
export const removeVideoDownload = (id: string) => {
  videoManager.remove(id);
  if (index.getState().entries[id]?.track.kind === "video") manager.remove(id);
};
export function removeAllDownloads(): void {
  for (const id of Object.keys(index.getState().entries)) manager.remove(id);
  for (const id of Object.keys(videoIndex.getState().entries))
    videoManager.remove(id);
}

/** Saves a video for offline: its sound as a download, and its picture at up to `height`. */
export function downloadVideo(track: Track, height: number): void {
  if (!native) return;
  videoHeights.setState((s) => ({ h: { ...s.h, [track.id]: height } }));
  download(track);
  videoManager.download(track);
}

/** file:// uri of a downloaded video's picture. */
export function localVideo(id: string): string | undefined {
  if (!native) return undefined;
  const e = videoIndex.getState().entries[id];
  if (e?.state !== "done" || !e.file) return undefined;
  const f = new File(videoDir(), e.file);
  return f.exists ? f.uri : undefined;
}

/** A video download's state and 0–1 progress across its sound and picture. */
export function useVideoDownload(id: string): {
  state: DownloadState | undefined;
  progress: number;
} {
  const a = useDownload(id);
  const vState = useStore(videoIndex, (s) => s.entries[id]?.state);
  const p = useStore(
    videoLive,
    useShallow((s) => s.progress[id] ?? { bytes: 0, total: undefined }),
  );
  const vProgress =
    vState === "done" ? 1 : p.total ? Math.min(1, p.bytes / p.total) : 0;
  if (!vState) return { state: undefined, progress: 0 };
  const states = [a.state, vState];
  const state: DownloadState = states.includes("error")
    ? "error"
    : states.every((x) => x === "done")
      ? "done"
      : states.includes("downloading")
        ? "downloading"
        : "queued";
  // The picture is most of the bytes.
  return { state, progress: a.progress * 0.15 + vProgress * 0.85 };
}
/** Tries one failed download again (its sound, and its picture when it is a video). */
export function retryDownload(track: Track): void {
  if (index.getState().entries[track.id]?.state === "error")
    manager.download(track);
  if (videoIndex.getState().entries[track.id]?.state === "error")
    videoManager.download(track);
}
export const retryDownloads = () => {
  manager.retryFailed();
  videoManager.retryFailed();
};

/** Saved video pictures by id, with live progress; in Downloads a video is its sound plus this. */
export function useVideoDownloads(): Record<string, DownloadRow> {
  const entries = useStore(videoIndex, (s) => s.entries);
  const progress = useStore(videoLive, (s) => s.progress);
  return useMemo(
    () =>
      Object.fromEntries(
        summarize(entries, progress).list.map((r) => [r.id, r]),
      ),
    [entries, progress],
  );
}

/** The height a video was saved at (the tallest it had up to this). */
export const videoDownloadHeight = (id: string): number =>
  videoHeights.getState().h[id] ?? VIDEO_HEIGHT;

/** Bytes on disk for downloads (finished plus in progress). */
export function storageUsed(): number {
  const used = (store: typeof index, progress: LiveState["progress"]) =>
    Object.values(store.getState().entries).reduce(
      (sum, e) => sum + (progress[e.id]?.bytes ?? e.bytes),
      0,
    );
  return (
    used(index, live.getState().progress) +
    used(videoIndex, videoLive.getState().progress)
  );
}

/** One track's state and 0–1 progress; state is undefined when it is not downloaded. */
export function useDownload(id: string): {
  state: DownloadState | undefined;
  progress: number;
} {
  const state = useStore(index, (s) => s.entries[id]?.state);
  const p = useStore(
    live,
    useShallow((s) => s.progress[id] ?? { bytes: 0, total: undefined }),
  );
  const progress =
    state === "done" ? 1 : p.total ? Math.min(1, p.bytes / p.total) : 0;
  return { state, progress };
}

export type DownloadRow = DownloadEntry & { progress: number };

function summarize(
  entries: IndexState["entries"],
  progress: LiveState["progress"],
) {
  let totalBytes = 0;
  let active = 0;
  const list: DownloadRow[] = [];
  for (const e of Object.values(entries)) {
    const p = progress[e.id];
    const bytes = p?.bytes ?? e.bytes;
    const total = p?.total ?? e.total;
    totalBytes += bytes;
    if (e.state === "downloading" || e.state === "queued") active++;
    list.push({
      ...e,
      bytes,
      progress: e.state === "done" ? 1 : total ? Math.min(1, bytes / total) : 0,
    });
  }
  list.sort((a, b) => b.addedAt - a.addedAt);
  return { list, totalBytes, active };
}

/** Every download, newest first, with live progress, total bytes and how many are still running. */
export function useDownloads(): {
  list: DownloadRow[];
  totalBytes: number;
  active: number;
} {
  const entries = useStore(index, (s) => s.entries);
  const progress = useStore(live, (s) => s.progress);
  return useMemo(() => summarize(entries, progress), [entries, progress]);
}

/** Every download, newest first, without live progress: a progress tick then re-renders only the row showing it. */
export function useDownloadEntries(): DownloadEntry[] {
  const entries = useStore(index, (s) => s.entries);
  return useMemo(
    () => Object.values(entries).sort((a, b) => b.addedAt - a.addedAt),
    [entries],
  );
}

/** Saved video pictures by id, without live progress. */
export function useVideoEntries(): Record<string, DownloadEntry> {
  return useStore(videoIndex, (s) => s.entries);
}

/** Bytes saved and how many are still running. It changes with every progress tick, so only a small view should read it. */
export function useDownloadTotals(): { bytes: number; saving: number } {
  const entries = useStore(index, (s) => s.entries);
  const progress = useStore(live, (s) => s.progress);
  const pictures = useStore(videoIndex, (s) => s.entries);
  const pictureProgress = useStore(videoLive, (s) => s.progress);
  return useMemo(() => {
    let bytes = 0;
    let saving = 0;
    for (const [all, p] of [
      [entries, progress],
      [pictures, pictureProgress],
    ] as const)
      for (const e of Object.values(all)) {
        bytes += p[e.id]?.bytes ?? e.bytes;
        if (e.state === "downloading" || e.state === "queued") saving++;
      }
    return { bytes, saving };
  }, [entries, progress, pictures, pictureProgress]);
}

/** True once every one of these songs is downloaded; re-renders only when that answer changes, not on progress. */
export function useAllDownloaded(ids: string[]): boolean {
  return useStore(
    index,
    (s) => ids.length > 0 && ids.every((id) => s.entries[id]?.state === "done"),
  );
}

/** True unless the device reports no connection. */
export function useOnline(): boolean {
  const s = Network.useNetworkState();
  return s.isInternetReachable ?? s.isConnected ?? true;
}

/** Current connection type, kept fresh by a listener. */
export const useNetworkKind = (): NetworkKind =>
  useStore(networkStore, (s) => s.kind);

/** Streaming Low on mobile data: the app saves data everywhere else too. */
export const isDataSaverActive = isLowData;
export const useDataSaverActive = useLowData;

export type CachedRow = { track: Track; bytes: number; at: number };
function summarizeCache(entries: IndexState["entries"]) {
  let bytes = 0;
  const list: CachedRow[] = [];
  for (const e of Object.values(entries)) {
    if (e.state !== "done") continue;
    bytes += e.bytes;
    list.push({ track: e.track, bytes: e.bytes, at: e.addedAt });
  }
  list.sort((a, b) => b.at - a.at);
  return { list, bytes };
}

/** Songs kept by auto cache, newest first, and their total size. */
export function useCached(): { list: CachedRow[]; bytes: number } {
  const entries = useStore(cacheIndex, (s) => s.entries);
  return useMemo(() => summarizeCache(entries), [entries]);
}

export function clearCache(): void {
  for (const id of Object.keys(cacheIndex.getState().entries))
    cacheManager.remove(id);
}

/** Downloaded and cached songs, newest first, each once. */
export function useOfflineTracks(): Track[] {
  const downloads = useStore(index, (s) => s.entries);
  const cached = useStore(cacheIndex, (s) => s.entries);
  return useMemo(() => {
    const seen = new Set<string>();
    return [...Object.values(downloads), ...Object.values(cached)]
      .filter((e) => e.state === "done")
      .sort((a, b) => b.addedAt - a.addedAt)
      .filter((e) => !seen.has(e.id) && seen.add(e.id))
      .map((e) => e.track);
  }, [downloads, cached]);
}

/** Keeps a song the user just finished, if auto cache and the network allow it. */
function maybeCache(track?: Track): void {
  const s = settings();
  if (!track || track.source === "local") return;
  if (s.cacheLimitMb <= 0) return;
  const id = track.id;
  if (index.getState().entries[id] || cacheIndex.getState().entries[id]) return;
  const kind = networkKind();
  if (kind === "offline" || cacheBlockedOn(kind) || autoIsLow()) return;
  cacheManager.download(track);
}

/** Deletes the lowest scored cached songs until the cache fits its limit. */
function evictCache(): void {
  // Off only stops keeping new songs; Clear kept songs deletes them.
  if (settings().cacheLimitMb <= 0) return;
  const items = Object.values(cacheIndex.getState().entries)
    .filter((e) => e.state === "done")
    .map((e) => ({ id: e.id, bytes: e.bytes, at: e.addedAt }));
  const limit = Math.max(0, settings().cacheLimitMb) * 1024 * 1024;
  const stats = playStats(useLibrary.getState().history);
  for (const id of pickEvictions(items, stats, limit, Date.now()))
    cacheManager.remove(id);
}

// Data saver and slow phones get one song ready ahead instead of two.
const applyPrefetch = () =>
  setPrefetchAhead(isDataSaverActive() || lowEnd ? 1 : undefined);

if (native) {
  // "Keep songs I play" was a separate switch; now Off is a 0 MB limit.
  if (settings().autoCache === false && settings().cacheLimitMb > 0)
    useLibrary.getState().setSettings({ cacheLimitMb: 0, autoCache: true });
  setLocalLookup(localStream);
  onLike((track, on) => {
    if (on && autoDownloadMode() !== "off") download(track);
  });
  onPlayerEvent("finished", maybeCache);
  // A cache job that failed is dropped; a finished one may push the cache over its limit.
  cacheIndex.subscribe((s, prev) => {
    let done = false;
    for (const e of Object.values(s.entries)) {
      if (e.state === "error") queueMicrotask(() => cacheManager.remove(e.id));
      else if (e.state === "done" && prev.entries[e.id]?.state !== "done")
        done = true;
    }
    if (done) queueMicrotask(evictCache);
  });
  // A song the user downloads no longer needs its cached copy.
  index.subscribe((s, prev) => {
    for (const e of Object.values(s.entries))
      if (
        e.state === "done" &&
        prev.entries[e.id]?.state !== "done" &&
        cacheIndex.getState().entries[e.id]
      )
        queueMicrotask(() => cacheManager.remove(e.id));
  });
  useLibrary.subscribe((s, prev) => {
    if (s.settings.cacheLimitMb !== prev.settings.cacheLimitMb) evictCache();
    if (
      s.settings.qualityCellular !== prev.settings.qualityCellular ||
      s.settings.quality !== prev.settings.quality
    )
      applyPrefetch();
  });
  networkStore.subscribe(applyPrefetch);
  applyPrefetch();
  // Cached files the OS or a reinstall removed leave the index.
  for (const e of Object.values(cacheIndex.getState().entries))
    if (e.state === "done" && !stream(cacheIndex, cacheDir, e.id))
      cacheManager.remove(e.id);
  // A network change can release downloads held for Wi-Fi or a connection.
  Network.addNetworkStateListener(() => {
    void manager.pump();
    void cacheManager.pump();
    void videoManager.pump();
  });
  manager.resumeAll();
  cacheManager.resumeAll();
  videoManager.resumeAll();
}

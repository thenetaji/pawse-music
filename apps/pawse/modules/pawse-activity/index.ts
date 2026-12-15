// JS side of the PawseActivity Expo module. Every call is a safe no-op when the native module isn't linked.
import { NativeModule, requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export type ActivityAction =
  "toggle" | "next" | "previous" | "like" | "dislike";
/** Classic shows a ring that fills as the song plays; time swaps it for the time left. */
export type IslandStyle =
  "classic" | "time" | "paws" | "vinyl" | "bar" | "tail" | "count";

export interface ActivityState {
  title: string;
  artist: string;
  /** File name in the App Group, from setArtwork(). */
  artwork: string | null;
  isPlaying: boolean;
  /** Track timeline in ms since epoch; drives the self-moving progress bar. */
  start: number;
  end: number;
  /** 0...1, shown while paused. */
  progress: number;
  /** "#RRGGBB" from the artwork, for the ring, bar and lock screen; null keeps the purple. */
  tint: string | null;
  /** ms since epoch after which iOS treats the activity as out of date (Pawse may have been closed). */
  staleAt: number;
  style: IslandStyle;
  liked: boolean;
  disliked: boolean;
  /** Like and dislike buttons on the big island player and the Lock Screen. */
  rate: boolean;
  /** "#RRGGBB": tint nudged by the song's mood. */
  glow: string | null;
  /** The island pet (Settings → Experimental), null when pets are off. */
  pet: "cat" | "mouse" | null;
  /** "#RRGGBB": the pet's fur. */
  fur: string | null;
}

/** What Siri or a shortcut asked Pawse to do. */
export type SiriRequest = {
  action: "liked" | "shuffle" | "search";
  query?: string;
};

type Events = { onAction(event: { action: ActivityAction }): void };

declare class PawseActivityNative extends NativeModule<Events> {
  isSupported(): boolean;
  start(state: ActivityState): Promise<boolean>;
  update(state: ActivityState): Promise<boolean | undefined>;
  end(): Promise<void>;
  setArtwork(url: string): Promise<string | null>;
  squareArtwork(urls: string[], px: number): Promise<string | null>;
  setResumeAfterInterruption(on: boolean): void;
  claimAudioSession(): void;
  takeSiriRequest(): SiriRequest | null;
  saveBackupFolder(uri: string): boolean;
  clearBackupFolder(): void;
  writeBackupFile(name: string, text: string): Promise<boolean>;
  listBackupFiles(): Promise<string[]>;
  readBackupFileHead(name: string, bytes: number): Promise<string | null>;
  deleteBackupFile(name: string): Promise<boolean>;
  servePlaylist(name: string, text: string): Promise<string | null>;
}

const native =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<PawseActivityNative>("PawseActivity")
    : null;

// Older native builds lack newer functions, so a sync throw counts as failure too.
function call<T>(
  run: (n: PawseActivityNative) => Promise<T>,
  fallback: T,
): Promise<T> {
  if (!native) return Promise.resolve(fallback);
  try {
    return run(native).catch(() => fallback);
  } catch {
    return Promise.resolve(fallback);
  }
}

export const PawseActivity = {
  /** The native module is linked (an iOS dev or release build, not Expo Go or web). */
  available: native != null,

  /** The native build can bookmark and write the auto-backup folder. */
  backupFolder: typeof native?.saveBackupFolder === "function",

  isSupported(): boolean {
    try {
      return native?.isSupported() ?? false;
    } catch {
      return false;
    }
  },

  start(state: ActivityState): Promise<boolean> {
    return native
      ? native.start(state).catch(() => false)
      : Promise.resolve(false);
  },

  /** False when no activity was left to update (iOS ended it, or it was swiped away). */
  update(state: ActivityState): Promise<boolean> {
    return native
      ? native
          .update(state)
          .then((alive) => alive !== false)
          .catch(() => true)
      : Promise.resolve(false);
  },

  end(): Promise<void> {
    return native ? native.end().catch(() => undefined) : Promise.resolve();
  },

  setArtwork(url: string): Promise<string | null> {
    return native
      ? native.setArtwork(url).catch(() => null)
      : Promise.resolve(null);
  },

  /** The native build can serve HLS playlists on localhost (AVPlayer won't play them from files). */
  playlists: typeof native?.servePlaylist === "function",

  /** Serves an HLS playlist on localhost and returns its http URL; null when unavailable. */
  servePlaylist(name: string, text: string): Promise<string | null> {
    return call((n) => n.servePlaylist(name, text), null);
  },

  /** Square, bar-free JPEG from the first usable url, as a file URI; null when none loads. */
  squareArtwork(urls: string[], px: number): Promise<string | null> {
    return native
      ? native.squareArtwork(urls, px).catch(() => null)
      : Promise.resolve(null);
  },

  /** Lets the player resume by itself once a call, video or other app's audio ends. */
  setResumeAfterInterruption(on: boolean): void {
    try {
      native?.setResumeAfterInterruption(on);
    } catch {
      // Older native build without the function.
    }
  },

  /** Takes the audio session back from a video player that set it to mix, so Now Playing shows. */
  claimAudioSession(): void {
    try {
      native?.claimAudioSession();
    } catch {
      // Older native build without the function.
    }
  },

  /** Siri's latest request, once; null when there is none or the native build predates Siri. */
  takeSiriRequest(): SiriRequest | null {
    try {
      return native?.takeSiriRequest() ?? null;
    } catch {
      return null;
    }
  },

  /** Bookmarks the just-picked backup folder so it survives relaunches; false when it can't. */
  saveBackupFolder(uri: string): boolean {
    try {
      return native?.saveBackupFolder(uri) ?? false;
    } catch {
      return false;
    }
  },

  clearBackupFolder(): void {
    try {
      native?.clearBackupFolder();
    } catch {
      // Older native build without the function.
    }
  },

  /** Coordinated atomic write of a UTF-8 file into the bookmarked folder. */
  writeBackupFile(name: string, text: string): Promise<boolean> {
    return call((n) => n.writeBackupFile(name, text), false);
  },

  /** File names in the bookmarked folder; empty when it can't be reached. */
  listBackupFiles(): Promise<string[]> {
    return call((n) => n.listBackupFiles(), [] as string[]);
  },

  readBackupFileHead(name: string, bytes: number): Promise<string | null> {
    return call((n) => n.readBackupFileHead(name, bytes), null);
  },

  deleteBackupFile(name: string): Promise<boolean> {
    return call((n) => n.deleteBackupFile(name), false);
  },

  /** Play/pause and next taps from the island; returns an unsubscribe. */
  onAction(cb: (action: ActivityAction) => void): () => void {
    const sub = native?.addListener("onAction", (e) => cb(e.action));
    return () => sub?.remove();
  },
};

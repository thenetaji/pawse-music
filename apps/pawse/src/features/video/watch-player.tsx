import {
  type BufferOptions,
  useVideoPlayer,
  type VideoPlayer,
  type VideoSource,
  VideoView,
} from "expo-video";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  Platform,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { isLowData } from "../../lib/quality";

/** What the player hands to a VideoSurface: the native player object (a <video> element on the web). */
export type SurfaceRef = VideoPlayer;

export interface WatchPlayer {
  surface: SurfaceRef;
  /** Moves to a time; a paused video stays paused unless `play` (a chapter, a timestamp). */
  seek(sec: number, play?: boolean): void;
  replay(): void;
  toggle(): void;
  pause(): void;
  /** Meant to be playing: started and not paused since, even while it loads. */
  wants(): boolean;
  /** Playback speed, 1 = normal. */
  setRate(rate: number): void;
  /** Seconds played, read at the moment it's asked. */
  time(): number;
}

// How long a new view waits for its first frame before a paused picture is redrawn.
const REDRAW_MS = 250;

// The page's own full-screen button reaches the one surface on screen through this.
let enterFull: (() => void) | undefined;
/** Shows the video full screen, with the system's own controls there. */
export const enterFullscreen = () => enterFull?.();

export interface WatchPlayerOptions {
  uri?: string;
  headers?: Record<string, string>;
  /** Seconds to start from each time the source changes. */
  startAt?: number;
  /** Load without playing: a paused video made ready again after the phone slept. */
  hold?: boolean;
  /** Changes to load the same address again. */
  take?: number;
  /** The seconds played, and how far the video is loaded (0 or -1 when the player can't tell). */
  onTime?: (sec: number, loaded?: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
  /** The picture height (and frame rate) now playing, as Auto moves between qualities. */
  onTrack?: (height: number, fps?: number) => void;
  onPlaying?: (playing: boolean) => void;
  /** Waiting for more of the video after it started: a stall, a seek, a quality change. */
  onBuffering?: (waiting: boolean) => void;
  /** What the lock screen and Control Center show for the video. */
  meta?: { title?: string; artist?: string; artwork?: string };
  /** A small still for the ambient glow (web only). */
  onFrame?: (uri: string) => void;
}

// Outside the component: the compiler treats the hook's player as read-only.
// iOS puts a player back to normal speed whenever it starts playing, so the chosen speed is kept here.
const rates = new WeakMap<VideoPlayer, number>();
// Asked to play and not paused since; a play tapped while a held video loads still counts.
const wanted = new WeakSet<VideoPlayer>();
// Between the old video and the new one's starting point the clock reads 0, which isn't where you are.
const swapping = new WeakSet<VideoPlayer>();
const pause = (p: VideoPlayer) => {
  wanted.delete(p);
  p.pause();
};
const start = (p: VideoPlayer) => {
  wanted.add(p);
  p.play();
  const r = rates.get(p);
  if (r && r !== 1) p.playbackRate = r;
};
// How far ahead of the playhead to download. The Android byte cap keeps a long buffer of a heavy
// stream from filling the app's memory; iOS manages its own.
const AHEAD_SEC = 60;
const AHEAD_LOW_SEC = 20;
const AHEAD_BYTES = 100 * 1024 * 1024;
const buffering = (low: boolean): BufferOptions => ({
  preferredForwardBufferDuration: low ? AHEAD_LOW_SEC : AHEAD_SEC,
  ...(low ? {} : { maxBufferBytes: AHEAD_BYTES }),
});
async function load(
  p: VideoPlayer,
  src: VideoSource,
  at?: number,
  hold?: boolean,
) {
  // Per video, not at setup: the phone may have moved between Wi-Fi and mobile data since.
  p.bufferOptions = buffering(isLowData());
  swapping.add(p);
  try {
    await p.replaceAsync(src);
    if (at) p.currentTime = at;
  } finally {
    swapping.delete(p);
  }
  if (!hold || wanted.has(p)) start(p);
}
const seekTo = (p: VideoPlayer, sec: number, play?: boolean) => {
  // At the end the video has stopped; moving back means watching again.
  const over = !!p.duration && p.currentTime >= p.duration - 0.5;
  p.currentTime = sec;
  if (play || over) start(p);
};
const setRate = (p: VideoPlayer, r: number) => {
  rates.set(p, r);
  p.playbackRate = r;
};
// A view put on a paused player (full page, full screen, mini player) can come up black until the
// player draws again; seeking to where it already is makes it show the paused frame.
const redraw = (p: VideoPlayer) => {
  if (!p.playing && p.currentTime > 0) p.currentTime = p.currentTime;
};
const setup = (p: VideoPlayer) => {
  p.staysActiveInBackground = true;
  p.showNowPlayingNotification = true;
  p.timeUpdateEventInterval = 0.5;
};

/** One video player for a whole watch session: the full page and the mini player both show it. */
export function useWatchPlayer(o: WatchPlayerOptions): WatchPlayer {
  const cb = useRef(o);
  // The latest callbacks, for events; declared first so the load below sees this render's startAt.
  useEffect(() => {
    cb.current = o;
  });
  const player = useVideoPlayer(null, setup);
  useEffect(() => {
    if (!o.uri) return;
    let live = true;
    const meta = cb.current.meta;
    load(
      player,
      {
        uri: o.uri,
        contentType: "hls",
        headers: o.headers,
        metadata: meta && {
          title: meta.title,
          artist: meta.artist,
          artwork: meta.artwork,
        },
      },
      cb.current.startAt,
      cb.current.hold,
    ).catch((e: Error) => live && cb.current.onError?.(e.message));
    return () => {
      live = false;
    };
    // Reloads only for a new playlist (a new video or quality); the headers come with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, o.uri, o.take]);
  useEffect(() => {
    const subs = [
      player.addListener("playToEnd", () => cb.current.onEnd?.()),
      player.addListener("timeUpdate", (e) => {
        if (!swapping.has(player))
          cb.current.onTime?.(e.currentTime, e.bufferedPosition);
      }),
      player.addListener("playingChange", (e) => {
        // Stopped with nothing to wait for: paused from the Lock Screen or by the system.
        if (
          !e.isPlaying &&
          player.status === "readyToPlay" &&
          !swapping.has(player)
        )
          wanted.delete(player);
        cb.current.onPlaying?.(e.isPlaying);
      }),
      player.addListener("videoTrackChange", (e) => {
        const h = e.videoTrack?.size.height;
        if (h) cb.current.onTrack?.(h, e.videoTrack?.frameRate ?? undefined);
      }),
      player.addListener("statusChange", (e) => {
        if (e.status === "error")
          cb.current.onError?.(e.error?.message ?? "Couldn't play this video");
        cb.current.onBuffering?.(e.status === "loading");
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player]);
  return useMemo(
    () => ({
      surface: player,
      seek: (sec: number, play?: boolean) => seekTo(player, sec, play),
      replay: () => seekTo(player, 0, true),
      toggle: () => (player.playing ? pause(player) : start(player)),
      pause: () => pause(player),
      wants: () => wanted.has(player),
      setRate: (r: number) => setRate(player, r),
      time: () => player.currentTime,
    }),
    [player],
  );
}

/** Shows the session's video. Only one surface is on screen at a time: the full page or the mini player. */
export function VideoSurface({
  surface,
  controls,
  fill,
  style,
}: {
  surface: SurfaceRef;
  controls?: boolean;
  /** Fill the view, cropping the edges, instead of showing the whole picture. */
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const view = useRef<VideoView>(null);
  // The page draws its own controls; full screen uses the system's.
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!controls) return;
    enterFull = () => {
      setFull(true);
      requestAnimationFrame(() => void view.current?.enterFullscreen());
    };
    return () => {
      enterFull = undefined;
    };
  }, [controls]);
  useEffect(() => {
    const t = setTimeout(() => redraw(surface), REDRAW_MS);
    return () => clearTimeout(t);
  }, [surface]);
  // Back in Pawse, the video comes back out of picture in picture, like YouTube; iPhone leaves it floating.
  const floating = useRef(false);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && floating.current)
        void view.current?.stopPictureInPicture().catch(() => {});
    });
    return () => sub.remove();
  }, []);
  return (
    <VideoView
      ref={view}
      player={surface}
      style={style}
      nativeControls={full}
      contentFit={fill ? "cover" : "contain"}
      allowsPictureInPicture
      // The page draws its own controls; iOS's Live Text scan of a paused frame would sit over them.
      allowsVideoFrameAnalysis={false}
      onFirstFrameRender={() => redraw(surface)}
      startsPictureInPictureAutomatically
      onPictureInPictureStart={() => {
        floating.current = true;
      }}
      onPictureInPictureStop={() => {
        floating.current = false;
      }}
      fullscreenOptions={{ enable: true }}
      onFullscreenExit={() => setFull(false)}
    />
  );
}

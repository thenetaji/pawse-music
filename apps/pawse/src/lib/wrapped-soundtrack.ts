// Wrapped plays your song of the year under the slides, then gives the player back as it was.
// Its plays stay out of the journal, history and YouTube, or every look at Wrapped would change it.
import type { Track } from "@pawse/music-core";
import {
  getProgress,
  player,
  type QueueSource,
  usePlayerStore,
} from "@pawse/player";

let on = false;
/** True while Wrapped owns the player. */
export const wrappedPlaying = () => on;

type Before = {
  tracks: Track[];
  index: number;
  position: number;
  source?: QueueSource;
  playing: boolean;
};
let before: Before | undefined;

// Most songs reach their hook by here; short ones start a third in.
const HOOK_SEC = 45;

export async function startSoundtrack(track: Track): Promise<void> {
  if (on) return;
  const s = usePlayerStore.getState();
  before = s.tracks.length
    ? {
        tracks: s.tracks,
        index: s.index,
        position: getProgress().position,
        source: s.source,
        playing: s.status === "playing" || s.status === "buffering",
      }
    : undefined;
  on = true;
  await player.play([track], 0, {
    source: { type: "other", title: "Wrapped" },
    endless: false,
  });
  // Seek once the song is really playing; earlier seeks are lost to the load.
  const off = usePlayerStore.subscribe((st) => {
    if (st.status !== "playing") return;
    off();
    const dur = track.durationSec ?? 0;
    if (dur > 60) player.seekTo(Math.min(HOOK_SEC, dur / 3));
  });
  setTimeout(off, 15_000);
}

export function setSoundtrackMuted(muted: boolean): void {
  if (!on) return;
  if (muted) player.pause();
  else player.resume();
}

/** Puts back the queue that was there before, paused unless it was playing. */
export async function stopSoundtrack(): Promise<void> {
  if (!on) return;
  player.pause();
  const b = before;
  before = undefined;
  if (b) {
    await player.play(b.tracks, b.index, b.source ? { source: b.source } : {});
    if (!b.playing) player.pause();
    if (b.position > 1) player.seekTo(b.position);
  }
  on = false;
}

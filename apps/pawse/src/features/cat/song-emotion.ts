import type { Track } from "@pawse/music-core";
import { usePlayerSelect } from "@pawse/player";

import { evidenceOf, useMoodLabels } from "../../data/mood-library";
import { clearlySad, songVibe, type Vibe } from "../../lib/vibe";

/** Reads the app's existing cache; the cat never starts metadata requests. */
export function useSongEmotion(track?: Track, sourceTitle?: string): Vibe {
  return useMoodLabels((known) =>
    songVibe(track, sourceTitle, track ? evidenceOf(track, known) : undefined),
  );
}

/** Whether the playing song is sad enough for tears. */
export function useTearful(): boolean {
  const track = usePlayerSelect((state) => state.current);
  return useMoodLabels((known) =>
    clearlySad(track, track ? evidenceOf(track, known) : undefined),
  );
}

export function useCurrentSongEmotion(): Vibe {
  const track = usePlayerSelect((state) => state.current);
  const sourceTitle = usePlayerSelect((state) => state.source?.title);
  return useSongEmotion(track, sourceTitle);
}

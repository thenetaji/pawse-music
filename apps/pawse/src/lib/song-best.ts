import type { Track, VideoDetail } from "@pawse/music-core";

import { ytv } from "../data/clients";
import { bestFromHeat } from "./heat";
import { useSetting } from "./settings";
import { useSongVideo } from "./song-video";
import { useResource } from "./use-resource";

// The song and its video can differ by an intro or an outro; beyond this the moments wouldn't line up.
const SAME_LENGTH_SEC = 4;

/** Where a song's best part is: the most replayed moment of its music video, when both are the same length. */
export function useSongBest(track?: Track): number | undefined {
  const videos = useSetting("videos", true);
  const video = useSongVideo(
    videos && track?.source === "youtube" ? track : undefined,
  );
  const detail = useResource<VideoDetail>(video ? `video:${video}` : null, () =>
    ytv.video(video!),
  );
  const length = track?.durationSec;
  const d = detail.data;
  if (!d?.heat || !length || !d.video.durationSec) return undefined;
  if (Math.abs(d.video.durationSec - length) > SAME_LENGTH_SEC)
    return undefined;
  return bestFromHeat(d.heat, length);
}

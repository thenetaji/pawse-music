import type { Heat, Track, VideoDetail } from "@pawse/music-core";

import { ytv } from "../data/clients";
import { bestFromHeat } from "./heat";
import { useSetting } from "./settings";
import { useSongVideo } from "./song-video";
import { useResource } from "./use-resource";

// A music video can run longer than its song by an intro or an outro; beyond this the moments wouldn't line up.
const SAME_LENGTH_SEC = 4;

function fits(heat: Heat | undefined, length?: number): number | undefined {
  if (!heat) return undefined;
  if (length && Math.abs(heat.durationSec - length) > SAME_LENGTH_SEC)
    return undefined;
  return bestFromHeat(heat, length);
}

/**
 * Where a song's best part is: the most replayed moment of the song's own upload, which lines up exactly, else of
 * its music video when both are the same length.
 */
export function useSongBest(track?: Track): number | undefined {
  const videos = useSetting("videos", true);
  const id = videos && track?.source === "youtube" ? track.id : null;
  const own = useResource<VideoDetail>(id ? `video:${id}` : null, () =>
    ytv.video(id!),
  );
  const ownBest = fits(own.data?.heat, track?.durationSec);
  const tryVideo = !!id && ownBest === undefined && (!!own.data || !!own.error);
  const video = useSongVideo(tryVideo ? track : undefined);
  const other = useResource<VideoDetail>(
    video && video !== id ? `video:${video}` : null,
    () => ytv.video(video!),
  );
  // A track of kind "video" can be any video played as audio.
  if (track?.kind === "video" && !own.data?.video.music) return undefined;
  return ownBest ?? fits(other.data?.heat, track?.durationSec);
}

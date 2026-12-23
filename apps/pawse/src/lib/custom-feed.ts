import type { VideoFeed, VideoItem } from "@pawse/music-core";

import { ytv } from "../data/clients";
import { playable } from "./playable";

export const CUSTOM_FEED = "Custom feed";
const SEARCH = "cs:";
// A narrow wish can have next to nothing popular this week; then a plain search fills the feed.
const ENOUGH = 8;

/** YouTube's own chip for this opens a box to type in, which only its app can show. */
export const isCustomChip = (title: string) => /\bcustom feed\b/i.test(title);

export const topicsIn = (ask: string): string[] => [
  ...new Set(
    ask
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter(Boolean),
  ),
];

/** Videos for what you typed: each topic's popular ones this week, mixed. With nothing typed, the feed made in YouTube's app. */
export async function customFeed(
  ask: string,
  token?: string,
  continuation?: string,
): Promise<VideoFeed> {
  const topics = topicsIn(ask);
  if (!topics.length)
    return continuation || token
      ? videos(await ytv.home(continuation ?? token))
      : { items: [] };
  if (continuation?.startsWith(SEARCH))
    return searched(ask, continuation.slice(SEARCH.length));
  if (continuation) return videos(await ytv.home(continuation));
  const popular = videos(await ytv.topic(topics));
  return popular.items.length >= ENOUGH ? popular : searched(ask);
}

async function searched(ask: string, token?: string): Promise<VideoFeed> {
  const r = await ytv.search(ask, token);
  return videos({
    items: r.items.filter((x): x is VideoItem => x.type === "video"),
    ...(r.continuation ? { continuation: SEARCH + r.continuation } : {}),
  });
}

const videos = (f: VideoFeed): VideoFeed => ({
  ...f,
  items: f.items.filter(playable),
});

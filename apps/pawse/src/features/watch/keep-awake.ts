import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";

import { useWatch } from "./store";

const TAG = "watch";

/**
 * Keeps the screen on while a video plays, full screen or in the mini player, as YouTube does;
 * the player's own setting misses some cases, so the screen dimmed mid-video.
 */
export function startWatchKeepAwake(): () => void {
  let on = false;
  const sync = () => {
    const s = useWatch.getState();
    const want = Boolean(s.id && s.playing);
    if (want === on) return;
    on = want;
    try {
      if (want) void activateKeepAwakeAsync(TAG).catch(() => {});
      else void deactivateKeepAwake(TAG).catch(() => {});
    } catch {
      // An older build without the module: the screen just follows the system timeout.
    }
  };
  sync();
  const off = useWatch.subscribe(sync);
  return () => {
    off();
    if (on) void deactivateKeepAwake(TAG).catch(() => {});
  };
}

import type { Heat } from "@pawse/music-core";

/**
 * The best part from YouTube's "Most replayed" graph: of the moments it labels, the one in the hottest slice.
 * The opening is always hot, since everyone starts there, so a moment in the first few seconds never counts.
 */
export function bestFromHeat(
  heat: Heat | undefined,
  length?: number,
): number | undefined {
  const durationSec = length || heat?.durationSec;
  if (!heat || !durationSec || durationSec <= 0) return undefined;
  const n = heat.points.length;
  const at = (sec: number) =>
    heat.points[Math.min(n - 1, Math.floor((sec / durationSec) * n))] ?? 0;
  const moments = heat.peaks.filter(
    (sec) => sec > Math.max(5, durationSec * 0.03) && sec < durationSec - 3,
  );
  if (!moments.length) return undefined;
  return moments.reduce((a, b) => (at(b) > at(a) ? b : a));
}

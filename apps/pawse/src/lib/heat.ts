import type { Heat } from "@pawse/music-core";

// The graph has to climb this much above its low point before the peak; a song most people play straight through
// only fades, and a moment picked from that is noise.
const MIN_RISE = 0.15;
// YouTube's "Most replayed" labels sit where a hot stretch begins; one this far ahead of the peak still leads into it.
const LEAD_SEC = 45;

/**
 * The best part from YouTube's "Most replayed" graph: where the climb to its hottest point begins, as YouTube
 * labels it, else where the graph is most of the way up. The opening is always hot, since everyone starts there,
 * so it never counts.
 */
export function bestFromHeat(
  heat: Heat | undefined,
  length?: number,
): number | undefined {
  const durationSec = length || heat?.durationSec;
  if (!heat || !durationSec || durationSec <= 0) return undefined;
  const p = heat.points;
  const n = p.length;
  const sec = (i: number) => (i / n) * durationSec;
  const from = Math.ceil((Math.max(5, durationSec * 0.04) / durationSec) * n);
  if (from >= n - 2) return undefined;
  let top = from;
  for (let i = from; i < n - 2; i++) if (p[i] > p[top]) top = i;
  let low = p[from];
  for (let i = from; i <= top; i++) low = Math.min(low, p[i]);
  const rise = p[top] - low;
  if (rise < MIN_RISE) return undefined;
  const peakSec = sec(top);
  const label = heat.peaks
    .filter((s) => s <= peakSec + 2 && s >= peakSec - LEAD_SEC && s > sec(from))
    .at(-1);
  if (label !== undefined) return label;
  let start = top;
  while (start > from && p[start - 1] >= low + rise * 0.8) start--;
  return sec(start);
}

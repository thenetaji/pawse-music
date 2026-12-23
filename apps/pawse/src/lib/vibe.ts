import type { Track } from "@pawse/music-core";

export type Vibe = "groove" | "hype" | "vibe" | "love" | "sad";

export type SongEvidence = {
  tags?: readonly string[];
  lists?: readonly string[];
};

// Mood is an estimate from metadata, never a claim about the sound or lyrics.
const WORDS: [Exclude<Vibe, "groove">, RegExp][] = [
  [
    "sad",
    /\b(sad(ness)?|cry(ing)?|tears?|alone|lonely|broken|heartbreak|heartbroken|melanchol(y|ic)|grief|sorrow|mourn(ing)?|miss(ing)? you|goodbye|hurts?|pain|dard|tanha(i|ee)?|judaa(i|ee)|bewafa|rona|alvida)\b/i,
  ],
  [
    "vibe",
    /\b(lo-?fi|slowed|reverb|chill(ed|out)?|downtempo|mellow|acoustic|unplugged|sleep|sleepy|rain|piano|ambient|calm|study|focus|jazz|lullaby|instrumental|soft|ballad|meditation|relax(ing)?)\b/i,
  ],
  [
    "hype",
    /\b(remix|phonk|edm|bass ?boosted|workout|gym|hardstyle|techno|house mix|drill|trap|sped ?up|nightcore|party|club|rave|dance|bhangra|mashup|energ(y|etic|i[sz]e)|upbeat)\b/i,
  ],
  [
    "love",
    /\b(love|lover|romantic|romance|valentine|kiss|darling|my heart|pyaa?r|ishq|mohabbat|dil|jaan|prem|sanam|mehbooba)\b/i,
  ],
];

const SOURCES: [Exclude<Vibe, "groove">, RegExp][] = [
  ["sad", /\b(sad|heartbreak|melanchol)/i],
  ["vibe", /\b(chill|relax|sleep|focus|study|calm|lo-?fi|commute)\b/i],
  ["love", /\b(romance|romantic|love)\b/i],
  ["hype", /\b(workout|energi[sz]e|party|gym|pump|run(ning)?|hype)\b/i],
];

const match = (
  text: string,
  cues = WORDS,
): Exclude<Vibe, "groove"> | undefined =>
  cues.find(([, pattern]) => pattern.test(text))?.[0];

/** The song's own title or tags say it is sad; a sad playlist alone is only a hint. */
export const clearlySad = (track?: Track, evidence: SongEvidence = {}) =>
  !!track &&
  (match(track.title) === "sad" ||
    match((evidence.tags ?? []).join(" ")) === "sad");

/** Song-specific cues beat the queue's mood; unknown songs keep a neutral fallback. */
export function songVibe(
  track?: Track,
  sourceTitle?: string,
  evidence: SongEvidence = {},
): Vibe {
  if (!track) return "groove";
  const title = match(track.title);
  const tags = match((evidence.tags ?? []).join(" "));
  const album = match(track.album?.title ?? "");
  // Sadness is independent of energy: a dance remix or workout queue can still be sad.
  if (title === "sad" || tags === "sad") return "sad";
  if (title === "vibe" || tags === "vibe") return "vibe";
  if (tags) return tags;
  if (title) return title;
  if (album) return album;
  const lists = match((evidence.lists ?? []).join(" "), SOURCES);
  return lists ?? match(sourceTitle ?? "", SOURCES) ?? "groove";
}

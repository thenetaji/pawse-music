// Export archives as they arrive: Takeout zips, and Apple's zip that holds another zip.
// Only the entries asked for are inflated, so big archives stay cheap.
import { unzipSync } from "fflate";

export type ZipFile = { path: string; name: string; bytes: Uint8Array };

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const MAX_DEPTH = 3;

export const isZip = (bytes: Uint8Array) =>
  ZIP_MAGIC.every((b, i) => bytes[i] === b);

const baseName = (path: string) => path.split("/").pop() ?? path;

/** Files inside the archive (and the archives inside it) whose path passes `want`. */
export function filesFromZip(
  bytes: Uint8Array,
  want: (path: string) => boolean,
  depth = 0,
): ZipFile[] {
  const entries = unzipSync(bytes, {
    filter: (f) =>
      !f.name.endsWith("/") &&
      !/(^|\/)(__MACOSX|\.)/.test(f.name) &&
      (want(f.name) || (depth < MAX_DEPTH && /\.zip$/i.test(f.name))),
  });
  const out: ZipFile[] = [];
  for (const [path, data] of Object.entries(entries)) {
    if (/\.zip$/i.test(path) && isZip(data)) {
      out.push(...filesFromZip(data, want, depth + 1));
      continue;
    }
    if (want(path)) out.push({ path, name: baseName(path), bytes: data });
  }
  return out;
}

/** Past plays: Takeout's watch history (JSON before HTML) or Apple's Play Activity CSV. */
export const PAST_PLAYS_FILE = {
  youtube: /(^|\/)watch-history\.(json|html?)$/i,
  apple: /play[ _-]?activity\.csv$/i,
} as const;

/** Apple's Daily Tracks file, read alongside Play Activity for the artists it leaves out. */
export const APPLE_DAILY_FILE = /play history daily tracks\.csv$/i;

/** Library exports: Takeout playlists and library songs, Apple library JSON, Spotify library JSON. */
export const LIBRARY_FILE =
  /(\/playlists\/[^/]+\.csv$)|(music[- _(]*library songs\)?\.csv$)|(apple music library (tracks|playlists)\.json$)|((^|\/)(yourlibrary|playlist\d*)\.json$)/i;

/** The one history file to read: JSON wins over HTML when Takeout has both. */
export function pickPastPlaysFile(
  files: ZipFile[],
  kind: keyof typeof PAST_PLAYS_FILE,
): ZipFile | undefined {
  const hits = files.filter((f) => PAST_PLAYS_FILE[kind].test(f.path));
  return (
    hits.find((f) => /\.json$/i.test(f.name)) ??
    // Apple splits big activity files; the largest is the full one.
    hits.sort((a, b) => b.bytes.length - a.bytes.length)[0]
  );
}

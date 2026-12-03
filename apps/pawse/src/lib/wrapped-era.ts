// Release years and genres for Wrapped's top songs, from MusicBrainz (one request a second).
// Every answer is kept on the device, so a song is only ever asked about once.
import { lookupRecording } from "../data/musicbrainz";
import { kv } from "../data/storage";
import {
  creditedArtists,
  eraOf,
  genresOf,
  type Ranked,
  type Wrapped,
} from "./wrapped";

const KEY = "pawse.song-era.v1";
const LOOK_UP = 25;

type Known = Record<string, { y?: number; t: string[] }>;

function read(): Known {
  try {
    return JSON.parse((kv.getItem(KEY) as string | null) ?? "{}") as Known;
  } catch {
    return {};
  }
}

const asTrack = (s: Ranked) => ({
  id: s.trackId ?? s.key,
  source: "youtube" as const,
  title: s.title,
  artists: [{ name: creditedArtists([s.artist])[0] ?? s.artist }],
  thumbnails: [],
});

/** The Wrapped with its listening age, era and genres, looking up the songs not asked about before. */
export async function withEra(
  w: Wrapped,
  live: () => boolean = () => true,
): Promise<Wrapped> {
  const pool = (w.pool ?? w.topSongs).slice(0, LOOK_UP);
  const known = read();
  let asked = 0;
  for (const s of pool) {
    if (!live()) break;
    if (known[s.key]) continue;
    try {
      const r = await lookupRecording(asTrack(s));
      known[s.key] = { ...(r?.year ? { y: r.year } : {}), t: r?.tags ?? [] };
      // Saved as it goes, so leaving Wrapped early keeps what was found.
      if (++asked % 5 === 0) kv.setItem(KEY, JSON.stringify(known));
    } catch {
      // Offline or refused: asked again next time.
    }
  }
  if (asked) kv.setItem(KEY, JSON.stringify(known));
  const era = eraOf(
    pool.flatMap((s) =>
      known[s.key]?.y ? [{ year: known[s.key].y!, minutes: s.minutes }] : [],
    ),
    w.year,
  );
  const genres = genresOf(
    pool.map((s) => ({ tags: known[s.key]?.t ?? [], minutes: s.minutes })),
  );
  return {
    ...w,
    ...(era ? { era } : {}),
    ...(genres.length >= 2 ? { genres } : {}),
  };
}

// The yearly Wrapped and the journal-based stats: plays from every source folded into one picture.
// Pure: the page hands in journal plays and gets numbers back.
import type { JournalPlay } from "../data/journal-types";

const MIN = 60_000;
const DAY = 86_400_000;
// A play shorter than this was a skip, not a listen.
const COUNTS_MS = 30_000;
// Takeout lists the plays Pawse reported; one within this long of a Pawse play is the same play.
const SAME_PLAY_MS = 10 * MIN;
// Plays read from YouTube history only know their day roughly; Takeout's exact ones replace them.
const ROUGH_MS = DAY;

/** Drops plays seen twice through different doors (Pawse, YouTube history, Takeout). */
export function dedupePlays(plays: JournalPlay[]): JournalPlay[] {
  const byId = new Map<string, { origin: string; at: number }[]>();
  for (const p of plays) {
    if (!p.trackId) continue;
    const l = byId.get(p.trackId) ?? [];
    l.push({ origin: p.origin, at: p.startedAt });
    byId.set(p.trackId, l);
  }
  const near = (p: JournalPlay, origin: string, ms: number) =>
    (byId.get(p.trackId) ?? []).some(
      (o) => o.origin === origin && Math.abs(o.at - p.startedAt) <= ms,
    );
  return plays.filter((p) => {
    if (!p.trackId) return true;
    if (p.origin === "ytm-takeout") return !near(p, "pawse", SAME_PLAY_MS);
    if (p.origin === "ytm-history")
      return !near(p, "ytm-takeout", ROUGH_MS) && !near(p, "pawse", ROUGH_MS);
    return true;
  });
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(
      /\s*[([](official|lyric|audio|video|visuali[sz]er|hd|4k)[^)\]]*[)\]]/g,
      "",
    )
    .replace(/\s*[([]?\s*(feat\.?|ft\.?|with)\s.+$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Each credited name: Apple writes duets as one string ("A & B", "A, B"), YouTube lists them apart. */
export const creditedArtists = (artists: string[]): string[] => [
  ...new Set(
    artists
      .flatMap((a) => a.split(/\s*,\s*|\s+&\s+/))
      .map((a) => a.trim())
      .filter(Boolean),
  ),
];

/** One song across sources: Apple's rows have no YouTube id, so title and main artist decide. */
export const songKey = (p: Pick<JournalPlay, "title" | "artists">) =>
  `${norm(p.title)}|${norm(creditedArtists(p.artists)[0] ?? "")}`;

export type Ranked = {
  key: string;
  title: string;
  artist: string;
  art?: string;
  trackId?: string;
  plays: number;
  minutes: number;
};

export type Personality = "early bird" | "daytime" | "evening" | "night owl";

export type Wrapped = {
  year: number;
  minutes: number;
  plays: number;
  songs: number;
  artists: number;
  topSongs: Ranked[];
  topArtists: Ranked[];
  /** Minutes per month, January first. */
  months: number[];
  topMonth: number;
  /** Minutes per hour of the day. */
  hours: number[];
  personality: Personality;
  /** Longest run of days in a row with music. */
  streak: number;
  busiestDay?: { at: number; minutes: number };
  /** The song played most in one day. */
  onRepeat?: Ranked & { at: number };
  firstSong?: Ranked & { at: number };
  /** Minutes by where the plays came from. */
  sources: Partial<Record<JournalPlay["origin"], number>>;
};

const personalityOf = (hours: number[]): Personality => {
  const sum = (from: number, to: number) => {
    let m = 0;
    for (let h = from; h !== to; h = (h + 1) % 24) m += hours[h];
    return m;
  };
  const parts: [Personality, number][] = [
    ["early bird", sum(5, 11)],
    ["daytime", sum(11, 17)],
    ["evening", sum(17, 22)],
    ["night owl", sum(22, 5)],
  ];
  return parts.sort((a, b) => b[1] - a[1])[0][0];
};

function rank(map: Map<string, Ranked>, n: number): Ranked[] {
  return [...map.values()]
    .sort((a, b) => b.minutes - a.minutes || b.plays - a.plays)
    .slice(0, n);
}

const dayStart = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Everything a period's plays add up to; `year` names it, `from`/`to` bound it. */
export function summarise(
  all: JournalPlay[],
  year: number,
  from = new Date(year, 0, 1).getTime(),
  to = new Date(year + 1, 0, 1).getTime(),
  top = 5,
): Wrapped {
  const plays = dedupePlays(
    all.filter((p) => p.startedAt >= from && p.startedAt < to),
  ).sort((a, b) => a.startedAt - b.startedAt);
  const songs = new Map<string, Ranked>();
  const artists = new Map<string, Ranked>();
  const months = new Array<number>(12).fill(0);
  const hours = new Array<number>(24).fill(0);
  const days = new Map<number, number>();
  const perDay = new Map<string, number>();
  const sources: Wrapped["sources"] = {};
  let minutes = 0;
  let counted = 0;
  let onRepeat: Wrapped["onRepeat"];
  let firstSong: Wrapped["firstSong"];

  for (const p of plays) {
    const m = p.listenedMs / MIN;
    minutes += m;
    sources[p.origin] = (sources[p.origin] ?? 0) + m;
    const d = new Date(p.startedAt);
    months[d.getMonth()] += m;
    hours[d.getHours()] += m;
    const day = dayStart(p.startedAt);
    days.set(day, (days.get(day) ?? 0) + m);
    if (p.listenedMs < COUNTS_MS) continue;
    counted++;

    const key = songKey(p);
    const artist = p.artists[0] ?? "";
    const s = songs.get(key) ?? {
      key,
      title: p.title,
      artist,
      plays: 0,
      minutes: 0,
    };
    s.plays++;
    s.minutes += m;
    // Prefer a playable YouTube copy and real artwork when any source has them.
    if (!s.trackId && p.trackId && p.source === "youtube")
      s.trackId = p.trackId;
    if (!s.art && p.art) s.art = p.art;
    songs.set(key, s);
    if (!firstSong) firstSong = { ...s, at: p.startedAt };

    // Every credited artist gets the whole play, as the big services count it.
    for (const name of creditedArtists(p.artists)) {
      const ak = norm(name);
      const a = artists.get(ak) ?? {
        key: ak,
        title: name,
        artist: name,
        plays: 0,
        minutes: 0,
      };
      a.plays++;
      a.minutes += m;
      if (!a.art && p.art) a.art = p.art;
      artists.set(ak, a);
    }

    const dk = `${day}|${key}`;
    const n = (perDay.get(dk) ?? 0) + 1;
    perDay.set(dk, n);
    if (!onRepeat || n > onRepeat.plays) onRepeat = { ...s, plays: n, at: day };
  }

  let streak = 0;
  let run = 0;
  let prev = -Infinity;
  for (const day of [...days.keys()].sort((a, b) => a - b)) {
    // Clock changes make a day 23 or 25 hours long.
    run = day - prev <= DAY + 2 * 3600_000 ? run + 1 : 1;
    prev = day;
    streak = Math.max(streak, run);
  }
  let busiestDay: Wrapped["busiestDay"];
  for (const [at, m] of days)
    if (!busiestDay || m > busiestDay.minutes) busiestDay = { at, minutes: m };

  return {
    year,
    minutes,
    plays: counted,
    songs: songs.size,
    artists: artists.size,
    topSongs: rank(songs, top),
    topArtists: rank(artists, top),
    months,
    topMonth: months.indexOf(Math.max(...months)),
    hours,
    personality: personalityOf(hours),
    streak,
    busiestDay,
    onRepeat: onRepeat && onRepeat.plays > 1 ? onRepeat : undefined,
    firstSong,
    sources,
  };
}

/** Gives top songs that came from other apps (no YouTube id, no cover) a playable copy and artwork. */
export function withFound(
  w: Wrapped,
  found: Map<string, { trackId: string; art?: string }>,
): Wrapped {
  const fill = (r: Ranked): Ranked => {
    const f = found.get(r.key);
    return f
      ? { ...r, trackId: r.trackId ?? f.trackId, art: r.art ?? f.art }
      : r;
  };
  const topSongs = w.topSongs.map(fill);
  // An artist without a cover borrows the one of their most played song in the list.
  const topArtists = w.topArtists.map((a) =>
    a.art
      ? a
      : {
          ...a,
          art: topSongs.find(
            (s) => s.art && creditedArtists([s.artist]).includes(a.title),
          )?.art,
        },
  );
  return { ...w, topSongs, topArtists };
}

/** Wrapped season: December, and the first week of January for the year before. */
export function wrappedYear(now = new Date()): number | undefined {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() <= 7) return now.getFullYear() - 1;
  return undefined;
}

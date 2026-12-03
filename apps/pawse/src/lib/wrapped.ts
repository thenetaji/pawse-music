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

// Video thumbnails are wide frames with text burned in; square song art wins over them.
export const isVideoArt = (u?: string) => !!u && /ytimg\.com/.test(u);
const better = (have?: string, next?: string) =>
  !!next && (!have || (isVideoArt(have) && !isVideoArt(next)));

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
  /** The top artist up close: how many days they played and when the year began with them. */
  artistCard?: { days: number; firstAt: number; song?: Ranked };
  /** The most played song of each month, January first. */
  monthSongs?: (Ranked | null)[];
  /** The playlist (or album) played most. */
  topPlaylist?: { title: string; minutes: number };
  topAlbum?: { title: string; artist: string; minutes: number; art?: string };
  /** When the year crossed a round number of minutes or plays. */
  milestones?: { label: string; at: number }[];
  /** The top 40 songs, for release years and genres. */
  pool?: Ranked[];
  /** Artists first heard this year; only when earlier years have plays. */
  discovered?: { artists: number; top: string[] };
  lastYear?: { minutes: number; topArtist?: string };
  /** Filled in after looking songs up: when your music was made, and its genres. */
  era?: Era;
  genres?: string[];
};

export type Era = {
  /** How old someone would be whose teens sounded like your year. */
  age: number;
  decade: number;
  /** How many of the top songs had a release year. */
  dated: number;
};

// Taste forms in the teens: music from year Y fits someone 17 then.
const FORMATIVE_AGE = 17;
const MIN_DATED = 5;

/** Listening age and decade from the release years of the most played songs, weighted by minutes. */
export function eraOf(
  dated: { year: number; minutes: number }[],
  thisYear: number,
): Era | undefined {
  if (dated.length < MIN_DATED) return undefined;
  const sorted = [...dated].sort((a, b) => a.year - b.year);
  const half = sorted.reduce((n, d) => n + d.minutes, 0) / 2;
  let run = 0;
  let median = sorted[0].year;
  for (const d of sorted) {
    run += d.minutes;
    median = d.year;
    if (run >= half) break;
  }
  return {
    age: Math.max(13, Math.min(99, thisYear - median + FORMATIVE_AGE)),
    decade: Math.floor(median / 10) * 10,
    dated: dated.length,
  };
}

// Tags that say nothing about the sound.
const NOT_GENRE =
  /^(seen live|favou?rites?|love|awesome|beautiful|\d{2,4}s?|male vocalists?|female vocalists?|singer-songwriter|under \d+ listeners|spotify|youtube|soundtrack)$/;

/** The genres covering most minutes, from each song's tags. */
export function genresOf(
  tagged: { tags: string[]; minutes: number }[],
  n = 5,
): string[] {
  const score = new Map<string, number>();
  for (const t of tagged)
    t.tags.forEach((tag, i) => {
      const k = tag.trim().toLowerCase();
      if (!k || NOT_GENRE.test(k)) return;
      // A song's first tags describe it best.
      score.set(k, (score.get(k) ?? 0) + t.minutes / (1 + i * 0.5));
    });
  return [...score]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k]) => k);
}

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
  // What came before: who was already known, and last year's total.
  const known = new Set<string>();
  const lastFrom = new Date(year - 1, 0, 1).getTime();
  let lastMinutes = 0;
  const lastArtists = new Map<string, number>();
  for (const p of all) {
    if (p.startedAt >= from) continue;
    const names = creditedArtists(p.artists);
    names.forEach((n) => known.add(norm(n)));
    if (p.startedAt < lastFrom) continue;
    const m = p.listenedMs / MIN;
    lastMinutes += m;
    names.forEach((n) => lastArtists.set(n, (lastArtists.get(n) ?? 0) + m));
  }
  const artistDays = new Map<string, Set<number>>();
  const artistFirst = new Map<string, number>();
  const monthly = Array.from({ length: 12 }, () => new Map<string, number>());
  const lists = new Map<string, number>();
  const albums = new Map<
    string,
    { title: string; artist: string; minutes: number; art?: string }
  >();
  const milestones: { label: string; at: number }[] = [];
  const MINUTE_MARKS = [1000, 10_000, 50_000, 100_000];
  const PLAY_MARKS = [1000, 10_000];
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
    const before = minutes;
    minutes += m;
    for (const mark of MINUTE_MARKS)
      if (before < mark && minutes >= mark)
        milestones.push({
          label: `${mark.toLocaleString()} minutes`,
          at: p.startedAt,
        });
    sources[p.origin] = (sources[p.origin] ?? 0) + m;
    const d = new Date(p.startedAt);
    months[d.getMonth()] += m;
    hours[d.getHours()] += m;
    const day = dayStart(p.startedAt);
    days.set(day, (days.get(day) ?? 0) + m);
    if (p.listenedMs < COUNTS_MS) continue;
    counted++;
    if (PLAY_MARKS.includes(counted))
      milestones.push({
        label: `${counted.toLocaleString()} plays`,
        at: p.startedAt,
      });
    if (p.contextTitle && (p.context === "playlist" || p.origin !== "pawse"))
      lists.set(p.contextTitle, (lists.get(p.contextTitle) ?? 0) + m);
    if (p.album) {
      const k = `${norm(p.album)}|${norm(creditedArtists(p.artists)[0] ?? "")}`;
      const a = albums.get(k) ?? {
        title: p.album,
        artist: creditedArtists(p.artists)[0] ?? "",
        minutes: 0,
      };
      a.minutes += m;
      if (better(a.art, p.art)) a.art = p.art;
      albums.set(k, a);
    }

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
    if (better(s.art, p.art)) s.art = p.art;
    songs.set(key, s);
    if (!firstSong) firstSong = { ...s, at: p.startedAt };
    const mm = monthly[new Date(p.startedAt).getMonth()];
    mm.set(key, (mm.get(key) ?? 0) + m);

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
      if (better(a.art, p.art)) a.art = p.art;
      artists.set(ak, a);
      const ds = artistDays.get(ak) ?? new Set<number>();
      ds.add(day);
      artistDays.set(ak, ds);
      if (!artistFirst.has(ak)) artistFirst.set(ak, p.startedAt);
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

  const topArtists = rank(artists, top);
  const lead = topArtists[0];
  const allSongs = rank(songs, Number.MAX_SAFE_INTEGER);
  const best = <T>(m: Map<string, T>, by: (v: T) => number) =>
    [...m].sort((a, b) => by(b[1]) - by(a[1]))[0];
  const newOnes = known.size
    ? [...artists.values()]
        .filter((a) => !known.has(a.key))
        .sort((a, b) => b.minutes - a.minutes)
    : [];
  const topList = best(lists, (v) => v);
  const topAlbum = best(albums, (v) => v.minutes)?.[1];
  const lastTop = best(lastArtists, (v) => v)?.[0];

  return {
    year,
    minutes,
    plays: counted,
    songs: songs.size,
    artists: artists.size,
    topSongs: rank(songs, top),
    topArtists,
    months,
    topMonth: months.indexOf(Math.max(...months)),
    hours,
    personality: personalityOf(hours),
    streak,
    busiestDay,
    onRepeat: onRepeat && onRepeat.plays > 1 ? onRepeat : undefined,
    firstSong,
    sources,
    artistCard: lead
      ? {
          days: artistDays.get(lead.key)?.size ?? 0,
          firstAt: artistFirst.get(lead.key) ?? from,
          song: allSongs.find((s) =>
            creditedArtists([s.artist]).some((n) => norm(n) === lead.key),
          ),
        }
      : undefined,
    monthSongs: monthly.map((mm) => {
      const k = best(mm, (v) => v)?.[0];
      return (k && songs.get(k)) || null;
    }),
    ...(topList
      ? { topPlaylist: { title: topList[0], minutes: topList[1] } }
      : {}),
    ...(topAlbum ? { topAlbum } : {}),
    milestones,
    pool: allSongs.slice(0, 40),
    ...(known.size
      ? {
          discovered: {
            artists: newOnes.length,
            top: newOnes.slice(0, 3).map((a) => a.title),
          },
        }
      : {}),
    ...(lastMinutes >= 1
      ? { lastYear: { minutes: lastMinutes, topArtist: lastTop } }
      : {}),
  };
}

/** Gives top songs that came from other apps (no YouTube id, no cover) a playable copy and artwork. */
export function withFound(
  w: Wrapped,
  found: Map<string, { trackId: string; art?: string }>,
  photos: Map<string, string> = new Map(),
): Wrapped {
  const fill = (r: Ranked): Ranked => {
    const f = found.get(r.key);
    return f
      ? {
          ...r,
          trackId: r.trackId ?? f.trackId,
          art: better(r.art, f.art) ? f.art : r.art,
        }
      : r;
  };
  const topSongs = w.topSongs.map(fill);
  const monthSongs = w.monthSongs?.map((s) => (s ? fill(s) : s));
  const artistCard = w.artistCard && {
    ...w.artistCard,
    ...(w.artistCard.song ? { song: fill(w.artistCard.song) } : {}),
  };
  // An artist without a cover borrows the one of their most played song in the list.
  const topArtists = w.topArtists.map((a) =>
    photos.get(a.key)
      ? { ...a, art: photos.get(a.key) }
      : a.art && !isVideoArt(a.art)
        ? a
        : {
            ...a,
            art: topSongs.find(
              (s) => s.art && creditedArtists([s.artist]).includes(a.title),
            )?.art,
          },
  );
  return {
    ...w,
    topSongs,
    topArtists,
    ...(monthSongs ? { monthSongs } : {}),
    ...(artistCard ? { artistCard } : {}),
  };
}

/** Wrapped season: December, and the first week of January for the year before. */
export function wrappedYear(now = new Date()): number | undefined {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() <= 7) return now.getFullYear() - 1;
  return undefined;
}

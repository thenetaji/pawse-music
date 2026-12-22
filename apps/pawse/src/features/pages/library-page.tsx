import {
  bestThumbnail,
  type Thumbnail,
  type Track,
  type VideoItem,
} from "@pawse/music-core";
import { usePlayerSelect } from "@pawse/player";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect } from "expo-router";
import { type ReactElement, useCallback, useState } from "react";
import {
  AppState,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { askText, showSheet } from "../../components/action-sheet";
import { Artwork } from "../../components/artwork";
import {
  CheckGlyph,
  ChevronRight,
  CloseGlyph,
  DownloadGlyph,
  GearGlyph,
  HeadphonesGlyph,
  HeartIcon,
  HistoryGlyph,
  ImportGlyph,
  IncognitoGlyph,
  PlaylistGlyph,
  PlusGlyph,
  SearchGlyph,
  ThumbsUp,
  TrashGlyph,
} from "../../components/glyphs";
import { useTabRoot } from "../../components/page";
import { TrackRow } from "../../components/track-row";
import {
  CatState,
  Chip,
  PressScale,
  Screen,
  SectionTitle,
} from "../../components/ui";
import { showVideoActions, VideoRow } from "../../components/video-card";
import { maybeSyncLibrary, refreshLibrary } from "../../data/account";
import { useDownloadEntries, useOfflineTracks } from "../../data/downloads";
import { listeningStats, useLibrary } from "../../data/library";
import { useSmartPlaylists } from "../../data/recommend";
import { useWatched, type Watched } from "../../data/watched";
import { haptic } from "../../lib/haptics";
import { setIncognito, useIncognito } from "../../lib/incognito";
import { go, push } from "../../lib/nav";
import { count } from "../../lib/plural";
import { autoplayOn, useSetting } from "../../lib/settings";
import { playTapped } from "../../lib/tap-play";
import { display } from "../../lib/type";
import { Pic, Progress, WATCHED_RED } from "../home/home-blocks";
import {
  combinePlaylists,
  deletePlaylists,
  showPickedMore,
} from "../library/playlist-tools";
import { showTrackActions } from "../library/track-actions";
import { MoreGlyph } from "../now-playing/icons";
import { useAccent } from "../now-playing/now-palette";
import { useArtworkPalette } from "../now-playing/use-artwork-palette";
import { openWatch } from "../watch/store";
import { TopGlow } from "./top-glow";

type Filter =
  | "all"
  | "playlists"
  | "downloaded"
  | "videos"
  | "songs"
  | "albums"
  | "artists";
const FILTERS: Record<Filter, string> = {
  all: "All",
  playlists: "Playlists",
  downloaded: "Downloaded",
  videos: "Videos",
  songs: "Songs",
  albums: "Albums",
  artists: "Artists",
};
type Sort = "recent" | "az" | "plays";
const SORTS: Record<Sort, string> = {
  recent: "Recent",
  az: "A–Z",
  plays: "Most played",
};
const MAX_SONGS = 500;
const STRIP = 20;

type ListRow = {
  key: string;
  title: string;
  sub: string;
  thumbs?: Thumbnail[];
  /** Drawn instead of a cover, on this colour. */
  icon?: ReactElement;
  tint?: string;
  round?: boolean;
  /** More than one thing inside: a second cover peeks out behind. */
  stack?: boolean;
  /** Set while picking several: whether this one is picked. */
  picked?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
};
type LibraryRow =
  | ({ kind: "list" } & ListRow)
  | {
      kind: "song";
      key: string;
      track: Track;
      subtitle?: string;
      onPress: () => void;
    }
  | { kind: "video"; key: string; video: VideoItem }
  | { kind: "hint"; key: string; text: string };

const keyOf = (r: LibraryRow) => `${r.kind}:${r.key}`;
const renderRow = (r: LibraryRow) =>
  r.kind === "list" ? (
    <Row r={r} />
  ) : r.kind === "song" ? (
    <TrackRow track={r.track} subtitle={r.subtitle} onPress={r.onPress} />
  ) : r.kind === "video" ? (
    <VideoRow video={r.video} thumb={140} />
  ) : (
    <Text style={styles.hint}>{r.text}</Text>
  );

export default function LibraryPage() {
  useTabRoot("library");
  const accent = useAccent();
  const liked = useLibrary((s) => s.liked);
  const playlists = useLibrary((s) => s.playlists);
  const ytPlaylists = useLibrary((s) => s.ytPlaylists);
  const albums = useLibrary((s) => s.savedAlbums);
  const artists = useLibrary((s) => s.followedArtists);
  const history = useLibrary((s) => s.history);
  const videos = useSetting("videos", true);
  const likedVideos = useWatched((s) => s.liked);
  const watched = useWatched((s) => s.list);
  const signedIn = useLibrary((s) => !!s.settings.cookies);
  const incognito = useIncognito();
  const entries = useDownloadEntries();
  const saved = entries.filter((d) => d.state === "done");
  const saving = entries.filter(
    (d) => d.state === "downloading" || d.state === "queued",
  ).length;
  const offline = useOfflineTracks();
  const smart = useSmartPlaylists().filter((p) => p.tracks.length >= 3);
  const name = useSetting("catName", "Mochi");
  const [now] = useState(() => Date.now());
  const [filter, setFilter] = useState<Filter>("all");
  // Long-press a playlist to pick several: combine them or delete them.
  const [picked, setPicked] = useState<string[] | null>(null);
  const toggle = (id: string) =>
    setPicked((p) =>
      p?.includes(id) ? p.filter((x) => x !== id) : [...(p ?? []), id],
    );
  const [sort, setSort] = useState<Sort>("recent");
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [pulling, setPulling] = useState(false);
  // Open-ended so plays made while this tab stays mounted still count.
  const week = listeningStats(history, now - 7 * 86400_000, Infinity);
  const empty =
    !liked.length &&
    !playlists.length &&
    !ytPlaylists.length &&
    !albums.length &&
    !history.length &&
    !(videos && (likedVideos.length || watched.length));

  // Each visit to Library, and coming back to the app on it, picks up playlists made on YouTube (rate-limited in account.ts).
  useFocusEffect(
    useCallback(() => {
      if (!signedIn) return;
      void maybeSyncLibrary().catch(() => {});
      const sub = AppState.addEventListener("change", (st) => {
        if (st === "active") void maybeSyncLibrary().catch(() => {});
      });
      return () => sub.remove();
    }, [signedIn]),
  );
  const pull = () => {
    setPulling(true);
    void refreshLibrary()
      .catch(() => {})
      .finally(() => setPulling(false));
  };

  const q = query.trim().toLowerCase();
  const hit = (...xs: (string | undefined)[]) =>
    !q || xs.some((x) => x?.toLowerCase().includes(q));
  const az = (a: { title: string }, b: { title: string }) =>
    sort === "az" ? a.title.localeCompare(b.title) : 0;

  const lists = [
    ...playlists.map((p) => ({
      id: p.id,
      title: p.title,
      sub: `${count(p.tracks.length, "song")} · Pawse${p.sortedFrom ? " · Auto" : ""}${
        signedIn && !p.ytId && !p.sourceId ? " · Not on YouTube" : ""
      }`,
      thumbs: p.tracks[0]?.thumbnails,
      at: p.updatedAt,
    })),
    ...ytPlaylists.map((p) => ({
      id: p.id,
      title: p.title,
      sub: [
        "YouTube Music",
        p.trackCount ? `${count(p.trackCount, "song")}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      thumbs: p.thumbnails,
      at: 0,
    })),
  ]
    .filter((p) => hit(p.title))
    .sort((a, b) =>
      sort === "az" ? a.title.localeCompare(b.title) : b.at - a.at,
    );
  const playlistRows = lists.map((p): LibraryRow => ({
    kind: "list",
    key: p.id,
    title: p.title,
    sub: p.sub,
    thumbs: p.thumbs,
    stack: true,
    picked: picked ? picked.includes(p.id) : undefined,
    onPress: () => (picked ? toggle(p.id) : go(`/playlist/${p.id}`)),
    // Always set: a row that loses its long press while the finger is down takes the release as a tap.
    onLongPress: () => {
      if (picked) return;
      haptic.light();
      setPicked([p.id]);
    },
  }));
  const albumRows = albums
    .filter((a) => hit(a.title, ...a.artists.map((x) => x.name)))
    .sort(az)
    .map((a): LibraryRow => ({
      kind: "list",
      key: a.id,
      title: a.title,
      sub: ["Album", ...a.artists.map((x) => x.name)].join(" · "),
      thumbs: a.thumbnails,
      onPress: () => go(`/album/${a.id}`),
    }));
  const artistRows = artists
    .filter((a) => hit(a.name))
    .sort((a, b) => (sort === "az" ? a.name.localeCompare(b.name) : 0))
    .map((a): LibraryRow => ({
      kind: "list",
      key: a.id,
      title: a.name,
      sub: "Artist",
      thumbs: a.thumbnails,
      round: true,
      onPress: () => go(`/artist/${a.id}`),
    }));
  const special = {
    liked: {
      kind: "list",
      key: "liked",
      title: "Liked songs",
      sub: count(liked.length, "song"),
      thumbs: liked[0]?.thumbnails,
      icon: <HeartIcon size={24} filled />,
      tint: "#D7365F",
      stack: true,
      onPress: () => go("/playlist/liked"),
    },
    likedVideos: {
      kind: "list",
      key: "liked-videos",
      title: "Liked videos",
      sub: count(likedVideos.length, "video"),
      thumbs: likedVideos[0]?.thumbnails,
      icon: <ThumbsUp size={23} filled />,
      tint: "#C9512B",
      stack: true,
      onPress: () => setFilter("videos"),
    },
    later: {
      kind: "list",
      key: "WL",
      title: "Watch later",
      sub: "YouTube",
      icon: <HistoryGlyph size={24} />,
      tint: "#3A5BC7",
      stack: true,
      onPress: () => go("/playlist/WL"),
    },
    downloads: {
      kind: "list",
      key: "downloads",
      title: "Downloads",
      sub: `${count(saved.length, "song")}${saving ? ` · ${saving} saving` : ""}`,
      icon: <DownloadGlyph size={24} />,
      tint: "#1F8A5F",
      onPress: () => push("/downloads"),
    },
    offline: {
      kind: "list",
      key: "offline",
      title: "Offline mix",
      sub: `${count(offline.length, "song")} ready without internet`,
      icon: <HeadphonesGlyph size={24} />,
      tint: "#6A4BC4",
      stack: true,
      onPress: () => go("/playlist/offline"),
    },
  } satisfies Record<string, LibraryRow>;
  const pins = (...rows: ((typeof special)[keyof typeof special] | false)[]) =>
    rows.filter((r) => r !== false && hit(r.title)) as LibraryRow[];
  const watchLater = videos && signedIn && special.later;

  const songRows = () => {
    const plays = playCounts(history);
    const songs = sortTracks(
      dedupe([...liked, ...history.map((h) => h.track)]).filter((t) =>
        hit(t.title, ...t.artists.map((a) => a.name), t.album?.title),
      ),
      sort,
      plays,
    );
    return songs.slice(0, MAX_SONGS).map((t, i): LibraryRow => {
      const n = sort === "plays" ? plays.get(t.id) : undefined;
      return {
        kind: "song",
        key: t.id,
        track: t,
        subtitle: n
          ? `${count(n, "play")} · ${t.artists.map((a) => a.name).join(", ")}`
          : undefined,
        onPress: () =>
          playTapped(songs, i, {
            source: { type: "library", title: "Your songs" },
            radio: autoplayOn(),
          }),
      };
    });
  };
  const videoRows = () =>
    likedVideos
      .filter((v) => hit(v.title, v.channel?.name))
      .sort(az)
      .map((v): LibraryRow => ({
        kind: "video",
        key: v.id,
        video: { type: "video", ...v },
      }));
  const downloadRows = () => {
    const tracks = saved
      .map((d) => d.track)
      .filter((t) => hit(t.title, ...t.artists.map((a) => a.name)))
      .sort(az);
    return tracks.map((t, i): LibraryRow => ({
      kind: "song",
      key: t.id,
      track: t,
      onPress: () =>
        playTapped(tracks, i, {
          source: { type: "library", title: "Downloads" },
          radio: false,
        }),
    }));
  };
  const orHint = (rows: LibraryRow[], text: string): LibraryRow[] =>
    rows.length
      ? rows
      : [
          {
            kind: "hint",
            key: "hint",
            text: q ? "Nothing here matches." : text,
          },
        ];
  const shown = (): LibraryRow[] => {
    switch (filter) {
      case "all":
        return orHint(
          [
            ...(picked
              ? []
              : pins(
                  special.liked,
                  videos && likedVideos.length > 0 && special.likedVideos,
                  watchLater,
                  special.downloads,
                  special.offline,
                )),
            ...playlistRows,
            ...(picked ? [] : [...albumRows, ...artistRows]),
            // Searching looks through the songs and videos too.
            ...(q && !picked
              ? [...(videos ? videoRows() : []), ...songRows()]
              : []),
          ],
          "",
        );
      case "playlists":
        return orHint(
          [...(picked ? [] : pins(special.liked)), ...playlistRows],
          "Playlists you make or save show up here.",
        );
      case "downloaded":
        return [...pins(special.downloads, special.offline), ...downloadRows()];
      case "videos":
        return orHint(
          [...pins(watchLater), ...videoRows()],
          "Videos you like show up here.",
        );
      case "songs":
        return orHint(songRows(), "Songs you like or play show up here.");
      case "albums":
        return orHint(albumRows, "Albums you save show up here.");
      case "artists":
        return orHint(
          artistRows,
          "Follow artists from their page to keep them here.",
        );
    }
  };
  const pick = (f: Filter) => {
    setFilter(f);
    setPicked(null);
  };

  return (
    <Screen
      title="Library"
      tab="library"
      background={<LibraryGlow />}
      onRefresh={signedIn ? pull : undefined}
      refreshing={pulling}
      right={
        <View style={styles.tools}>
          <PressScale
            onPress={addSheet}
            style={styles.tool}
            accessibilityLabel="Add a playlist"
          >
            <PlusGlyph size={21} />
          </PressScale>
          <PressScale
            onPress={() => {
              setFinding(!finding);
              setQuery("");
            }}
            style={styles.tool}
            accessibilityLabel="Search your library"
          >
            <SearchGlyph size={20} />
          </PressScale>
          <PressScale
            onPress={() => push("/settings")}
            onLongPress={() =>
              showSheet({
                actions: [
                  {
                    label: incognito
                      ? "Turn off incognito"
                      : "Turn on incognito",
                    icon: (c) => <IncognitoGlyph size={22} color={c} />,
                    onPress: () => setIncognito(!incognito),
                  },
                ],
              })
            }
            style={styles.tool}
            accessibilityLabel="Settings"
          >
            <GearGlyph size={20} />
          </PressScale>
        </View>
      }
      rows={{
        data: empty ? NONE : shown(),
        keyOf,
        render: renderRow,
        footer:
          empty || filter !== "all" || q ? null : (
            <>
              {smart.length ? (
                <>
                  <SectionTitle title="Made for you" />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.hlist}
                  >
                    {smart.map((p, i) => (
                      <SmartCard
                        key={p.id}
                        tint={SMART_TINTS[i % SMART_TINTS.length]}
                        title={p.title}
                        sub={p.subtitle}
                        tracks={p.tracks}
                        onPress={() => go(`/playlist/smart-${p.id}`)}
                      />
                    ))}
                  </ScrollView>
                </>
              ) : null}
              {week.plays > 0 ? <Week week={week} /> : null}
            </>
          ),
      }}
    >
      {empty ? (
        <View style={styles.welcome}>
          <CatState
            kind="empty"
            message={`${name} is waiting for your first song. Bring your music over, or just start playing.`}
          />
          <PressScale
            onPress={() => push("/import")}
            style={[styles.cta, { backgroundColor: accent }]}
          >
            <Text style={styles.ctaText}>Import your music</Text>
          </PressScale>
          <Text style={styles.ctaHint}>
            From YouTube Music, Google Takeout, Apple Music or a playlist link.
          </Text>
        </View>
      ) : (
        <>
          {finding ? (
            <TextInput
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder="Search your library"
              placeholderTextColor="rgba(255,255,255,0.45)"
              style={styles.searchInput}
              returnKeyType="search"
              clearButtonMode="while-editing"
              autoCorrect={false}
            />
          ) : (
            <HistoryStrip history={history} watched={videos ? watched : NONE} />
          )}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.chips}
          >
            {(Object.keys(FILTERS) as Filter[])
              .filter((f) => videos || f !== "videos")
              .map((f) => (
                <Chip
                  key={f}
                  label={FILTERS[f]}
                  on={filter === f}
                  accent="#fff"
                  onPress={() => pick(f)}
                />
              ))}
          </ScrollView>
          {picked ? (
            <PickBar
              picked={picked}
              all={lists.map((p) => p.id)}
              set={setPicked}
            />
          ) : (
            <PressScale
              onPress={() =>
                setSort((s) =>
                  s === "recent" ? "az" : s === "az" ? "plays" : "recent",
                )
              }
              hitSlop={8}
              style={styles.sort}
              accessibilityLabel={`Sort: ${SORTS[sort]}`}
            >
              <Text style={styles.sortText}>↕ {SORTS[sort]}</Text>
            </PressScale>
          )}
        </>
      )}
    </Screen>
  );
}

const NONE: never[] = [];

const addSheet = () =>
  showSheet({
    actions: [
      {
        label: "New playlist",
        icon: (c) => <PlusGlyph size={22} color={c} />,
        onPress: () =>
          askText({
            title: "New playlist",
            placeholder: "My playlist",
            confirm: "Create",
            onSubmit: (name) =>
              go(`/playlist/${useLibrary.getState().createPlaylist(name)}`),
          }),
      },
      {
        label: "Import playlists",
        icon: (c) => <ImportGlyph size={22} color={c} />,
        onPress: () => push("/import"),
      },
    ],
  });

// The song playing colours the page; with nothing on, the last thing you played does.
function LibraryGlow() {
  const playing = usePlayerSelect((s) => !!s.current);
  const song = useLibrary((s) => s.history[0]);
  const video = useWatched((s) => s.list[0]);
  const last =
    (video?.at ?? 0) > (song?.at ?? 0)
      ? video?.thumbnails
      : song?.track.thumbnails;
  const own = useArtworkPalette(
    !playing && last?.length ? bestThumbnail(last, 120) : undefined,
  );
  return (
    <TopGlow
      height={560}
      colors={playing ? undefined : [own.colors[0], own.colors[1]]}
    />
  );
}

type Recent =
  | { id: string; at: number; track: Track }
  | { id: string; at: number; video: Watched };

// The last things you played, songs and videos together; the title opens the full history.
function HistoryStrip({
  history,
  watched,
}: {
  history: { track: Track; at: number }[];
  watched: Watched[];
}) {
  const seen = new Set<string>();
  const items: Recent[] = [
    ...history
      .slice(0, STRIP * 4)
      .map((h) => ({ id: h.track.id, at: h.at, track: h.track })),
    ...watched.slice(0, STRIP).map((w) => ({ id: w.id, at: w.at, video: w })),
  ]
    .sort((a, b) => b.at - a.at)
    .filter((x) => !seen.has(x.id) && seen.add(x.id))
    .slice(0, STRIP);
  if (!items.length) return null;
  return (
    <View>
      <PressScale
        onPress={() => go("/history")}
        scaleTo={0.98}
        style={styles.stripHead}
      >
        <Text style={styles.stripTitle}>History</Text>
        <ChevronRight size={20} weight={2.6} color="rgba(255,255,255,0.7)" />
      </PressScale>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.strip}
      >
        {items.map((x) =>
          "video" in x ? (
            <PressScale
              key={x.id}
              style={{ width: VIDEO_W }}
              onPress={() =>
                openWatch({
                  id: x.id,
                  title: x.video.title,
                  thumbnails: x.video.thumbnails,
                  channel: x.video.channel,
                })
              }
              onLongPress={() =>
                showVideoActions({ type: "video", ...x.video })
              }
            >
              <View style={styles.stripPic}>
                <Pic
                  thumbnails={x.video.thumbnails}
                  style={StyleSheet.absoluteFill}
                />
                {x.video.dur && x.video.pos ? (
                  <Progress w={x.video} accent={WATCHED_RED} />
                ) : null}
              </View>
              <StripText title={x.video.title} sub={x.video.channel?.name} />
            </PressScale>
          ) : (
            <PressScale
              key={x.id}
              style={{ width: STRIP_H }}
              onPress={() =>
                playTapped([x.track], 0, {
                  source: { type: "library", title: "History" },
                  radio: autoplayOn(),
                })
              }
              onLongPress={() => showTrackActions(x.track)}
            >
              <Artwork
                thumbnails={x.track.thumbnails}
                size={STRIP_H}
                radius={10}
              />
              <StripText title={x.track.title} sub={x.track.artists[0]?.name} />
            </PressScale>
          ),
        )}
      </ScrollView>
    </View>
  );
}

const StripText = ({ title, sub }: { title: string; sub?: string }) => (
  <>
    <Text style={styles.stripName} numberOfLines={2}>
      {title}
    </Text>
    {sub ? (
      <Text style={styles.stripSub} numberOfLines={1}>
        {sub}
      </Text>
    ) : null}
  </>
);

function PickBar({
  picked,
  all,
  set,
}: {
  picked: string[];
  all: string[];
  set: (ids: string[] | null) => void;
}) {
  const done = () => set(null);
  const every = picked.length === all.length;
  const none = !picked.length;
  return (
    <View style={styles.pickBar}>
      <PressScale
        onPress={done}
        hitSlop={8}
        accessibilityLabel="Done"
        style={styles.pickIcon}
      >
        <CloseGlyph size={21} />
      </PressScale>
      <Text style={styles.pickCount}>{picked.length} selected</Text>
      <PressScale onPress={() => set(every ? [] : all)} style={styles.pickBtn}>
        <Text style={styles.pickText}>{every ? "None" : "All"}</Text>
      </PressScale>
      <PressScale
        onPress={() => combinePlaylists(picked, done)}
        accessibilityLabel="Combine"
        style={[styles.pickIcon, picked.length < 2 && styles.pickOff]}
      >
        <PlaylistGlyph size={21} />
      </PressScale>
      <PressScale
        onPress={() => deletePlaylists(picked, done)}
        accessibilityLabel="Delete"
        style={[styles.pickIcon, none && styles.pickOff]}
      >
        <TrashGlyph size={20} />
      </PressScale>
      <PressScale
        onPress={() => (none ? undefined : showPickedMore(picked, done))}
        accessibilityLabel="More"
        style={[styles.pickIcon, none && styles.pickOff]}
      >
        <MoreGlyph size={20} />
      </PressScale>
    </View>
  );
}

function Week({ week }: { week: ReturnType<typeof listeningStats> }) {
  return (
    <PressScale onPress={() => go("/stats")} style={styles.stats}>
      <View style={{ flex: 1 }}>
        <Text style={styles.statsKicker}>Your week</Text>
        <Text style={styles.statsBig}>{Math.round(week.minutes)} min</Text>
        <Text style={styles.statsSub} numberOfLines={1}>
          {week.topArtists[0]
            ? `Mostly ${week.topArtists[0].artist.name}`
            : `${count(week.plays, "play")}`}
        </Text>
      </View>
      <View style={styles.statsArt}>
        {week.topSongs.slice(0, 3).map((s, i) => (
          <Artwork
            key={s.track.id}
            thumbnails={s.track.thumbnails}
            size={54}
            radius={8}
            style={{
              marginLeft: i ? -22 : 0,
              transform: [{ rotate: `${(i - 1) * 8}deg` }],
            }}
          />
        ))}
      </View>
    </PressScale>
  );
}

const COVER = 68;
const STRIP_H = 92;
const VIDEO_W = Math.round((STRIP_H * 16) / 9);
// Each smart playlist gets its own colour so the cards read apart at a glance.
const SMART_TINTS = ["#C2185B", "#5E35B1", "#00897B", "#EF6C00", "#1E88E5"];
const SMART = 150;

function playCounts(history: { track: Track }[]) {
  const m = new Map<string, number>();
  for (const h of history) m.set(h.track.id, (m.get(h.track.id) ?? 0) + 1);
  return m;
}

function sortTracks(tracks: Track[], sort: Sort, plays: Map<string, number>) {
  if (sort === "az")
    return [...tracks].sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "plays")
    return [...tracks].sort(
      (a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0),
    );
  return tracks;
}

function dedupe(tracks: Track[]) {
  const seen = new Set<string>();
  return tracks.filter((t) => !seen.has(t.id) && seen.add(t.id));
}

// Four covers from the list in a square, title over a soft fade.
function SmartCard({
  tint,
  title,
  sub,
  tracks,
  onPress,
}: {
  tint: string;
  title: string;
  sub: string;
  tracks: Track[];
  onPress: () => void;
}) {
  const covers: Thumbnail[][] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    const key = t.album?.id ?? t.id;
    if (seen.has(key) || !t.thumbnails.length) continue;
    seen.add(key);
    covers.push(t.thumbnails);
    if (covers.length === 4) break;
  }
  return (
    <PressScale onPress={onPress} style={{ width: SMART }}>
      <View style={styles.mosaic}>
        {covers.length >= 4 ? (
          covers.map((c, i) => (
            <Artwork key={i} thumbnails={c} size={SMART / 2} radius={0} />
          ))
        ) : (
          <Artwork
            thumbnails={covers[0]}
            size={SMART}
            radius={0}
            seed={title}
          />
        )}
        <LinearGradient
          colors={[`${tint}00`, `${tint}cc`, tint]}
          locations={[0, 0.55, 1]}
          style={styles.mosaicFade}
        />
        <Text style={styles.mosaicTitle} numberOfLines={2}>
          {title}
        </Text>
      </View>
      <Text style={styles.smartSub} numberOfLines={1}>
        {sub}
      </Text>
    </PressScale>
  );
}

function Row({ r }: { r: ListRow }) {
  const { title, sub, thumbs, icon, tint, round, stack, picked } = r;
  return (
    <PressScale
      onPress={r.onPress}
      onLongPress={r.onLongPress}
      scaleTo={0.98}
      style={styles.row}
    >
      <View>
        {stack ? (
          <View
            style={[styles.behind, tint ? { backgroundColor: tint } : {}]}
          />
        ) : null}
        {icon && !thumbs?.length ? (
          <View style={[styles.iconCover, { backgroundColor: tint }]}>
            {icon}
          </View>
        ) : (
          <Artwork
            thumbnails={thumbs}
            size={COVER}
            radius={10}
            round={round}
            seed={title}
          />
        )}
        {icon && thumbs?.length ? (
          <View style={styles.iconOver}>{icon}</View>
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {title}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          {sub}
        </Text>
      </View>
      {picked === undefined ? null : (
        <View style={[styles.tick, picked && styles.tickOn]}>
          {picked ? <CheckGlyph size={14} weight={3} color="#000" /> : null}
        </View>
      )}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  tools: { flexDirection: "row", alignItems: "center", gap: 6 },
  tool: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  stripHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 20,
    marginTop: 18,
    marginBottom: 10,
  },
  stripTitle: {
    color: "#fff",
    fontSize: 20,
    ...display("800"),
    letterSpacing: -0.4,
  },
  strip: { paddingHorizontal: 20, gap: 12 },
  stripPic: {
    width: VIDEO_W,
    height: STRIP_H,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#141418",
  },
  stripName: {
    color: "#fff",
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: "500",
    marginTop: 7,
  },
  stripSub: { color: "rgba(255,255,255,0.6)", fontSize: 12.5, marginTop: 2 },
  searchInput: {
    height: 42,
    marginHorizontal: 20,
    marginTop: 16,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: "#fff",
    fontSize: 16,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  chips: {
    paddingHorizontal: 20,
    gap: 8,
    paddingTop: 20,
    paddingBottom: 6,
    alignItems: "center",
  },
  sort: { alignSelf: "flex-start", paddingHorizontal: 20, paddingVertical: 8 },
  sortText: { color: "rgba(255,255,255,0.7)", fontSize: 14, fontWeight: "600" },
  behind: {
    position: "absolute",
    top: -4,
    left: 7,
    right: 7,
    height: 20,
    borderRadius: 8,
    opacity: 0.6,
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  iconCover: {
    width: COVER,
    height: COVER,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  iconOver: {
    ...StyleSheet.absoluteFill,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.4)",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 9,
  },
  rowTitle: { color: "#fff", fontSize: 16, lineHeight: 20, fontWeight: "600" },
  rowSub: { color: "rgba(255,255,255,0.6)", fontSize: 13.5, marginTop: 3 },
  hint: {
    color: "rgba(255,255,255,0.45)",
    fontSize: 15,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  pickBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginHorizontal: 12,
    marginVertical: 6,
    height: 52,
    paddingHorizontal: 6,
    borderRadius: 26,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  pickCount: { flex: 1, color: "#fff", fontSize: 16, fontWeight: "600" },
  pickIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  pickOff: { opacity: 0.35 },
  pickBtn: { paddingHorizontal: 10, height: 40, justifyContent: "center" },
  pickText: { color: "#fff", fontSize: 15, fontWeight: "600" },
  tick: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  tickOn: { backgroundColor: "#fff", borderColor: "#fff" },
  mosaic: {
    width: SMART,
    height: SMART,
    borderRadius: 16,
    overflow: "hidden",
    flexDirection: "row",
    flexWrap: "wrap",
    backgroundColor: "#141418",
  },
  mosaicFade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 96,
  },
  mosaicTitle: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 10,
    color: "#fff",
    fontSize: 17,
    ...display("900"),
    letterSpacing: -0.3,
  },
  smartSub: { color: "rgba(255,255,255,0.5)", fontSize: 13, marginTop: 6 },
  stats: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 20,
    marginTop: 18,
    padding: 16,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.07)",
  },
  statsKicker: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 12,
    ...display("800"),
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  statsBig: {
    color: "#fff",
    fontSize: 28,
    ...display("900"),
    letterSpacing: -0.8,
    marginTop: 2,
  },
  statsSub: { color: "rgba(255,255,255,0.6)", fontSize: 14, marginTop: 1 },
  statsArt: { flexDirection: "row", paddingRight: 6 },
  welcome: { alignItems: "center", paddingHorizontal: 28, marginTop: 12 },
  cta: {
    marginTop: 4,
    height: 50,
    paddingHorizontal: 26,
    borderRadius: 25,
    justifyContent: "center",
  },
  ctaText: { color: "#000", fontSize: 16, ...display("800") },
  ctaHint: {
    color: "rgba(255,255,255,0.45)",
    fontSize: 13.5,
    textAlign: "center",
    marginTop: 10,
    lineHeight: 19,
  },
  hlist: { paddingHorizontal: 20, gap: 14 },
});

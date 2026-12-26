import type { Track } from "@pawse/music-core";
import { player } from "@pawse/player";
import { useState } from "react";
import {
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SheetNote, showSheet } from "../../components/action-sheet";
import { useBottomSpace } from "../../components/page";
import { SwipeRow } from "../../components/swipe-row";
import { TrackRow } from "../../components/track-row";
import { showToast } from "../../components/toast";
import { CatState, Chip } from "../../components/ui";
import { VideoRow } from "../../components/video-card";
import { historyByDay, useLibrary } from "../../data/library";
import { removeWatched, useWatched, type Watched } from "../../data/watched";
import { haptic } from "../../lib/haptics";
import { count } from "../../lib/plural";
import { syncYouTubeHistory } from "../../lib/youtube-history";
import { useSetting } from "../../lib/settings";
import { display } from "../../lib/type";
import { useAccent } from "../now-playing/now-palette";
import { BackButton } from "./collection";

type Kind = "all" | "music" | "videos";
const KINDS: Record<Kind, string> = {
  all: "All",
  music: "Music",
  videos: "Videos",
};

export default function HistoryPage() {
  const accent = useAccent();
  const videosOn = useSetting("videos", true);
  const watched = useWatched((s) => s.list);
  const [kind, setKind] = useState<Kind>("all");
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const history = useLibrary((s) => s.history);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const mixed = videosOn && watched.length > 0;
  const shown =
    mixed && kind === "videos"
      ? []
      : q
        ? history.filter((p) => matches(p.track, q))
        : history;
  const seen =
    !mixed || kind === "music"
      ? []
      : watched.filter(
          (w) =>
            !q ||
            [w.title, w.channel?.name].some((x) =>
              x?.toLowerCase().includes(q),
            ),
        );
  const found = shown.length + seen.length;
  const days = byDay(shown, seen);
  const songs = new Set(shown.map((p) => p.track.id)).size;
  // Goes through the library so the plays also leave Top 50, Stats and Wrapped.
  const forget = (ats: number[]) => {
    const lib = useLibrary.getState();
    for (const at of ats) lib.removeFromHistory(at);
  };
  const removeFound = () =>
    showSheet({
      header: (
        <SheetNote
          title={`Remove ${count(found, "item")}?`}
          body={`Everything matching "${query.trim()}" leaves History, Top 50 and Stats.`}
        />
      ),
      actions: [
        {
          label: "Remove",
          destructive: true,
          onPress: () => {
            forget(shown.map((p) => p.at));
            for (const w of seen) removeWatched(w.id);
            setQuery("");
            haptic.light();
          },
        },
      ],
    });
  // Pulling down re-reads your YouTube history; plays are saved as they happen.
  const [pulling, setPulling] = useState(false);
  const pull = () => {
    setPulling(true);
    void Promise.all([
      syncYouTubeHistory(true),
      new Promise((r) => setTimeout(r, 700)),
    ])
      .then(([ok]) => {
        if (ok) haptic.light();
        else
          showToast("Couldn't refresh. Showing what you had.", { bad: true });
      })
      .finally(() => setPulling(false));
  };
  return (
    <View style={styles.root}>
      <SectionList
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={pull}
            tintColor="#fff"
          />
        }
        sections={days.map((d) => ({
          title: dayLabel(d.date),
          data: d.rows,
        }))}
        keyExtractor={(r) => `${"video" in r ? r.video.id : r.track.id}${r.at}`}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled
        contentContainerStyle={{
          paddingTop: insets.top + 52,
          paddingBottom: bottom,
        }}
        ListHeaderComponent={
          <View style={styles.head}>
            <Text style={styles.h1}>History</Text>
            {history.length || mixed ? (
              <Text style={styles.sub}>
                {[
                  shown.length ? count(songs, "song") : null,
                  seen.length ? count(seen.length, "video") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            ) : null}
            {history.length || mixed ? (
              <View style={styles.find}>
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search your history"
                  placeholderTextColor="rgba(255,255,255,0.35)"
                  returnKeyType="search"
                  clearButtonMode="while-editing"
                  autoCorrect={false}
                  style={styles.input}
                />
                {q && found ? (
                  <Pressable
                    hitSlop={8}
                    onPress={removeFound}
                    style={styles.removeAll}
                  >
                    <Text style={styles.removeText}>Remove all</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {mixed ? (
              <View style={styles.kinds}>
                {(Object.keys(KINDS) as Kind[]).map((k) => (
                  <Chip
                    key={k}
                    label={KINDS[k]}
                    on={kind === k}
                    accent={accent}
                    onPress={() => setKind(k)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <CatState
            kind="empty"
            message={
              q
                ? "Nothing in your history matches."
                : "What you play shows up here."
            }
          />
        }
        renderSectionHeader={({ section }) => (
          <Text style={styles.day}>{section.title}</Text>
        )}
        renderItem={({ item }) =>
          "video" in item ? (
            <SwipeRow
              left={{
                label: "Remove",
                color: "#FF4F6D",
                onCommit: () => {
                  haptic.medium();
                  removeWatched(item.video.id);
                },
              }}
            >
              <VideoRow
                video={{
                  type: "video",
                  ...item.video,
                  durationSec: item.video.dur || undefined,
                }}
                thumb={160}
              />
            </SwipeRow>
          ) : (
            <SwipeRow
              left={{
                label: "Remove",
                color: "#FF4F6D",
                onCommit: () => {
                  haptic.medium();
                  forget(item.ats);
                },
              }}
            >
              <TrackRow
                track={item.track}
                removable
                big
                subtitle={[
                  // The lead artist only, so the time and play count stay visible.
                  item.track.artists[0]?.name,
                  time(item.at),
                  item.ats.length > 1 ? `${item.ats.length} plays` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onPress={() =>
                  void player.playRadio({
                    videoId: item.track.id,
                    title: item.track.title,
                  })
                }
              />
            </SwipeRow>
          )
        }
      />
      <BackButton />
    </View>
  );
}

/** A song matches when the search is part of its title, artist or album. */
function matches(t: Track, q: string) {
  return [t.title, t.album?.title, ...t.artists.map((a) => a.name)].some((x) =>
    x?.toLowerCase().includes(q),
  );
}

type Row = { track: Track; at: number; ats: number[] };
type Entry = Row | { video: Watched; at: number };

/** Songs and videos in one list per day, newest first. */
function byDay(plays: { track: Track; at: number }[], seen: Watched[]) {
  const days = new Map<number, Entry[]>();
  for (const d of historyByDay(plays)) days.set(d.date, bySong(d.plays));
  for (const video of seen) {
    const date = new Date(video.at).setHours(0, 0, 0, 0);
    days.set(date, [...(days.get(date) ?? []), { video, at: video.at }]);
  }
  return [...days]
    .sort((a, b) => b[0] - a[0])
    .map(([date, rows]) => ({ date, rows: rows.sort((a, b) => b.at - a.at) }));
}

// One row per song per day, at its latest play, so repeats don't fill the list.
function bySong(plays: { track: Track; at: number }[]): Row[] {
  const rows = new Map<string, Row>();
  for (const p of plays) {
    const row = rows.get(p.track.id);
    if (row) row.ats.push(p.at);
    else rows.set(p.track.id, { track: p.track, at: p.at, ats: [p.at] });
  }
  return [...rows.values()];
}

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function dayLabel(ms: number) {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date(Date.now() - 86400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  head: { paddingHorizontal: 20, marginBottom: 10 },
  h1: {
    color: "#fff",
    fontSize: 34,
    ...display("800"),
    letterSpacing: -0.8,
  },
  sub: { color: "rgba(255,255,255,0.5)", fontSize: 14, marginTop: 2 },
  find: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
  input: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: "#fff",
    fontSize: 15,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  kinds: { flexDirection: "row", gap: 8, marginTop: 12 },
  removeAll: {
    height: 40,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "rgba(255,79,109,0.16)",
  },
  removeText: { color: "#FF6B85", fontSize: 13.5, fontWeight: "600" },
  day: {
    color: "#fff",
    fontSize: 15,
    ...display("800"),
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: "rgba(0,0,0,0.92)",
  },
});

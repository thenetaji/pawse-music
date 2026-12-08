import { Image } from "expo-image";
import { router } from "expo-router";
import { memo, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { showSheet } from "../../components/action-sheet";
import { Artwork } from "../../components/artwork";
import {
  DownloadOptions,
  formatBytes,
} from "../../components/download-options";
import { CatState, Chip, PressScale } from "../../components/ui";
import { clock } from "../../components/video-card";
import {
  DOWNLOAD_SORTS,
  type DownloadSort,
  downloadStatus,
  matchesDownload,
  sortDownloads,
} from "../../data/download-status";
import {
  type DownloadEntry,
  localArtwork,
  removeAllDownloads,
  removeDownload,
  retryDownload,
  retryDownloads,
  useCached,
  useDownload,
  useDownloadEntries,
  useDownloadTotals,
  useOnline,
  useVideoDownload,
  useVideoEntries,
  videoDownloadHeight,
} from "../../data/downloads";
import { rightClick } from "../../lib/context-menu";
import { haptic } from "../../lib/haptics";
import { push } from "../../lib/nav";
import { display } from "../../lib/type";
import { playTapped } from "../../lib/tap-play";
import { showTrackActions } from "../library/track-actions";
import { MoreGlyph } from "../now-playing/icons";
import { useAccent } from "../now-playing/now-palette";

// Only the rows and the summary read live progress; the page itself changes when a download starts, ends or fails.
export default function DownloadsPage() {
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const online = useOnline();
  const entries = useDownloadEntries();
  const pictures = useVideoEntries();
  const cached = useCached();
  // A video is its sound plus its picture: one row, with both counted.
  const videos = useMemo(
    () => entries.filter((d) => pictures[d.id]),
    [entries, pictures],
  );
  const songs = useMemo(
    () => entries.filter((d) => !pictures[d.id]),
    [entries, pictures],
  );
  const [picked, setTab] = useState<"downloads" | "videos" | "kept">();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<DownloadSort>("newest");
  const tab =
    picked ?? (songs.length || !videos.length ? "downloads" : "videos");
  const isDone = (d: DownloadEntry) =>
    d.state === "done" && (!pictures[d.id] || pictures[d.id].state === "done");
  const shown = useMemo(
    () =>
      sortDownloads(
        (tab === "videos" ? videos : songs).filter((d) =>
          matchesDownload(d, query),
        ),
        sort,
      ),
    [tab, videos, songs, query, sort],
  );
  const done = shown.filter(isDone);
  const failed = entries.filter(
    (d) => d.state === "error" || pictures[d.id]?.state === "error",
  ).length;
  const waiting = entries.find(
    (d) => d.state === "queued" && d.waiting,
  )?.waiting;
  const kept = cached.list.map((c) => c.track);
  const playAt = (id: string) => {
    const i = done.findIndex((d) => d.id === id);
    if (i < 0) return;
    playTapped(
      done.map((d) => d.track),
      i,
      { source: { type: "library", title: "Downloads" } },
    );
    // Videos open the player on their picture, so you see what you saved.
    if (tab === "videos") push("/now-playing");
  };
  // The swipe-to-delete, as a menu: long press, or "⋯".
  const rowMenu = (item: DownloadEntry) => {
    haptic.light();
    const bad = item.state === "error" || pictures[item.id]?.state === "error";
    showSheet({
      header: (
        <View style={styles.menuHead}>
          <Artwork thumbnails={item.track.thumbnails} size={44} radius={7} />
          <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>
            {item.track.title}
          </Text>
        </View>
      ),
      actions: [
        ...(isDone(item)
          ? [{ label: "Play", onPress: () => playAt(item.id) }]
          : []),
        ...(bad
          ? [{ label: "Try again", onPress: () => retryDownload(item.track) }]
          : []),
        {
          label: tab === "videos" ? "Video options" : "Song options",
          keepOpen: true,
          onPress: () => showTrackActions(item.track),
        },
        {
          label: "Delete download",
          destructive: true,
          onPress: () => removeDownload(item.id),
        },
      ],
    });
  };
  const pickSort = () =>
    showSheet({
      title: "Sort downloads",
      actions: DOWNLOAD_SORTS.map((o) => ({
        label: o.label,
        checked: o.by === sort,
        onPress: () => setSort(o.by),
      })),
    });

  return (
    <View style={[styles.root, { paddingTop: insets.top + 12 }]}>
      <View style={styles.head}>
        <Text style={styles.h1}>Downloads</Text>
        <Pressable hitSlop={10} onPress={() => router.back()}>
          <Text style={styles.done}>Done</Text>
        </Pressable>
      </View>
      <Summary
        songs={songs.filter(isDone).length}
        videos={videos.filter(isDone).length}
        offline={!online}
      />
      {waiting ? (
        <Text style={styles.waiting}>
          {waiting === "wifi"
            ? "Downloads start when you're on Wi-Fi."
            : "Downloads start when you're back online."}
        </Text>
      ) : null}
      <View style={styles.tabs}>
        <Chip
          label={`Songs ${songs.length}`}
          on={tab === "downloads"}
          accent={accent}
          onPress={() => setTab("downloads")}
        />
        {videos.length ? (
          <Chip
            label={`Videos ${videos.length}`}
            on={tab === "videos"}
            accent={accent}
            onPress={() => setTab("videos")}
          />
        ) : null}
        <Chip
          label={`Kept offline ${kept.length}`}
          on={tab === "kept"}
          accent={accent}
          onPress={() => setTab("kept")}
        />
      </View>
      {tab !== "kept" && (songs.length + videos.length >= 8 || query) ? (
        <View style={styles.find}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search downloads"
            placeholderTextColor="rgba(255,255,255,0.35)"
            returnKeyType="search"
            clearButtonMode="while-editing"
            autoCorrect={false}
            style={styles.input}
          />
          <Pressable onPress={pickSort} hitSlop={8} style={styles.sortBtn}>
            <Text style={styles.sortText}>
              {DOWNLOAD_SORTS.find((o) => o.by === sort)?.label}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {tab === "kept" ? (
        <FlatList
          data={cached.list}
          keyExtractor={(c) => c.track.id}
          contentContainerStyle={{ paddingBottom: 60 }}
          ListHeaderComponent={
            <Text style={styles.note}>
              Songs you finish are kept here ({formatBytes(cached.bytes)}), so
              your favourites play without internet. The least played go first
              when space runs out.
            </Text>
          }
          ListEmptyComponent={
            <CatState
              kind="empty"
              message="Nothing kept yet. Finish a few songs on Wi-Fi."
            />
          }
          ListFooterComponent={<DownloadOptions />}
          renderItem={({ item, index }) => (
            <Pressable
              onPress={() =>
                playTapped(kept, index, {
                  source: { type: "library", title: "Kept offline" },
                })
              }
              style={styles.row}
            >
              <Artwork
                thumbnails={item.track.thumbnails}
                size={50}
                radius={7}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {item.track.title}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {item.track.artists.map((a) => a.name).join(", ")} ·{" "}
                  {formatBytes(item.bytes)}
                </Text>
              </View>
            </Pressable>
          )}
        />
      ) : null}
      {tab !== "kept" && shown.length ? (
        <View style={styles.actions}>
          <PressScale
            onPress={() => done.length && playAt(done[0].id)}
            style={[styles.btn, { backgroundColor: "#fff" }]}
          >
            <Text style={[styles.btnText, { color: "#000" }]}>Play all</Text>
          </PressScale>
          {failed ? (
            <PressScale onPress={retryDownloads} style={styles.btn}>
              <Text style={styles.btnText}>Retry {failed}</Text>
            </PressScale>
          ) : (
            <PressScale
              onPress={() =>
                showSheet({
                  actions: [
                    {
                      label: "Delete all downloads",
                      destructive: true,
                      onPress: removeAllDownloads,
                    },
                  ],
                })
              }
              style={styles.btn}
            >
              <Text style={styles.btnText}>Delete all</Text>
            </PressScale>
          )}
        </View>
      ) : null}
      {tab !== "kept" ? (
        <FlatList
          data={shown}
          keyExtractor={(d) => d.id}
          contentContainerStyle={{ paddingBottom: 60 }}
          keyboardShouldPersistTaps="handled"
          ListFooterComponent={<DownloadOptions />}
          ListEmptyComponent={
            <CatState
              kind="empty"
              message={
                query
                  ? "No downloads match that."
                  : tab === "videos"
                    ? "Download a video from its ⋯ menu to watch it offline."
                    : "Tap the download button on any song, album or playlist to keep it for offline."
              }
            />
          }
          renderItem={({ item }) => (
            <DownloadItem
              item={item}
              video={tab === "videos"}
              pictureBytes={pictures[item.id]?.bytes ?? 0}
              online={online}
              accent={accent}
              onPlay={() => playAt(item.id)}
              onMenu={() => rowMenu(item)}
              onRetry={() => retryDownload(item.track)}
              onDelete={() => removeDownload(item.id)}
            />
          )}
        />
      ) : null}
    </View>
  );
}

/** Saved size and what is still saving; the only part of the page that follows every progress tick. */
function Summary({
  songs,
  videos,
  offline,
}: {
  songs: number;
  videos: number;
  offline: boolean;
}) {
  const { bytes, saving } = useDownloadTotals();
  return (
    <View style={styles.summary}>
      <Text style={styles.sumText}>
        {[
          count(songs, "song"),
          videos ? count(videos, "video") : "",
          formatBytes(bytes),
          saving ? `${saving} saving` : "",
          offline ? "Offline" : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
    </View>
  );
}

/** One download. It reads its own progress, so a running download redraws this row and nothing else. */
const DownloadItem = memo(function DownloadItem({
  item,
  video,
  pictureBytes,
  online,
  accent,
  onPlay,
  onMenu,
  onRetry,
  onDelete,
}: {
  item: DownloadEntry;
  video: boolean;
  pictureBytes: number;
  online: boolean;
  accent: string;
  onPlay: () => void;
  onMenu: () => void;
  onRetry: () => void;
  onDelete: () => void;
}) {
  const sound = useDownload(item.id);
  const both = useVideoDownload(item.id);
  const { state, progress } = video && both.state ? both : sound;
  const status = downloadStatus(
    { state: state ?? item.state, error: item.error, waiting: item.waiting },
    progress,
  );
  const failed = state === "error";
  return (
    <ReanimatedSwipeable
      renderRightActions={(_, __, methods) => (
        <Pressable
          style={styles.del}
          onPress={() => {
            haptic.light();
            methods.close();
            onDelete();
          }}
        >
          <Text style={styles.delText}>Delete</Text>
        </Pressable>
      )}
    >
      <Pressable
        onPress={failed ? onRetry : onPlay}
        onLongPress={onMenu}
        {...rightClick(onMenu)}
        style={styles.row}
      >
        {video ? (
          <VideoThumb item={item} online={online} />
        ) : (
          <Artwork thumbnails={item.track.thumbnails} size={50} radius={7} />
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={video ? 2 : 1}>
            {item.track.title}
          </Text>
          <Text
            style={[styles.sub, failed && styles.problem]}
            numberOfLines={1}
          >
            {state === "done"
              ? [
                  video
                    ? `${videoDownloadHeight(item.id)}p`
                    : item.track.artists.map((a) => a.name).join(", "),
                  formatBytes(item.bytes + pictureBytes),
                ]
                  .filter(Boolean)
                  .join(" · ")
              : status}
          </Text>
          {state === "downloading" ? (
            <View style={styles.bar}>
              <View
                style={[
                  styles.fill,
                  { width: `${progress * 100}%`, backgroundColor: accent },
                ]}
              />
            </View>
          ) : null}
        </View>
        <Pressable
          hitSlop={10}
          onPress={onMenu}
          accessibilityLabel="More"
          style={styles.more}
        >
          <MoreGlyph size={18} color="rgba(255,255,255,0.5)" />
        </Pressable>
      </Pressable>
    </ReanimatedSwipeable>
  );
});

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

function VideoThumb({
  item,
  online,
}: {
  item: DownloadEntry;
  online: boolean;
}) {
  const web = `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`;
  const uri = online ? web : (localArtwork(item.id) ?? web);
  const length = clock(item.track.durationSec);
  return (
    <View style={styles.thumb}>
      <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" />
      {length ? <Text style={styles.badge}>{length}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: {
    width: 128,
    aspectRatio: 16 / 9,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#16151b",
  },
  badge: {
    position: "absolute",
    right: 5,
    bottom: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
    overflow: "hidden",
    color: "#fff",
    fontSize: 11,
    backgroundColor: "rgba(0,0,0,0.72)",
    ...display("700"),
  },
  root: { flex: 1, backgroundColor: "#000" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
  },
  h1: { color: "#fff", fontSize: 34, ...display("800"), letterSpacing: -0.8 },
  done: { color: "#fff", fontSize: 17, fontWeight: "600" },
  summary: { paddingHorizontal: 20, marginTop: 4 },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 20, marginTop: 14 },
  note: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13.5,
    lineHeight: 19,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  sumText: { color: "rgba(255,255,255,0.55)", fontSize: 14, fontWeight: "600" },
  actions: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
  },
  btn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  btnText: { color: "#fff", fontSize: 15, ...display("800") },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: "#000",
  },
  title: { color: "#fff", fontSize: 16, fontWeight: "500" },
  menuHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  more: { paddingHorizontal: 6, paddingVertical: 8 },
  sub: { color: "rgba(255,255,255,0.5)", fontSize: 13, marginTop: 2 },
  bar: {
    height: 3,
    borderRadius: 2,
    marginTop: 6,
    backgroundColor: "rgba(255,255,255,0.12)",
    overflow: "hidden",
  },
  fill: { height: 3 },
  del: {
    width: 96,
    backgroundColor: "#FF4F6D",
    alignItems: "center",
    justifyContent: "center",
  },
  problem: { color: "#FF8A9A" },
  waiting: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13,
    paddingHorizontal: 20,
    marginTop: 6,
  },
  find: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    marginTop: 12,
  },
  input: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: "#fff",
    fontSize: 15,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  sortBtn: {
    height: 40,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  sortText: { color: "#fff", fontSize: 13.5, fontWeight: "600" },
  delText: { color: "#000", ...display("800") },
});

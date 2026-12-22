import {
  bestThumbnail,
  type Thumbnail,
  type Track,
  type VideoItem,
} from "@pawse/music-core";
import { Image } from "expo-image";
import { type PlayOptions, player, type QueueSource } from "@pawse/player";
import { router } from "expo-router";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from "react";
import {
  Alert,
  PixelRatio,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useDesktopSearch } from "../../lib/desktop-search";
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { askText, SheetNote, showSheet } from "../../components/action-sheet";
import { Artwork } from "../../components/artwork";
import {
  ArrowDown,
  ArrowUp,
  CheckGlyph,
  CopyGlyph,
  HideGlyph,
  ImportGlyph,
  InfoGlyph,
  MinusGlyph,
  PencilGlyph,
  PinGlyph,
  PlaylistGlyph,
  PlayNextGlyph,
  RefreshGlyph,
  TrashGlyph,
} from "../../components/glyphs";
import { useBottomSpace } from "../../components/page";
import { showToast } from "../../components/toast";
import { TrackRow } from "../../components/track-row";
import { VideoRow } from "../../components/video-card";
import { PressScale } from "../../components/ui";
import {
  downloadMany,
  useAllDownloaded,
  useDataSaverActive,
} from "../../data/downloads";
import { type GroupBy, importPlaylist, useLibrary } from "../../data/library";
import { useListSpot } from "../../data/list-spots";
import { isPinned, togglePin } from "../../data/pins";
import { flattenSections, type GroupRow } from "../../data/sort-groups";
import {
  resumeSort,
  startSort,
  stopSort,
  useSortJobs,
} from "../../data/sort-jobs";
import { savedSection, saveSection } from "../../data/sorted-playlists";
import { setGroupBy, useGroupBy, useSections } from "../../data/sorting";
import {
  orderTracks,
  setViewOrder,
  VIEW_ORDERS,
  useViewOrder,
} from "../../data/view-order";
import { isUnfinished, useWatched } from "../../data/watched";
import { useCover, videoThumbSources } from "../../lib/cover";
import { haptic } from "../../lib/haptics";
import { useRegion } from "../../lib/locale";
import { type PlaylistActions, PRIVACY_CHOICES } from "../../lib/playlist-edit";
import type { Picked } from "../../lib/playlist-remove";
import { count } from "../../lib/plural";
import { playTapped } from "../../lib/tap-play";
import {
  playSmooth,
  setSmoothShuffle,
  useSmoothShuffle,
} from "../../lib/smooth-queue";
import { display } from "../../lib/type";
import {
  removeDuplicates,
  showMergeSheet,
  showPlaylistPicker,
  showSortSheet,
  sendToYouTube,
} from "../library/playlist-tools";
import { MoreGlyph, PlayGlyph } from "../now-playing/icons";
import { readable } from "../now-playing/now-palette";
import { useArtworkPalette } from "../now-playing/use-artwork-palette";
import { openWatch } from "../watch/store";
import { GroupByBar, SectionHead } from "./group-by";
import { TopGlow } from "./top-glow";
import { useAppWindow } from "../../lib/upright";

// Below this a list has too few songs for three sections of three.
const SORT_MIN = 8;

type Props = {
  title: string;
  subtitle?: string;
  meta?: string;
  thumbnails: Thumbnail[];
  tracks: Track[];
  /** What YouTube says about each video (views, age, channel), for playlists of videos. */
  videos?: Map<string, VideoItem>;
  source: QueueSource;
  numbered?: boolean;
  /** Covers stay, with the song's place in the list beside each one (Top 50). */
  ranked?: boolean;
  footer?: ReactNode;
  onEndReached?: () => void;
  /** Pull to refresh, e.g. a YouTube playlist edited on YouTube. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Heart button state for albums and remote playlists. */
  saved?: boolean;
  onSave?: () => void;
  /** Local playlists can be renamed and edited. */
  editableId?: string;
  /** An owned YouTube playlist: reorder, rename, describe, set who can see it, delete. */
  ytEdit?: PlaylistActions & {
    description?: string;
    onMove: (from: number, to: number) => void;
  };
  /** Set where songs can be taken out (swipe, the song's menu, Select songs, Edit); the page decides what removing means. */
  onRemove?: (picks: Picked[]) => void;
};

// Album and playlist pages: the cover's colours wash the top; the cover shrinks and fades as you scroll.
export function Collection({
  title,
  subtitle,
  meta,
  thumbnails,
  tracks: listTracks,
  videos,
  source,
  numbered,
  ranked,
  footer,
  onEndReached,
  onRefresh,
  refreshing,
  saved,
  onSave,
  editableId,
  ytEdit,
  onRemove: removeFromList,
}: Props) {
  const insets = useSafeAreaInsets();
  const listId = source.id ?? `title:${title}`;
  // A view-only order: the playlist itself (here or on YouTube) is never rearranged.
  const viewOrder = useViewOrder(listId);
  const view = useMemo(
    () => orderTracks(listTracks, viewOrder),
    [listTracks, viewOrder],
  );
  const tracks = view.tracks;
  // Removing and its undo work on the playlist's own positions, not the ones on screen.
  const onRemove = removeFromList
    ? (picks: Picked[]) =>
        removeFromList(
          picks.map((p) => ({ ...p, at: view.from[p.at] ?? p.at })),
        )
    : undefined;
  const bottom = useBottomSpace();
  const palette = useArtworkPalette(bestThumbnail(thumbnails, 120));
  const [editing, setEditing] = useState(false);
  // The spinner shows only for a pull: a background reload passed to iOS's refresh control while you
  // scroll moves the list's top, and it snaps back as you scroll.
  const [pulled, setPulled] = useState(false);
  const [pullSeen, setPullSeen] = useState(false);
  if (pulled && refreshing && !pullSeen) setPullSeen(true);
  if (pulled && pullSeen && !refreshing) {
    setPulled(false);
    setPullSeen(false);
  }
  // A pull whose reload never starts doesn't leave the spinner turning.
  useEffect(() => {
    if (!pulled || pullSeen) return;
    const t = setTimeout(() => setPulled(false), 1500);
    return () => clearTimeout(t);
  }, [pulled, pullSeen]);
  const canEdit = !!editableId || !!ytEdit;
  const rename = editableId
    ? (name: string) => useLibrary.getState().renamePlaylist(editableId, name)
    : ytEdit?.onRename;
  const move = editableId
    ? (from: number, to: number) =>
        useLibrary.getState().movePlaylistTrack(editableId, from, to)
    : ytEdit?.onMove;
  // Row positions picked in select mode; null when not selecting.
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const allDown = useAllDownloaded(
    useMemo(() => tracks.map((t) => t.id), [tracks]),
  );
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });
  const coverStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: interpolate(y.value, [-150, 0, 220], [1.18, 1, 0.82], "clamp") },
      { translateY: interpolate(y.value, [0, 220], [0, 40], "clamp") },
    ],
    opacity: interpolate(y.value, [0, 240], [1, 0.3], "clamp"),
  }));
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [300, 360], [0, 1], "clamp"),
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [230, 300], [1, 0], "clamp"),
  }));

  const smooth = useSmoothShuffle();
  const play = (i: number, shuffle = false) => {
    haptic.light();
    const opts = { source };
    // The press shows first; loading the queue waits a frame.
    requestAnimationFrame(() => {
      if (shuffle && smooth) return void playSmooth(tracks, opts);
      player.setShuffle(shuffle);
      void player.play(tracks, i, opts);
    });
  };
  // A YouTube playlist of videos (a course, a series) is watched, in order, not listened to.
  const videoList =
    source.type !== "album" &&
    tracks.length > 0 &&
    tracks.filter((t) => t.kind === "video").length * 2 > tracks.length;
  const watch = (i: number, order = tracks) => {
    const t = order[i];
    if (!t) return;
    const seed = (x: Track) => ({
      id: x.id,
      title: x.title,
      thumbnails: x.thumbnails,
      channel: x.artists[0] && {
        id: x.artists[0].id,
        name: x.artists[0].name,
      },
    });
    openWatch(seed(t), undefined, {
      list: { id: listId, title, items: order.map(seed) },
    });
  };
  const watchShuffled = () => {
    const order = [...tracks];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    haptic.light();
    watch(0, order);
  };
  const start = (i: number) => (videoList ? watch(i) : play(i));
  // The row already gave its tap; a second buzz here made every song tap feel doubled.
  const tapPlay = (list: Track[], i: number, opts: PlayOptions) => {
    requestAnimationFrame(() => {
      player.setShuffle(false);
      playTapped(list, i, opts);
    });
  };
  const tap = (i: number) =>
    videoList ? watch(i) : tapPlay(tracks, i, { source });
  // Where you stopped last time; Resume picks up there.
  const spot = useListSpot(listId);
  const spotAt = spot ? tracks.findIndex((t) => t.id === spot.id) : -1;
  const spotWatch = useWatched((s) =>
    videoList && spot ? s.list.find((w) => w.id === spot.id) : undefined,
  );
  // A video you finished sends Resume on to the one after it; finishing the last starts over.
  const finished = !!spotWatch && spotWatch.pos > 5 && !isUnfinished(spotWatch);
  const resumeAt = !finished
    ? spotAt
    : spotAt + 1 < tracks.length
      ? spotAt + 1
      : -1;
  const canResume =
    resumeAt > 0 || (resumeAt === 0 && !!spotWatch && !finished);

  const own =
    editableId ?? (source.type === "playlist" ? source.id : undefined);

  const sortable =
    source.type !== "album" && !videoList && tracks.length >= SORT_MIN;
  const chosen = useGroupBy(listId);
  // Selecting and editing work on the list as it is, so sections wait until they end.
  const by = sortable && !picked && !editing ? chosen : undefined;
  const sections = useSections(tracks, by);
  const rows = useMemo(
    () => (sections ? flattenSections(sections, tracks) : undefined),
    [sections, tracks],
  );
  const job = useSortJobs((s) => s[listId]);
  const incognito = useLibrary((s) => s.settings.incognito);
  const region = useRegion();
  const playlists = useLibrary((s) => s.playlists);
  // Playlists that follow this list keep themselves up to date; other pages can still save a section.
  const keep = listId === "liked" || !!editableId;
  const signedIn = useLibrary((s) => !!s.settings.cookies);
  const onYouTube = useLibrary(
    (s) => !!editableId && !!s.playlists.find((p) => p.id === editableId)?.ytId,
  );
  const linked = useLibrary((s) =>
    editableId
      ? s.playlists.find((p) => p.id === editableId)?.sortedFrom
      : undefined,
  );
  // A playlist copied from YouTube remembers where it came from, so it can be pulled again.
  const sourceId = useLibrary((s) =>
    editableId
      ? s.playlists.find((p) => p.id === editableId)?.sourceId
      : undefined,
  );
  // A new array each render would make the list re-render every row; this one only changes with what rows show.
  const listState = useMemo(
    () => [picked, editing, by, playlists],
    [picked, editing, by, playlists],
  );
  const removePicked = () => {
    if (!onRemove || !picked?.size) return;
    onRemove(
      tracks.flatMap((track, at) => (picked.has(at) ? [{ track, at }] : [])),
    );
    setPicked(null);
  };
  // The YouTube copy replaces this one, so songs added only in Pawse go: ask first.
  const reimport = (id: string) =>
    Alert.alert(
      "Update from YouTube?",
      "This playlist will match YouTube's copy. Songs you added only in Pawse will be removed.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Update",
          onPress: () => {
            showToast("Updating from YouTube…");
            importPlaylist(id).then(
              () => showToast(`${title} is up to date`),
              () =>
                showToast("Couldn't reach YouTube. Try again later.", {
                  bad: true,
                }),
            );
          },
        },
      ],
    );
  // A list left grouped goes on with what it still lacks when it's opened again.
  const carryOn = useEffectEvent(() => resumeSort(listId, tracks, region));
  useEffect(() => {
    if (by) carryOn();
  }, [by, listId]);
  const choose = (next: GroupBy | undefined) => {
    haptic.tick();
    setGroupBy(listId, next);
    if (next) startSort(listId, tracks, region);
  };
  const sectionOpts = (g: GroupRow["group"]) => ({
    source: {
      type: "library" as const,
      id: `${listId}:${by}:${g.id}`,
      title: `${title} · ${g.label}`,
    },
  });
  const playSection = (g: GroupRow["group"], i: number) =>
    tapPlay(g.tracks, i, sectionOpts(g));
  const saveGroup = (g: GroupRow["group"]) => {
    if (!by) return;
    haptic.success();
    const made = saveSection({
      name: listId === "liked" ? "Liked" : title,
      section: g,
      source: listId,
      by,
      songs: tracks,
      keep,
    });
    const name = `${listId === "liked" ? "Liked" : title} · ${g.label}`;
    showToast(
      !made.created
        ? made.added
          ? `Added ${count(made.added, "song")} to ${name}`
          : `${name} is up to date`
        : keep && g.named
          ? `Saved ${name}. It adds matching songs on its own.`
          : `Saved ${name}`,
      { thumbnails: g.tracks[0]?.thumbnails, ms: 3200 },
    );
  };
  const toggle = (i: number) => {
    haptic.tick();
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  };
  const askRename = () =>
    askText({
      title: "Rename playlist",
      placeholder: title,
      initial: title,
      confirm: "Save",
      onSubmit: (name) => rename?.(name),
    });
  const showViewSort = () =>
    showSheet({
      header: (
        <SheetNote
          title="Sort songs"
          body="Only changes how this page lists them. The playlist keeps its own order."
        />
      ),
      actions: [
        ...(viewOrder
          ? [
              {
                label: "Playlist order",
                onPress: () => setViewOrder(listId, undefined),
              },
            ]
          : []),
        ...VIEW_ORDERS.map(([order, label]) => ({
          label,
          sub: order === viewOrder ? "Showing" : undefined,
          onPress: () => {
            haptic.tick();
            setViewOrder(listId, order);
          },
        })),
      ],
    });
  const menu = () => {
    haptic.light();
    showSheet({
      header: (
        <View>
          <Text style={styles.menuTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.menuSub}>{count(tracks.length, "song")}</Text>
        </View>
      ),
      actions: [
        ...(source.id && source.type !== "radio"
          ? [
              {
                label: isPinned(source.id) ? "Unpin from Home" : "Pin to Home",
                icon: (c: string) => (
                  <PinGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () =>
                  togglePin({
                    kind: source.type === "album" ? "album" : "playlist",
                    id: source.id ?? "",
                    title,
                    thumbnails,
                  }),
              },
            ]
          : []),
        ...(canEdit && tracks.length
          ? [
              {
                label: "Edit songs",
                icon: (c: string) => (
                  <PlayNextGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => {
                  // Reordering works on the playlist's own order.
                  setViewOrder(listId, undefined);
                  setPicked(null);
                  setEditing(true);
                },
              },
            ]
          : []),
        ...(!editableId && source.type !== "album" && tracks.length > 1
          ? [
              {
                label: viewOrder ? "Sort songs · on" : "Sort songs",
                keepOpen: true,
                icon: (c: string) => (
                  <ArrowDown size={22} weight={1.8} color={c} />
                ),
                onPress: showViewSort,
              },
            ]
          : []),
        ...(tracks.length
          ? [
              {
                label: "Add all to a playlist",
                keepOpen: true,
                icon: (c: string) => (
                  <PlaylistGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => showPlaylistPicker(tracks, { exclude: own }),
              },
              {
                label: "Select songs",
                icon: (c: string) => (
                  <CheckGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => {
                  setEditing(false);
                  setPicked(new Set());
                },
              },
            ]
          : []),
        ...(ytEdit
          ? [
              {
                label: "Rename",
                keepOpen: true,
                icon: (c: string) => (
                  <PencilGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => askRename(),
              },
              {
                label: "Edit description",
                keepOpen: true,
                icon: (c: string) => (
                  <InfoGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () =>
                  askText({
                    title: "Description",
                    placeholder: "Add a description",
                    initial: ytEdit.description,
                    confirm: "Save",
                    allowEmpty: true,
                    maxLength: 1000,
                    onSubmit: ytEdit.onDescribe,
                  }),
              },
              {
                label: "Privacy",
                keepOpen: true,
                icon: (c: string) => (
                  <HideGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () =>
                  showSheet({
                    header: (
                      <SheetNote
                        title="Who can see this playlist"
                        body="Saved to your YouTube account."
                      />
                    ),
                    actions: PRIVACY_CHOICES.map((c) => ({
                      label: c.label,
                      sub: c.sub,
                      onPress: () => ytEdit.onPrivacy(c.value),
                    })),
                  }),
              },
              {
                label: "Delete playlist",
                destructive: true,
                icon: (c: string) => (
                  <TrashGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => confirmDelete(title, ytEdit.onDelete),
              },
            ]
          : []),
        ...(editableId
          ? [
              {
                label: "Rename",
                keepOpen: true,
                icon: (c: string) => (
                  <PencilGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => askRename(),
              },
              {
                label: "Sort",
                keepOpen: true,
                icon: (c: string) => (
                  <ArrowDown size={22} weight={1.8} color={c} />
                ),
                onPress: () => showSortSheet(editableId),
              },
              {
                label: "Merge another playlist in",
                keepOpen: true,
                icon: (c: string) => (
                  <ImportGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => showMergeSheet(editableId),
              },
              {
                label: "Remove repeats",
                icon: (c: string) => (
                  <MinusGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => removeDuplicates(editableId),
              },
              ...(linked
                ? [
                    {
                      label: "Stop adding songs automatically",
                      icon: (c: string) => (
                        <RefreshGlyph size={22} weight={1.8} color={c} />
                      ),
                      onPress: () => {
                        useLibrary.getState().unlinkPlaylist(editableId);
                        showToast(`${title} no longer updates itself`);
                      },
                    },
                  ]
                : []),
              ...(signedIn
                ? [
                    {
                      label: onYouTube
                        ? "Sync with YouTube now"
                        : "Upload to YouTube",
                      icon: (c: string) => (
                        <ArrowUp size={22} weight={1.8} color={c} />
                      ),
                      onPress: () => sendToYouTube([editableId]),
                    },
                  ]
                : []),
              ...(sourceId
                ? [
                    {
                      label: "Update from YouTube",
                      icon: (c: string) => (
                        <RefreshGlyph size={22} weight={1.8} color={c} />
                      ),
                      onPress: () => reimport(sourceId),
                    },
                  ]
                : []),
              {
                label: "Duplicate",
                icon: (c: string) => (
                  <CopyGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () => {
                  const copy = useLibrary
                    .getState()
                    .duplicatePlaylist(editableId);
                  if (copy) showToast(`Made ${title} copy`);
                },
              },
              {
                label: "Delete playlist",
                destructive: true,
                icon: (c: string) => (
                  <TrashGlyph size={22} weight={1.8} color={c} />
                ),
                onPress: () =>
                  confirmDelete(title, () => {
                    useLibrary.getState().deletePlaylist(editableId);
                    router.back();
                  }),
              },
            ]
          : []),
      ],
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <Animated.FlatList
        data={(rows ?? tracks) as (Track | GroupRow)[]}
        extraData={listState}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyExtractor={(t, i) =>
          "group" in t
            ? `${t.group.id}:${t.track?.id ?? "head"}${i}`
            : (t.setVideoId ?? `${t.id}${i}`)
        }
        onEndReached={onEndReached}
        onEndReachedThreshold={0.6}
        initialNumToRender={12}
        windowSize={9}
        maxToRenderPerBatch={8}
        removeClippedSubviews={Platform.OS === "android"}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              tintColor="#fff"
              refreshing={pulled}
              onRefresh={() => {
                setPulled(true);
                setPullSeen(false);
                onRefresh();
              }}
            />
          ) : undefined
        }
        contentContainerStyle={{ paddingBottom: bottom }}
        ListHeaderComponent={
          <View>
            <TopGlow
              height={720}
              colors={[palette.colors[0], palette.colors[2]]}
            />
            <View style={[styles.hero, { paddingTop: insets.top + 50 }]}>
              <Animated.View style={[styles.cover, coverStyle]}>
                {videoList ? (
                  <WideCover thumbnails={thumbnails} />
                ) : (
                  <Artwork thumbnails={thumbnails} size={236} radius={16} />
                )}
              </Animated.View>
              {editing && rename ? (
                <TextInput
                  defaultValue={title}
                  onEndEditing={(e) =>
                    rename(e.nativeEvent.text.trim() || title)
                  }
                  style={[styles.title, styles.titleInput]}
                  selectionColor={palette.accent}
                />
              ) : (
                <Animated.Text
                  style={[styles.title, titleStyle]}
                  numberOfLines={2}
                >
                  {title}
                </Animated.Text>
              )}
              {subtitle ? (
                <Text
                  style={[styles.subtitle, { color: readable(palette.accent) }]}
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              ) : null}
              {meta ? <Text style={styles.meta}>{meta}</Text> : null}
              {tracks.length ? (
                <View style={styles.actions}>
                  <IconBtn
                    label={allDown ? "Downloaded" : "Download"}
                    onPress={() => {
                      haptic.medium();
                      downloadMany(tracks);
                    }}
                  >
                    <DownloadGlyph done={allDown} />
                  </IconBtn>
                  <PressScale
                    disabled={!tracks.length}
                    onPress={() => start(canResume ? resumeAt : 0)}
                    style={[styles.btn, styles.primary]}
                  >
                    <PlayGlyph size={18} color="#000" />
                    <Text style={[styles.btnText, { color: "#000" }]}>
                      {canResume ? "Resume" : videoList ? "Play all" : "Play"}
                    </Text>
                  </PressScale>
                  <PressScale
                    disabled={!tracks.length}
                    onPress={() =>
                      videoList
                        ? watchShuffled()
                        : play(Math.floor(Math.random() * tracks.length), true)
                    }
                    style={styles.btn}
                  >
                    <ShuffleGlyph />
                    <Text style={styles.btnText}>Shuffle</Text>
                  </PressScale>
                  {videoList ? null : (
                    <IconBtn
                      label={smooth ? "Smooth shuffle off" : "Smooth shuffle"}
                      onPress={() => {
                        haptic.light();
                        setSmoothShuffle(!smooth);
                        explainSmooth(!smooth);
                      }}
                      onLongPress={() => {
                        haptic.medium();
                        explainSmooth(smooth);
                      }}
                    >
                      <SmoothGlyph
                        color={smooth ? readable(palette.accent) : "#fff"}
                      />
                    </IconBtn>
                  )}
                  {onSave ? (
                    <IconBtn
                      label="Save"
                      onPress={() => {
                        haptic.success();
                        onSave();
                      }}
                    >
                      <HeartOutline
                        filled={!!saved}
                        color={saved ? readable(palette.accent) : "#fff"}
                      />
                    </IconBtn>
                  ) : null}
                </View>
              ) : null}
              {sortable && !picked && !editing ? (
                <GroupByBar
                  by={by}
                  accent={readable(palette.accent)}
                  job={job}
                  incognito={incognito}
                  onChange={choose}
                  onStop={() => stopSort(listId)}
                  onResume={() => startSort(listId, tracks, region)}
                />
              ) : null}
              {canResume ? (
                <Text style={styles.spot} numberOfLines={1}>
                  {finished ? "Next up" : "Stopped at"}:{" "}
                  {tracks[resumeAt]?.title}
                  {"  ·  "}
                  <Text style={styles.startOver} onPress={() => start(0)}>
                    Start over
                  </Text>
                </Text>
              ) : null}
            </View>
          </View>
        }
        renderItem={({ item, index }) =>
          "group" in item ? (
            item.track ? (
              <TrackRow
                track={item.track}
                index={item.i + 1}
                onPress={() => playSection(item.group, item.i)}
                onRemove={
                  onRemove && item.at >= 0
                    ? () => onRemove([{ track: item.track!, at: item.at }])
                    : undefined
                }
              />
            ) : (
              <SectionHead
                section={item.group}
                saved={
                  !!by &&
                  item.group.named &&
                  !!savedSection({
                    sourceId: listId,
                    by,
                    group: item.group.id,
                  })
                }
                onPlay={() => {
                  haptic.light();
                  void playSmooth(item.group.tracks, sectionOpts(item.group));
                }}
                onSave={() => saveGroup(item.group)}
              />
            )
          ) : picked ? (
            <PickRow
              track={item}
              on={picked.has(index)}
              accent={readable(palette.accent)}
              onPress={() => toggle(index)}
            />
          ) : editing && move ? (
            <EditRow
              track={item}
              index={index}
              count={tracks.length}
              onMove={move}
              onRemove={
                onRemove && (() => onRemove([{ track: item, at: index }]))
              }
            />
          ) : videoList ? (
            <VideoRow
              video={videoOf(item, videos)}
              thumb={160}
              onPress={() => watch(index)}
              onRemove={
                onRemove && (() => onRemove([{ track: item, at: index }]))
              }
            />
          ) : (
            <TrackRow
              track={item}
              index={index + 1}
              rank={ranked ? index + 1 : undefined}
              showArt={!numbered}
              onPress={() => tap(index)}
              onRemove={
                onRemove && (() => onRemove([{ track: item, at: index }]))
              }
              subtitle={
                numbered
                  ? item.artists.map((a) => a.name).join(", ")
                  : undefined
              }
            />
          )
        }
        ListFooterComponent={footer ? <View>{footer}</View> : null}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.bar, { height: insets.top + 44 }, barStyle]}
      >
        <Text
          style={[styles.barTitle, { marginTop: insets.top + 12 }]}
          numberOfLines={1}
        >
          {title}
        </Text>
      </Animated.View>
      {picked ? (
        <View style={[styles.pickBar, { paddingTop: insets.top + 6 }]}>
          <Pressable hitSlop={8} onPress={() => setPicked(null)}>
            <Text style={styles.pickText}>Cancel</Text>
          </Pressable>
          <Pressable
            hitSlop={8}
            onPress={() =>
              setPicked(
                picked.size === tracks.length
                  ? new Set()
                  : new Set(tracks.map((_, i) => i)),
              )
            }
          >
            <Text style={styles.pickText}>
              {picked.size === tracks.length ? "None" : "All"}
            </Text>
          </Pressable>
          <Text style={styles.pickCount} numberOfLines={1}>
            {picked.size ? `${picked.size} selected` : "Tap songs"}
          </Text>
          {onRemove ? (
            <PressScale
              disabled={!picked.size}
              onPress={removePicked}
              accessibilityLabel="Remove from playlist"
              style={[
                styles.pickAdd,
                styles.pickRemove,
                !picked.size && { opacity: 0.4 },
              ]}
            >
              <MinusGlyph size={16} weight={2.4} color="#fff" />
            </PressScale>
          ) : null}
          <PressScale
            disabled={!picked.size}
            onPress={() => {
              const chosen = tracks.filter((_, i) => picked.has(i));
              showPlaylistPicker(chosen, { exclude: own });
            }}
            style={[styles.pickAdd, !picked.size && { opacity: 0.4 }]}
          >
            <PlaylistGlyph size={16} weight={2.2} color="#000" />
            <Text style={styles.pickAddText}>Add</Text>
          </PressScale>
        </View>
      ) : (
        <>
          <BackButton />
          {editing ? (
            <PressScale
              onPress={() => setEditing(false)}
              accessibilityLabel="Done editing"
              style={[styles.done, { top: insets.top + 6 }]}
            >
              <Text style={styles.doneText}>Done</Text>
            </PressScale>
          ) : tracks.length || canEdit ? (
            <Pressable
              hitSlop={10}
              onPress={menu}
              accessibilityLabel="More"
              style={[styles.more, { top: insets.top + 6 }]}
            >
              <MoreGlyph size={20} color="#fff" />
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

/** A playlist entry as a video card's data; what YouTube says about it fills in views and age. */
function videoOf(t: Track, known?: Map<string, VideoItem>): VideoItem {
  const v = known?.get(t.id);
  const by = t.artists[0];
  return {
    type: "video",
    id: t.id,
    title: t.title,
    thumbnails: t.thumbnails,
    durationSec: t.durationSec ?? v?.durationSec,
    channel: v?.channel ?? (by && { id: by.id, name: by.name }),
    viewsText: v?.viewsText,
    publishedText: v?.publishedText,
    watched: v?.watched,
  };
}

function WideCover({ thumbnails }: { thumbnails: Thumbnail[] }) {
  const { width } = useAppWindow();
  const w = Math.min(width - 40, 560);
  const sources = videoThumbSources(
    thumbnails,
    Math.round(w * PixelRatio.get()),
    useDataSaverActive(),
  );
  const pic = useCover(sources[0], sources);
  return (
    <Image
      source={pic.uri}
      style={[styles.wide, { width: w }]}
      contentFit="cover"
      onError={pic.next}
    />
  );
}

function PickRow({
  track,
  on,
  accent,
  onPress,
}: {
  track: Track;
  on: boolean;
  accent: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.editRow}>
      <View
        style={[
          styles.check,
          on && { backgroundColor: accent, borderColor: accent },
        ]}
      >
        {on ? <CheckGlyph size={14} weight={3} color="#000" /> : null}
      </View>
      <Artwork thumbnails={track.thumbnails} size={44} radius={6} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.editTitle} numberOfLines={1}>
          {track.title}
        </Text>
        <Text style={styles.pickSub} numberOfLines={1}>
          {track.artists.map((a) => a.name).join(", ")}
        </Text>
      </View>
    </Pressable>
  );
}

function EditRow({
  track,
  index,
  count,
  onMove,
  onRemove,
}: {
  track: Track;
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  onRemove?: () => void;
}) {
  return (
    <View style={styles.editRow}>
      {onRemove ? (
        <Pressable
          hitSlop={8}
          onPress={onRemove}
          accessibilityLabel="Remove from playlist"
          style={styles.minus}
        >
          <MinusGlyph size={14} weight={3} />
        </Pressable>
      ) : null}
      <Artwork thumbnails={track.thumbnails} size={44} radius={6} />
      <Text style={styles.editTitle} numberOfLines={1}>
        {track.title}
      </Text>
      <Pressable
        hitSlop={6}
        disabled={index === 0}
        onPress={() => onMove(index, index - 1)}
        style={[styles.arrow, index === 0 && { opacity: 0.25 }]}
      >
        <ArrowUp size={18} color="rgba(255,255,255,0.7)" />
      </Pressable>
      <Pressable
        hitSlop={6}
        disabled={index === count - 1}
        onPress={() => onMove(index, index + 1)}
        style={[styles.arrow, index === count - 1 && { opacity: 0.25 }]}
      >
        <ArrowDown size={18} color="rgba(255,255,255,0.7)" />
      </Pressable>
    </View>
  );
}

function IconBtn({
  children,
  onPress,
  onLongPress,
  label,
}: {
  children: ReactNode;
  onPress: () => void;
  onLongPress?: () => void;
  label: string;
}) {
  return (
    <PressScale
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={label}
      style={styles.icon}
    >
      {children}
    </PressScale>
  );
}

function explainSmooth(on: boolean) {
  showToast(
    on
      ? "Smooth shuffle on: Shuffle now flows between similar songs"
      : "Smooth shuffle off: Shuffle is fully random",
    { ms: 3600 },
  );
}

export function confirmDelete(title: string, onYes: () => void) {
  Alert.alert(`Delete ${title}?`, undefined, [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: onYes },
  ]);
}

export function BackButton() {
  const insets = useSafeAreaInsets();
  // The desktop top bar has its own Back.
  const desk = useDesktopSearch((s) => s.active);
  if (desk || !router.canGoBack()) return null;
  return (
    <Pressable
      hitSlop={10}
      onPress={() => router.back()}
      style={[styles.back, { top: insets.top + 6 }]}
    >
      <Svg
        width={20}
        height={20}
        viewBox="0 0 24 24"
        fill="none"
        stroke="#fff"
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Path d="M15 5l-7 7 7 7" />
      </Svg>
    </Pressable>
  );
}

export function ShuffleGlyph({ color = "#fff" }: { color?: string }) {
  return (
    <Svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M3 7h3.5c3 0 4.5 10 8 10H21M3 17h3.5c1.6 0 2.7-2.6 3.8-5M14.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3" />
    </Svg>
  );
}

function SmoothGlyph({ color = "#fff" }: { color?: string }) {
  return (
    <Svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M3 12c3-6 6-6 9 0s6 6 9 0" />
    </Svg>
  );
}

export function DownloadGlyph({
  done,
  color = "#fff",
}: {
  done?: boolean;
  color?: string;
}) {
  return (
    <Svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {done ? (
        <Path d="M5 12.5l4.5 4.5L19 7.5" />
      ) : (
        <Path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
      )}
    </Svg>
  );
}

function HeartOutline({ filled, color }: { filled: boolean; color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        d="M12 20.5s-7.4-4.5-9.6-9C.8 8.1 2.7 4.5 6.3 4.5c2.1 0 3.6 1.2 4.4 2.5h2.6c.8-1.3 2.3-2.5 4.4-2.5 3.6 0 5.5 3.6 3.9 7-2.2 4.5-9.6 9-9.6 9z"
        fill={filled ? color : "none"}
        stroke={color}
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  wide: { aspectRatio: 16 / 9, borderRadius: 14, backgroundColor: "#141418" },
  hero: { alignItems: "center", paddingHorizontal: 20, paddingBottom: 14 },
  cover: {
    shadowColor: "#000",
    shadowOpacity: 0.55,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 18 },
    elevation: 16,
    // Elevation casts from the view's own background, which this wrapper lacks.
    ...Platform.select({
      android: { borderRadius: 16, backgroundColor: "#141418" },
    }),
  },
  title: {
    color: "#fff",
    fontSize: 25,
    ...display("800"),
    textAlign: "center",
    marginTop: 18,
    letterSpacing: -0.5,
  },
  titleInput: {
    alignSelf: "stretch",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.3)",
    paddingBottom: 4,
  },
  subtitle: { fontSize: 19, fontWeight: "600", marginTop: 3 },
  meta: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 4,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginTop: 18,
    alignSelf: "stretch",
  },
  btn: {
    flex: 1,
    maxWidth: 200,
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  primary: { backgroundColor: "#fff" },
  btnText: { color: "#fff", fontSize: 16, ...display("700") },
  spot: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 13.5,
    marginTop: 12,
    textAlign: "center",
  },
  startOver: { color: "#fff", ...display("700") },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  done: {
    position: "absolute",
    right: 14,
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  doneText: { color: "#000", fontSize: 15, ...display("800") },
  editRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  minus: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FF4F6D",
  },
  editTitle: { flex: 1, color: "#fff", fontSize: 15 },
  menuTitle: {
    color: "#fff",
    fontSize: 17,
    textAlign: "center",
    ...display("800"),
  },
  menuSub: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 14,
    textAlign: "center",
    marginTop: 3,
  },
  more: {
    position: "absolute",
    right: 14,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  pickSub: { color: "rgba(255,255,255,0.5)", fontSize: 13, marginTop: 2 },
  pickBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: "rgba(10,10,14,0.94)",
  },
  pickText: { color: "#fff", fontSize: 16, ...display("700") },
  pickCount: {
    flex: 1,
    color: "rgba(255,255,255,0.6)",
    fontSize: 15,
    textAlign: "center",
    fontWeight: "600",
  },
  pickAdd: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: "#fff",
  },
  pickRemove: {
    paddingHorizontal: 11,
    backgroundColor: "rgba(255,90,106,0.9)",
  },
  pickAddText: { color: "#000", fontSize: 15, ...display("800") },
  arrow: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  bar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    backgroundColor: "rgba(10,10,14,0.92)",
    paddingHorizontal: 60,
  },
  barTitle: { color: "#fff", fontSize: 17, ...display("700") },
  back: {
    position: "absolute",
    left: 14,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
  },
});

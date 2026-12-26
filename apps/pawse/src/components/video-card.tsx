import {
  bestThumbnail,
  type ChannelItem,
  thumbnailForWidth,
  type VideoItem,
  type VideoPlaylistItem,
} from "@pawse/music-core";
import { player } from "@pawse/player";
import { Image } from "expo-image";
import { memo, useState } from "react";
import {
  Dimensions,
  PixelRatio,
  Platform,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ytv } from "../data/clients";
import { downloadVideo, useDataSaverActive } from "../data/downloads";
import { useLibrary } from "../data/library";
import { isPinned, togglePin } from "../data/pins";
import {
  isUnfinished,
  removeWatched,
  useWatched,
  videoTrack,
} from "../data/watched";
import { showPlaylistPicker } from "../features/library/playlist-tools";
import { MoreGlyph } from "../features/now-playing/icons";
import {
  minimizeWatch,
  openWatch,
  queueWatch,
  useWatch,
} from "../features/watch/store";
import { blockChannel, hideVideo } from "../lib/block";
import { useBranding } from "../lib/community";
import { rightClick } from "../lib/context-menu";
import { useCover, videoThumbSources } from "../lib/cover";
import { plainThumb, useFocus } from "../lib/focus";
import { imageFade } from "../lib/image-fade";
import { go } from "../lib/nav";
import { display } from "../lib/type";
import { videoColumns } from "../lib/video-columns";
import { type SheetAction, showSheet } from "./action-sheet";
import {
  BlockGlyph,
  ChannelGlyph,
  DeArrowMark,
  DownloadGlyph,
  HeadphonesGlyph,
  HideGlyph,
  MusicGlyph,
  PinGlyph,
  PlaylistGlyph,
  PlayNextGlyph,
  QueueAddGlyph,
  ShareGlyph,
  TrashGlyph,
} from "./glyphs";
import { ChannelAvatar, openChannel, openChannels } from "./channel-avatar";
import { showToast } from "./toast";
import { PressScale } from "./ui";
import { useAppWindow } from "../lib/upright";

export const clock = (sec?: number) => {
  if (!sec) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(Math.floor(sec % 60)).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

export const videoMeta = (v: VideoItem, channel = true, counts = true) =>
  [
    channel ? v.channel?.name : undefined,
    counts ? v.viewsText : undefined,
    v.publishedText,
  ]
    .filter(Boolean)
    .join(" · ");

export const openVideo = (v: VideoItem) =>
  openWatch({
    id: v.id,
    title: v.title,
    thumbnails: v.thumbnails,
    channel: v.channel,
  });

// Thumbnails are picked for the pixels a card covers; a full-width card is about the window's width.
const toPx = (dp: number) => Math.round(dp * PixelRatio.get());
const WIDE = Dimensions.get("window").width;

const tellYouTube = (token?: string) => {
  if (token && useLibrary.getState().settings.cookies)
    ytv.feedback(token).catch(() => {});
};

/** The ⋯ menu on any video: the picture and title on top, then everything you can do with it. */
export function showVideoActions(v: VideoItem, more: SheetAction[] = []) {
  const ch = v.channel;
  const id = ch?.id;
  const track = videoTrack(v);
  const link = `https://youtu.be/${v.id}`;
  const queueable = !!useWatch.getState().id && useWatch.getState().id !== v.id;
  const seed = {
    id: v.id,
    title: v.title,
    thumbnails: v.thumbnails,
    channel: v.channel,
  };
  showSheet({
    header: (
      <View style={styles.sheetHead}>
        <Image
          source={thumbnailForWidth(v.thumbnails, toPx(96))}
          style={styles.sheetThumb}
          contentFit="cover"
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.sheetTitle} numberOfLines={2}>
            {v.title}
          </Text>
          {ch ? (
            <Text style={styles.sheetSub} numberOfLines={1}>
              {ch.name}
            </Text>
          ) : null}
        </View>
      </View>
    ),
    quick: [
      {
        label: "Save",
        icon: (c) => <PlaylistGlyph size={22} color={c} />,
        onPress: () => showPlaylistPicker([track]),
      },
      ...(Platform.OS !== "web"
        ? [
            {
              label: "Download",
              icon: (c: string) => <DownloadGlyph size={22} color={c} />,
              onPress: () => {
                downloadVideo(track, 720);
                showToast("Downloading in 720p");
              },
            },
          ]
        : []),
      {
        label: "Share",
        icon: (c) => <ShareGlyph size={22} color={c} />,
        onPress: () =>
          void Share.share(
            Platform.OS === "ios" ? { url: link } : { message: link },
          ),
      },
    ],
    actions: [
      // The queue belongs to the video being watched, so there's nothing to line up behind without one.
      ...(queueable
        ? [
            {
              label: "Play next",
              icon: (c: string) => <PlayNextGlyph size={22} color={c} />,
              onPress: () => {
                queueWatch(seed, "next");
                showToast("Plays next");
              },
            },
            {
              label: "Add to queue",
              icon: (c: string) => <QueueAddGlyph size={22} color={c} />,
              onPress: () => {
                queueWatch(seed, "end");
                showToast("Added to the queue");
              },
            },
          ]
        : []),
      {
        label: "Listen",
        sub: "Plays as audio in the music player",
        icon: (c) => <HeadphonesGlyph size={22} color={c} />,
        onPress: () =>
          void player.play([track], 0, {
            source: { type: "other", title: "From YouTube" },
          }),
      },
      {
        label: isPinned(v.id) ? "Unpin from Home" : "Pin to Home",
        icon: (c) => <PinGlyph size={22} color={c} />,
        onPress: () =>
          togglePin({
            kind: "video",
            id: v.id,
            title: v.title,
            sub: ch?.name,
            thumbnails: v.thumbnails,
          }),
      },
      ...(useWatched.getState().list.some((w) => w.id === v.id)
        ? [
            {
              label: "Remove from history",
              icon: (c: string) => <TrashGlyph size={22} color={c} />,
              onPress: () => removeWatched(v.id),
            },
          ]
        : []),
      ...(ch && id
        ? [
            {
              label: "Go to channel",
              icon: (c: string) => <ChannelGlyph size={22} color={c} />,
              // Several channels open a list, which takes this sheet's place.
              keepOpen: !!ch.collaborators,
              onPress: () => openChannels(ch),
            },
          ]
        : []),
      ...more,
      // YouTube's two: they hide it here, and signed in they tell YouTube too.
      {
        label: "Not interested",
        icon: (c: string) => <HideGlyph size={22} color={c} />,
        onPress: () => {
          hideVideo(v.id);
          tellYouTube(v.feedback?.notInterested);
          showToast("Got it. You won't see this video again");
        },
      },
      ...(ch && id
        ? [
            {
              label: "Don't recommend channel",
              icon: (c: string) => <BlockGlyph size={22} color={c} />,
              destructive: true,
              onPress: () => {
                blockChannel({ id, name: ch.name });
                tellYouTube(v.feedback?.channel);
                showToast(`You won't see ${ch.name} again`);
              },
            },
          ]
        : []),
    ],
  });
}

function Thumb({
  v,
  width,
  src,
  bleed,
}: {
  v: VideoItem;
  width?: number;
  src?: string;
  /** Edge to edge, square corners. */
  bleed?: boolean;
}) {
  const seen = useSeen(v.id, v.watched);
  const saver = useDataSaverActive();
  const pic = useCover(
    v.id,
    src ? [src] : videoThumbSources(v.thumbnails, toPx(width ?? WIDE), saver),
  );
  return (
    <View
      style={[styles.thumb, width ? { width } : null, bleed && styles.bleed]}
    >
      <Image
        source={pic.uri}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={imageFade(200)}
        onError={pic.next}
      />
      {v.live ? (
        <Text style={[styles.badge, styles.live]}>LIVE</Text>
      ) : v.durationSec ? (
        <Text style={[styles.badge, seen > 0 && { bottom: 11 }]}>
          {clock(v.durationSec)}
        </Text>
      ) : null}
      {seen > 0 ? (
        <View style={styles.seenTrack}>
          <View style={[styles.seenBar, { width: `${seen * 100}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

/** How much of a video you've watched, 0 to 1; a finished one counts as all of it. */
// Your spot as kept here, else the red bar YouTube's feed sends signed in.
const useSeen = (id: string, fromYouTube = 0) =>
  useWatched((s) => {
    const w = s.list.find((x) => x.id === id);
    if (!w || w.pos <= 5) return fromYouTube;
    return !w.dur || !isUnfinished(w) ? 1 : Math.min(1, w.pos / w.dur);
  });

/** A wide 16:9 card: the thumbnail first, then the channel's face and two lines of title.
 * On phones the picture runs edge to edge, like YouTube; in a grid it's a rounded tile. */
export const VideoCard = memo(function VideoCard({
  video,
  hideChannel,
  tile,
}: {
  video: VideoItem;
  hideChannel?: boolean;
  /** In a multi-column grid: rounded picture, no side padding. */
  tile?: boolean;
}) {
  const brand = useBranding(video.id);
  const focus = useFocus();
  const pic = focus.plainThumbs ? plainThumb(video.id) : brand?.thumbnail;
  return (
    <PressScale
      onPress={() => openVideo(video)}
      onLongPress={() => showVideoActions(video)}
      {...rightClick(() => showVideoActions(video))}
      style={tile ? styles.tile : styles.card}
    >
      <Thumb v={video} src={pic} bleed={!tile} />
      <View style={[styles.info, !tile && styles.infoPad]}>
        {(video.channel?.id || video.channel?.avatar) && !hideChannel ? (
          <PressScale onPress={() => openChannels(video.channel)} hitSlop={6}>
            <ChannelAvatar channel={video.channel} size={36} />
          </PressScale>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={2}>
            {brand?.title ?? video.title}
          </Text>
          <View style={styles.metaRow}>
            {video.music ? (
              <MusicGlyph
                size={12}
                color="rgba(255,255,255,0.6)"
                weight={2.4}
              />
            ) : null}
            {brand?.dearrow || brand?.thumbnail ? <DeArrowMark /> : null}
            <Text style={styles.metaText} numberOfLines={1}>
              {videoMeta(video, !hideChannel, focus.counts)}
            </Text>
          </View>
        </View>
        <PressScale
          hitSlop={10}
          onPress={() => showVideoActions(video)}
          style={styles.more}
          accessibilityLabel="More"
        >
          <MoreGlyph size={18} color="rgba(255,255,255,0.8)" />
        </PressScale>
      </View>
    </PressScale>
  );
});

/** Videos as full cards on phones and a grid of tiles on wider screens. */
export function VideoTiles({
  videos,
  hideChannel,
}: {
  videos: VideoItem[];
  hideChannel?: boolean;
}) {
  const screen = useAppWindow().width;
  const [width, setWidth] = useState(0);
  const cols = videoColumns(width || screen);
  const rows: VideoItem[][] = [];
  for (let i = 0; i < videos.length; i += cols)
    rows.push(videos.slice(i, i + cols));
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {cols === 1
        ? videos.map((v) => (
            <VideoCard key={v.id} video={v} hideChannel={hideChannel} />
          ))
        : rows.map((row) => (
            <View key={row[0].id} style={styles.tileRow}>
              {row.map((v) => (
                <VideoCard
                  key={v.id}
                  video={v}
                  hideChannel={hideChannel}
                  tile
                />
              ))}
              {Array.from({ length: cols - row.length }, (_, k) => (
                <View key={k} style={{ flex: 1 }} />
              ))}
            </View>
          ))}
    </View>
  );
}

/** A compact row for "Up next": small thumbnail beside the title. */
export const VideoRow = memo(function VideoRow({
  video,
  onPress,
  thumb = 150,
  onRemove,
  hideChannel,
}: {
  video: VideoItem;
  onPress?: () => void;
  thumb?: number;
  /** In a playlist you can edit: offered in the row's menu. */
  onRemove?: () => void;
  /** On the channel's own page: more room for the title instead. */
  hideChannel?: boolean;
}) {
  const menu = () =>
    showVideoActions(
      video,
      onRemove && [
        {
          label: "Remove from playlist",
          icon: (c: string) => <TrashGlyph size={22} color={c} />,
          onPress: onRemove,
        },
      ],
    );
  const brand = useBranding(video.id);
  const focus = useFocus();
  const pic = focus.plainThumbs ? plainThumb(video.id) : brand?.thumbnail;
  return (
    <PressScale
      onPress={onPress ?? (() => openVideo(video))}
      onLongPress={menu}
      {...rightClick(menu)}
      style={styles.row}
    >
      <Thumb v={video} width={thumb} src={pic} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={hideChannel ? 3 : 2}>
          {brand?.title ?? video.title}
        </Text>
        <View style={styles.metaRow}>
          {video.music ? (
            <MusicGlyph size={12} color="rgba(255,255,255,0.6)" weight={2.4} />
          ) : null}
          {brand?.dearrow || brand?.thumbnail ? <DeArrowMark /> : null}
          <Text style={styles.metaText} numberOfLines={2}>
            {videoMeta(video, !hideChannel, focus.counts)}
          </Text>
        </View>
      </View>
      <PressScale
        hitSlop={10}
        onPress={menu}
        style={styles.rowMore}
        accessibilityLabel="More"
      >
        <MoreGlyph size={18} color="rgba(255,255,255,0.7)" />
      </PressScale>
    </PressScale>
  );
});

/** A YouTube playlist in results: a stacked thumbnail with its count, opening the playlist page. */
export function VideoPlaylistRow({ list }: { list: VideoPlaylistItem }) {
  const open = () => {
    const w = useWatch.getState();
    if (w.id && w.mode === "full") minimizeWatch();
    go(`/playlist/${list.id}`);
  };
  const menu = () =>
    showSheet({
      actions: [
        {
          label: isPinned(list.id) ? "Unpin from Home" : "Pin to Home",
          icon: (c) => <PinGlyph size={22} color={c} />,
          onPress: () =>
            togglePin({
              kind: "playlist",
              id: list.id,
              title: list.title,
              thumbnails: list.thumbnails,
            }),
        },
      ],
    });
  return (
    <PressScale
      onPress={open}
      onLongPress={menu}
      {...rightClick(menu)}
      style={styles.row}
    >
      <View style={styles.stackWrap}>
        <View style={styles.stack} />
        <View style={[styles.thumb, { width: 150 }]}>
          <Image
            source={thumbnailForWidth(list.thumbnails, toPx(150))}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={imageFade(200)}
          />
          <View style={styles.countBadge}>
            <PlaylistGlyph size={13} color="#fff" />
            {list.countText ? (
              <Text style={styles.countText} numberOfLines={1}>
                {list.countText}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {list.title}
        </Text>
        <Text style={styles.metaText} numberOfLines={1}>
          {[list.author, "Playlist"].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </PressScale>
  );
}

export function ChannelRow({ channel }: { channel: ChannelItem }) {
  return (
    <PressScale onPress={() => openChannel(channel.id)} style={styles.chRow}>
      <Image
        source={bestThumbnail(channel.avatar, 120)}
        style={styles.chAvatar}
      />
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={1}>
          {channel.name}
        </Text>
        {channel.subscribersText ? (
          <Text style={styles.meta}>{channel.subscribersText}</Text>
        ) : null}
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  sheetThumb: {
    width: 96,
    height: 54,
    borderRadius: 8,
    backgroundColor: "#16151b",
  },
  sheetTitle: {
    color: "#fff",
    fontSize: 15,
    lineHeight: 19,
    ...display("700"),
  },
  sheetSub: { color: "rgba(255,255,255,0.55)", fontSize: 13, marginTop: 2 },
  card: { marginBottom: 20 },
  tile: { flex: 1, marginBottom: 22 },
  tileRow: { flexDirection: "row", gap: 16, paddingHorizontal: 16 },
  bleed: { borderRadius: 0 },
  thumb: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#16151b",
  },
  badge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
    color: "#fff",
    fontSize: 12,
    backgroundColor: "rgba(0,0,0,0.72)",
    ...display("700"),
  },
  live: { backgroundColor: "#e5332a" },
  seenTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 4,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  seenBar: { height: 4, backgroundColor: "#ff0033" },
  info: { flexDirection: "row", gap: 12, marginTop: 11 },
  infoPad: { paddingLeft: 14, paddingRight: 6 },
  more: { paddingHorizontal: 6, paddingTop: 2 },
  rowMore: { paddingTop: 1, marginRight: -6 },
  title: { color: "#fff", fontSize: 15.5, lineHeight: 20, ...display("700") },
  rowTitle: {
    color: "#fff",
    fontSize: 14.5,
    lineHeight: 19,
    ...display("700"),
  },
  meta: { color: "rgba(255,255,255,0.55)", fontSize: 13, marginTop: 3 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  metaText: { flexShrink: 1, color: "rgba(255,255,255,0.55)", fontSize: 13 },
  row: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  stackWrap: { paddingTop: 5 },
  stack: {
    position: "absolute",
    top: 0,
    left: 8,
    right: 8,
    height: 10,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  countBadge: {
    position: "absolute",
    right: 6,
    bottom: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: 130,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.72)",
  },
  countText: { color: "#fff", fontSize: 12, ...display("700") },
  chRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  chAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#222",
  },
});

import {
  artistLine,
  bestThumbnail,
  type Thumbnail,
  type Track,
  type VideoFeed,
  type VideoItem,
} from "@pawse/music-core";
import { player, usePlayerSelect } from "@pawse/player";
import { Image } from "expo-image";
import { useState } from "react";
import {
  Dimensions,
  PixelRatio,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { showSheet } from "../../components/action-sheet";
import { Artwork } from "../../components/artwork";
import {
  ArtistGlyph,
  ChannelGlyph,
  PinGlyph,
  UnsubscribeGlyph,
} from "../../components/glyphs";
import { PressScale, SectionTitle, SkeletonShelves } from "../../components/ui";
import { showVideoActions, VideoCard } from "../../components/video-card";
import {
  ageOf,
  setSubscribed,
  subscriptionsFeed,
  useDroppedChannel,
  useFollowedChannels,
  useSeenUpload,
} from "../../data/channels";
import { useDataSaverActive } from "../../data/downloads";
import { useLibrary } from "../../data/library";
import { isPinned, togglePin } from "../../data/pins";
import { isUnfinished, useWatched, type Watched } from "../../data/watched";
import { useVideoFilter } from "../../lib/block";
import { rightClick } from "../../lib/context-menu";
import { useCover, videoThumbSources } from "../../lib/cover";
import { forYou } from "../../lib/for-you";
import { imageFade } from "../../lib/image-fade";
import { go, push } from "../../lib/nav";
import { autoplayOn } from "../../lib/settings";
import { display } from "../../lib/type";
import { useResource } from "../../lib/use-resource";
import { MoreGlyph } from "../now-playing/icons";
import { openWatch, useWatch } from "../watch/store";

// The same red as the watched bar on every video card.
export const WATCHED_RED = "#ff0033";

// Same keys as the videos page, so both share one copy of each feed.
export const useSubsFeed = (on: boolean) =>
  useResource<VideoFeed>(on ? "watch:subs" : null, () => subscriptionsFeed(), {
    keep: true,
  });
/** Signed in, or following channels on this phone: either way there's a feed of their uploads. */
export const useHasSubs = () => {
  const signedIn = useLibrary((s) => !!s.settings.cookies);
  const local = useFollowedChannels().length > 0;
  return signedIn || local;
};
const useVideoHome = (on: boolean) =>
  useResource<VideoFeed>(on ? "watch:home" : null, () => forYou(), {
    keep: true,
  });

// "3 hours ago", "Streamed 2 days ago": new enough for a dot.
const FRESH = /\b(\d+ (second|minute|hour)s?|1 day|2 days) ago/i;

/** The one thing you were in the middle of: a video partway through or the last song, whichever is newer. */
export function ContinueCard({ accent }: { accent: string }) {
  const watched = useWatched((s) => s.list);
  const open = useWatch((s) => s.id);
  const current = usePlayerSelect((s) => s.current?.id);
  const last = useLibrary((s) => s.history[0]);
  const videos = watched.filter((w) => isUnfinished(w) && w.id !== open);
  const video = videos[0];
  // A loaded song already sits in the mini player, so it isn't offered twice.
  const song = last && last.track.id !== current ? last : undefined;
  if (!video && !song) return null;
  const showVideo = !!video && (!song || video.at >= song.at);
  return (
    <Animated.View entering={FadeInDown.duration(380)}>
      <SectionTitle title="Continue" />
      {showVideo ? (
        <VideoHero w={video} />
      ) : (
        <SongHero track={song!.track} accent={accent} />
      )}
      {videos.length > (showVideo ? 1 : 0) ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.minis, styles.minisAfterHero]}
        >
          {videos.slice(showVideo ? 1 : 0, 8).map((w) => (
            <PressScale
              key={w.id}
              onPress={() => resume(w)}
              style={styles.mini}
            >
              <View style={styles.miniPic}>
                <Pic
                  thumbnails={w.thumbnails}
                  style={StyleSheet.absoluteFill}
                />
                <Progress w={w} accent={accent} />
              </View>
              <Text style={styles.miniTitle} numberOfLines={2}>
                {w.title}
              </Text>
            </PressScale>
          ))}
        </ScrollView>
      ) : null}
    </Animated.View>
  );
}

const resume = (w: Watched) =>
  openWatch({
    id: w.id,
    title: w.title,
    thumbnails: w.thumbnails,
    channel: w.channel,
  });

// The picture stays clear, as on YouTube: time left on it, the title and channel under it.
function VideoHero({ w }: { w: Watched }) {
  const left = w.dur ? Math.max(1, Math.round((w.dur - w.pos) / 60)) : 0;
  const menu = () => showVideoActions({ type: "video", ...w });
  return (
    <PressScale
      onPress={() => resume(w)}
      onLongPress={menu}
      {...rightClick(menu)}
      style={styles.watch}
    >
      <View style={styles.watchPic}>
        <Pic
          thumbnails={w.thumbnails}
          width={640}
          style={StyleSheet.absoluteFill}
        />
        {left ? (
          <Text style={styles.left}>
            {left >= 60
              ? `${Math.floor(left / 60)} h ${left % 60} min left`
              : `${left} min left`}
          </Text>
        ) : null}
        <Progress w={w} accent={WATCHED_RED} />
      </View>
      <View style={styles.watchInfo}>
        <View style={{ flex: 1 }}>
          <Text style={styles.watchTitle} numberOfLines={2}>
            {w.title}
          </Text>
          {w.channel?.name ? (
            <Text style={styles.heroSub} numberOfLines={1}>
              {w.channel.name}
            </Text>
          ) : null}
        </View>
        <PressScale hitSlop={10} onPress={menu} accessibilityLabel="More">
          <MoreGlyph size={18} color="rgba(255,255,255,0.8)" />
        </PressScale>
      </View>
    </PressScale>
  );
}

function SongHero({ track, accent }: { track: Track; accent: string }) {
  return (
    <PressScale
      onPress={() =>
        void player.play([track], 0, {
          radio: autoplayOn(),
          source: { type: "library", title: "Recently played" },
        })
      }
      style={[styles.hero, styles.songHero]}
    >
      <Pic thumbnails={track.thumbnails} style={StyleSheet.absoluteFill} blur />
      <View style={[StyleSheet.absoluteFill, styles.songDim]} />
      <Artwork thumbnails={track.thumbnails} size={112} radius={12} />
      <View style={{ flex: 1 }}>
        <Text style={styles.heroKicker}>Keep listening</Text>
        <Text style={styles.heroTitle} numberOfLines={2}>
          {track.title}
        </Text>
        <Text style={styles.heroSub} numberOfLines={1}>
          {artistLine(track.artists)}
        </Text>
      </View>
      <PlayBadge accent={accent} />
    </PressScale>
  );
}

export function Pic({
  thumbnails,
  style,
  blur,
  width = 168,
}: {
  thumbnails: Thumbnail[];
  style: object;
  blur?: boolean;
  /** The widest it's drawn, in points. */
  width?: number;
}) {
  const saver = useDataSaverActive();
  const px = Math.round(
    Math.min(width, Dimensions.get("window").width) * PixelRatio.get(),
  );
  const sources = blur
    ? [bestThumbnail(thumbnails, 120)].filter((x) => x !== undefined)
    : videoThumbSources(thumbnails, px, saver);
  const pic = useCover(sources[0], sources);
  return (
    <Image
      source={pic.uri}
      style={style}
      contentFit="cover"
      blurRadius={blur ? 30 : undefined}
      transition={imageFade(200)}
      onError={pic.next}
    />
  );
}

export function Progress({ w, accent }: { w: Watched; accent: string }) {
  if (!w.dur) return null;
  return (
    <View style={styles.track}>
      <View
        style={{
          width: `${Math.min(100, (w.pos / w.dur) * 100)}%`,
          height: "100%",
          backgroundColor: accent,
        }}
      />
    </View>
  );
}

function PlayBadge({ accent }: { accent: string }) {
  return (
    <View style={[styles.play, { backgroundColor: accent }]}>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="#000">
        <Path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" />
      </Svg>
    </View>
  );
}

/** A row of small video tiles (liked or watched videos), with a bar for how far you got. */
export function VideoStrip({
  title,
  items,
  accent,
}: {
  title: string;
  items: (Pick<Watched, "id" | "title" | "thumbnails" | "channel"> &
    Partial<Pick<Watched, "pos" | "dur">>)[];
  accent: string;
}) {
  if (!items.length) return null;
  return (
    <View>
      <SectionTitle title={title} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.minis}
      >
        {items.slice(0, 20).map((w) => (
          <PressScale
            key={w.id}
            onPress={() =>
              openWatch({
                id: w.id,
                title: w.title,
                thumbnails: w.thumbnails,
                channel: w.channel,
              })
            }
            onLongPress={() => showVideoActions({ type: "video", ...w })}
            {...rightClick(() => showVideoActions({ type: "video", ...w }))}
            style={styles.mini}
          >
            <View style={styles.miniPic}>
              <Pic thumbnails={w.thumbnails} style={StyleSheet.absoluteFill} />
              {w.dur && w.pos ? (
                <Progress w={w as Watched} accent={accent} />
              ) : null}
            </View>
            <Text style={styles.miniTitle} numberOfLines={2}>
              {w.title}
            </Text>
            {w.channel?.name ? (
              <Text style={styles.miniSub} numberOfLines={1}>
                {w.channel.name}
              </Text>
            ) : null}
          </PressScale>
        ))}
      </ScrollView>
    </View>
  );
}

type Person = {
  key: string;
  name: string;
  avatar?: Thumbnail[];
  fresh: boolean;
  open: () => void;
  menu: () => void;
};

/** A channel's long-press menu: open it, or unsubscribe. */
export function channelMenu(c: {
  id: string;
  name: string;
  avatar?: Thumbnail[];
}) {
  showSheet({
    header: <SheetPerson name={c.name} avatar={c.avatar} />,
    actions: [
      {
        label: "Open channel",
        icon: (col) => <ChannelGlyph size={22} color={col} />,
        onPress: () => go(`/channel/${c.id}`),
      },
      {
        label: isPinned(c.id) ? "Unpin from Home" : "Pin to Home",
        icon: (col) => <PinGlyph size={22} color={col} />,
        onPress: () =>
          togglePin({
            kind: "channel",
            id: c.id,
            title: c.name,
            thumbnails: c.avatar ?? [],
          }),
      },
      {
        label: "Unsubscribe",
        icon: (col) => <UnsubscribeGlyph size={22} color={col} />,
        destructive: true,
        onPress: () => setSubscribed(c, false),
      },
    ],
  });
}

function SheetPerson({ name, avatar }: { name: string; avatar?: Thumbnail[] }) {
  return (
    <View style={styles.sheetHead}>
      <Artwork thumbnails={avatar} size={44} round seed={name} />
      <Text style={styles.sheetName} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

/** Channels you're subscribed to and artists you follow, newest uploads first, with a dot for anything new. */
export function YourPeople({
  videos,
  accent,
}: {
  videos: boolean;
  accent: string;
}) {
  const has = useHasSubs();
  const artists = useLibrary((s) => s.followedArtists);
  const local = useFollowedChannels();
  const dropped = useDroppedChannel();
  const subs = useSubsFeed(videos && has);
  const people: Person[] = [];
  const seen = new Set<string>();
  const channel = (c: { id: string; name: string; avatar?: Thumbnail[] }) => ({
    key: c.id,
    name: c.name,
    avatar: c.avatar,
    fresh: false,
    open: () => go(`/channel/${c.id}`),
    menu: () => channelMenu(c),
  });
  // A channel's dot shows for its newest upload until you open the channel or watch it.
  const newest = new Map<string, VideoItem>();
  for (const v of subs.data?.items ?? []) {
    const id = v.channel?.id;
    const best = id ? newest.get(id) : undefined;
    if (id && (!best || ageOf(v.publishedText) < ageOf(best.publishedText)))
      newest.set(id, v);
  }
  const seenUpload = useSeenUpload();
  const watchedIds = useWatched((s) => s.list);
  for (const v of subs.data?.items ?? []) {
    const c = v.channel;
    if (!c?.id || seen.has(c.id) || dropped(c.id)) continue;
    seen.add(c.id);
    const latest = newest.get(c.id) ?? v;
    people.push({
      ...channel({ id: c.id, name: c.name, avatar: c.avatar }),
      fresh:
        FRESH.test(latest.publishedText ?? "") &&
        seenUpload[c.id] !== latest.id &&
        !watchedIds.some((w) => w.id === latest.id),
    });
  }
  // Channels followed here that haven't posted lately still belong in the row.
  for (const c of videos ? local : []) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    people.push(channel(c));
  }
  for (const a of artists) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    people.push({
      key: a.id,
      name: a.name,
      avatar: a.thumbnails,
      fresh: false,
      open: () => go(`/artist/${a.id}`),
      menu: () =>
        showSheet({
          header: <SheetPerson name={a.name} avatar={a.thumbnails} />,
          actions: [
            {
              label: "Open artist",
              icon: (c) => <ArtistGlyph size={22} color={c} />,
              onPress: () => go(`/artist/${a.id}`),
            },
            {
              label: "Unfollow",
              icon: (c) => <UnsubscribeGlyph size={22} color={c} />,
              destructive: true,
              onPress: () => useLibrary.getState().toggleFollowArtist(a),
            },
          ],
        }),
    });
  }
  if (!people.length) return null;
  return (
    <View>
      <SectionTitle title="Your people" />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.people}
      >
        {people.slice(0, 24).map((p) => (
          <PressScale
            key={p.key}
            onPress={p.open}
            onLongPress={p.menu}
            {...rightClick(p.menu)}
            accessibilityLabel={p.name}
            style={styles.person}
          >
            <View>
              <Artwork thumbnails={p.avatar} size={64} round seed={p.name} />
              {p.fresh ? (
                <View style={[styles.dot, { backgroundColor: accent }]} />
              ) : null}
            </View>
            <Text style={styles.personName} numberOfLines={1}>
              {p.name}
            </Text>
          </PressScale>
        ))}
      </ScrollView>
    </View>
  );
}

/** A few videos from a feed, then a way to see them all; edge to edge on phones, a row of tiles on wide screens. */
export function VideoShelf({
  kind,
  title,
}: {
  kind: "subs" | "home";
  title: string;
}) {
  const has = useHasSubs();
  const subs = useSubsFeed(kind === "subs" && has);
  const home = useVideoHome(kind === "home");
  const feed = kind === "subs" ? subs : home;
  const keep = useVideoFilter();
  const [width, setWidth] = useState(0);
  if (kind === "subs" && !has) return null;
  const items = (feed.data?.items ?? []).filter((v: VideoItem) => keep(v));
  const wide = width >= 640;
  const more = () => push(`/(tabs)/(home)/videos?feed=${kind}`);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <SectionTitle title={title} onMore={more} />
      {!feed.data ? (
        feed.error ? null : (
          <SkeletonShelves count={1} />
        )
      ) : wide ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tiles}
        >
          {items.slice(0, 10).map((v) => (
            <View key={v.id} style={{ width: 300 }}>
              <VideoCard video={v} tile />
            </View>
          ))}
        </ScrollView>
      ) : (
        <>
          {items.slice(0, 4).map((v) => (
            <VideoCard key={v.id} video={v} />
          ))}
          {items.length > 4 ? (
            <PressScale onPress={more} style={styles.all}>
              <Text style={styles.allText}>All videos</Text>
            </PressScale>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  sheetName: { flex: 1, color: "#fff", fontSize: 17, ...display("800") },
  hero: {
    marginHorizontal: 16,
    maxWidth: 640,
    aspectRatio: 16 / 9,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "#111",
    justifyContent: "flex-end",
  },
  watch: { marginHorizontal: 16, maxWidth: 640 },
  watchPic: {
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#111",
  },
  left: {
    position: "absolute",
    right: 8,
    bottom: 11,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    overflow: "hidden",
    color: "#fff",
    fontSize: 12,
    backgroundColor: "rgba(0,0,0,0.72)",
    ...display("700"),
  },
  watchInfo: { flexDirection: "row", gap: 12, marginTop: 10 },
  watchTitle: {
    color: "#fff",
    fontSize: 16.5,
    lineHeight: 21,
    ...display("700"),
  },
  heroKicker: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    ...display("700"),
  },
  heroTitle: { color: "#fff", fontSize: 19, marginTop: 4, ...display("800") },
  heroSub: { color: "rgba(255,255,255,0.65)", fontSize: 14, marginTop: 2 },
  songHero: {
    aspectRatio: undefined,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    padding: 16,
    paddingRight: 72,
  },
  songDim: { backgroundColor: "rgba(0,0,0,0.45)" },
  play: {
    position: "absolute",
    right: 16,
    bottom: 18,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  track: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: "rgba(255,255,255,0.25)",
  },
  minis: { paddingHorizontal: 16, gap: 12, paddingTop: 12 },
  minisAfterHero: { paddingTop: 20 },
  mini: { width: 168 },
  miniPic: {
    width: 168,
    aspectRatio: 16 / 9,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#111",
  },
  miniSub: { color: "rgba(255,255,255,0.55)", fontSize: 12, marginTop: 2 },
  miniTitle: { color: "#fff", fontSize: 13, marginTop: 8, fontWeight: "600" },
  people: { paddingHorizontal: 16, gap: 14 },
  person: { width: 72, alignItems: "center" },
  personName: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    marginTop: 6,
    textAlign: "center",
  },
  dot: {
    position: "absolute",
    right: 2,
    top: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
    borderColor: "#000",
  },
  tiles: { paddingHorizontal: 16, gap: 16 },
  all: {
    alignSelf: "center",
    paddingHorizontal: 18,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },
  allText: { color: "#fff", fontSize: 14, ...display("700") },
});

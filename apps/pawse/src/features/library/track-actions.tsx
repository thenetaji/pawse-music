import { artistLine, type Track } from "@pawse/music-core";
import { emitPlayerEvent, player } from "@pawse/player";
import { router } from "expo-router";
import { Share, StyleSheet, Text, View } from "react-native";

import {
  type QuickAction,
  SheetNote,
  showSheet,
} from "../../components/action-sheet";
import { Artwork } from "../../components/artwork";
import {
  AlbumGlyph,
  ArtistGlyph,
  AudioTrackGlyph,
  CardGlyph,
  DownloadGlyph,
  HeartIcon,
  InfoGlyph,
  MinusGlyph,
  PinGlyph,
  PlaylistGlyph,
  PlayNextGlyph,
  QualityGlyph,
  QueueAddGlyph,
  RadioGlyph,
  ShareGlyph,
  ThumbsDown,
  TrashGlyph,
} from "../../components/glyphs";
import { Marquee } from "../../components/marquee";
import { showToast } from "../../components/toast";
import {
  download,
  isDownloaded,
  removeDownload,
  retryDownload,
  useDownload,
} from "../../data/downloads";
import { useLibrary } from "../../data/library";
import { removeWatched } from "../../data/watched";
import { isPinned, togglePin } from "../../data/pins";
import { haptic } from "../../lib/haptics";
import { push } from "../../lib/nav";
import { removeSong } from "../../lib/remove-song";
import { levelsAvailable } from "../../lib/audio-fx";
import { getSetting, setSetting } from "../../lib/settings";
import { useShareCard } from "../../lib/share-card-store";
import { openAlbum, openArtist } from "../../lib/song-links";
import { findSongVideo } from "../../lib/song-video";
import { display } from "../../lib/type";
import { PlayGlyph } from "../now-playing/icons";
import { WatchIcon } from "../shell/icons";
import { openWatch } from "../watch/store";
import { showPlaylistPicker } from "./playlist-tools";
import { showSongInfo } from "./song-info";

// Every play of it, or an older one would put it straight back; it leaves Top 50 and Stats too.
function forgetSong(id: string) {
  const lib = useLibrary.getState();
  haptic.light();
  for (const p of lib.history)
    if (p.track.id === id) lib.removeFromHistory(p.at);
  removeWatched(id);
}

// Menu icons share one size and a lighter stroke than the 18 px glyphs.
const I = 22;
const W = 1.8;

export function showTrackActions(
  track: Track,
  opts?: {
    fromPlayer?: boolean;
    removable?: boolean;
    /** Opened from a History row: adds "Remove from history". */
    inHistory?: boolean;
    /** Set on a playlist you can edit: adds "Remove from this playlist". */
    onRemove?: () => void;
  },
) {
  const lib = useLibrary.getState();
  const liked = lib.isLiked(track.id);
  const disliked = lib.isDisliked(track.id);
  const saved = isDownloaded(track.id);
  const leave = (fn: () => void) => {
    if (opts?.fromPlayer) router.back();
    setTimeout(fn, opts?.fromPlayer ? 250 : 0);
  };
  // The tile follows the download while the menu is open.
  const useLiveDownload = () => downloadTile(track, useDownload(track.id));
  haptic.light();
  showSheet({
    header: (
      <View style={s.head}>
        <Artwork thumbnails={track.thumbnails} size={52} radius={8} />
        <View style={{ flex: 1 }}>
          <Marquee style={s.title}>{track.title}</Marquee>
          <Text style={s.sub} numberOfLines={1}>
            {artistLine(track.artists)}
          </Text>
        </View>
      </View>
    ),
    quick: [
      {
        label: liked ? "Liked" : "Like",
        active: liked,
        icon: (c) => <HeartIcon size={I} weight={W} color={c} filled={liked} />,
        onPress: () => {
          haptic.light();
          if (useLibrary.getState().toggleLike(track))
            emitPlayerEvent("liked", track);
        },
      },
      {
        label: disliked ? "Disliked" : "Dislike",
        active: disliked,
        icon: (c) => (
          <ThumbsDown size={I} weight={W} color={c} filled={disliked} />
        ),
        onPress: () => {
          haptic.light();
          useLibrary.getState().toggleDislike(track);
        },
      },
      {
        label: saved ? "Downloaded" : "Download",
        active: saved,
        keepOpen: saved,
        icon: (c) => (
          <DownloadGlyph size={I} weight={W} color={c} done={saved} />
        ),
        onPress: () => (saved ? confirmRemoveDownload(track) : download(track)),
        useLive: useLiveDownload,
      },
      {
        label: "Share",
        icon: (c) => <ShareGlyph size={I} weight={W} color={c} />,
        onPress: () =>
          void Share.share({
            message: `https://music.youtube.com/watch?v=${track.id}`,
          }),
      },
    ],
    actions: [
      ...(opts?.fromPlayer
        ? []
        : [
            {
              // Only this song, nothing after it: add more with Play next, and the queue stops there.
              label: "Play just this",
              icon: (c: string) => <PlayGlyph size={I} color={c} />,
              onPress: () =>
                void player.play([track], 0, {
                  source: { type: "other", title: "Your picks" },
                  radio: false,
                  endless: false,
                }),
            },
            {
              label: "Play next",
              icon: (c: string) => (
                <PlayNextGlyph size={I} weight={W} color={c} />
              ),
              onPress: () => player.addNext(track),
            },
            {
              label: "Add to queue",
              icon: (c: string) => (
                <QueueAddGlyph size={I} weight={W} color={c} />
              ),
              onPress: () => player.addToQueue(track),
            },
          ]),
      {
        label: "Add to playlist",
        keepOpen: true,
        icon: (c) => <PlaylistGlyph size={I} weight={W} color={c} />,
        onPress: () => showPlaylistPicker([track]),
      },
      {
        label: "Start radio",
        icon: (c) => <RadioGlyph size={I} weight={W} color={c} />,
        onPress: () =>
          void player.playRadio({ videoId: track.id, title: track.title }),
      },
      ...(opts?.fromPlayer && levelsAvailable
        ? [
            {
              label: getSetting("visualiser", false)
                ? "Hide visualiser"
                : "Show visualiser",
              icon: (c: string) => (
                <AudioTrackGlyph size={I} weight={W} color={c} />
              ),
              onPress: () =>
                setSetting("visualiser", !getSetting("visualiser", false)),
            },
            {
              label: "Equaliser",
              icon: (c: string) => (
                <QualityGlyph size={I} weight={W} color={c} />
              ),
              onPress: () => push("/equaliser"),
            },
          ]
        : []),
      ...(track.source === "youtube" && getSetting("videos", true)
        ? [
            {
              label: "Watch video",
              icon: (c: string) => <WatchIcon size={I} color={c} />,
              // A song opens its official music video; one with none says so.
              onPress: () =>
                void findSongVideo(track).then((id) =>
                  id
                    ? leave(() =>
                        openWatch({
                          id,
                          title: track.title,
                          thumbnails: track.thumbnails,
                        }),
                      )
                    : showToast("This song has no music video"),
                ),
            },
          ]
        : []),
      {
        label: "Go to album",
        icon: (c) => <AlbumGlyph size={I} weight={W} color={c} />,
        onPress: () => void openAlbum(track, leave),
      },
      ...(track.artists.length
        ? [
            {
              label:
                track.artists.length > 1 ? "Go to artists" : "Go to artist",
              icon: (c: string) => (
                <ArtistGlyph size={I} weight={W} color={c} />
              ),
              onPress: () => void openArtist(track, leave),
            },
          ]
        : []),
      {
        label: isPinned(track.id) ? "Unpin from Home" : "Pin to Home",
        icon: (c) => <PinGlyph size={I} weight={W} color={c} />,
        onPress: () =>
          togglePin({
            kind: "song",
            id: track.id,
            title: track.title,
            sub: artistLine(track.artists),
            thumbnails: track.thumbnails,
            track,
          }),
      },
      {
        label: "Song info",
        keepOpen: true,
        icon: (c) => <InfoGlyph size={I} weight={W} color={c} />,
        onPress: () => showSongInfo(track),
      },
      {
        label: "Share card",
        icon: (c) => <CardGlyph size={I} weight={W} color={c} />,
        onPress: () => {
          useShareCard.setState({ track, lyric: undefined });
          push("/share-card");
        },
      },
      ...(opts?.onRemove
        ? [
            {
              label: "Remove from this playlist",
              destructive: true,
              icon: (c: string) => <MinusGlyph size={I} weight={W} color={c} />,
              onPress: opts.onRemove,
            },
          ]
        : []),
      ...(opts?.inHistory
        ? [
            {
              label: "Remove from history",
              destructive: true,
              icon: (c: string) => <TrashGlyph size={I} weight={W} color={c} />,
              onPress: () => forgetSong(track.id),
            },
          ]
        : []),
      ...(opts?.removable
        ? [
            {
              label: "Remove from Home & history",
              destructive: true,
              icon: (c: string) => <TrashGlyph size={I} weight={W} color={c} />,
              onPress: () => removeSong(track),
            },
          ]
        : []),
    ],
  });
}

function downloadTile(
  track: Track,
  d: ReturnType<typeof useDownload>,
): ReturnType<NonNullable<QuickAction["useLive"]>> {
  const glyph = (done: boolean) =>
    function DownloadIcon(c: string) {
      return <DownloadGlyph size={I} weight={W} color={c} done={done} />;
    };
  if (d.state === "done")
    return {
      label: "Downloaded",
      active: true,
      keepOpen: true,
      icon: glyph(true),
      onPress: () => confirmRemoveDownload(track),
    };
  if (d.state === "downloading")
    return {
      label: `${Math.round(d.progress * 100)}%`,
      active: true,
      keepOpen: true,
      icon: glyph(false),
      onPress: () => {},
    };
  if (d.state === "queued")
    return {
      label: "Waiting",
      active: true,
      keepOpen: true,
      icon: glyph(false),
      onPress: () => {},
    };
  if (d.state === "error")
    return {
      label: "Retry",
      icon: glyph(false),
      onPress: () => retryDownload(track),
    };
  return {
    label: "Download",
    active: false,
    icon: glyph(false),
    onPress: () => download(track),
  };
}

function confirmRemoveDownload(track: Track) {
  showSheet({
    header: (
      <SheetNote
        title="Remove download?"
        body={`${track.title} will play from the internet again.`}
      />
    ),
    actions: [
      {
        label: "Remove download",
        destructive: true,
        onPress: () => removeDownload(track.id),
      },
    ],
  });
}

export function shareLyric(track: Track, lyric: string) {
  haptic.medium();
  useShareCard.setState({ track, lyric });
  push("/share-card");
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { color: "#fff", fontSize: 17, ...display("700") },
  sub: { color: "rgba(255,255,255,0.55)", fontSize: 14, marginTop: 2 },
});

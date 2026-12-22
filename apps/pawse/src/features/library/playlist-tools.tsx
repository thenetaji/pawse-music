import type { Thumbnail, Track } from "@pawse/music-core";
import { player } from "@pawse/player";
import { StyleSheet, Text, View } from "react-native";

import {
  askText,
  type SheetAction,
  SheetNote,
  showSheet,
} from "../../components/action-sheet";
import { Artwork } from "../../components/artwork";
import { PlaylistGlyph, PlusGlyph } from "../../components/glyphs";
import { showToast } from "../../components/toast";
import {
  addToYouTubePlaylist,
  deleteYouTubePlaylist,
  playlistTracks,
  uploadPlaylist,
} from "../../data/account";
import { download, downloadMany, isDownloaded } from "../../data/downloads";
import { useLibrary } from "../../data/library";
import type { PlaylistSort } from "../../data/library-model";
import { logEvent } from "../../lib/diagnostics";
import { haptic } from "../../lib/haptics";
import { count } from "../../lib/plural";
import { autoDownloadMode } from "../../lib/settings";
import { display } from "../../lib/type";

// Liked music and episodes for later live elsewhere; they are not playlists you add to.
const NOT_EDITABLE = new Set(["LM", "SE"]);
const bare = (id: string) => (id.startsWith("VL") ? id.slice(2) : id);

/** Every playlist songs can go into: Pawse ones first, then the signed-in account's YouTube Music ones. */
export function showPlaylistPicker(tracks: Track[], o?: { exclude?: string }) {
  if (!tracks.length) return;
  const lib = useLibrary.getState();
  const signedIn = !!lib.settings.cookies;
  const fromYouTube = tracks.some((t) => t.source === "youtube");
  const one = tracks.length === 1 ? tracks[0] : undefined;
  const local = lib.playlists.filter((p) => p.id !== o?.exclude);
  const remote =
    signedIn && fromYouTube
      ? lib.ytPlaylists.filter(
          (p) =>
            !NOT_EDITABLE.has(bare(p.id)) &&
            bare(p.id) !== bare(o?.exclude ?? ""),
        )
      : [];

  const actions: SheetAction[] = [
    {
      label: "New playlist",
      sub: "",
      keepOpen: true,
      icon: (
        <View style={s.tile}>
          <PlusGlyph size={20} weight={2.4} color="#fff" />
        </View>
      ),
      onPress: () =>
        askText({
          title: "New playlist",
          placeholder: "My playlist",
          confirm: "Create",
          onSubmit: (name) => {
            useLibrary.getState().createPlaylist(name, tracks);
            done(tracks, `Made ${name}`, tracks[0]?.thumbnails);
          },
        }),
    },
    ...local.map((p) => {
      const have = new Set(p.tracks.map((t) => t.id));
      const all = tracks.every((t) => have.has(t.id));
      return {
        label: p.title,
        sub: all
          ? one
            ? "Already here"
            : "All already here"
          : `${count(p.tracks.length, "song")} · Pawse`,
        icon: <Cover thumbnails={p.tracks[0]?.thumbnails} />,
        onPress: () => {
          const n = useLibrary.getState().addManyToPlaylist(p.id, tracks);
          if (!n) return showToast(`Already in ${p.title}`);
          done(
            tracks,
            one || n === tracks.length
              ? `Added to ${p.title}`
              : `Added ${count(n, "song")} to ${p.title}`,
            p.tracks[0]?.thumbnails ?? tracks[0]?.thumbnails,
          );
        },
      };
    }),
    ...remote.map((p) => ({
      label: p.title,
      sub: [p.trackCount ? count(p.trackCount, "song") : null, "YouTube Music"]
        .filter(Boolean)
        .join(" · "),
      icon: <Cover thumbnails={p.thumbnails} youtube />,
      onPress: () => {
        addToYouTubePlaylist(p.id, tracks).catch(() =>
          showToast(`YouTube didn't save to ${p.title}. Try again later.`, {
            bad: true,
          }),
        );
        done(tracks, `Added to ${p.title}`, p.thumbnails);
      },
    })),
  ];

  showSheet({
    header: (
      <View>
        <Text style={s.title}>Add to playlist</Text>
        <Text style={s.sub} numberOfLines={1}>
          {one ? one.title : count(tracks.length, "song")}
        </Text>
      </View>
    ),
    actions,
  });
}

function done(tracks: Track[], text: string, thumbnails?: Thumbnail[]) {
  haptic.success();
  showToast(text, { thumbnails });
  // Settings → Download automatically → Liked and playlist songs.
  if (autoDownloadMode() === "all")
    for (const t of tracks) if (!isDownloaded(t.id)) download(t);
}

const SORTS: { by: PlaylistSort; label: string }[] = [
  { by: "added", label: "Date added" },
  { by: "title", label: "Title" },
  { by: "artist", label: "Artist" },
  { by: "plays", label: "Most played" },
];

/** Reorders a Pawse playlist for good; the order stays until it is sorted or moved again. */
export function showSortSheet(id: string) {
  showSheet({
    header: <SheetNote title="Sort playlist" body="The new order is saved." />,
    actions: SORTS.map(({ by, label }) => ({
      label,
      onPress: () => {
        useLibrary.getState().sortPlaylist(id, by);
        haptic.light();
        showToast(`Sorted by ${label.toLowerCase()}`);
      },
    })),
  });
}

export function removeDuplicates(id: string) {
  const n = useLibrary.getState().dedupePlaylist(id);
  if (n) haptic.success();
  showToast(n ? `Removed ${count(n, "repeat")}` : "No repeats here");
}

/** Pulls another Pawse playlist's songs into this one (repeats skipped), then offers to delete the other. */
export function showMergeSheet(id: string) {
  const lib = useLibrary.getState();
  const into = lib.playlists.find((p) => p.id === id);
  if (!into) return;
  const others = lib.playlists.filter((p) => p.id !== id);
  const sources = [
    ...(lib.liked.length
      ? [{ id: "liked", title: "Liked songs", tracks: lib.liked }]
      : []),
    ...others,
  ];
  if (!sources.length)
    return showToast("Make another playlist first, then merge it here");
  showSheet({
    header: (
      <SheetNote
        title={`Merge into ${into.title}`}
        body="Songs already here are skipped."
      />
    ),
    actions: sources.map((p) => ({
      label: p.title,
      sub: count(p.tracks.length, "song"),
      icon: <Cover thumbnails={p.tracks[0]?.thumbnails} />,
      keepOpen: p.id !== "liked",
      onPress: () => {
        const n = useLibrary.getState().addManyToPlaylist(id, p.tracks);
        haptic.success();
        const note = n
          ? `${count(n, "song")} from ${p.title} added`
          : `Everything in ${p.title} was already here`;
        if (p.id === "liked") return showToast(note);
        showSheet({
          header: (
            <SheetNote
              title={note}
              body={`Keep ${p.title} too, or delete it now that its songs live here?`}
            />
          ),
          actions: [
            { label: `Keep ${p.title}`, onPress: () => {} },
            {
              label: `Delete ${p.title}`,
              destructive: true,
              onPress: () => {
                useLibrary.getState().deletePlaylist(p.id);
                showToast(`Deleted ${p.title}`);
              },
            },
          ],
        });
      },
    })),
  });
}

function Cover({
  thumbnails,
  youtube,
}: {
  thumbnails?: Thumbnail[];
  youtube?: boolean;
}) {
  return (
    <View>
      {thumbnails?.length ? (
        <Artwork thumbnails={thumbnails} size={42} radius={8} />
      ) : (
        <View style={s.tile}>
          <PlaylistGlyph size={20} weight={1.8} color="rgba(255,255,255,0.7)" />
        </View>
      )}
      {youtube ? <View style={s.badge} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  title: {
    color: "#fff",
    fontSize: 17,
    textAlign: "center",
    ...display("800"),
  },
  sub: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 14,
    textAlign: "center",
    marginTop: 3,
  },
  tile: {
    width: 42,
    height: 42,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  // A red corner marks playlists that live in YouTube Music.
  badge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: "#1C1B22",
    backgroundColor: "#FF2D3F",
  },
});

/** Combines several playlists (Pawse or YouTube): into a new one or into one you already have. Repeats are skipped. */
export function combinePlaylists(ids: string[], onDone?: () => void) {
  if (ids.length < 2) return showToast("Pick two or more playlists");
  const lib = useLibrary.getState();
  // Picked Pawse playlists first: merging into one of them is the usual wish.
  const targets = [
    ...lib.playlists.filter((p) => ids.includes(p.id)),
    ...lib.playlists.filter((p) => !ids.includes(p.id)),
  ];
  showSheet({
    header: (
      <SheetNote
        title={`Combine ${count(ids.length, "playlist")}`}
        body="Songs already in the playlist are skipped."
      />
    ),
    actions: [
      {
        label: "New playlist",
        icon: (
          <View style={s.tile}>
            <PlusGlyph size={20} weight={2.4} color="#fff" />
          </View>
        ),
        keepOpen: true,
        onPress: () =>
          askText({
            title: "New playlist",
            placeholder: "Combined",
            confirm: "Combine",
            onSubmit: (name) =>
              gather(ids, onDone, (tracks) => {
                useLibrary.getState().createPlaylist(name, tracks);
                showToast(`Made ${name} · ${count(tracks.length, "song")}`);
              }),
          }),
      },
      ...targets.map((p) => ({
        label: `Into ${p.title}`,
        sub: `${count(p.tracks.length, "song")}${ids.includes(p.id) ? " · picked" : ""}`,
        icon: <Cover thumbnails={p.tracks[0]?.thumbnails} />,
        onPress: () => {
          const rest = ids.filter((id) => id !== p.id);
          gather(rest, onDone, (tracks) => {
            const n = useLibrary.getState().addManyToPlaylist(p.id, tracks);
            showToast(
              n
                ? `Added ${count(n, "song")} to ${p.title}`
                : `Everything was already in ${p.title}`,
            );
            offerDelete(rest);
          });
        },
      })),
    ],
  });
}

function gather(
  ids: string[],
  onDone: (() => void) | undefined,
  then: (tracks: Track[]) => void,
) {
  onDone?.();
  if (ids.some((id) => !isLocal(id))) showToast("Reading YouTube playlists…");
  void tracksOf(ids).then(
    (tracks) => {
      haptic.success();
      then(tracks);
    },
    () =>
      showToast("Couldn't read a YouTube playlist. Try again.", { bad: true }),
  );
}

// After merging into one, the others are usually not wanted; asked, never assumed.
function offerDelete(ids: string[]) {
  if (!ids.length) return;
  setTimeout(
    () => deletePlaylists(ids, undefined, "Delete the merged ones?"),
    600,
  );
}

/** Plays, shuffles, downloads or tidies several playlists at once. */
export function showPickedMore(ids: string[], onDone?: () => void) {
  const local = ids.filter(isLocal);
  const run = (fn: (tracks: Track[]) => void) =>
    void tracksOf(ids).then(fn, () =>
      showToast("Couldn't read a YouTube playlist. Try again.", { bad: true }),
    );
  const source = { type: "library" as const, title: "Your picks" };
  showSheet({
    header: (
      <SheetNote
        title={count(ids.length, "playlist")}
        body="Their songs together, repeats skipped."
      />
    ),
    actions: [
      {
        label: "Play all",
        onPress: () => run((t) => void player.play(t, 0, { source })),
      },
      {
        label: "Shuffle all",
        onPress: () =>
          run((t) => {
            player.setShuffle(true);
            void player.play(t, Math.floor(Math.random() * t.length), {
              source,
            });
          }),
      },
      {
        label: "Download all",
        onPress: () =>
          run((t) => {
            downloadMany(t);
            showToast(`Downloading ${count(t.length, "song")}`);
          }),
      },
      ...(local.length && useLibrary.getState().settings.cookies
        ? [
            {
              label: "Upload to YouTube",
              onPress: () => {
                void sendToYouTube(local);
                onDone?.();
              },
            },
          ]
        : []),
      ...(local.length
        ? [
            {
              label: "Remove repeats in each",
              onPress: () => {
                const n = local.reduce(
                  (sum, id) => sum + useLibrary.getState().dedupePlaylist(id),
                  0,
                );
                showToast(n ? `Removed ${count(n, "repeat")}` : "No repeats");
                onDone?.();
              },
            },
          ]
        : []),
    ],
  });
}

const isLocal = (id: string) => id.startsWith("local-");

/** Sends Pawse playlists to the YouTube account now, one after another, and says what happened. */
export async function sendToYouTube(ids: string[]) {
  const titleOf = (id: string) =>
    useLibrary.getState().playlists.find((p) => p.id === id)?.title ??
    "Playlist";
  showToast(
    ids.length === 1
      ? `Sending ${titleOf(ids[0])} to YouTube…`
      : `Sending ${count(ids.length, "playlist")} to YouTube…`,
  );
  let left = 0;
  for (const id of ids)
    try {
      left += (await uploadPlaylist(id)).left;
    } catch (e) {
      logEvent("playlist-upload-failed", `${id}: ${String(e)}`);
      showToast(`${titleOf(id)} didn't reach YouTube. ${uploadError(e)}`, {
        bad: true,
        ms: 6000,
      });
      return;
    }
  haptic.success();
  const what =
    ids.length === 1
      ? `${titleOf(ids[0])} is on YouTube`
      : `${count(ids.length, "playlist")} are on YouTube`;
  showToast(
    left ? `${what}. ${count(left, "song")} couldn't be added there.` : what,
  );
}

function uploadError(e: unknown): string {
  const status = (e as { status?: number })?.status;
  if (status === 401 || status === 403) return "Sign in to YouTube again.";
  if (status === 429) return "YouTube asked to slow down. Try in an hour.";
  if (/didn't take any|edit failed|didn't create/.test(String(e)))
    return "YouTube refused the change.";
  return "Check your connection and try again.";
}

async function tracksOf(ids: string[]): Promise<Track[]> {
  const lib = useLibrary.getState();
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const id of ids) {
    const list = isLocal(id)
      ? (lib.playlists.find((p) => p.id === id)?.tracks ?? [])
      : await playlistTracks(id);
    for (const t of list) if (!seen.has(t.id) && !!seen.add(t.id)) out.push(t);
  }
  return out;
}

/** Deletes several playlists after one confirmation; YouTube ones are deleted on the account. */
export function deletePlaylists(
  ids: string[],
  onDone?: () => void,
  title?: string,
) {
  if (!ids.length) return;
  const yt = ids.filter((id) => !isLocal(id));
  showSheet({
    header: (
      <SheetNote
        title={title ?? `Delete ${count(ids.length, "playlist")}?`}
        body={
          yt.length
            ? `${count(yt.length, "YouTube playlist")} will be deleted from your YouTube account too.`
            : "Their songs stay in your likes and history."
        }
      />
    ),
    actions: [
      {
        label: "Delete",
        destructive: true,
        onPress: () => {
          for (const id of ids.filter(isLocal))
            useLibrary.getState().deletePlaylist(id);
          onDone?.();
          void Promise.allSettled(yt.map(deleteYouTubePlaylist)).then((r) => {
            const failed = r.filter((x) => x.status === "rejected").length;
            showToast(
              failed
                ? `${count(failed, "YouTube playlist")} couldn't be deleted. Try again.`
                : `Deleted ${count(ids.length, "playlist")}`,
              failed ? { bad: true } : undefined,
            );
          });
        },
      },
    ],
  });
}
